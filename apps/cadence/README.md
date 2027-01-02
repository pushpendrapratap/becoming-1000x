# Cadence

A Mac app that turns a PDF book, research paper or code repository into a course you can hear and try. It reads aloud, stops at visual examples and brings questions back before you forget them.

**[Interactive lessons](docs/user-guide.md#interactive-lessons)** → **Try it** → predict → experiment → explain. Cadence builds a practice map on this Mac when you first open it. You can try a new case now or save it for tomorrow.

Try **Interactive lessons → Try the print shop** to compare two tools offline. **Build a lab** asks the tutor you choose for an experiment about the current chapter. **[Check coverage](docs/user-guide.md#check-coverage)** shows where source text may be missing.

Everything runs on your Mac. Two things can go online, and both are off until you choose them: grading, and **animated lessons** and chapter tests written by your own Claude or ChatGPT account. A lesson explains a book chapter or part of a codebase with pictures that build up while a voice explains them, and every scene is checked against the source. A repository can also get a **walkthrough**: the big picture, requests followed from start to end, and every part, with an account of what was left out.

**New PDFs** offer chapter animations and deep dives together. Review the tutor and lesson count once, then keep reading as they finish. For an existing book, open **Lessons** to create missing lessons in one batch. In the player, click the name of the lesson to open a deep dive or **Overview** to return. Each keeps its own place. If you switch lessons while one is loading, only your latest choice opens. Closing the dialog cancels the pending selection. If a lesson changes while loading, select it again in **Lessons**.

## Run it

You need an Apple silicon Mac on macOS 26 or later, Apple's Command Line Tools (`xcode-select --install`) and Python 3.12.

```sh
./setup.sh          # first time: Python packages, 270 MB of models, builds the app
open Cadence.app
```

Drop a PDF or a project folder on the window. The first time, **Set up Cadence** asks whether Claude or ChatGPT should write lessons and grade answers that Apple Intelligence declines, and lets you sign in. **Nobody** keeps everything on this Mac. Press ⌘N for another window, to study a second book or repository beside the first. The [user guide](docs/user-guide.md) covers daily use.

Keep `Cadence.app` in this folder, because it uses the files beside it. Add it to the Dock if you want it handy.

## Where things are

| Path | What it is |
|---|---|
| `src/` | The Mac app, in Swift. Start at `AppController.swift`, which lists the other files. `ReaderWindow.swift` is one window |
| `reader/` | The interface, in plain JavaScript and CSS with no framework or build step |
| `pipeline/` | Python scripts: import a PDF, import a repository, narrate, transcribe, write lessons |
| `helper/` | A small Swift program that gives Python access to Mac OCR and Apple Intelligence |
| `evals-edition/` | The hand-made course for one book, and the script that builds it |
| `tests/` | See "Test it" below |
| `resources/` | Icon and `Info.plist` |
| `docs/` | [How it works](docs/architecture.md) and the [user guide](docs/user-guide.md) |
| `reader/library/` | **Your data**, one folder per book. Not in Git |

## How it works

```
 PDF or repository
        │   pipeline/import_pdf.py or import_repo.py
        ▼
 reader/library/<id>/        an "edition": text, questions, page images
        │   loaded into a web view
        ▼
 reader/*.js  ◄── messages ──►  src/*.swift  ──► pipeline/narrate.py     (voice)
                                             ──► pipeline/transcribe.py  (speech to text)
                                             ──► Apple Intelligence or a provider you choose (grading)
                                             ──► pipeline/tutor.py ──► Claude or ChatGPT helper (lessons)
                                             ──► pipeline/rewrite_tests.py ──► Apple Intelligence or that helper (tests)
```

The JavaScript decides what to show. The Swift app does what a web page cannot: files, microphone, processes and Keychain. [docs/architecture.md](docs/architecture.md) lists every message and file format.

## Change it

| To… | Edit |
|---|---|
| Change text, layout or shortcuts | `reader/*.js` and `reader/style.css`. Reopen the app to see it. No build needed |
| Change a colour or how fast things move | `reader/theme.css`. Every colour has one name there, with a light and a dark value. `tests/js/theme.test.js` fails if text would become hard to read |
| Fix how a word is pronounced | `speakable` in `pipeline/voice.py`, with the lists above it. Applies to audio made from now on. Delete an edition's `audio/` folder to record it again. Leave `PRONUNCIATIONS` alone: a change there renames every recording |
| Change how PDFs are split into chapters | `plan_route` in `pipeline/import_pdf.py` |
| Fix a PDF that is read badly | `pipeline/pdf_paragraphs.py` decides which lines belong together, and `pdf_pages.py` what is code, a page number or a scan. First add the layout to `tests/python/test_pdf_layouts.py`, so that it stays fixed |
| Show another part of a page at a visual stop | `pipeline/pdf_figures.py` finds the figure, listing or table. Delete an edition's `regions.js`, and it is found again when you open the book |
| Change which test questions are refused, or how they are made without AI | `pipeline/question_rules.py` and `pipeline/text_questions.py`. The instructions for Apple Intelligence are in `pipeline/model_questions.py`. First add the bad question to `tests/python/test_pdf_questions.py` |
| Change when an import warns that it went badly | `find_problems` in `pipeline/import_pdf.py` |
| Support another programming language | `DECLARATIONS`, `IMPORTS` and `link_imports` in `pipeline/repo_index.py` |
| Add a grading service | `src/Provider.swift`, which lists the other two places |
| Change how a field is taught, or add one | `pipeline/fields.py`. A new field needs a short text of your own in `tests/fields/` and the new number of fields in `tests/python/test_fields.py` |
| Change how lessons teach | The instructions in `pipeline/tutor_prompts.py`, or `walkthrough_prompts.py` for a walkthrough. Lessons made from then on follow them |
| Change what a tutor asks in chapter tests | `pipeline/tutor_tests.py`, and `ask` in the fields of `pipeline/fields.py`. Try a change on chapters of several fields, and compare the tests with the earlier ones without knowing which is which |
| Change what a tutor is given | `pipeline/tutor_sources.py`: how a chapter and its optional deep dives are selected, and which files of a repository are sent. `walkthrough_sources.py` for a walkthrough |
| Change which chapters a walkthrough has | `pipeline/walkthrough.py`: the limits at the top, the first chapter, and what counts as read |
| Change how a scene looks or moves | `reader/scenes.js` and `reader/scenes.css`, which also explain what every kind shares. The kinds for running programs and data are in `scenes-data`, maths in `scenes-math`, quantities in `scenes-amounts`, and time, arguments, texts and levels in `scenes-ideas`. Open `tests/lessons/demo.html` to see every kind, and run `tests/ui/run.sh scenes` to find words that are cut off or covered |
| Change when questions come back, or what **Today** suggests | `daysUntilReview` in `reader/extras.js`, then `reader/recall.js` and `ideas` in `reader/today.js`. See [Recall and Today](docs/architecture.md#recall-and-today) |
| Change interactive lessons | `reader/discovery.js` connects the map to the player. `discovery-source.js` selects local activities, `pipeline/discovery.py` checks optional tutor activities. See [Interactive lessons](docs/architecture.md#interactive-lessons) |
| Add a kind of scene | A kind lives in two files of the same name: `pipeline/scene_….py` checks it and describes it to the tutor (`BUILDERS`, `WHEN` and `FORMAT`), and `reader/scenes-….js` draws it (`Scenes.add`). Add a scene to the file of that name in `tests/lessons/`, a row to the table in `docs/architecture.md`, and name the kind in `CHOICES` of `tutor_prompts.py` and in the pictures of the fields it suits. What only a walkthrough has is in `lesson_format.py`, `scenes.js` and `walkthrough_prompts.py` |
| Change the lesson list or the player | `reader/lesson.js` and `reader/lesson.css`. `reader/walkthrough.js` for what only a walkthrough has |
| Change how the models of a provider are found | `src/ModelCatalog.swift` asks the provider, `src/ModelPicker.swift` is the menu. There is no list of models to keep up to date |
| Change what is asked before the first import on a Mac | `src/Setup.swift`. Its text is also consent to send data. `openChoices` in `src/Provider.swift` decides which questions are left |
| Change how signing in to Claude or ChatGPT is checked or started | `src/HelperSignIn.swift` |
| Change what is asked before a repository is imported | `src/RepositoryOptions.swift`. Its text is the consent to send data, so keep it complete |
| Add a message between page and app | `src/Bridge.swift` and `send(...)` in `reader/` (`library.js` for the Library dialog), then the table in `docs/architecture.md` |
| Change what windows share or keep apart | `src/ReaderWindow.swift` holds what belongs to one window, `src/AppController.swift` what there is only one of. [Windows](docs/architecture.md#windows) has the rules |

Add a test beside the existing ones: `tests/python/` for the pipeline, `tests/js/` for the reader, `tests/swift/` for the app, `tests/ui/` for anything that needs the real window. `tests/python/test_wording.py` reads every text in the app and fails if one says that your plan pays without naming API keys, which are billed separately.

**Default for requested updates.** Carry routine local work through testing and verification without asking again. If activation is requested while Cadence is open, stage the build separately and switch once the owner quits. Never quit it for them. Verify the signature and check that saved progress is unchanged. Report whether the update is staged or active. Keep the repository’s approval rules for external review and private data.

For a manual Swift rebuild, run `./build.sh` once Cadence has quit. Leave the library in place. **Check coverage** works on older PDF editions using the saved original, text and narration. It recognizes wrapped words and common typography, and reports verified cell swaps and excluded watermarks separately. Reopen the edition to refresh a cached check. No reimport is needed. Deleting an edition would also delete its progress.

**Listening notes** can add spoken explanations to an existing PDF without changing passage numbers. Keep the optional private `listening.js` with the edition when moving or backing it up. Reopen the book to pick up additions. Use **Hear explanation** to replay a visual stop and **Read example** to hear its extracted text. [Listening notes](docs/architecture.md#listening-notes) explains how the reader pairs the two recordings.

## Test it

```sh
./test.sh                          # about half a minute: Python, JavaScript and Swift logic, side by side
tests/ui/run.sh                    # opens windows: import, study, save and reopen, two windows at once
tests/ui/run.sh chapter            # synthetic book, existing lesson and whole-book generation
tests/ui/run.sh scenes             # every kind of picture: is each word whole, uncovered and large enough to read
tests/ui/run.sh course offline     # same, for the Evals edition
tests/swift/grading.sh             # grades known answers with Apple Intelligence
```

Tests use disposable copies. They never touch your library.

## Where your data lives

- `reader/library/<id>/` holds each book's text, images and audio. Your place, notes and scores are in its `progress.json`. Lessons are in its `lessons/` folder. Deleting that folder is safe, but writing the lessons again uses your plan again.
- Settings are in macOS preferences and API keys are in Keychain, both under `local.becoming1000x.Cadence`. Neither is copied with the folder.

To free space, quit Cadence, rebuild it with `./build.sh` and run `.venv/bin/python3 pipeline/shrink_audio.py`. It turns older recordings into files about seven times smaller. An app from before that change does not find them and would make each one again. Or remove only the generated `audio/` folder of a chosen edition. It grows back as you listen. Keep `lessons/answers/` to resume unfinished walkthroughs without paying for the same requests twice. Narration and lesson writers discard their own scratch directories after a failed write.

To move to another Mac, copy `reader/library/` into the same place there. See [Set up a new Mac](../../docs/new-mac.md).

## Known limits

- PDF extraction is approximate. Tables, columns, maths and unusual fonts can confuse it. Press **P** to see the real page. When many sentences are broken, text is unreadable or much of it is not read aloud, Cadence says so when the book opens. It does not learn from a badly read PDF by itself: each new layout needs a fix and a test.
- Generated questions and AI grades can be wrong.
- Lessons can be wrong too. Cadence looks for quoted text and code anchors. Some matches are approximate. It cannot check that the explanation built on them is right. The source is one press away for that reason.
- A chapter animation focuses on the main ideas. It does not contain every sentence. The audio course and tests can also omit text. Check coverage and consult the original for details.
- Lessons need the Claude or ChatGPT desktop app, or their command-line tools, and an account signed in there. This uses your plan, or is billed separately if you signed in with an API key. Writing a whole book takes many requests and can reach your plan's usage limit. Finished lessons are kept, and you can continue later.
- A walkthrough of a very large repository covers a small share of it. Cadence says how much before it starts, and lists every file that was not read. Import a folder of it instead.
- For the single lessons of a repository, ChatGPT only sees the files Cadence picks, about 200,000 characters. Claude can read the whole snapshot.
- The neural voice and the exercises work best in English.
- The Mac app and helper programs need this folder. Moving `Cadence.app` out of it leaves the app without its reader.
- PyMuPDF, which reads the PDFs, is under the AGPL or a commercial licence, and the neural voice uses GPL packages. That is fine for your own use. Read [Licence](../../README.md#licence) before you pass on a copy that includes them or use it in a company product.
- Audio takes about 160 MB for a 300-page book.
