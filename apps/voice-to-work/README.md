# Voice to Work

A menu-bar app for macOS that turns speech into a draft you can use: a Codex prompt, a bug report, a message, a
task list or a plain note. It understands Hindi, English and a mix of both.

## What it does

- Press **⌃⌥Space** in any app, speak, press it again. A draft opens for review. **⌘↩** copies it.
- Speech recognition runs on this Mac with [Whisper](https://github.com/ggml-org/whisper.cpp). Drafts come from fixed
  rules, not from an AI model. The optional **Refine** button uses Apple Intelligence, also on this Mac.
- It records only when you ask. It never pastes, sends or submits anything.

How to use every feature: [docs/user-guide.md](docs/user-guide.md).

## Run it

You need an Apple-silicon Mac with macOS 26 or later and Apple's Command Line Tools (`xcode-select --install`).
From the top of the repository:

```sh
scripts/fetch-models.sh voice-to-work   # once: downloads two speech models, about 720 MB
apps/voice-to-work/build.sh
open "apps/voice-to-work/Voice to Work.app"
```

A waveform icon appears in the menu bar. Left-click opens the panel. Right-click shows the menu with Quit.
The first recording asks for the microphone.

**After a rebuild, macOS can ask for permissions again.** The app has an *ad hoc* signature, which needs no Apple
developer account but changes whenever the program changes. macOS ties permissions to the signature. The microphone just
asks again. For Accessibility the old switch can look on and do nothing. Clear it, then allow the app again:

```sh
tccutil reset Accessibility local.pushpendra.VoiceToWork
```

## Where things are

| Path | What it is |
| --- | --- |
| `build.sh`, `test.sh` | Build and check the app. Each starts with its instructions. |
| `src/Main.swift` | Entry point: the app, or one command-line check |
| `src/AppDelegate.swift` | Menu-bar icon, menu and floating window |
| `src/AppModel.swift` | Record, stop, draft, rewrite, save and copy |
| `src/Activity.swift` | Allowed capture and rewrite transitions |
| `src/PanelView.swift` | Everything visible, one property per page |
| `src/HotKeys.swift` | Global shortcuts |
| `src/Selection.swift` | Reads and replaces selected text in another app |
| `src/Microphone.swift` | Recording |
| `src/StreamDecoder.swift` | Converts audio and cuts it at pauses |
| `src/Speech.swift` | Runs Whisper. The only file that calls its C functions |
| `src/Vocabulary.swift` | Personal terms and corrections |
| `src/Draft.swift` | The rules that turn a transcript into a draft |
| `src/Rewrite.swift` | The Refine button (Apple Intelligence) |
| `src/Inbox.swift` | Saved notes file |
| `src/Support.swift` | Small helpers, such as `has` and `sub` for regular expressions |
| `src/RuleTests.swift`, `src/ScreenTest.swift`, `src/Bench.swift` | Checks built into the app, used by `test.sh` |
| `resources/` | `Info.plist`, the icon and the script that draws it |
| `tests/` | Speech clips with their text, and the script that checks the results |
| `vendor/whisper.cpp/` | The prebuilt speech library. [Where it came from and how to update it](vendor/whisper.cpp/README.md) |
| `docs/` | [User guide](docs/user-guide.md) and [measurements](docs/measurements.md) |

The share button uses `shared/Handoff.swift` and `shared/Repository.swift` at the top of the repository. All apps use
those two files, so change them with care.

## How it works

```
 shortcut or button                                  Import audio
        |                                                 |
   Microphone  -- queue of audio buffers --.              |
                                            v             v
                              StreamDecoder: to 16 kHz mono, cut at a pause every 8-14 s
                                            |
                              Speech: Whisper, one piece at a time
                                            |  transcript
                              Vocabulary: "codecs" -> "Codex"
                                            |
                              Draft: pick a format, apply "no, make that three", lay out
                                            |
                              Review page --+-- Refine: Apple Intelligence
                                            |
                         Copy / Save to Inbox / Replace selection / Share
```

- **Threads.** The audio thread only copies buffers into a queue. A background task converts and decodes them. `Speech` is
  an actor, so only one decode runs at a time. `AppModel` lives on the main thread.
- **Two models.** "English · Fast" uses the small `base.en` model on the CPU. Automatic and Hindi use
  `large-v3-turbo` on the GPU. A model is unloaded after 90 seconds without use.
- **Late results.** Stop keeps the capture ID while queued audio drains. Cancel retires the ID immediately.
  A cancelled rewrite leaves the draft intact. A late callback cannot finish a new operation.
- **`import-objc-header`.** `build.sh` passes `whisper.h` to the Swift compiler. That is why the `whisper_...` functions
  can be called without an import.

## Change it

| To change | Go to |
| --- | --- |
| Which words select a format | `Draft.init` in `src/Draft.swift`. The first match wins, so the order matters. |
| The layout of a draft | `codexPrompt`, `bugReport`, `groupedList` or `message` in `src/Draft.swift` |
| Spoken corrections ("scratch that") | `Draft.clean` in `src/Draft.swift`, then "Correct yourself aloud" in `docs/user-guide.md` |
| What Refine is told, and which answers it rejects | `Mode.instruction` in `src/Draft.swift` and `Draft.polished` in `src/Rewrite.swift` |
| A shortcut | `Shortcut` in `src/HotKeys.swift`. Then update the labels in `PanelView.home`, `PanelView.inbox` and the menu in `AppDelegate`. |
| A speech model | Its line in `scripts/models.tsv`, `weights` in `build.sh` and `Model` in `src/Speech.swift` |

To add a format, add a case to `Mode` and let the compiler show you the `switch` statements to complete. Do not change the
text value of an existing case: it is stored in the Inbox file.

After changing a rule, add the sentence that went wrong to `src/RuleTests.swift`, then run `./build.sh && ./test.sh`.

## Test it

Builds keep their compiler cache and remove temporary packaging files on exit. See [Free disk space](../../docs/maintenance.md#free-disk-space).

| Command | Checks | Time |
| --- | --- | --- |
| `./test.sh` | Signature, operation transitions, draft rules, vocabulary, Inbox file | 1 second |
| `./test.sh speech` | The above, and both models on five short clips | about 1 minute |
| `./test.sh long` | The above, and a 160-second import | 2 to 3 minutes |
| `./test.sh screen` | The real panel, from audio queue to draft. Covers part of the screen. Quit the app first. | 10 seconds |

The transition check tries all 108 combinations of nine states and twelve events using two IDs
(current and stale). It checks the operation rules independently of microphone timing.

No test opens the microphone or changes your Inbox. All clips are computer voices, made by `tests/make-fixtures.sh`.
Never commit a recording of a person.

To try a recording of your own (prints the transcript and the draft):

```sh
"Voice to Work.app/Contents/MacOS/VoiceToWork" --bench ~/Desktop/memo.m4a
```

Use `--english` for the small model or `--polish` to add an Apple Intelligence rewrite.

Not covered by any test: the real microphone, shortcuts pressed in another app, reading and replacing a selection, and
opening Codex. Try those by hand after changing them.

## Where your data lives

Nothing private is stored in this folder.

| Data | Place |
| --- | --- |
| Saved notes and drafts | `~/Library/Application Support/VoiceToWork/Inbox.json` (plain text) |
| Language, vocabulary, last project name | macOS preferences, `local.pushpendra.VoiceToWork` |
| Messages sent with the share button | `~/Library/Application Support/Cadence Handoffs/` until the other app takes them |
| Audio and unsaved drafts | Memory only. Lost when the app quits. |

If the Inbox file is unreadable or a broken link, saving stops. Repair it or restore your private backup first.

To move to another Mac, build the app there, quit it on both Macs, copy `Inbox.json` to the same place, and move the
preferences. Transfer the export privately between home folders. Import only into a fresh profile because it replaces existing preferences.

```sh
defaults export local.pushpendra.VoiceToWork "$HOME/voice-to-work.plist"   # old Mac
defaults import local.pushpendra.VoiceToWork "$HOME/voice-to-work.plist"   # new Mac
```

Keep both files out of Git. They contain your notes.

## Known limits

- Apple silicon only. The libraries in `vendor/` contain no Intel code.
- The code compiles with the macOS 26 and 27 SDKs. With 27 the build prints one harmless deprecation warning. The reason
  is explained in `src/Rewrite.swift`. It has only been run on macOS 27.
- Whisper drops or mishears words, above all in mixed Hindi and English and where a long recording is cut. Read the draft
  before you use it.
- Refine can invent or omit details. `src/Rewrite.swift` rejects only a few known kinds of mistakes.
- The format rules know a fixed list of English and Hindi phrases. Unusual wording becomes a plain note.
- A recording cannot be recovered if the app quits. For long sessions, record in Voice Memos and import the file.
- Keep the app inside this repository. If it is moved out, dictation still works, but the share button cannot open the
  other apps.
