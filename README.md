# Becoming 1000x

Four Mac apps and one command line tool. Each works on its own. **Moving Macs?** [Back up and restore your data](docs/new-mac.md#bring-your-data) before opening the new apps. Memory refreshes at launch.

| Guide | What it does | Set up just this tool |
|---|---|---|
| [Cadence](apps/cadence/README.md) | Turn a PDF or repository into a course with audio, questions and optional animated lessons | `make cadence` |
| [Voice to Work](apps/voice-to-work/README.md) | Dictate a draft to copy or share | `make voice-to-work` |
| [Personal Memory Engine](apps/memory-engine/README.md) | Find a quote in your notes and open the source | `make memory-engine` |
| [Chief of Staff](apps/chief-of-staff/README.md) | Fit tasks around your calendar | `make chief-of-staff` |
| [Overnight Engineering](apps/overnight/README.md) | Check a Python speedup against known answers | `apps/overnight/oe --help` (no build) |

They can also pass short messages to each other when you press Send:

```
Cadence, Voice to Work ──► Chief of Staff ──► Overnight ──► Chief of Staff, Memory
        study, speak          plan it           test it         decide and remember
```

[docs/handoff.md](docs/handoff.md) explains the messages.

## Set up a Mac

You need an Apple silicon Mac with macOS 26 or later, Apple's Command Line Tools (`xcode-select --install`) and, for Cadence, [Python 3.12](https://www.python.org/downloads/macos/). The tests also need [node](https://nodejs.org).

```sh
git clone https://github.com/pushpendrapratap/becoming-1000x.git
cd becoming-1000x
make doctor      # says what is missing, changes nothing
make setup       # downloads 1 GB of models and builds every app
```

For one tool, use its command above in place of `make setup`. [docs/new-mac.md](docs/new-mac.md) covers a second Mac, an office laptop and bringing your data along.

Then open an app from its folder, for example `open apps/cadence/Cadence.app`, and keep it in the Dock. Leave the app itself where it was built, because it uses the files around it.

## Find your way around

```
apps/<name>/          one folder per app, all with the same shape
    README.md         start here: what it does, how it works, how to change it
    build.sh          builds the app into this folder
    test.sh           fast tests
    src/              source code
    resources/        icon, Info.plist and other files copied into the app
    tests/            tests and their sample data
shared/               Swift code compiled into every app that sends or receives messages
scripts/              model downloads and the check of your Mac
tests/integration/    tests that use several apps together
docs/                 guides that concern more than one app
models/               downloaded models, not in Git
```

There is no framework, package manager or build system behind this. The apps are Swift, plain JavaScript and Python, and each `build.sh` is a short script that calls Apple's compiler.

## Work on it

1. Read the README of the app. Its "Change it" table says which file to open.
2. Make the change, then run `apps/<name>/build.sh` and `apps/<name>/test.sh`. Overnight is Python and needs no build.
3. If you touched `shared/`, run `make build` and `make test`, because several apps use it. If you have not set up every app, `make -k test` skips past the missing ones.
4. Review the diff and run `git diff --cached` before committing. Check the [sharing checklist](#before-sharing) before publishing.

[docs/maintenance.md](docs/maintenance.md) covers the jobs that come up over the years: updating packages and models, macOS upgrades, and what to do when something breaks.

## Before sharing

- Share reviewed source from a clean checkout. Check `git ls-files` and the actual diff, including fixtures, screenshots and sample reports. Review history too if sharing Git history. Ignore rules cannot protect files already tracked.
- Store [private backups](docs/new-mac.md#bring-your-data) and preference exports outside the checkout. Exclude copied projects, books, messages, recordings and keys from anything you share. Never zip a working folder that has been used for study or planning.
- Leave out built apps, Python environments and downloaded models. Keep licence notices with the code, including the vendored speech library. See [Licence](#licence).

## Licence

The code is under the [MIT licence](LICENSE): use it, change it and share it, and keep the copyright notice. Other people's work keeps its own licence:

- **Cadence installs a few packages with stricter terms.** [PyMuPDF](https://pymupdf.io), which reads the PDFs, is under the AGPL 3 or a commercial licence. The neural voice uses phonemizer and eSpeak NG, which are under the GPL 3. Setup downloads them, so they are not in this repository. Using Cadence yourself is fine. Read their terms before you pass on a copy that includes them, offer it as a service or build it into a product.
- **`apps/voice-to-work/vendor/`** contains whisper.cpp, with its licence beside it.
- **The models and other packages** that setup downloads have their own licences. Personal Memory Engine lists its models in [Models.md](apps/memory-engine/resources/notices/Models.md).
