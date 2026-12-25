# Using Cadence

## Add something to study

- **PDF:** drop it on the window, or press ⌘O. It needs readable text or clear scans, and must not be password-protected.
- **Your code:** drop a project folder, or press ⇧⌘O. Cadence copies the readable files and never changes or runs the project. In a Git checkout, or a folder inside one, it leaves out the files that Git ignores.
- **Public GitHub repository:** open **Library → GitHub URL**.

After an import, **Check this book** appears if Cadence had trouble reading the PDF. It says what is wrong, so you can decide before you start listening. If it names only a page or two, the rest of the book is fine to listen to.

Importing a PDF takes a few minutes because Apple Intelligence writes questions for each chapter. **Use text recall for remaining tests** finishes sooner with fill-in-the-word questions. The same questions are used if Apple Intelligence is unavailable.

## Listen

| Key | Action |
|---|---|
| Space | Play, pause or continue |
| ← → | Previous or next passage |
| R | Replay |
| B | Bookmark |
| P | Show the page or the source file |
| ⇧⌘S | Share this passage with Chief of Staff or Memory |
| Esc | Close a panel |

When Cadence names a page, it stops and waits. Look at the figure, then press Space. On some pages **Try the math** lets you predict a result before moving the sliders.

The day button shows a plan of up to seven sittings. The clock button sets a timer for a shorter one. If the neural voice is slow to start, **Use Mac voice now** switches for this session only.

## Tests

Each chapter has three choices and one explanation in your own words. A wrong choice leads to a short follow-up.

For the explanation, choose **Record answer** or type. Check the transcript before **Check answer**. Cadence looks for three ideas, asks about missing ones, then gives you a new case. After two misses you can move on, and the question returns tomorrow. Answers you get right on your own return after three days, then seven.

Practicing again before a question is due does not postpone it. **Review tomorrow** keeps your draft for the next review. **Try again** keeps your last result until you finish the new attempt.

**Try an offline case** replaces grading with choices. It needs no microphone or AI.

## Repositories

- **At a stop,** predict the hidden line, then press Space for the explanation.
- **Files** searches by path or symbol. **Links** shows imports that Cadence could match. Dynamic calls are not resolved.
- **Practice file** asks you to recall a name in context. **Resume practice** takes due files first.

Changed code creates a new edition, so old bookmarks still point at the lines you studied. For vLLM, Cadence adds hand-written chapters when the expected code is present.

## Who grades your answers

Open **Cadence → Examiner Settings** (⌘,).

- **Apple** (default) grades on this Mac.
- **Codex, Claude, Gemini, Grok** are online. Pick **After Apple declines** or **Every answer**. Claude and Gemini use an installed command-line helper or an API key. Codex uses its helper. Grok needs a key.

Online grading sends the question, the criteria and your answer. For a PDF these can include short passages of the book, and for a repository they can include code. Audio, the PDF file and your history are never sent.

## If your progress can’t be read

Your place, notes and answers for each book are in `progress.json`. If that file is damaged or locked, Cadence says so when the book opens. It saves nothing and leaves the file alone until you choose:

- **Try again** after you have put back a copy from a backup such as Time Machine. **Show file** opens the right folder.
- **Start over** renames the old file and begins with empty progress.

## Privacy

- Recordings are temporary and deleted after transcription.
- Your answers and notes are stored as plain text in `progress.json`.
- A repository import skips common secret files such as `.env`, but no filter catches every secret.
