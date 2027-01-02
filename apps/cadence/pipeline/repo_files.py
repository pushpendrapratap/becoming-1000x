"""Decide which files of a repository become part of an edition, and read them.

Handles a local folder, a local Git checkout or a folder inside one, and a public GitHub
repository. A branch of a checkout is read from Git's own storage, so the files on disk and the
branch that is checked out stay as they are. Files that Git ignores are never read. Nothing in
a repository is ever run, and that includes programs named in its Git settings. The filters
below keep out bulk and obvious secrets, but they cannot recognize every secret, so treat an
edition as being as private as its source. Files that Git tracks are trusted a little more: a
source folder may well be called build, and a source file secrets_manager.py.

Also lists the branches to choose from, and reads the latest commits.
"""

import contextlib
import io
import os
import re
import stat
import subprocess
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from collections import Counter
from itertools import takewhile
from pathlib import Path

import paths

SKIPPED_FOLDERS = set("""
    .git .hg .svn .venv venv node_modules __pycache__ .cache target .next dist build vendor
    .idea .ssh .aws .gnupg .kube .codex Pods DerivedData .gradle .tox
    """.split())
# Build output by name, and in tracked files often real source.
TRACKED_SOURCE_FOLDERS = {"build", "target"}
# Keys and credentials, and generated files that nobody reads.
SKIPPED_NAMES = re.compile(
    r"(^\.env|^\.netrc|^_netrc$|^\.npmrc|^\.pypirc|^\.pgpass|^\.htpasswd|^\.git-credentials"
    r"|^id_(rsa|dsa|ecdsa|ed25519)|^kubeconfig$|service.?account.*\.json$"
    r"|\.(pem|key|p8|p12|pfx|jks|keystore|kdbx|ppk|tfvars)$|\.tfvars\.json$|\.tfstate(\.backup)?$"
    r"|\.lock$|(^|[-.])(package-)?lock\.json$|\.min\.(css|js)$|\.map$)",
    re.I,
)
# A name with one of these words is left out, unless it is tracked source code.
SECRET_WORDS = re.compile(r"secret|credential", re.I)
# Even as tracked source, a file or folder with one of these names is where keys are written down.
# The name counts up to its first dot, as in secrets.production.js. Something may stand before it, as
# in aws-credentials.sh, but behind it only where the keys are valid, as in secrets_prod.py: a
# secrets_manager.py is code. "test" is not among these, because secrets_test.go tests such code.
SECRET_STEM = re.compile(
    r"(?:.*[_-])?(?:secret|credential)s?"
    r"(?:[_-](?:prod|production|live|staging|stage|dev|devel|development|local|private|sandbox|qa|uat))*"
)
SOURCE_SUFFIXES = tuple("""
    .py .pyi .js .jsx .mjs .cjs .ts .tsx .mts .cts .vue .svelte .go .rs .c .h .cc .cpp .cxx .hpp
    .hh .cu .cuh .hip .m .mm .metal .java .kt .kts .scala .cs .swift .rb .php .sh .bash .zsh .sql
    .lua .ex .exs .zig .dart .r .jl .proto
    """.split())
# A key with its material, not a mention of one: encrypted keys have header lines before it. A
# notebook saves every line as a string of its own, so quotes and a comma can stand between them.
LINE_END = r'(?:\\r|\\n|\s|",\s*")+'
PRIVATE_KEY = re.compile(
    rf"-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----{LINE_END}"
    rf"(?:[\w-]+:[^\n\\]*{LINE_END})*[A-Za-z0-9+/=]{{24}}"
)
LISTED_SKIPS = 200
# Only for the estimate before an import, which opens no file. The import looks inside instead.
NOT_TEXT = re.compile(
    r"\.(png|jpe?g|gif|webp|ico|icns|pdf|zip|gz|jar|woff2?|ttf|otf|mp[34]|wav|m4a|mov|onnx|bin"
    r"|so|dylib|a|o|class|pyc|sqlite|db|npy|parquet)$",
    re.I,
)
MAX_FILE = 2 * 1024**2
MAX_ARCHIVE = 256 * 1024**2
# The address as the browser shows it: a page inside the repository names the repository too.
GITHUB_URL = re.compile(
    r"https://(?:www\.)?github\.com/([\w.-]+)/([\w.-]+?)(?:\.git)?(?:/([^?#]*))?(?:[?#].*)?", re.ASCII
)
# What Git forbids in a branch name. Some of it, like ~ and @{, would select another commit.
BAD_BRANCH = re.compile(
    r"^[-/.]|\.\.|//|/\.|@\{|[\s\x00-\x1f\x7f-\x9f\ud800-\udfff~^:?*\[\\]|\.lock(/|$)|[/.]$"
)
PATIENCE = 20  # seconds to wait for GitHub's branches, and for the history of a huge repository

MAX_COMMITS = 400
MAX_COMMIT_FILES = 60
MAX_SUBJECT, MAX_BODY = 200, 400  # characters
# "Signed-off-by: Name <address>" and similar lines, and addresses anywhere else. Git indents or
# quotes these lines in the message of a squashed merge.
PEOPLE = re.compile(r"^(?:[ \t>*]|- )*[\w-]+(-by:|:.*<\S+@).*$", re.I | re.M)
ADDRESS = re.compile(r"<?[\w.+-]+@[\w-]+(\.[\w-]+)*\.[a-z]{2,}>?", re.I)


class Skipped(Counter):
    """How many files were left out for each reason, and the first of them by name."""

    def __init__(self):
        super().__init__()
        self.files = []

    def add(self, name, why):
        self[why] += 1
        if len(self.files) < LISTED_SKIPS:
            self.files.append([_printable(name), why])


def _printable(name):
    """A name as it can be saved. Bytes that are not UTF-8 arrive as half characters, which
    Apple's JSON reader refuses, so the app could not open the edition."""
    return name.encode("utf-8", "replace").decode()


def decode_source(name, data):
    """(text, note) of a file. text is None, and note says why, when it cannot be read as text."""
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        try:
            return data.decode("utf-16"), ""
        except UnicodeDecodeError:
            return None, "non-UTF-8"
    if b"\0" in data:
        return None, "binary or empty"
    try:
        return data.decode("utf-8-sig"), ""
    except UnicodeDecodeError:
        # Older C and Java code is often Latin-1. The code itself is ASCII, so it reads fine, and
        # only a few letters in comments may be wrong.
        if name.lower().endswith(SOURCE_SUFFIXES):
            return data.decode("cp1252", errors="replace"), "read as Latin-1"
        return None, "non-UTF-8"


def holds_private_key(name, text):
    """Source code is left alone, because the tests of real projects hold throwaway keys."""
    return not name.lower().endswith(SOURCE_SUFFIXES) and bool(PRIVATE_KEY.search(text))


def _as_address(location):
    """github.com/owner/repo, as people type it, is a web address too."""
    return "https://" + location if re.match(r"(www\.)?github\.com/", location) else location


def open_repository(location, skipped, branch=""):
    """Return (title, revision, files) for a folder path or a GitHub URL.

    files yields (path, bytes) and counts what it leaves out in skipped, by reason. Without a
    branch it reads the files on disk, or the default branch on GitHub.
    """
    if BAD_BRANCH.search(branch):
        raise ValueError(f"{branch!r} is not a branch name.")
    location = _as_address(location)
    if location.startswith("https://"):
        return _download_from_github(location, branch, skipped)
    folder = _find_folder(location)
    opened = _open_branch(folder, branch, skipped) if branch else _open_folder(folder, skipped)
    # The title is the only name besides the skipped ones that no filter has checked.
    title, revision, files = opened
    return _printable(title), revision, files


def survey_repository(location):
    """Return (branches, suggested branch, file sizes) without reading a file.

    The sizes are those of the suggested branch, or of the files on disk when there is none.
    They are None for GitHub, which does not tell.
    """
    location = _as_address(location)
    if location.startswith("https://"):
        branches, suggested = _list_github_branches(location)
        # The address of a page of a branch names it. Branch names may contain slashes.
        page = _parse_github_url(location)[2]
        kind, _, rest = page.partition("/")
        if kind in ("tree", "blob"):
            rest = urllib.parse.unquote(rest).rstrip("/") + "/"
            shown = max((b for b in branches if rest.startswith(b + "/")), key=len, default="")
            if shown:
                suggested = shown
                branches = sorted(branches, key=lambda name: name != shown)
        return branches, suggested, None
    folder = _find_folder(location)
    in_checkout = _find_checkout(folder)
    has_branches = in_checkout and _owns_its_history(in_checkout)
    branches, suggested = _list_branches(folder) if has_branches else ([], "")
    if suggested:
        with _explained(folder):
            files = _list_branch_files(folder, _find_commit(folder, suggested), Skipped())
    else:
        if in_checkout:
            names, _, tracked = _list_git_files(folder)
        else:
            names, tracked = _list_all_files(folder), False
        files = _pick_files(folder, names, Skipped(), tracked)
    return branches, suggested, [size for name, size, *_ in files if not NOT_TEXT.search(name)]


def read_history(location, branch=""):
    """The latest commits that changed a folder, newest first.

    Says why the code changed, not who changed it: names and addresses are left out. Merges are
    too, because the commits they bring in are listed. Empty when there is no history or Git
    cannot read it, since an edition is useful without.
    """
    if _as_address(location).startswith("https://"):
        return []
    try:
        folder = _find_folder(location)
        checkout = _find_checkout(folder)
        if not checkout or not _owns_its_history(checkout):
            return []
        # The options say no to every program that the repository's settings could start here.
        log = _git(
            folder, "log", "-z", "--no-show-signature", "--no-ext-diff", "--no-textconv",
            f"--max-count={MAX_COMMITS}", "--no-merges", "--no-renames",
            "--name-only", "--relative", "--encoding=UTF-8", "--format=%x00%h%x00%as%x00%B",
            _find_commit(folder, branch) if branch else "HEAD", "--", ".", timeout=PATIENCE,
        )  # fmt: skip
    except (OSError, ValueError, subprocess.SubprocessError):
        return []
    history = []
    fields = iter(log.decode(errors="replace").split("\0")[1:])
    for commit in fields:
        date = next(fields)
        subject, body = _split_message(next(fields))
        # An empty field ends the list of files. A line break comes before the first one.
        files = [name.lstrip("\n") for name in takewhile(bool, fields)]
        history.append(
            dict(
                id=commit,
                date=date,
                subject=_shorten(subject, MAX_SUBJECT),
                body=_shorten(body, MAX_BODY),
                files=[name for name in files if is_allowed(name, tracked=True)][:MAX_COMMIT_FILES],
            )
        )
    return history


def _split_message(message):
    """(subject, body). People's lines go before the split, because Git's own subject joins every
    line down to the first blank one, with a trailer that follows it without one."""
    message = PEOPLE.sub("", message[: 10 * (MAX_SUBJECT + MAX_BODY)]).strip()
    subject, *body = re.split(r"\n[ \t\r]*\n", message, maxsplit=1)
    return " ".join(line.strip() for line in subject.splitlines()), "".join(body)


def _shorten(message, limit):
    """Part of a commit message, without names and addresses."""
    # Cut twice, because searching for addresses in a message of megabytes takes minutes.
    return ADDRESS.sub("…", PEOPLE.sub("", message[: 10 * limit])).strip()[:limit]


def is_allowed(name, tracked=False):
    """Whether a path relative to the repository passes the filters above."""
    if any(ord(c) < 32 or 0xD800 <= ord(c) <= 0xDFFF for c in name):
        return False
    parts = name.split("/")
    source = tracked and parts[-1].lower().endswith(SOURCE_SUFFIXES)
    for depth, part in enumerate(parts):
        is_folder = depth < len(parts) - 1
        if part in ("", ".", "..") or SKIPPED_NAMES.search(part):
            return False
        if part in SKIPPED_FOLDERS and not (tracked and is_folder and part in TRACKED_SOURCE_FOLDERS):
            return False
        if SECRET_WORDS.search(part):
            stem = part.lower().lstrip(".").partition(".")[0]
            if not source or SECRET_STEM.fullmatch(stem):
                return False
    return True


# ---- Local folders


def _find_folder(location):
    folder = Path(location).expanduser().resolve()
    if not folder.is_dir():
        raise ValueError("Choose a folder or a public GitHub repository URL.")
    return folder


def _find_checkout(folder):
    return next((f for f in (folder, *folder.parents) if (f / ".git").exists()), None)


def _owns_its_history(checkout):
    """Whether the repository that a checkout names belongs to it.

    .git can be a file that points to a folder elsewhere. Someone could send you a folder that
    points to a private repository of yours, whose branches and messages would then be imported
    as if they were that folder's own. In a linked worktree and in a submodule, the two kinds of
    checkout that need such a file, the other side names the checkout as well.
    """
    link = checkout / ".git"
    if link.is_symlink() or link.is_dir():
        return not link.is_symlink() and not (link / "commondir").exists()
    try:
        target = (checkout / link.read_text().removeprefix("gitdir:").strip()).resolve()
        if (target / "gitdir").exists():
            return (target / (target / "gitdir").read_text().strip()).resolve() == link
        config = ("config", "--file", str(target / "config"), "core.worktree")
        return (target / os.fsdecode(_git(checkout, *config)).strip()).resolve() == checkout
    except (OSError, ValueError, subprocess.SubprocessError):
        return False


def _open_folder(folder, skipped):
    checkout = _find_checkout(folder)
    if not checkout:
        return folder.name, "", _read_files(folder, _list_all_files(folder), skipped)
    names, revision, tracked = _list_git_files(folder)
    if not names:
        raise ValueError(
            "Git ignores every file in this folder, or it is empty. To import ignored files,"
            " copy the folder to a place outside the checkout."
        )
    if checkout != folder:
        # The revision is part of the edition key. Commits elsewhere in the checkout should not
        # make a new edition of a folder that stayed the same.
        revision = ""
    return folder.name, revision, _read_files(folder, names, skipped, tracked)


def _git_call(folder, *arguments, **environment):
    """The command line and the environment that every use of Git starts from."""
    # fsmonitor is off because a repository could configure it to run a program.
    command = ["/usr/bin/git", "-c", "core.fsmonitor=false", "-C", str(folder), *arguments]
    # A partial clone would otherwise download the objects it lacks, with a program it names.
    return dict(args=command, env={**os.environ, "GIT_NO_LAZY_FETCH": "1", **environment})


def _git(folder, *arguments, timeout=None, **environment):
    call = _git_call(folder, *arguments, **environment)
    return subprocess.run(**call, capture_output=True, check=True, timeout=timeout).stdout


@contextlib.contextmanager
def _explained(folder):
    """Turn a failure of Git into a sentence for the person who chose the folder."""
    try:
        yield
    except (OSError, subprocess.SubprocessError) as error:
        raise ValueError(f"Git could not list the files in {folder}. {_reason(error)}") from error


def _reason(error):
    if isinstance(error, subprocess.TimeoutExpired):
        return f"No answer in {error.timeout} seconds."
    return (getattr(error, "stderr", None) or b"").decode(errors="replace").strip() or error


def _list_git_files(folder):
    """(names, revision, whether they are tracked). Tracked files in folder, or all that are not
    ignored when none is tracked yet.

    folder can be a whole checkout or any folder inside one. When Git cannot answer, for example
    because someone else owns the checkout, this fails: other ways to list the files would
    include the ignored ones, which are often private.
    """
    revision = ""
    with _explained(folder):
        names = _git(folder, "ls-files", "-z", "--cached")
        tracked = bool(names)
        if names:
            try:
                revision = _git(folder, "rev-parse", "--short", "HEAD").decode().strip()
            except subprocess.CalledProcessError:
                pass  # Newly staged project with no commits yet.
        else:
            names = _git(folder, "ls-files", "-z", "--others", "--exclude-standard")
    return sorted({os.fsdecode(name) for name in names.split(b"\0") if name}), revision, tracked


def _list_all_files(folder):
    names = []
    for parent, folders, files in os.walk(folder):
        parent = Path(parent)
        if ".git" in folders or ".git" in files:
            # A checkout inside the chosen folder has ignored files of its own.
            checkout = parent.relative_to(folder)
            names.extend(str(checkout / name) for name in _list_git_files(parent)[0])
            folders.clear()
            continue
        # Editing the list in place tells os.walk not to enter the others.
        folders[:] = [f for f in folders if is_allowed(f) and not (parent / f).is_symlink()]
        names.extend(str((parent / file).relative_to(folder)) for file in files)
    return sorted(names)


def _pick_files(folder, names, skipped, tracked=False):
    """The files on disk that pass the filters, as (path, size)."""
    for name in names:
        path = folder / name
        in_library = path == paths.LIBRARY or paths.LIBRARY in path.parents
        if not is_allowed(name, tracked) or in_library:
            skipped.add(name, "excluded")
            continue
        try:
            # resolve() differs when any part of the path is a link, which could lead outside.
            if path.resolve() != path or not path.is_file():
                skipped.add(name, "link or missing")
                continue
            size = path.stat().st_size
        except (OSError, RuntimeError):
            skipped.add(name, "unreadable")
            continue
        if size > MAX_FILE:
            skipped.add(name, "large")
        else:
            yield name, size


def _read_files(folder, names, skipped, tracked=False):
    for name, _ in _pick_files(folder, names, skipped, tracked):
        try:
            with (folder / name).open("rb") as file:
                data = file.read(MAX_FILE + 1)
        except OSError:
            skipped.add(name, "unreadable")
        else:
            yield name, data


# ---- Branches of a checkout


def _suggest(branches, default, current=""):
    """Return (branches, suggested): the one most people want comes first, the rest as given."""
    branches = [name for name in branches if not BAD_BRANCH.search(name)]
    wanted = ("main", "master", default, current)
    suggested = next((name for name in wanted if name in branches), "")
    return sorted(branches, key=lambda name: name != suggested), suggested


def _list_branches(folder):
    """Local branches, and those of a remote ("origin/name") that have no local one."""
    form = "--format=%(refname)%00%(symref)%00%(HEAD)"
    with _explained(folder):
        listing = _git(
            folder, "for-each-ref", "--sort=-committerdate", form, "refs/heads", "refs/remotes"
        )
    refs = [line.split("\0") for line in os.fsdecode(listing).split("\n") if line]
    local = {ref.removeprefix("refs/heads/") for ref, *_ in refs if ref.startswith("refs/heads/")}

    def shown(ref):
        name = ref.removeprefix("refs/remotes/")
        branch = name.partition("/")[2]
        return branch if branch in local else name

    branches, default, current = [], "", ""
    for ref, target, head in refs:
        if ref.startswith("refs/heads/"):
            branches.append(ref.removeprefix("refs/heads/"))
            current = branches[-1] if head == "*" else current
        elif ref.endswith("/HEAD"):
            default = shown(target)  # the remote's default branch
        elif shown(ref) not in local:
            branches.append(shown(ref))
    return _suggest(branches, default, current)


def _find_commit(folder, branch):
    """The id of the branch's last commit. After this, Git is only given the id."""
    for kind in ("heads", "remotes"):
        name = f"refs/{kind}/{branch}^{{commit}}"
        try:
            found = _git(folder, "rev-parse", "--verify", "--quiet", "--end-of-options", name)
            return found.decode().strip()
        except subprocess.CalledProcessError as error:
            if error.returncode != 1:  # 1 means that there is no such branch
                raise
    raise ValueError(f"This repository has no branch called {branch}.")


def _open_branch(folder, branch, skipped):
    checkout = _find_checkout(folder)
    if not checkout:
        raise ValueError("This folder is not in a Git checkout, so it has no branches.")
    if not _owns_its_history(checkout):
        raise ValueError("The Git data of this folder belongs to another folder.")
    with _explained(folder):
        commit = _find_commit(folder, branch)
        files = _list_branch_files(folder, commit, skipped)
        revision = _git(folder, "rev-parse", "--short", commit).decode().strip()
    if not files:
        raise ValueError(f"The branch {branch} has no readable files in this folder.")
    # Without a revision for a folder inside the checkout, as in _open_folder.
    return folder.name, revision if checkout == folder else "", _read_branch(folder, files)


def _list_branch_files(folder, commit, skipped):
    """The files of a commit that pass the filters, as (path, size, object id).

    Git limits the list to folder and gives paths relative to it.
    """
    files = []
    for entry in _git(folder, "ls-tree", "-r", "-z", "-l", commit).split(b"\0")[:-1]:
        details, _, name = entry.partition(b"\t")
        mode, _, object_id, size = details.split()
        name = os.fsdecode(name)
        if not is_allowed(name, tracked=True):
            skipped.add(name, "excluded")
        elif mode in (b"120000", b"160000"):  # a symbolic link, a submodule
            skipped.add(name, "link or missing")
        elif not size.isdigit():  # a partial clone does not have this file
            skipped.add(name, "unreadable")
        elif int(size) > MAX_FILE:
            skipped.add(name, "large")
        else:
            files.append((name, int(size), object_id))
    return sorted(files)


def _read_branch(folder, files):
    """Read stored files as they are.

    Commands that recreate files, like git archive, run filter programs from the repository's
    settings and leave out what it marks as export-ignore. cat-file does neither.
    """
    pipes = dict(stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    with subprocess.Popen(**_git_call(folder, "cat-file", "--batch"), **pipes) as git:
        for name, size, object_id in files:
            git.stdin.write(object_id + b"\n")
            git.stdin.flush()
            # The answer is "<id> blob <size>", the file and a line break.
            found = git.stdout.readline().split()[1:] == [b"blob", b"%d" % size]
            data = git.stdout.read(size + 1) if found else b""
            if len(data) != size + 1:
                raise ValueError(f"Git could not read {name}. The repository may be damaged.")
            yield name, data[:-1]


# ---- GitHub


def _parse_github_url(url):
    """(owner, repository, the rest of the path)."""
    match = GITHUB_URL.fullmatch(url.strip())
    if not match or any(part in (".", "..") for part in match.groups()[:2]):
        raise ValueError("Use a public repository URL like https://github.com/owner/repo")
    return match[1], match[2], match[3] or ""


def _list_github_branches(url):
    """Ask GitHub as a stranger would: without saved passwords, questions or personal settings.

    Runs in the root folder, because inside a repository Git would follow its settings.
    """
    owner, repository, _ = _parse_github_url(url)
    address = f"https://github.com/{owner}/{repository}"
    try:
        listing = _git(
            "/", "-c", "credential.helper=", "ls-remote", "--symref", address, "HEAD",
            "refs/heads/*", timeout=PATIENCE, GIT_ALLOW_PROTOCOL="https",
            GIT_TERMINAL_PROMPT="0", GIT_ASKPASS="/usr/bin/true",
            GIT_CONFIG_GLOBAL="/dev/null", GIT_CONFIG_NOSYSTEM="1",
        )  # fmt: skip
    except (OSError, subprocess.SubprocessError) as error:
        raise ValueError(
            f"GitHub did not list the branches of {owner}/{repository}. Is it a public"
            f" repository? {_reason(error)}"
        ) from error
    branches, default = [], ""
    for line in os.fsdecode(listing).split("\n"):
        value, _, ref = line.partition("\t")
        if ref == "HEAD" and value.startswith("ref: "):
            default = value.removeprefix("ref: refs/heads/")
        elif ref.startswith("refs/heads/"):
            branches.append(ref.removeprefix("refs/heads/"))
    return _suggest(branches, default)


def _download_from_github(url, branch, skipped):
    owner, repository, _ = _parse_github_url(url)
    print("Downloading public GitHub snapshot…", flush=True)
    version = "refs/heads/" + urllib.parse.quote(branch) if branch else "HEAD"
    snapshot = f"https://codeload.github.com/{owner}/{repository}/zip/{version}"
    try:
        with urllib.request.urlopen(snapshot, timeout=45) as response:
            data = response.read(MAX_ARCHIVE + 1)
    except urllib.error.HTTPError as error:
        if branch and error.code == 404:
            raise ValueError(f"GitHub has no public branch called {branch} here.") from error
        raise
    if len(data) > MAX_ARCHIVE:
        raise ValueError("Archive too large. Choose a local checkout instead.")
    archive = zipfile.ZipFile(io.BytesIO(data))
    # GitHub puts the full commit id in the archive comment.
    revision = archive.comment.decode("ascii", "ignore")[:10]
    return repository, revision, _read_archive(archive, skipped)


def _read_archive(archive, skipped):
    with archive:
        for info in sorted(archive.infolist(), key=lambda info: info.filename):
            name = info.filename.partition("/")[2]  # drop the "repo-commit/" folder
            if info.is_dir():
                continue
            if not is_allowed(name, tracked=True) or stat.S_ISLNK(info.external_attr >> 16):
                skipped.add(name, "excluded")
            elif info.file_size > MAX_FILE:
                skipped.add(name, "large")
            else:
                yield name, archive.read(info)
