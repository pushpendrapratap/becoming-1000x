# Cadence

A Mac app that turns a PDF or a code repository into a course you listen to. It reads aloud, stops when there is something to look at, tests you after each chapter and brings back what you missed.

Everything runs on your Mac. Online grading exists but is off until you choose it.

## Run it

You need an Apple silicon Mac on macOS 26 or later, Apple's Command Line Tools (`xcode-select --install`) and Python 3.12.

```sh
./setup.sh          # first time: Python packages, 270 MB of models, builds the app
open Cadence.app
```

Drop a PDF or a project folder on the window. The [user guide](docs/user-guide.md) covers daily use.

Keep `Cadence.app` in this folder, because it uses the files beside it. Add it to the Dock if you want it handy.

## Where things are

| Path | What it is |
|---|---|
| `src/` | The Mac app, in Swift. Start at `AppController.swift`, which lists the other files |
| `reader/` | The interface, in plain JavaScript and CSS with no framework or build step |
| `pipeline/` | Python scripts: import a PDF, import a repository, narrate, transcribe |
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
| Add a message between page and app | `src/Bridge.swift` and `send(...)` in `reader/` (`library.js` for the Library dialog), then the table in `docs/architecture.md` |

Add a test beside the existing ones: `tests/python/` for the pipeline, `tests/js/` for the reader, `tests/swift/` for the app, `tests/ui/` for anything that needs the real window.

After changing Swift, quit Cadence and run `./build.sh`. An existing edition keeps the data it was imported with. Delete its folder and import again to apply importer changes.

## Test it

```sh
./test.sh                          # a few seconds: Python, JavaScript and Swift logic
tests/ui/run.sh                    # opens windows: import, study, save and reopen
tests/ui/run.sh course offline     # same, for the Evals edition
tests/swift/grading.sh             # grades known answers with Apple Intelligence
```

Tests use disposable copies. They never touch your library.

## Where your data lives

- `reader/library/<id>/` holds each book's text, images and audio. Your place, notes and scores are in its `progress.json`.
- Settings are in macOS preferences and API keys are in Keychain, both under `local.becoming1000x.Cadence`. Neither is copied with the folder.

To move to another Mac, copy `reader/library/` into the same place there. See [Set up a new Mac](../../docs/new-mac.md).

## Known limits

- PDF extraction is approximate. Tables, columns, maths and unusual fonts can confuse it. Press **P** to see the real page. When many sentences are broken or text is unreadable, Cadence says so when the book opens. It does not learn from a badly read PDF by itself: each new layout needs a fix and a test.
- Generated questions and AI grades can be wrong.
- The neural voice and the exercises work best in English.
- The Mac app and helper programs need this folder. Moving `Cadence.app` out of it leaves the app without its reader.
- PyMuPDF, which reads the PDFs, is under the AGPL or a commercial licence, and the neural voice uses GPL packages. That is fine for your own use. Read [Licence](../../README.md#licence) before you pass on a copy that includes them or use it in a company product.
- Audio is large: about 1.1 GB for a 300-page book. Deleting an edition's `audio/` folder is safe. It is generated again as you listen.
