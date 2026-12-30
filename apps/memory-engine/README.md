# Personal Memory Engine

## What it does

Searches your own notes, documents and code by meaning, and answers with a quote and the place it comes from. Ask "Why did we drop the parallel index?" and it shows the line `Review.md · L3`. One click opens the original there.

It never writes an answer of its own. If no passage clearly answers the question, it says so and lists the closest passages as leads. Everything runs on this Mac, without an account or a network connection.

## Run it

You need an Apple silicon Mac and Apple's Command Line Tools (`xcode-select --install`).

```sh
scripts/fetch-models.sh memory-engine      # from the repository root, 190 MB, once
apps/memory-engine/build.sh                # under a minute
open "apps/memory-engine/Personal Memory Engine.app"
```

To see what it does before adding your own files:

1. Click **Explore the demo**, then the question about the final performance. The app explains that the note gives a date but no time. Switch the menu from **Checked** to **Semantic 2.0** to see the answer it held back.
2. Press ⌘J for "Where did I leave off?". It collects the latest next step, fix and decision of a project.
3. Click **Leave demo**. Nothing from the demo is saved.

For your own library, press ⌘O and choose one document or a small folder. The app reads approved files again at launch and when you press ⌘R. It does not watch them in between.

| Mode (menu beside the result) | How it decides |
|---|---|
| **Checked** (default) | Semantic 2.0, then withdraws answers whose quote has the wrong unit, time, role or subject |
| **Semantic 2.0** | Finds passages by meaning, then a small language model checks the best three |
| **Classic** | Shared words, synonyms and Apple's sentence vectors, then word rules |
| **Keywords** | Shared words only, no judgment |

## Where things are

| Path | What it is |
|---|---|
| `build.sh`, `test.sh` | Build the app, run the tests |
| `restore.sh`, `restore/` | Offline restore into a fresh checkout, before launch |
| `prepare.sh` | Checks for a running app before build or restore, locks the folder and prepares the compiler cache |
| `toolchain.sh` | Finds models, unpacks ONNX Runtime and compiles the C++ part |
| **`src/core/`** | **Everything except the window and the models. Compiles on its own** |
| `src/core/Library.swift` | Approved paths, indexing, forgetting, saving |
| `src/core/Files.swift` | Which files may be read, size limits, splitting into passages |
| `src/core/Records.swift` | The saved data: `Passage`, `Source`, `Root`, and the JSON import format |
| `src/core/Text.swift` | Words, stems, synonyms, Apple's sentence vectors |
| `src/core/Search.swift` | Keywords and Classic search, project handoff, copied text |
| `src/core/ClassicSupport.swift` | Rules that decide whether a passage answers the question (Classic) |
| `src/core/KeepShared.swift` | Saves a message from another app as a note |
| **`src/models/`** | **Search with the two language models** |
| `src/models/Models.swift` | Text to vector, and question plus passage to answer words |
| `src/models/ModelRunner.cpp`, `.h` | Calls ONNX Runtime. The only C++ |
| `src/models/SemanticSearch.swift` | Semantic 2.0: finds candidates and picks the answer |
| `src/models/SemanticSupport.swift` | Rules that decide whether a candidate is good enough |
| `src/models/CheckedAnswer.swift` | Checked mode: withdraws doubtful answers |
| `src/models/CheckedRules.swift`, `ValueBinding.swift` | The reasons for doubt |
| **`src/ui/`** | **The window.** `App.swift` starts it, `MainView.swift` holds its state and lists the other files |
| `resources/demo/` | Demo notes, also used by the tests. All invented |
| `resources/notices/` | Credits and licences of the models |
| `tests/` | Test program, question sets (`questions/`), their notes (`notes/`), recorded results (`expected/`) |
| `docs/evaluation.md` | How good the search is, how that was measured, how to add questions |

## How it works

```
approved files ──► Files.swift ──► passages ──► Library ──► .Memory.noindex/Library.plist
quick notes ───────────────────────────▲           │
messages from other apps (you confirm) ┘           ▼
question ──► Classic ──► Semantic 2.0 ──► Checked ──► "Possible answer" + quote + link
             5 closest    a model reads    withdraws     or leads only
             by words     the best 3       mismatches
```

- **Indexing.** Each line of text, or page of a PDF, becomes a passage of up to 650 characters. A passage keeps its line number, date, the kind its wording suggests (Decision, Fix, Next and so on) and two vectors. A vector is a list of numbers, and similar meanings give similar numbers. One comes from macOS (for Classic), one from the BGE model (for Semantic).
- **Finding.** Semantic search compares the question's vector with every passage of the project. There is no database, so search time grows with the library.
- **Judging.** Being close is not the same as answering. The RoBERTa model marks the words in the passage that would be the answer and says how sure it is. Then word rules compare those words with the question: a "who" needs a name, a "how long" needs a duration.
- **Checking.** Checked mode looks at the accepted quote once more and can only withdraw it.
- **Opening a source.** The app reads the file again and refuses to show it if it changed since it was indexed.

The rules are English patterns with hand-tuned thresholds. Each one exists because some passage was once offered wrongly. That is why the tests compare every single answer with a recorded result.

**Other apps.** The shared inbox (⌘⇧I) lists messages that the other apps sent. [docs/handoff.md](../../docs/handoff.md) describes them. Nothing is searchable until you click Keep. Any program can also export one JSON file, which you add with ⌘O:

```json
{"project": "Reading", "origin": "Cadence", "date": "2026-02-12", "text": "Resume at the diagram on page 43."}
```

The text can have up to 8,000 characters, the origin 80, and the date must be an ISO day.

## Change it

| To do this | Change this |
|---|---|
| Index another text file type | `supportedExtensions` in `src/core/Files.swift`, which lists the current ones. If it holds prose and not code, also add it beside `"txt", "md", "json"` in `src/models/SemanticSearch.swift` |
| Allow or refuse a folder name | `isBlocked` in the same file. The size limits are in `Limits` above it |
| Teach Classic a synonym | Add the word to a line of `concepts` in `src/core/Text.swift` |
| Stop a wrong answer in Checked mode | Add a rule to `mismatch()` in `src/models/CheckedRules.swift` that returns a sentence for the user. Add the case to `tests/questions/pairs/checked-challenges.psv` first |
| Change the demo | `resources/demo/`, and the questions on its start page in `samples` in `src/ui/App.swift`. `Atlas/Review.md` and `Atlas/Replay.swift` belong to the commit in `History.patch`, so leave those two alone |
| Use another vector model | File names in `toolchain.sh`, `scripts/models.tsv` and `src/models/Models.swift`. Store its vectors in a new optional property of `Passage`, because old and new vectors cannot be compared |

After a change to search:

1. Run `./test.sh full`. It prints every answer that changed.
2. If the changes are what you wanted, run `./test.sh record` and commit `tests/expected` with your code.

New tests go in `tests/RuleChecks.swift` (rules) or `tests/Lifecycle.swift` (files and indexing).

Do not rename properties in `Records.swift` or `Library.swift`. Their names are the format of saved libraries.

## Test it

Quit Memory before building, restoring or testing in its checkout. These commands lock the folder, keep the compiler cache and remove temporary packaging files on exit. See [Free disk space](../../docs/maintenance.md#free-disk-space).

```sh
./test.sh restore  # just the move and first refresh, no downloaded models needed
./test.sh          # about a minute: rules, import, rename, delete, forget, two question sets
./test.sh full     # about two minutes: all 949 questions in four modes, and 1,000 notes
```

Use `full` after any change to search. The quick test does not reach every rule: with one rule of `CheckedRules.swift` taken out it still passed, while `full` failed.

The tests use invented notes in a temporary folder and never open your library. The quick and full suites need `git` and the downloaded models. The window has no automated test. After changing it, build and click through the demo.

## Where your data lives

Everything personal is in one file: **`apps/memory-engine/.Memory.noindex/Library.plist`**. The app creates it when you first save something. Git ignores it, and so does Spotlight. In Finder, ⌘⇧. shows hidden folders. The file contains the text of everything you indexed and is not encrypted, so keep the repository out of shared and synced folders.

Only one process can edit the library in this checkout. It keeps the lock even in Demo. If another copy,
restore, test or build holds it, reopen Memory after that finishes. A missing library starts empty. A broken
link or an unreadable library stops loading so a save cannot replace it.

Messages waiting in the shared inbox are in `~/Library/Application Support/Cadence Handoffs/memory/`.

### Restore on another Mac

**Before first launch** → restore documents → reconnect approved paths → check a corrected quote.

1. Quit the app on both Macs. First save a private copy of `.Memory.noindex/Library.plist` **outside the repository**, plus all approved files and folders. On the old Mac, check that the originals are present before refreshing. Only then reopen, press ⌘R and check Sources, corrections and exclusions. Quit and back up this matching snapshot separately. Keep the earlier copy in case a refresh lost a correction. [Other apps and inboxes](../../docs/new-mac.md#bring-your-data) move separately.
2. On the new Mac, [install a fresh checkout](../../docs/new-mac.md#install). Copy documents to local, readable paths. Keep names, capitalization and layout inside each folder. The approved folder itself can move or change name. A separately approved file can move or change name within its file type.
3. From the new repository root run the following, substituting your backup path. Leave the app closed.

   ```sh
   apps/memory-engine/restore.sh "$HOME/Backups/Memory/Library.plist"
   ```

4. For each old source paste the absolute new path without quotes or a trailing slash. In Finder, select the item and press **⌥⌘C** to copy its path. Press Return to keep an unchanged path. Quick notes and kept messages need no paths.
5. After success, keep the files in place, open the app and grant access to the documents. Compare **Sources** with the reported counts. Check a correction, a note and any exclusions before retiring your backup.

The command checks file contents against the saved hashes, so a changed copy date is fine. It skips unindexed links, empty files and PDFs without text. At the passage limit, it checks the saved prefix of the last file. Corrections on that prefix survive when more lines fit later. It keeps corrections and vectors and rebuilds rename protection for excluded files copied at their original relative paths. Leave any renamed exclusions outside approved folders. The old Mac's file identifiers cannot identify them on a new disk.

**If it stops**, the backup and existing library stay intact.

- For missing or changed originals, restore the matching snapshot in a separate folder. Check for overlapping selections, links, blocked paths and unexpected indexable files.
- If an exclusion is missing, an unlisted file or link could be the renamed exclusion. Even blank files, unavailable downloads and files beyond the passage limit count. Put the excluded file back at its original relative path or move unlisted entries outside the approved folder before retrying.
- If the app already created a library, use a fresh checkout.

Normal refresh still drops missing files and reindexes edited files, losing their corrections. A backup taken afterwards cannot bring those corrections back.

**Forget** removes a source, its text, corrections and vectors from the library. It does not erase backups or the original files.

## Known limits

- **An answer is a quote to check, not a fact.** In the last test with new questions, Checked found the right quote for 99 of 144 answerable questions and offered a wrong one for 6. For 144 questions without an answer in the notes, it still offered a quote 12 times. [docs/evaluation.md](docs/evaluation.md) has the details.
- It works for English only.
- It finds what single passages say. It cannot count, summarize or combine facts across passages.
- Start small. Indexing took about 12 seconds per 1,000 lines here. The limits are 32 MB per file, 6,000 passages per file and 30,000 in total.
- Scanned PDFs have no text to index. The app does no text recognition.
- Files are refused if their path contains a hidden folder, a symbolic link or a folder named `build`, `dev`, `library`, `target` and the like. The full list is in `isBlocked`. This applies to the whole path, so notes under `~/dev/` cannot be indexed.
- Files with common credential names, or with text that looks like a password or key, are skipped, but **a secret inside ordinary text will be indexed**.
- The app's own path must not contain a symbolic link, or it cannot open its library.
- Use one copy of the app at a time. Two would overwrite each other's library.
- Classic uses vectors that come with macOS. After a macOS upgrade a few borderline results may change, and `./test.sh full` shows which.
- The app is signed only for the Mac that built it. Build it on each Mac instead of copying it.
