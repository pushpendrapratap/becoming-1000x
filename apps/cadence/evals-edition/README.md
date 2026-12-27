# The hand-made edition: Evals for AI Engineers

Cadence can turn any PDF into a course automatically. This folder makes one course by hand instead, for the
book *Evals for AI Engineers* by Shreya Shankar and Hamel Husain. It has chosen visual stops, cropped
excerpts, and questions, rubrics and offline cases written for each chapter. Nothing here is used for any
other book.

## Build it

You need your own copy of the PDF. The book is copyrighted, so **neither the PDF nor anything generated from
it may be committed**. Each Mac builds its own edition:

```sh
cd apps/cadence
.venv/bin/python3 evals-edition/build_edition.py /path/to/book.pdf
```

This takes about two minutes and writes `reader/library/evals/`, which Git ignores. Then choose
"Evals for AI Engineers" in Cadence's Library, or restart Cadence if your library was empty. You can run the command again at any time. It replaces what it
generates and keeps your `progress.json` and the recorded `audio/`. If a build fails or you stop it, the
previous edition stays. If it was killed, run it again to repair the edition.

The visual stops refer to text by page and block number, so they fit exactly one file: 387 pages, with the
SHA-256 in `../pipeline/edition.py` (`EVALS_SHA256`). The builder and coverage check share that digest and the imprint skipped by the builder. For any other file the command stops and changes nothing. You can still import
such a file in the app, as an ordinary book without the hand-made parts.

## Where things are

| File | What it does |
| --- | --- |
| `build_edition.py` | The command. Checks the PDF, runs the steps below, moves the result into place. |
| `pdf_blocks.py` | Extracts the text blocks of each page with position and font. |
| `stops.py` | Data: the visual stops, what to look for, and which blocks each one shows. |
| `narration.py` | Joins blocks into paragraphs and passages. Keeps the blocks shown at visual stops for Read example. Holds the page numbers of the chapters and the special cases of this PDF. |
| `images.py` | Saves page images, figures and excerpts. |
| `questions/tests.js` | The chapter tests. |
| `questions/repairs.js` | Follow-up questions after a wrong answer. |
| `questions/rubrics.js` | What a good spoken answer contains. |
| `questions/cases.js` | The offline alternative to speaking. |

The files of an edition are described in `../pipeline/edition.py`. The text of a passage decides the name of
its audio file (`audio_id` in `../pipeline/voice.py`), so edited passages are recorded again and all others
keep their audio.

## Change it

- **Reword a question:** edit the file in `questions/`. The comment at its top explains the columns. Keep the
  number and order of the entries, because the four files refer to each other by position and saved answers
  refer to them too.
- **Add or move a visual stop:** edit `stops.py`. To see the block numbers of page 43, run
  `.venv/bin/python3 evals-edition/pdf_blocks.py /path/to/book.pdf 43`.
- **Use a different copy or a new release of the PDF:** change `EXPECTED_PAGES` and `EVALS_SHA256`, then check
  every page number in `stops.py` and `narration.py` and the source pages in `questions/tests.js`. Expect
  this to be an evening of work.

Run the build command after every change. Adding or removing passages shifts the numbers that `progress.json`
uses for your position and bookmarks, so expect them to be a little off afterwards.
