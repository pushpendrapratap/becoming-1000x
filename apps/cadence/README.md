# Cadence

A Mac app that turns a PDF or a code repository into a course you listen to. It reads aloud, stops when there is something to look at, tests you after each chapter and brings back what you missed.

Everything runs on your Mac. Two things can go online, and both are off until you choose them: grading, and **animated lessons** written by your own Claude or ChatGPT subscription. A lesson explains a part of a book or of a codebase with pictures that build up while a voice explains them, and every scene is checked against the source. A repository can also get a **walkthrough**: the big picture, requests followed from start to end, and every part, with an account of what was left out.

## Run it

You need an Apple silicon Mac on macOS 26 or later, Apple's Command Line Tools (`xcode-select --install`) and Python 3.12.

```sh
./setup.sh          # first time: Python packages, 270 MB of models, builds the app
open Cadence.app
```

Drop a PDF or a project folder on the window. Press ⌘N for another window, to study a second book or repository beside the first. The [user guide](docs/user-guide.md) covers daily use.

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
```

The JavaScript decides what to show. The Swift app does what a web page cannot: files, microphone, processes and Keychain. [docs/architecture.md](docs/architecture.md) lists every message and file format.

## Change it

| To… | Edit |
|---|---|
| Change text, layout or shortcuts | `reader/*.js` and `reader/style.css`. Reopen the app to see it. No build needed |
| Fix how a word is pronounced | `PRONUNCIATIONS` and `SPELLED_OUT` in `pipeline/voice.py`. Applies to audio made from now on. Delete an edition's `audio/` folder to record it again |
| Change how PDFs are split into chapters | `plan_route` in `pipeline/import_pdf.py` |
| Fix a PDF that is read badly | `pipeline/pdf_paragraphs.py` decides which lines belong together, and `pdf_pages.py` what is code, a page number or a scan. First add the layout to `tests/python/test_pdf_layouts.py`, so that it stays fixed |
| Change when an import warns that it went badly | `find_problems` in `pipeline/import_pdf.py` |
| Support another programming language | `DECLARATION` and `link_imports` in `pipeline/repo_index.py` |
| Add a grading service | `src/Provider.swift`, which lists the other two places |
| Change how lessons teach | The instructions in `pipeline/tutor_prompts.py`, or `walkthrough_prompts.py` for a walkthrough. Lessons made from then on follow them |
| Change what a tutor is given | `pipeline/tutor_sources.py`: how a chapter is split into parts, and which files of a repository are sent. `walkthrough_sources.py` for a walkthrough |
| Change which chapters a walkthrough has | `pipeline/walkthrough.py`: the limits at the top, the first chapter, and what counts as read |
| Change how a scene looks or moves | `reader/scenes.js` and `reader/scenes.css`. Open `tests/lessons/demo.html` to see every kind |
| Add a kind of scene | `pipeline/lesson_format.py` (check it), `reader/scenes.js` (draw it), `pipeline/tutor_prompts.py` or `walkthrough_prompts.py` (describe it to the tutor), then the table in `docs/architecture.md` and a scene in `tests/lessons/book.json` or `walk.json` |
| Change the lesson list or the player | `reader/lesson.js` and `reader/lesson.css`. `reader/walkthrough.js` for what only a walkthrough has |
| Change how the models of a provider are found | `src/ModelCatalog.swift` asks the provider, `src/ModelPicker.swift` is the menu. There is no list of models to keep up to date |
| Change what is asked before a repository is imported | `src/RepositoryOptions.swift`. Its text is the consent to send data, so keep it complete |
| Add a message between page and app | `src/Bridge.swift` and `send(...)` in `reader/` (`library.js` for the Library dialog), then the table in `docs/architecture.md` |
| Change what windows share or keep apart | `src/ReaderWindow.swift` holds what belongs to one window, `src/AppController.swift` what there is only one of. [Windows](docs/architecture.md#windows) has the rules |

Add a test beside the existing ones: `tests/python/` for the pipeline, `tests/js/` for the reader, `tests/swift/` for the app, `tests/ui/` for anything that needs the real window.

After changing Swift, quit Cadence and run `./build.sh`. An existing edition keeps the data it was imported with. Delete its folder and import again to apply importer changes.

## Test it

```sh
./test.sh                          # a few seconds: Python, JavaScript and Swift logic
tests/ui/run.sh                    # opens windows: import, study, save and reopen, two windows at once
tests/ui/run.sh course offline     # same, for the Evals edition
tests/swift/grading.sh             # grades known answers with Apple Intelligence
```

Tests use disposable copies. They never touch your library.

## Where your data lives

- `reader/library/<id>/` holds each book's text, images and audio. Your place, notes and scores are in its `progress.json`. Lessons are in its `lessons/` folder. Deleting that folder is safe, but writing the lessons again uses your plan again.
- Settings are in macOS preferences and API keys are in Keychain, both under `local.becoming1000x.Cadence`. Neither is copied with the folder.

To move to another Mac, copy `reader/library/` into the same place there. See [Set up a new Mac](../../docs/new-mac.md).

## Known limits

- PDF extraction is approximate. Tables, columns, maths and unusual fonts can confuse it. Press **P** to see the real page. When many sentences are broken or text is unreadable, Cadence says so when the book opens. It does not learn from a badly read PDF by itself: each new layout needs a fix and a test.
- Generated questions and AI grades can be wrong.
- Lessons can be wrong too. Cadence checks that each quoted sentence and each line of code exists in the source and marks what it could not find. It cannot check that the explanation built on them is right. The source is one press away for that reason.
- A lesson teaches the ideas of a part in a few minutes. It does not contain every sentence. The audio course and the tests still do.
- Lessons need the Claude or ChatGPT desktop app, or their command-line tools, and a subscription. Writing a whole book takes many requests and can reach your plan's usage limit. Finished lessons are kept, and you can continue later.
- A walkthrough of a very large repository covers a small share of it. Cadence says how much before it starts, and lists every file that was not read. Import a folder of it instead.
- For the single lessons of a repository, ChatGPT only sees the files Cadence picks, about 200,000 characters. Claude can read the whole snapshot.
- The neural voice and the exercises work best in English.
- The Mac app and helper programs need this folder. Moving `Cadence.app` out of it leaves the app without its reader.
- PyMuPDF, which reads the PDFs, is under the AGPL or a commercial licence, and the neural voice uses GPL packages. That is fine for your own use. Read [Licence](../../README.md#licence) before you pass on a copy that includes them or use it in a company product.
- Audio is large: about 1.1 GB for a 300-page book. Deleting an edition's `audio/` folder is safe. It is generated again as you listen.
