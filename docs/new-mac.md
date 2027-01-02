# Set up another Mac

**Moving your work?** [Back up the old Mac](#bring-your-data) → [install from source](#install) → restore before first launch → check a familiar item in each tool. Keep the old copy until every check succeeds.

## Before you start

| You need | Why | How |
|---|---|---|
| Apple silicon, macOS 26 or later | Every app | Apple menu, About This Mac |
| Command Line Tools with the macOS 26 SDK | Compiles the apps | `xcode-select --install` |
| Python 3.12 | Cadence only | [python.org](https://www.python.org/downloads/macos/) or `brew install python@3.12` |
| node | Only to run the tests | [nodejs.org](https://nodejs.org) |
| Apple Intelligence switched on | Question writing and grading in Cadence | System Settings, Apple Intelligence & Siri |
| The Claude or ChatGPT desktop app, signed in to your account | Optional: animated lessons in Cadence, and grading of answers that Apple Intelligence declines | [claude.ai/download](https://claude.ai/download) or [openai.com/chatgpt/download](https://openai.com/chatgpt/download/). Cadence asks about it before your first import |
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
- **Keep work data on the work laptop.** Nothing leaves the Mac by itself. The exceptions are Cadence's online grading and the lessons and tests that a tutor writes, which send text of the book or the code you study to the provider you pick. Both are off until you choose them. Check your employer's rules before you turn them on for work code.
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

Save drafts, quit the apps on both Macs and let any running experiment finish before copying. Use a private, encrypted backup outside Git. Press **⌘⇧.** in Finder for hidden folders. Keep the originals as a fallback.

Restore to the same relative locations in a fresh checkout or your new home folder. **Stop if the destination already has personal data.** These tools do not merge histories.

| Tool | Back up privately | Check after restoring |
|---|---|---|
| [Cadence](../apps/cadence/README.md#where-your-data-lives) | `apps/cadence/reader/library/` including progress, lessons and listening notes. Only generated `audio/` folders are optional | Reopen a book at a saved spot |
| [Voice to Work](../apps/voice-to-work/README.md#where-your-data-lives) | `~/Library/Application Support/VoiceToWork/Inbox.json` and a separate vocabulary preferences export. Unsaved audio disappears on quit | Check a saved draft and vocabulary term |
| [Memory](../apps/memory-engine/README.md#restore-on-another-mac) | `apps/memory-engine/.Memory.noindex/Library.plist` **and the original documents**. Use the command below instead of copying the plist into the app | Check Sources, a corrected quote and a quick note |
| [Chief](../apps/chief-of-staff/README.md#where-your-data-lives) | `apps/chief-of-staff/.chief-data/` including undo history | Open Personal and check a task and time zone |
| [Overnight](../apps/overnight/README.md#where-your-data-lives) | `apps/overnight/runs/` including tested code and contracts | Open a saved report. Requeue pending work if the OS changed |
| [Shared inboxes](handoff.md) | `~/Library/Application Support/Cadence Handoffs/` with its private permissions | Check for pending messages without sending anything |

**Memory must be restored before launch.** Keep a copy before refreshing on the old Mac. Verify the originals and corrections, then back up the matching library and documents together. Copy the documents into place first. Keep the backed-up plist outside the checkout. From the new repository root, run this with the location of your backup.

```sh
apps/memory-engine/restore.sh "$HOME/Backups/Memory/Library.plist"
```

Enter each new source path, or press Return if unchanged. [Restore instructions and refusal reasons](../apps/memory-engine/README.md#restore-on-another-mac) explain how to retry safely.

Rebuild apps, models and Python environments with the setup commands. Set up Cadence preferences, provider sign-ins, Keychain entries and macOS permissions again. Keep edition and run folders under their original names so saved links still work.

There is no sync between Macs. If you study on both, each keeps its own progress. Pick one as the main copy.
