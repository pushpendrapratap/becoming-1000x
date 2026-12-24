"""Decide which files of a repository become part of an edition, and read them.

Handles a local folder, a local Git checkout or a folder inside one, and a public GitHub
repository. Files that Git ignores are never read. Nothing in a repository is ever run. The
filters below keep out bulk and obvious secrets, but they cannot recognize every secret, so
treat an edition as being as private as its source.
"""

import io
import os
import re
import stat
import subprocess
import urllib.request
import zipfile
from pathlib import Path

import paths

SKIPPED_FOLDERS = set("""
    .git .hg .svn .venv venv node_modules __pycache__ .cache target .next dist build vendor
    .idea .ssh .aws .gnupg .codex Pods DerivedData .gradle .tox
    """.split())
# Credentials, and generated files that nobody reads.
SKIPPED_NAMES = re.compile(
    r"(^\.env|^\.netrc|^\.npmrc|^\.pypirc|^id_(rsa|ed25519)|secret|credential|\.pem$|\.key$"
    r"|\.p12$|\.lock$|lock\.json$|\.min\.(css|js)$|\.map$)",
    re.I,
)
MAX_FILE = 2 * 1024**2
MAX_ARCHIVE = 256 * 1024**2
GITHUB_URL = re.compile(r"https://github\.com/([\w.-]+)/([\w.-]+)/?", re.ASCII)


def open_repository(location, skipped):
    """Return (title, revision, files) for a folder path or a GitHub URL.

    files yields (path, bytes) and counts what it leaves out in skipped, by reason.
    """
    if location.startswith("https://"):
        return _download_from_github(location, skipped)
    folder = Path(location).expanduser().resolve()
    if not folder.is_dir():
        raise ValueError("Choose a folder or a public GitHub repository URL.")
    return _open_folder(folder, skipped)


def is_allowed(name):
    """Whether a path relative to the repository passes the filters above."""
    return not any(
        part in SKIPPED_FOLDERS or part in ("", ".", "..") or SKIPPED_NAMES.search(part)
        for part in name.split("/")
    ) and not any(ord(c) < 32 or 0xD800 <= ord(c) <= 0xDFFF for c in name)


# ---- Local folders


def _open_folder(folder, skipped):
    checkout = next((f for f in (folder, *folder.parents) if (f / ".git").exists()), None)
    if not checkout:
        return folder.name, "", _read_files(folder, _list_all_files(folder), skipped)
    names, revision = _list_git_files(folder)
    if not names:
        raise ValueError(
            "Git ignores every file in this folder, or it is empty. To import ignored files,"
            " copy the folder to a place outside the checkout."
        )
    if checkout != folder:
        # The revision is part of the edition key. Commits elsewhere in the checkout should not
        # make a new edition of a folder that stayed the same.
        revision = ""
    return folder.name, revision, _read_files(folder, names, skipped)


def _git(folder, *arguments):
    # fsmonitor is off because a repository could configure it to run a program.
    command = ["/usr/bin/git", "-c", "core.fsmonitor=false", "-C", str(folder), *arguments]
    return subprocess.run(command, capture_output=True, check=True).stdout


def _list_git_files(folder):
    """Tracked files in folder, or all that are not ignored when none is tracked yet.

    folder can be a whole checkout or any folder inside one. When Git cannot answer, for example
    because someone else owns the checkout, this fails: other ways to list the files would
    include the ignored ones, which are often private.
    """
    revision = ""
    try:
        names = _git(folder, "ls-files", "-z", "--cached")
        if names:
            try:
                revision = _git(folder, "rev-parse", "--short", "HEAD").decode().strip()
            except subprocess.CalledProcessError:
                pass  # Newly staged project with no commits yet.
        else:
            names = _git(folder, "ls-files", "-z", "--others", "--exclude-standard")
    except (OSError, subprocess.CalledProcessError) as error:
        reason = getattr(error, "stderr", b"").decode(errors="replace").strip() or error
        raise ValueError(f"Git could not list the files in {folder}. {reason}") from error
    return sorted({os.fsdecode(name) for name in names.split(b"\0") if name}), revision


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


def _read_files(folder, names, skipped):
    for name in names:
        path = folder / name
        in_library = path == paths.LIBRARY or paths.LIBRARY in path.parents
        if not is_allowed(name) or in_library:
            skipped["excluded"] += 1
            continue
        try:
            # resolve() differs when any part of the path is a link, which could lead outside.
            if path.resolve() != path or not path.is_file():
                skipped["link or missing"] += 1
                continue
            if path.stat().st_size > MAX_FILE:
                skipped["large"] += 1
                continue
            with path.open("rb") as file:
                yield name, file.read(MAX_FILE + 1)
        except (OSError, RuntimeError):
            skipped["unreadable"] += 1


# ---- GitHub


def _download_from_github(url, skipped):
    match = GITHUB_URL.fullmatch(url.strip().removesuffix(".git"))
    if not match or any(part in (".", "..") for part in match.groups()):
        raise ValueError("Use a public repository URL like https://github.com/owner/repo")
    owner, repository = match.groups()
    print("Downloading public GitHub snapshot…", flush=True)
    snapshot = f"https://codeload.github.com/{owner}/{repository}/zip/HEAD"
    with urllib.request.urlopen(snapshot, timeout=45) as response:
        data = response.read(MAX_ARCHIVE + 1)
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
            if not is_allowed(name) or stat.S_ISLNK(info.external_attr >> 16):
                skipped["excluded"] += 1
            elif info.file_size > MAX_FILE:
                skipped["large"] += 1
            else:
                yield name, archive.read(info)
