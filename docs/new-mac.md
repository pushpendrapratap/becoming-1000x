# Set up another Mac

## Before you start

| You need | Why | How |
|---|---|---|
| Apple silicon, macOS 26 or later | Every app | Apple menu, About This Mac |
| Command Line Tools with the macOS 26 SDK | Compiles the apps | `xcode-select --install` |
| Python 3.12 | Cadence only | [python.org](https://www.python.org/downloads/macos/) or `brew install python@3.12` |
| node | Only to run the tests | [nodejs.org](https://nodejs.org) |
| Apple Intelligence switched on | Question writing and grading in Cadence | System Settings, Apple Intelligence & Siri |
| The Claude or ChatGPT desktop app, signed in to a subscription | Optional: animated lessons in Cadence | [claude.ai/download](https://claude.ai/download) or [openai.com/chatgpt/download](https://openai.com/chatgpt/download/), then Cadence, Tutor Settings |
| About 5 GB of free disk space | Models, packages and builds | |

The repository is public, so installing needs no GitHub account.

## Install

```sh
git clone https://github.com/pushpendrapratap/becoming-1000x.git
cd becoming-1000x
make doctor
make setup
```

Setup can be repeated safely. It skips what is already there and continues interrupted downloads.

To push changes from this Mac to your own repository, [create an SSH key](https://docs.github.com/en/authentication/connecting-to-github-with-ssh), add it to your GitHub account and switch the clone to it:

```sh
git remote set-url origin git@github.com:pushpendrapratap/becoming-1000x.git
```

If you are not the owner, fork the repository on GitHub first and use the address of your fork.

If this folder is inside Documents, Desktop or Downloads, macOS asks on first launch whether the app may access files there. **Click Allow.** The app needs the files around it, and its window stays away until you answer.

macOS asks for the microphone, and for Voice to Work also other permissions, the first time you use them. Permissions belong to one build of an app. If macOS asks again after you rebuild, allow it again.

## On an office laptop

- **Check your company's rules first.** Voice to Work uses the microphone and, if you allow it, reads and replaces selected text in other apps. Some companies do not permit that.
- **Install only what you need**, for example `make cadence`.
- **If downloads are blocked**, copy `models/` from your other Mac into the new checkout and run `scripts/fetch-models.sh`. It checks the copies and downloads only what is missing or damaged. Python packages come from pypi.org. If your company has its own package mirror, set `PIP_INDEX_URL` before you run setup.
- **Keep work data on the work laptop.** Nothing leaves the Mac by itself. The exceptions are Cadence's online grading and its animated lessons, which send text of the book or the code you study to the provider you pick. Both are off until you choose them. Check your employer's rules before you turn them on for work code.
- **Do not copy the built apps between Macs.** They are signed for the Mac that built them, and others may refuse to open them. Build them again instead.

### If Python packages fail with a certificate error

`make cadence` stops with lines like these:

```
certificate verify failed: self-signed certificate in certificate chain
ERROR: No matching distribution found for attrs==26.1.0
```

The last line is misleading. The package exists, but pip could not reach pypi.org securely. Many companies inspect secure connections and sign them again with their own root certificate. macOS trusts that certificate, but the pip that setup used does not ask macOS. That is the case when the only Python 3.12 on the Mac is the one inside the Codex app, or one older than 3.12.5.

**First choice: use a standard Python.** Install Python 3.12.5 or later from [python.org](https://www.python.org/downloads/macos/) or with `brew install python@3.12`. Its pip trusts what macOS trusts. Then build the environment again:

```sh
rm -rf apps/cadence/.venv
make cadence
```

**Otherwise: give pip the company certificate.** Ask your IT department for the company's root certificate as a `.pem` file, or copy it out of the keychain yourself if you know its name:

```sh
security find-certificate -c "NAME OF THE CERTIFICATE" -p /Library/Keychains/System.keychain > company-root.pem
```

Join it with the list pip already has, and tell pip to use the result:

```sh
cat "$(apps/cadence/.venv/bin/python3 -m pip._vendor.certifi)" company-root.pem > ~/pip-certificates.pem
PIP_CERT=~/pip-certificates.pem make cadence
```

Do not turn certificate checking off, whatever a search result suggests. The check is what stops someone on the network from swapping the packages.

## Bring your data

Git holds the programs, not your data. Quit the app on both Macs, then copy the folder to the same place on the new one, for example with AirDrop or `rsync`.

| App | Folder to copy | What it holds |
|---|---|---|
| Cadence | `apps/cadence/reader/library/` | Books, your place, notes, scores, lessons and audio |
| Voice to Work | `~/Library/Application Support/VoiceToWork/` | Saved notes and drafts |
| Personal Memory Engine | `apps/memory-engine/.Memory.noindex/` | Your library |
| Chief of Staff | `apps/chief-of-staff/.chief-data/` | Plans and undo history |
| Overnight Engineering | `apps/overnight/runs/` | Reports, with copies of the code that was tested |
| Messages between apps | `~/Library/Application Support/Cadence Handoffs/` | Messages you have sent and not opened yet |

Folders that start with a dot are hidden in Finder. Press **Command Shift .** to see them.

Personal Memory Engine also needs your documents at the same paths as before. Notes and kept messages move without that, but passages from missing files are dropped at the next refresh.

To make the Cadence copy smaller, leave out the `audio` folders. They are most of the size and Cadence makes them again as you listen. Set up Cadence on the new Mac first, turn on Remote Login there (System Settings, General, Sharing), then run this from the top of the repository on the old Mac:

```sh
rsync -a --exclude audio apps/cadence/reader/library/ OTHER_MAC:becoming-1000x/apps/cadence/reader/library/
```

Settings and API keys do not travel with these folders. Set them again on the new Mac. The README of Voice to Work shows how to move its vocabulary.

There is no sync between Macs. If you study on both, each keeps its own progress. Pick one as the main copy.
