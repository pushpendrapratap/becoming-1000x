# How Cadence works

Read this before changing how the parts talk to each other. For a first look, the [README](../README.md) is enough.

## The three parts

1. **Pipeline** (`pipeline/`, Python) turns a source into an *edition*, a folder of plain files.
2. **Reader** (`reader/`, JavaScript) shows an edition and holds all study logic: playback order, tests, review dates.
3. **App** (`src/`, Swift) is the window around the reader. It starts Python, records audio, grades answers and writes progress to disk.

Each part can be run alone. You can import from a terminal, open an edition's `index.html` in a browser (with system speech and separate progress), or run the reader's code in Node as the tests do.

## An edition

`reader/library/<id>/` where `<id>` is the SHA-256 of the PDF, or of a repository's files and revision. The same source always gives the same id, so importing twice opens the existing edition. For a folder inside a Git checkout the revision is left out, so commits elsewhere do not create a new edition. The hand-made edition's id is `evals`.

| File | Contents |
|---|---|
| `meta.json` | Title and counts for the library list. A folder without it is ignored |
| `index.html` | Copy of `reader/edition.html`. Loads shared code from `../../` and data from this folder |
| `book.js` | `book`: chapters, passages and, for repositories, source references. For a PDF, `book.problems` lists what may have been read badly, and the app shows it when the book opens |
| `pages.js` | `pageText` (text of every page), or `files` for a repository |
| `tests.js` | `tests[chapter][question]` = `[page, question, explanation, correct, wrong, wrong]`. The fourth question has no options: it is explained aloud |
| `rubrics.js` | `rubrics[chapter][idea]` = `[skill, what a good answer contains, follow-up question, page or source reference]`. The last value is absent in the Evals edition and in older ones. The reader then uses the page of the test question |
| `repairs.js` | `repairs[chapter][question]` = `[question, criterion]`, asked after a wrong answer |
| `cases.js` | `caseBank[chapter][n]` = `[action, wrong action, reason, misconception]` for offline cases |
| `pages/`, `figures/` | Page images and the cover |
| `source/` | Repository text in chunks, loaded when a file is opened |
| `audio/<id>.wav` | Narration, generated as you listen |
| `progress.json` | Your progress. The only file that cannot be generated again |

The data files are `const name = <JSON>` so that they load from disk without a server.

A passage in `book.items`:

| Field | Meaning |
|---|---|
| `t`, `w` | Text to read, and its word count |
| `p`, `ch`, `sec` | Page (or source reference), chapter number, section title |
| `id` | Audio file name: a hash of voice version and normalized text |
| `focus`, `title`, `crops`, `fig` | Present on a *visual stop*. Playback pauses until you continue |
| `quiz` | Marks the end of a chapter |
| `equation` | `[a, operator, b]` for the arithmetic lab |

## Progress (`S` in the reader)

| Field | Meaning |
|---|---|
| `i`, `at`, `wait` | Current passage, seconds into it, and whether it is waiting for you |
| `rate`, `voice` | Playback settings |
| `seen`, `marks` | Passages heard, and bookmarks, by passage number |
| `tests` | Finished answers by chapter |
| `retakes` | Answers of a test being taken again, by chapter. They replace the entry in `tests` when complete |
| `cards` | Review schedule by `"chapter-question"`: `level` and `due`. `deferred` holds a review put off before it was finished |
| `oral` | Unfinished spoken answers |
| `drills`, `predictions` | Repository file practice and answers at source stops |
| `start`, `returnTo` | First day of study, and where the return arrow goes |

Dates are whole days since 1 January 1970, local time. A miss or a coached answer is due in 1 day. Independent answers are due after 3 days, then 7. An independent answer before the due date changes nothing.

If `progress.json` exists but cannot be read, the app sets `window.progressUnreadable` and refuses every `save`. The page starts empty then, so saving would destroy what the file still holds. **Start over** renames the file to `progress-unreadable-<date>.json`.

Adding a field is safe if the reader handles it being absent (`S.newField ??= {}`). Renaming one loses that part of everyone's saved progress.

## Messages from the page to the app

Sent with `send(op, data)`, received in `src/Bridge.swift`.

| `op` | Data | Effect |
|---|---|---|
| `save` | `value`, `retry` | Write `progress.json` |
| `reloadProgress`, `showProgress`, `resetProgress` | | For an unreadable `progress.json`: read it again, show it in Finder, or set it aside |
| `warm` | `ids`, `keys` | Generate audio for up to 8 passages. Replaces the previous request |
| `speak`, `stop` | `t`, `token`, `voice`, `rate` | Mac system voice |
| `playing` | `title`, `active` | Update Control Center |
| `record`, `finishAnswer`, `cancelOral` | `token` | Microphone |
| `assess` | `token`, `question`, `criteria`, `answer` | Grade an answer |
| `examSettings` | | Open Examiner Settings |
| `library`, `select` | `key` | List or open editions |
| `import`, `repo`, `github` | `url` | Import a PDF, a folder or a public GitHub repository |
| `quick`, `cancelImport` | | Skip generated questions, or stop importing |
| `pdf` | | Open the source PDF in Preview |
| `shareMoment` | `location`, `text`, `position`, `segment`, `suffix`, `code` | Send a passage to another app. See [handoff](../../../docs/handoff.md) |

## Calls from the app to the page

| Function | When |
|---|---|
| `ready(i)`, `fallback()` | Audio for passage `i` exists, or the neural voice failed |
| `spoken(token)` | The system voice finished |
| `oralEvent(token, kind, value)` | `recording`, `transcribing`, `text`, `online`, `graded`, `unscored` or `error` |
| `saveFailed()`, `saveRecovered()` | Result of a save, reported only when it changes |
| `progressReset(name)` | The unreadable `progress.json` was renamed to `name`, and saving works again |
| `shelf(books, current)` | Reply to `library` |
| `importing(status, isCode)` | Import progress |
| `openMoment(i, id, suffix)` | Go to a passage from a link |
| `updateExaminer(label)`, `toast(text)`, `panel(title, html)`, `closePanel()` | Messages and dialogs |

Before a page loads, the app also sets `window.savedState`, `window.progressUnreadable`, `window.localVoices` and `window.examinerLabel`.

## Python scripts

The app runs them with `.venv/bin/python3` and reads their output line by line.

| Script | Input | Output |
|---|---|---|
| `import_pdf.py FILE --interactive` | A newline on stdin skips question generation | Progress lines, then `OPEN <id>` or `ERROR <reason>` |
| `import_repo.py FOLDER_OR_URL` | | Same |
| `narrate.py EDITION` | One JSON list of passage numbers per line | Each number when its audio is ready, or `error` |
| `transcribe.py FILE.wav` | 16 kHz mono recording | The transcript |

`import_pdf.py` and `import_repo.py` only control the steps. The `pdf_*` and `repo_*` modules beside them do the reading and write the questions. `edition.py` describes the files of an edition, and `paths.py` holds every location.

Imports are built in a hidden `.building-…` folder and renamed when complete, so a cancelled import leaves nothing half-finished in the library. A PDF is copied there first, and its id is made from that copy. Rebuilding the Evals edition keeps the old files in `evals/.previous` until all new ones are in place.

## Rules worth keeping

- **Imported code is never run.** It is read as text, and shown escaped with `esc()`.
- **The page is locked in.** WebKit can read `reader/` only, and navigation elsewhere is refused.
- **Late replies are dropped.** Audio and grading carry a token. If you have moved on, the token no longer matches.
- **No silent online calls.** `CloudExaminer` is used only when a provider is selected. A failure keeps the draft unscored and never tries another provider.
- **Leave the version strings alone** unless you mean it. `heart-103-v2` is part of new audio names, so a rebuilt Evals edition would no longer find its recordings. `codebase-v3` is part of a repository's folder name, so importing the same code again would make a second copy. Existing editions are not affected by either.
