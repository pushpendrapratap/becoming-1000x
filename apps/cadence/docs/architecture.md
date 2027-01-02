# How Cadence works

Read this before changing how the parts talk to each other. For a first look, the [README](../README.md) is enough.

## The three parts

1. **Pipeline** (`pipeline/`, Python) turns a source into an *edition*, a folder of plain files.
2. **Reader** (`reader/`, JavaScript) shows an edition and holds all study logic: playback order, tests, review dates.
3. **App** (`src/`, Swift) is the window around the reader. It starts Python, records audio, grades answers and writes progress to disk. There can be several windows, each with its own edition: see [Windows](#windows).

Each part can be run alone. You can import from a terminal, open an edition's `index.html` in a browser (with system speech and separate progress), or run the reader's code in Node as the tests do.

## An edition

`reader/library/<id>/` where `<id>` is the SHA-256 of the PDF, or of a repository's files and revision. The same source always gives the same id, so importing twice opens the existing edition. For a folder inside a Git checkout the revision is left out, so commits elsewhere do not create a new edition. The name of a branch is not part of the id either: it stands in `meta.json` and `book.js` as `branch` when one was chosen. The hand-made edition's id is `evals`.

| File | Contents |
|---|---|
| `meta.json` | Title and counts for the library list. A folder without a readable one is listed as **Unreadable edition** and cannot be opened |
| `index.html` | Copy of `reader/edition.html`. Loads shared code from `../../` and data from this folder |
| `book.js` | `book`: chapters, passages and, for repositories, source references. For a PDF, `book.problems` lists what may have been read badly, and the app shows it when the book opens. For a repository, `book.skippedFiles` names what was left out and why, and `book.drills` holds your file practice from an earlier import of the same project |
| `pages.js` | `pageText` (text of every page), or `files` for a repository |
| `tests.js` | `tests[chapter][question]` = `[page, question, explanation, correct, wrong, wrong]`. The fourth question has no options: it is explained aloud |
| `rubrics.js` | `rubrics[chapter][idea]` = `[skill, what a good answer contains, follow-up question, page or source reference]`. The last value is absent in the Evals edition and in older ones. The reader then uses the page of the test question |
| `repairs.js` | `repairs[chapter][question]` = `[question, criterion]`, asked after a wrong answer |
| `cases.js` | `caseBank[chapter][n]` = `[action, wrong action, reason, misconception]` for offline cases. They stand for the three questions in `repairs.js` and then the four in `rubrics.js` |
| `pages/`, `figures/` | Page images and the cover |
| `regions.js` | `regions[passage]` = `[left, top, right, bottom, form]`: where on its page the figure, listing or table of a visual stop is, in shares of the page, and the page’s width divided by its height. Written by `pdf_figures.py` at import, or when the app opens a book that has none. A stop that is missing here shows the whole page |
| `source/` | Repository text in chunks, loaded when a file is opened |
| `audio/<id>.m4a` or `.wav` | Narration, generated as you listen. A file that was cut off counts as missing and is made again. `shrink_audio.py` turns older WAV files into M4A |
| `listening.js` | Optional private PDF listening notes. Preserve this file when copying an edition |
| `history.json` | Repositories only: up to 400 commits, newest first, as `{id, date, subject, body, files}`, without merges, author names or addresses. Absent for a GitHub download and outside Git |
| `lessons/` | Animated lessons written by a tutor. See [Lessons](#lessons) |
| `progress.json` | Your progress. Preserve it when moving or repairing an edition |
| `first-opening.json` | What an import asked for, such as the offer of lessons, while the edition has not been opened yet. The app removes it then |

The data files are `const name = <JSON>` so that they load from disk without a server. The large ones, `book.js` and `pages.js`, are `const name = JSON.parse('…')`, which WebKit reads about five times faster. Python reads either form with `edition.read_script`.

A passage in `book.items`:

| Field | Meaning |
|---|---|
| `t`, `w` | Text to read, and its word count |
| `p`, `ch`, `sec` | Page (or source reference), chapter number, section title |
| `id` | Audio file name: a hash of voice version and normalized text |
| `focus`, `title`, `crops`, `fig` | Present on a *visual stop*. Playback pauses until you continue |
| `excerpt` | Optional source text for Read example, including code or captions shown at a stop |
| `scan` | Show the source image beside an OCR passage without inserting a new pause |
| `quiz` | Marks the end of a chapter |
| `equation` | `[a, operator, b]` for the arithmetic lab |

## Progress (`S` in the reader)

| Field | Meaning |
|---|---|
| `i`, `at`, `wait` | Current passage, seconds into it, and whether it is waiting for you |
| `recording` | Optional alternate audio ID for a saved offset. Absence means the original recording |
| `rate`, `voice` | Playback settings |
| `seen`, `marks` | Passages heard, and bookmarks, by passage number |
| `notes` | Your notes, by passage number. An emptied one is removed |
| `tests` | Finished answers by chapter. `offline` marks an explanation that was replaced by a case with choices. In `history`, `asked` is the follow-up question that an answer replied to |
| `retakes` | Answers of a test being taken again, by chapter. They replace the entry in `tests` when complete |
| `cards` | Review schedule by `"chapter-question"`: `level` and `due`. `deferred` holds an answer put off before it was finished, in a review or in a chapter test |
| `recall` | The same for the questions of lessons, by `"lesson:fingerprint"`: `level`, `due`, how often it was missed (`miss`) and the day it was last asked (`last`) |
| `oral` | Unfinished spoken answers |
| `discovery` | Interactive practice, version 1. `records` maps an activity key to the prediction, control position, study date, deferral, first choice result, hint use and explanation (draft, grading attempts and feedback) |
| `drills`, `predictions` | Repository file practice and answers at source stops |
| `lessons` | Your place in each animated lesson, by lesson id: `scene`, `step`, `done`, and `picks`, your first answer to each question scene. `again` holds the answers while a finished lesson is watched once more. `text` is a mark of what the lesson says. When it no longer fits, the place and the answers are forgotten and everything else in the entry stays. `back` is the lesson an answer was asked from. `reason` is the main idea in your own words, kept like an explanation in `discovery` |
| `captions` | `false` hides the text below the picture of a lesson. Absence means shown |
| `field` | The way of teaching you chose instead of the suggested one, a key of `fields` in `lessons/index.js` |
| `walked` | Which walkthrough the places in `w0`, `w1` … belong to. They are cleared when another one replaces it |
| `start`, `returnTo` | First day of study, and where the return arrow goes |
| `newQuestions`, `oldAnswers` | The date in `book.newQuestions` that the page has dealt with, and by that date the answers to the questions before it |
| `opened` | The day on which this edition was last opened. Today opens by itself on the first visit of another day |

Dates are whole days since 1 January 1970, local time. A miss or a coached answer is due in 1 day. Each independent answer in a row waits about twice as long as the one before: 3, 7, 16, 35, 90 and then 180 days. Tests, lessons, repository files and interactive practice all take these steps from `daysUntilReview` in `reader/extras.js`. An independent answer before the due date changes nothing. A card that is due on day 100000 belongs to a question you don’t want to be asked again.

If `progress.json` exists but cannot be read, `window.progressUnreadable` is true and the app refuses every `save`. The page starts empty then, so saving would destroy what the file still holds. The app itself notices a file that it cannot open. Whether the text in it makes sense is for the page’s own JSON parser alone to say. The app therefore puts a short script before the page (`src/PageStart.swift`), which sends `progressUnreadable` if that parser refuses the text, always before the first `save`. **Start over** renames the file to `progress-unreadable-<date>.json`.

A web view loads its page once. The progress in a page is from the moment its view was made. Loading it a second time would bring old progress back, and the next click would save that over everything since. So Reload, a form, and a page that macOS has stopped get a new web view with the progress that is on disk then. `PageVisit` in `src/PageStart.swift` decides this.

An edition that was made again can have fewer passages than before. The page then opens at its last passage and says so. Bookmarks of passages that are gone stay in the file but are not listed.

Adding a field is safe if the reader handles it being absent (`S.newField ??= {}`). Renaming one loses that part of everyone's saved progress.

## Listening notes

The optional local `listening.js` has the same format as other edition scripts. Write it with `edition.write_script` using the name `listening` and an object with `count` (original passage count) and `tracks`. Each track has an original zero-based index `i`, page `p`, original audio ID `source`, spoken text `t`, and `id` from `voice.audio_id(t)`. Optional `excerpt` holds the extracted example. Set `image` for a figure description. Read page joins that page’s descriptions in track order.

The reader and worker reserve audio slots starting at `count` in track order. Only audio requests use these numbers. All progress, tests, citations, chapter boundaries and shared links retain their original indices and IDs. The worker checks the source anchors, and that each audio ID is 18 hexadecimal digits, before synthesis. The reader keeps the original track for offsets saved before the change. Replaying starts at zero on the new track. The script comparison in Check coverage keeps its original inputs so descriptions never count as exact quotations.

## Source coverage

On PDF import, `pdf_coverage.py` reads each page’s embedded text separately from paragraph extraction. `book.sourceAudit[p-1]` holds nonblank `lines`, zero-based `extracted` and `spoken` matches, plus `visual`, `ocr` and `unread` flags. Matching folds whitespace and consumes spans once in order, with 4,096 characters of lookahead. `Narration.spoken_on` accounts for cross-page joins and actual caption text, omitting generated cues. The check concerns the script, before speech synthesis. Both text paths use PyMuPDF and share its limitations.

The matcher folds selected ligatures, ellipses, nonbreaking hyphens and fraction glyphs. It preserves case, signs and exponents. It can consume up to eight consecutive lines joined at hyphenated word breaks when the whole span matches, and it knows that the script writes a raised 2 as `x^2`. For multi-line table cells the importer checks alignment and line spacing before joining paragraphs across rows.

Two optional index lists explain differences in page text. `reordered` covers both cells only if swapping adjacent, horizontally separated PDF blocks with aligned tops and bottoms accounts for the entire transcript in order. `watermarks` covers omitted imprint lines only for the hand-made edition with the expected PDF digest. Both are separate from `extracted` and neither grants credit in `spoken`.

For older editions, `reader/discovery-audit.js` requests a local check on first use. `SourceCoverage.swift` runs the same comparison against the original and saved scripts. Saved passage numbers approximate cross-page joins. OCR and unread flags are unknown. The result belongs to the requesting web view and stays in memory. Switching editions cancels the worker. Failure leaves the original accessible and reopening the panel retries.

The panel counts unique primary anchors across the imported snapshot or exact primary quotes within individual narration passages. A scene with only a partial match cannot contribute an exact citation. Numbers and English qualifiers absent from the scene narration are review prompts. No step proves semantic equivalence.

## Interactive lessons

```
edition → discovery-source + discovery-latency → local exercises
lesson → discovery.py → checked scene → optional tutor exercise
                          ↓
              discovery.js + discovery-plan.js
              ↙                            ↘
  discovery-visual or latency           discovery-reason → oral.js
```

The shared reader builds local practice from imported passages, question banks or code stops. It never runs imported code. Chapter and content fingerprints prevent stale choices from appearing under a new question. Older edition pages load the missing scripts in order through `library.js`. Their files stay untouched.

The lesson writer can include a `discovery` object with a zero-based scene, a prediction, a visual, an explanation, an optional application question, a teach-back prompt and criteria. `lesson_format.py` maps the original scene number to a surviving, checked reference. Invalid activities are omitted without another request solely for that activity. Visuals are data. The expression reader uses the same restricted evaluator as lessons. Checking a citation or the presence of a measurement cannot verify its meaning.

A lab question passes `--lab` with `--ask` through `TutorMessages.swift`. The ordinary question path stays direct. A checked lab opens on its prediction. A missing activity leaves the animation available. The sample never enters progress. Optional `feedback` follows option order. `decision` is a reconstruction, while `history` must match the whole cited passage or line with whitespace collapsed. A `fork` pairs a hypothetical detail with each sequence or trace step. A `duel` plots two formulas on one slider and one output scale. Both expressions are checked at all stops, at most 201. Play and scrubbing use discrete values.

The index flags an activity with `discovery`, `discoveryGraded` (there is an application question) and `discoveryId` (first 24 hexadecimal digits of SHA-256 over the activity and reference). Only the selected lesson script loads. The id must match before opening. A changed exercise starts a new record and the old record stays on disk.

The map prioritizes next-day recall, unfinished work and then unseen activities. First choice and first explanation stay fixed across revisions. Scores cover the current distinct tutor cases, including unattempted cases in the denominator. Local practice is always separate. Leaving a panel cancels animation and pending recording or grading. `oral.js` routes terminal events to the active explanation by token.

## Lessons

A lesson is a short animated explanation: scenes that build up step by step while a voice explains each step. Lessons are optional. They are written by a *tutor*, which is the Claude or ChatGPT account you chose in Tutor Settings, through the same command-line helpers that grade answers.

```
 lessons/index.js     lessonIndex({version, plan, ready, walk?, field?, fields?})
 lessons/<id>.js      lessonData("<id>", lesson)
 lessons/answers/     what the tutor answered for a walkthrough, one file per question
```

Both are scripts for the same reason as the other data files. The page loads them when needed, with a changing `?…` after the name so that a rewritten file is read again.

**Book ids.** Both the reader and tutor derive one chapter lesson from each group of planned parts. The version 1 index and previously saved lessons need no migration.

| Chapter | Chapter animation | Optional deep dives |
|---|---|---|
| Already one part | `c3p1` | Ask about the scene |
| Two or more parts | `c3p0` | Original `c3p1`, `c3p2`, … |

Only a newly installed PDF sets `window.newPDF` for the opening reader. After any import warning, the reader offers a single confirmation naming the tutor and counting missing chapter lessons and deep dives. Choosing a tutor alone never starts writing. The combined request lists each overview followed by its numbered parts. It includes real prefaces and skips generated opening cues.

The bridge accepts at most 400 ids per job. Larger requests continue in the open reader after each successful batch while the tutor stays the same. The writer recovers unindexed book lessons from disk, skips saved ids and publishes each new book lesson without replacing an existing file. Progress remains keyed by lesson id. The player updates its menu of deep dives as lessons arrive. A checked passage or a resolved figure identifies the part for the current scene independently of the listening position.

**Opening a lesson or exercise.** Both share one selection counter per reader. Selecting another item, closing the dialog or changing panels invalidates an outstanding read. A dismissed read can still fill the cache, but it cannot open a panel, start narration or change progress. A newer read of the same id or a replacement lesson retires the old script so it cannot overwrite the new content. Refreshing the same lesson list, deep dive list or practice map keeps the selection. The counter is independent of the tutor job, so dismissing a selection leaves generation running.

**Chapter sources.** The tutor receives the full chapter in reading order, including figure references. It also gets the code of each listing and the words inside figures and tables, which the importer keeps in `excerpt`. For an edition from before that, the code is what is left of the saved page text without the passages that are read aloud. Code scenes are compared with it line by line, without white space. A visual stop with neither a title nor words is left out, unless that stretch has no text that can be quoted. For prompts over 200,000 characters, it first reads ranges and selects verbatim excerpts. Cadence checks these against each range before requesting one animation. Multipart animations require checked references from the opening and closing parts. A part containing only visual stops requires a resolved figure instead. Missing evidence prompts correction or an error. The section count records which sections have checked references. It cannot measure conceptual completeness.

**Deep dives.** A deep dive is told the title, summary, opening and scene titles of its chapter's overview. When one job writes both, the overview comes first. If it fails, the deep dives are written without it.

**Questions.** A chapter of more than 25,000 words is cut to the text on both sides of the passage. Up to 12 passages from other chapters that share the rarest words of the question follow, each with the next passage of its section.

**Numbers and code.** `stated.py` decides whether the source states a number or a line of code that a scene shows. It reads "forty percent", "$1.5 million" and ".71" as a chart would show them, and code without the quotes, dashes and line breaks of a printed page. In a plot this holds for points drawn as dots or steps, because a line may have been worked out. In a timeline a date also counts as stated if it follows from the book, as with "three years later" or "in the 18th century". A scene with others keeps `checked: false`, and the tutor is asked once to correct it.

**Other ids.** A repository chapter has one part, and `c0p1` of a repository is its map: the main components and how a request travels through them. `w<n>` is a chapter of a [walkthrough](#a-walkthrough). `f<file number>` explains one repository file. `q<n>` answers a question you asked, and `n` is one more than the highest number already used, so an answer is never overwritten. An edition never changes after import, and a changed repository becomes a new edition, so a lesson always matches the text it was written from.

**`plan`** lists the original numbered parts: `id`, `ch`, `part`, `parts`, `title`, `from` and `to` (the first passage, and the one after the last), `words` and, for a book, `pages` as `[first, last]`. It is computed from `book.js` alone, without a tutor.

**`ready`** maps the id of each saved lesson to a summary: `title`, `scenes`, `steps`, `minutes`, `by`, `checked` and, where they apply, `covered`, `ch`, `file` and `question`.

**`field`** says what kind of book this is: `{k, name, sure, paper, second?}`. `fields.py` guesses it on this Mac from the words of the book or code. When they are not clear enough, `sure` is false, `k` is `general` and `second` is the best guess. A repository is always taught as programming, and `second` says what its code is about. **`fields`** lists every way of teaching as `[key, name, one line]`. The learner's choice is passed on as `--field`, which wins over the guess without changing it. A request then says in which order to explain an idea, which pictures suit it, what to ask and what to check. A walkthrough is only told what the code is about.

### A walkthrough

A walkthrough explains a whole repository: the big picture, two to four journeys from start to end, then every part. Its chapters are ordinary lessons, so the player, the voice and the checks are the same. `tutor.py make --walk` writes it in three steps:

1. **Survey.** The tutor gets the whole repository when it fits in one question, else a digest, and names the parts, the links between them, the words to know and the journeys. `walkthrough.py` then decides by rule. Every file belongs to exactly one part, and what the survey forgot becomes the part "Everything else". The first chapter, `w0`, is made from the survey without asking again, so every part, link and word is in it.
2. **Parts.** One question for each part with its files in full, and the lines elsewhere that use what they declare. With depth `thorough`, up to six. Files that do not fit are named to the tutor and listed for the reader.
3. **Journeys.** Each gets what the chapters about its parts established and the files they quote.

A part that cannot be explained keeps its place in the list and does not stop the others. Every usable answer is kept in `lessons/answers/`, named by the SHA-256 of provider, effort and question. Trying again leaves finished chapters as they are and asks only what is missing, also with another model. A journey is told anew when a chapter that it builds on was missing then. The survey that was accepted is also saved under a name of its own instead of its question, because the chapters already written belong to its parts. Another depth or tutor replaces the chapters, but only once it has a survey, and the form says so before it starts. With the same depth and tutor `start_walk` refuses to replace them by those of another map.

`walk` in the index says what there is:

| Field | Meaning |
|---|---|
| `reach` | `{essentials, thorough}`: the share of the text, in percent, that each depth can read at most. Always present for a repository. Below 50, starting needs `--large` |
| `depth`, `by` | What was asked for, and the tutor |
| `chapters` | `[{id, kind, title, part?}]` in the order to watch them, written or not. `kind` is `picture`, `journey` or `part` |
| `parts` | `[{k, name, kind, inside, say, files, calls, called}]`. `files` are file numbers, `calls` and `called` other parts |
| `read` | One digit for each file: `0` not read, `1` read in part, `2` read, `3` read and quoted |
| `lines` | `[shown to the tutor, all]`. The page rounds the share down |
| `skipped` | `[[file, reason]]`: files the tutor read and chose not to explain |
| `dropped`, `unproven` | Quoted lines that are not in the source, and scenes left without any proof |
| `outdated` | The ids of journeys told while a chapter they build on was missing. The page offers to tell them again |
| `lost`, `unlinked` | Scenes that could not be drawn, and links of the survey that are not on the map. It shows 30 at most |

`read` counts only what was shown for a chapter that was then saved. A file that was cut to fit, or has a line of more than 400 characters, which is cut too, is never counted as read. The page asks for the plan first when `reach` is missing, so nothing is sent before it is known how much fits.

### A lesson

| Field | Meaning |
|---|---|
| `id`, `title`, `summary` | |
| `source` | `{kind: "book", ch, part, parts, from, to, pages}`, `{kind: "repo", ch}`, `{kind: "repo", file}` or `{kind: "repo", walk}` with the kind of chapter. A journey also has `chapters`, the ids of those it was told from. An answer also has `question`, and for a book `i`, the passage it was asked at |
| `by`, `model`, `made` | The tutor, its model if known, and the date |
| `checked` | `[found, cited]`: scenes whose source was found, of those that cite one |
| `skipped`, `lost` | Walkthroughs only. `[[file, reason]]`, and how many scenes could not be drawn |
| `covered` | Chapters of a book only, not answers. `[with a scene, all]`: sections of this part |
| `field` | How it was taught, a key of `fields` in the index. Missing in lessons from before that |
| `scenes` | See below |

### A scene

Every scene has `kind`, `title` and `steps`. A step is `{say, id, show}`: the sentence that is spoken, the name of its audio file (made like a passage's `id`), and the keys of the elements that appear with it. An element stays visible once shown. The elements of the current step are highlighted. Every element is shown by some step: `lesson_format.py` adds forgotten ones to the last step, except on a `system` map, where they stay dim.

A scene may have `ref`, the place in the source that supports it:

- Book: `{quote, i, p, checked}`. The tutor copies `quote` from the text. The pipeline finds it and adds the passage `i` and page `p`.
- Repository: `{file, line, checked}`. The tutor names a path, a line and the text of that line. The pipeline finds the line again, so a count that is off by a few lines is corrected. A statement over several lines may be quoted as one, but all of it must be there.

In a walkthrough a scene has more:

- `precise`: the exact version of what it says, with names, limits and edge cases. The page shows it below the picture on request.
- `also`: up to two more places that prove it, as `[{file, line}]`.
- `dropped`: how many quoted lines were not in the source. A scene without a single proof has `ref: {checked: false}`.

| `kind` | Fields | Keys a step can show |
|---|---|---|
| `points` | `points: [{k, text, note?}]` | points |
| `diagram` | `layout` (`flow` left to right, `down` top to bottom, `cycle`, `hub` with the first node in the middle, or `states` for a lifecycle), `nodes: [{k, label, note?, at?}]`, `edges: [{k, from, to, label?}]` where `k` is `"from>to"` | nodes and edges. An edge brings its two nodes with it. A step may have `note: {node: text}`, which replaces the note of a node whose state has changed |
| `compare` | `columns: [text]` (two or three), `rows: [{k, label, cells: [text]}]` | rows |
| `sequence` | `actors: [{k, label}]`, `messages: [{k, from, to, label, at?}]`. With the same actor in `from` and `to`, it does something alone | messages |
| `chart` | `type` (`bar` or `line`), `x: [text]`, `series: [{k, label, values: [number]}]`, `unit?` | series. A step may have `point: [position in x]`, the columns it talks about |
| `formula` | `parts: [{k, text, note?}]`, read left to right | parts |
| `lab` | `expr`, `vars: [{k, label, min, max, value, step}]`, `result: {label, unit, digits}`, `plot?` (the variable on the x axis), `ask?` | none. A step may have `set: {k: number}`, and the sliders move there. `step` is made finer where a slider could not stand on such a number. The curve from before such a change stays, dotted and with its value |
| `code` | `code: [line]`, `start` (number of the first line), `marks: [{k, from, to, note}]`, `lang?`, and `file` in a repository | marks |
| `figure` | `item`, a passage that is a visual stop | none. A step may have `look`, such as `"top left"`, and the view moves there |
| `quiz` | `question`, `options: [text]` (three), `answer` (index), `why`. Two steps: the question, then the explanation. The page waits for a choice in between | none |
| `track` | `rows: [{k, label, cells: [text], size?, numbered?, start?}]` (with a `size`, `""` is an empty place), `pointers?: [{k, label, row, at}]`. A step may have `do`, up to four of `{add: row, text, at?}`, `{take: row, at?}`, `{pop: row}`, `{write: row, at, text}`, `{swap: row, at: [i, j]}`, `{move: pointer, to, row?}`, `{name: row, text}` (another name for the row) and `{mark: row, at: [i, …], as?, means?}` with `as` one of `good`, `bad`, `old`, `plain`. `means` (up to 28 letters) explains the mark in a key under the picture. Where one mark means two things, the key names the row or column of each. Places count from 0. In a numbered row they are the numbers under the cells | rows and pointers |
| `grid` | `rows: [label]`, `columns: [label]`, `cells: [[number, text or null]]`, `corner?`, `shade?`. A step may have `do` with `{write: [row, column], value}` and `{mark: [[row, column], …], as?, means?}` as in a track, counted from 1. A cell is at most 1.25 times as wide as it is high, unless a text needs more | `r1`, `c2` and `r1c2`, lit for that step only. Everything can be seen from the start |
| `trace` | `code: [line]`, `vars: [name]`, `lang?`, and in a repository `file` and `start`. A step may have `line` (from 1 in the lines shown), `set: {name: text}`, `out`, `same: [name]` (these variables hold one object, until one of them is set to something else) and `ask: true` (new values stay behind "?" until they are asked for) | none |
| `plot` | `x` and `y`: `{label, min, max}`. `curves: [{k, label, expr}]`, or `{k, label, points: [[x, y]], shape?}` with `shape` `dots` or `steps`, otherwise a line. `marks?: [{k, label, x?, y?, on?}]`: a point, or a line across when only `x` or only `y` is there. `on` is the curve it sits on. `areas?: [{k, label, under, above?, from, to}]`, `vars?` as in a lab (up to two) | curves, marks and areas. A step may have `set: {k: number}`, which bends the curves, and `at: {curve, x, tangent?}`, which moves the dot |
| `derive` | `lines: [{k, text, why?, given?}]` from top to bottom. A line that is `given` (supposed or observed) does not follow from those above, so no arrow leads to it. A `why` that begins with "suppose", "assume", "given", "let" or "now test" says the same. `text` is in the notation explained at the top of `reader/scenes-math.js` | lines. A line brings all lines above it |
| `sim` | `time: {label, until, step}` (`label` is the unit in the plural), `stocks: [{k, label, start, change, min?, max?, unit?}]` (one to three). `change` is a formula of stocks, sliders and `t`, added per unit of time. `start` is a number or a formula of sliders. `vars?` as in a lab (up to three), `ask?` | none. A step may have `set: {k: number}`, and `run`: `true` or a time up to which it plays |
| `scale` | `unit`, `items: [{k, label, value, text?}]` (two to eight, above zero) | items. Each is compared with the one shown before it |
| `dist` | `units`, `each` (what one dot is), `worth?` (how many it stands for, when that is not one: all numbers on the picture then count those), `groups: [{k, label, count, bins?}]`, `axis?: {label, min, max, bins}`, `catch?` (the group that the line should find, on the side where it lies) | groups. A step may have `arrange` (`crowd`, `groups`, `histogram`), `cut: number`, `mark: ["mean", "median"]` and `share: group or null` (its part of all that is shown, or of what the cut counts) |
| `timeline` | `unit`, `from`, `to`, `dates?` (`false` for years that count from the start of something, such as a life or a loan), `events: [{k, at, until?, label, note?, lane?}]` (times are numbers in `unit`, and `until` is `"open"` for what goes on. A year before our era is negative, and so is every time in a `unit` that counts back from today, such as "million years ago". In years a month or a day is a part of its year, made by `_date` in `scene_ideas.py`. `lane` is a position in `lanes`), `lanes?: [label]`, `links?: [{k, from, to, label?}]` with `k` as in a diagram, from a cause to its later effect | events and links. A link brings its two events with it |
| `argument` | `claim: {k, text}`, `parts: [{k, role, of, text, by?, strikes?}]`. `reason`, `evidence` and `assumption` hold up what `of` names. An `objection` or a `reply` weakens it, which takes nothing away from it, or refutes it with `strikes: true`. A step may have `weigh: key` and `as`: `holds`, `weak` or `open`. What stands is decided by the same rule in `scene_ideas.py` and `scenes-ideas.js`, with examples for both under `standing` in `tests/lessons/ideas.json` | the claim and parts. A part brings what it belongs to |
| `passage` | Books only. `quote` (the book’s own words), `by?`, `marks: [{k, words, at, note?}]` with `at` the position of `words` in `quote`. Its `ref` is made from the quote | marks |
| `nest` | `levels: [{k, label, note?, also?: [name]}]`, the outermost first. `also` names what lies beside it | levels. The camera goes into the level named last, and an outer one leads back out |
| `system` | Walkthroughs only. The map of all parts: `nodes: [{k, label, kind, inside, at?}]` and `edges: [{k, from, to, label?, extra?}]`. Always the whole map in the same places. The tutor only says what lights up. An `extra` edge is one that the survey missed, and moves nothing | nodes and edges. What no step names stays dim |
| `terms` | Walkthroughs only. `terms: [{k, term, meaning, code?, at?}]` | terms |
| `record` | Walkthroughs only. One piece of data: `name`, `fields: [{k, field, type?, meaning}]` | fields |
| `why` | Walkthroughs only. A decision: `parts: [{k, text}]` with `k` one of `decision`, `because`, `instead`, and `sure`, which says where the reason comes from: `record` (a commit, in `commit: {id, date, subject}`), `comment` (the line in `ref`) or `inferred`. A commit or comment that cannot be found becomes `inferred` | parts |

`at` is `{file, line}` and links a node or a message to the source. In a repository `code` scene the tutor only names the lines. The code itself is copied from the edition, so it cannot be misquoted.

A lab's `expr` may use numbers, the scene's variables, `pi`, `+ - * / ^`, parentheses and `min max sqrt abs exp ln log log2 round floor ceil sin cos tan`. `tests/lessons/expressions.json` holds examples that the Python and the JavaScript evaluator must both get right. The formulas of a `plot` and a `sim` follow the same rules, and a plot's also have `x`. `tests/lessons/math.json` and `simulations.json` hold heights and runs that both languages must work out alike.

### In the page

`reader/scenes.js` draws one scene and knows nothing about the rest of the app. Its whole interface is the `Scenes` object:

| Function | Purpose |
|---|---|
| `Scenes.draw(host, scene, options)` | Fill `host` with the scene. Returns `{apply(step, instant), destroy(), hidden(), reveal()}`. `apply` shows the state after that step. `hidden` is the number of values that wait for a guess now, and `reveal` shows them. `options` has `images(item)` (for a `figure`: picture addresses, or `{page, region}` to show that part of a page), `open(at)` (a source link was pressed), `part(k)` (a part of the map was pressed), `pick(choice)` and `picked` (for a `quiz`), `revealed()` (a hidden value was shown), and `tones` (from `Scenes.tones(lesson)`, so that a thing keeps its colour in every scene) |
| `Scenes.flatten(lesson)` | Every step in order, as `{scene, step, say, id}`. Position in this list is the step number used by `warmLesson` and `narrate.py` |
| `Scenes.slidersOf(scene)` | How many sliders a scene has. A lesson waits at the end of such a scene |
| `Scenes.evaluate(expr, values)` | The value of a lab formula |
| `Scenes.layout(scene)` | Where a diagram, sequence or system map puts its boxes, for tests. Newer kinds have their own, such as `trackLayout` |
| `Scenes.state(scene, step)` | Which keys are shown and which are current after that step, for tests. Here too newer kinds have their own, such as `trackState`, and `trackWords` for what is read aloud |
| `Scenes.kit.math(text)`, `mathWords(text)`, `mathTree(text)` | A formula as one MathML element, as spoken words, and as a tree for tests (`reader/scenes-math.js`) |
| `Scenes.width`, `Scenes.height` | The size of the stage every scene is drawn on, 1200 by 620. The page scales it to the room there is |

`reader/lesson.js` is everything around it: the list of lessons, asking the app to write one, playback, narration, keys and your place. `lessonShow(id, scene, back)` opens a lesson, paused, at the scene that explains a question asked elsewhere. It changes nothing that is kept, and its first button, Escape and its end call `back()`. At the end of a lesson, lesson.js makes an empty `<div id="lessonRecall">` and calls `Recall.atLessonEnd(element, id, picks)`. `picks` are the answers of this time when the lesson was watched once more. `reader/walkthrough.js` adds what only a walkthrough has: its chapters in the list, starting one, the exact details, the card of a part, and the account of what was read. Only repositories load it.

## Recall and Today

`reader/recall.js` brings the questions of chapter tests (`cards`) and of lessons (`recall`) back on their day. `reader/today.js` chooses one next step and shows what each chapter has been through. `library.js` loads both into editions that bring an older `index.html`.

- **The words of a lesson’s question stay in `lessons/<id>.js`.** Its card is found by a fingerprint of the question and its right answer. A lesson that is written again keeps the cards of the questions that it keeps. The card of a question that is gone stays in the file and is not asked.
- **A question gets its card when its lesson ends.** It returns in three days after a right first answer, and tomorrow otherwise. A course that was watched before Recall existed gets its cards when the book opens. At most ten new ones are due on the same day.
- **A round has up to eight questions.** Those closest to being forgotten come first, measured against their own interval (`lateness` in `reader/extras.js`), with the chapters mixed. A missed one is asked once more at the end of the round, which changes nothing in its card. Explanations and exercises take longer, so they are offered one at a time afterwards.
- **Today stores only `opened`.** Its four marks follow from other fields: seen (`lessons`, `seen`), tried (`lessons`, `tests`, `discovery`, `predictions`), explained (`lessons`, `tests`, `discovery`) and remembered (`level` 3 or more in `cards` or `recall`, which takes a right answer after a week). `Discovery.local(chapter)` gives it the exercise made from the text of a chapter.

## Windows

`AppController` is the application. It keeps the list of open windows, and each one is a `ReaderWindow` with its own web view, edition and page. A message from a page is handled by the window that page is in, and a reply goes back to that page only.

| Belongs to one window | There is only one |
|---|---|
| The open edition and its `progress.json` | The settings: examiner, tutor, API keys and the size of the page |
| An import, and the look at a repository before it | The job that writes lessons (`tutor.py make`) |
| The narration worker (`narrate.py`) and the system voice | Media keys and the title in Control Center |
| A spoken answer: recording, transcript and grade | The edition to reopen at the next start (`currentEdition` in the preferences) |
| The list of lessons (`tutor.py plan`) | |
| A link from another app that waits for its edition | |

Three rules keep windows out of each other's way:

- **An edition is open in one window at most.** Two pages would each hold their own copy of the progress and overwrite the other's `progress.json`. `select` in `src/Library.swift` brings the other window forward instead, and closes the asking window if it shows nothing yet. For the same reason the same source is not imported in two windows at once.
- **One window speaks at a time.** A page sends `speaking` when it starts to speak, and the app calls `quietForOtherWindow()` in every other window.
- **One job writes lessons.** It belongs to the app, so it goes on when its window closes or shows another edition. Only a window that shows the job's edition hears from it and can cancel it.

A walkthrough asked for during an import starts in the window that shows the edition when it is ready, which can be another one. It does not start if the tutor is then no longer the one the sheet named.

An import that ends while its panel is not on screen replaces nothing. The window then shows a line below its title bar (`src/Banner.swift`) with **Open**. What was asked for with the import, such as a walkthrough or the offer of lessons, waits in `first-opening.json` until the edition is opened for the first time, in whichever window that is, also after Cadence was quit or the same PDF was imported again. For a repository, what was asked for last counts.

Swift reads what a script prints with `Pipe.lines` (`src/ScriptOutput.swift`). The built-in `FileHandle.bytes` makes all its readers in an app take turns, so an import would wait for a silent tutor.

A new window loads `reader/welcome.html`, which asks for `library` and lists the answer. A link from another app goes to the window that shows its edition, else to the window used last.

Closing a window stops what belongs to it (`shutDown` in `src/ReaderWindow.swift`). The app quits when the last window closes. Before that it asks if lessons are still being written or a save has failed.

## Messages from the page to the app

Sent with `send(op, data)`, received in `src/Bridge.swift`.

| `op` | Data | Effect |
|---|---|---|
| `save` | `value`, `retry` | Write `progress.json`. The page sends it at once for what you do, at most 1.5 seconds after you type, and at most every 15 seconds for the place while the voice reads. Before the page goes, because you quit, close the window or open another edition, the app asks for what is still waiting (`saveLastChanges` in `src/ReaderPage.swift`) |
| `progressUnreadable` | | Sent by the script that the app puts before the page: the text of `progress.json` cannot be read. The app refuses every `save` from then on |
| `reloadProgress`, `showProgress`, `resetProgress` | | For an unreadable `progress.json`: read it again, show it in Finder, or set it aside. While there is none, Finder shows the folder of the edition |
| `warm` | `ids`, `keys` | Generate audio for up to 8 recording slots, including listening notes. Replaces the previous request. The page asks for this passage and the next five, also beyond a stop, and during a chapter test for the start of the next chapter |
| `speak`, `stop` | `t`, `token`, `voice`, `rate` | Mac system voice |
| `speaking` | | This window starts to speak, in the course or in a lesson. The app pauses the other windows |
| `playing` | `title`, `active` | Update Control Center |
| `record`, `finishAnswer`, `transcribeAgain`, `cancelOral` | `token`, and for `cancelOral` an optional `keep` | Microphone. `transcribeAgain` tries once more to turn a kept recording into text. `cancelOral` deletes the recording unless `keep` is true |
| `assess` | `token`, `question`, `criteria`, `answer` | Grade an answer |
| `examSettings` | | Open Examiner Settings |
| `library`, `select` | `key` | List or open editions. An edition that is open in another window is not opened again: that window comes forward. One without a readable `meta.json` is not opened, and a toast says why |
| `import`, `repo`, `github` | `url` | Import a PDF, a folder or a public GitHub repository, whose address may lack `https://` or start with `www.`. The first time on a Mac, `src/Setup.swift` asks who writes lessons and who grades declined answers. For the last two, `src/RepositoryOptions.swift` runs `import_repo.py --inspect`, asks for the branch and who should explain it, then imports |
| `quick`, `cancelImport` | | Skip generated questions, or stop the import or `rewrite_tests.py`. What a tutor has finished by then is kept |
| `rewriteQuestions` | `{tutor?, field?}` | Run `rewrite_tests.py` for this book. With `tutor`, the name that the page showed, that account writes whole tests, and `field` says how to teach the book. It is refused if Tutor Settings name another one by now, and while lessons are being written. The answer is `newQuestions` or `questionsFailed` |
| `pdf` | | Open the source PDF in Preview |
| `auditPDF` | | Compare the current PDF with the saved edition locally |
| `shareMoment` | `location`, `text`, `position`, `segment`, `suffix`, `code` | Send a passage to another app. See [handoff](../../../docs/handoff.md) |
| `lessonPlan` | | Run `tutor.py plan`, then call `lessonsChanged('')` or `lessonPlanFailed()` |
| `lessonMake` | `ids`, or `walk` (`essentials` or `thorough`) with `large`, both with the `tutor` that was confirmed. Or `file`, or `question` with `ch`, `i` and optional boolean `lab`. Each may have a `field`, such as `computer-systems`, and each but `walk` may have `again` | Write lessons with the chosen tutor. Reject a different tutor before starting. One request at a time. `field` and `again` become `--field` and `--again` of `tutor.py` |
| `lessonCancel` | | Stop writing lessons. Finished ones are kept |
| `warmLesson` | `lesson`, `steps`, `keys` | Generate audio for up to 8 steps of a lesson. Replaces the previous `warm` or `warmLesson` |
| `tutorSettings` | | Open Tutor Settings |
| `tutorModel` | | Ask the tutor for the name of the model that writes, then call `tutorModelNamed(name)` |

## Calls from the app to the page

| Function | When |
|---|---|
| `ready(i, kind)` | The recording of passage `i` exists as `m4a` or `wav`. Without `kind` it is a `wav` |
| `unspeakable(i)` | The neural voice cannot read passage `i`. A Mac voice reads only that one |
| `fallback()` | The neural voice does not work. A Mac voice stands in until the next `ready`. If it fails again before that, it is not asked until you choose **Retry Heart** |
| `toggle()`, `remotePlay()`, `pause()`, `step(n)` | Media keys and headphone buttons. An open lesson takes them first, through `lessonMedia(action)` and `lessonStep(n)` |
| `spoken(token)` | The system voice finished |
| `oralEvent(token, kind, value, kept)` | `recording`, `transcribing`, `text`, `online`, `graded`, `unscored` or `error`. `kept` is true while the app has a recording that it could not turn into text |
| `saveFailed()`, `saveRecovered()` | Result of a save, reported only when it changes |
| `progressReset(name)` | The unreadable `progress.json` was renamed to `name`, and saving works again |
| `shelf(books, current)` | Reply to `library`. Each book has `key`, `title`, `canOpen` (false without a readable `meta.json`) and `detail`, which starts with "In another window" for an edition that another window shows |
| `SourceAudit.receive(report)` | JSON string for the requesting edition, or null on failure |
| `quietForOtherWindow()` | Another window started to speak. Pause the course or the lesson, and stop exact details that are being read |
| `importing(status, kind)` | Progress of an import (`book`, `repository`), of `questions` that are written here, or of `tests` that a tutor writes. The first status opens the panel. After that the work goes on behind whatever you open. Without `kind`, as after ⌘O, the panel opens in any case. The page knows the start by the words `Opening PDF`, `Reading repository` and `Reading the questions` |
| `newQuestions(banks, text, about)` | `{tests, rubrics, repairs, caseBank}` of this book were written again. They replace those of the open page, which would otherwise save answers to questions that are gone. `text` says how many tests changed, and `about` is the new `meta.json`, which has who wrote each |
| `questionsFailed(reason)` | The questions stay as they were |
| `openMoment(i, id, suffix)` | Go to a passage from a link |
| `updateExaminer(label)`, `toast(text)`, `panel(title, html)`, `closePanel()` | Messages and dialogs. A toast is shown inside an open dialog, announced to VoiceOver, and stays 3 to 12 seconds. `updateExaminer` and `updateTutor` go to every window, because the settings are shared |
| `lessonProgress(text)` | A status line while lessons are written |
| `lessonPlanFailed()` | The local plan could not be built. The list of lessons and a new import say so and offer to try again |
| `lessonsChanged(id)` | `lessons/index.js` changed. `id` is the lesson that was just saved, or `''` |
| `lessonDone(error)` | Writing ended. `error` is `''` or what went wrong |
| `lessonAudio(lesson, step, kind)` | The recording of one step of a lesson exists as `m4a` or `wav`. Without `kind` it is a `wav` |
| `lessonUnspeakable(lesson, step)` | The neural voice cannot read this step. A Mac voice reads only that one. A page that does not have this function, or `unspeakable`, gets `fallback()` |
| `updateTutor(label)` | The tutor or its model was changed in Tutor Settings, or chosen in setup or for an import |
| `tutorModelNamed(name)` | The answer to `tutorModel`, such as `Opus 5.6`. `''` when it is not known |
| `startWalkthrough(depth, large)` | A repository was imported with someone to explain it, and its page has loaded. `large` means that the person was told how little of it fits. The page then sends `lessonMake`, or first shows its form if saved chapters would be replaced |

Before a page loads, the app also sets `window.savedState`, `window.progressUnreadable`, `window.newPDF`, `window.canAuditPDF`, `window.canRewriteQuestions`, `window.canChooseField` (this app passes `field` and `again` on), `window.localVoices`, `window.examinerLabel` and `window.tutorLabel` (`''` while no tutor is chosen, else `Claude` or `ChatGPT`). `localVoices` can still be empty then. The app sets it again as soon as macOS has listed its voices.

## Python scripts

The app runs them with `.venv/bin/python3` and reads their output line by line.

| Script | Input | Output |
|---|---|---|
| `import_pdf.py FILE --interactive` | A newline on stdin skips question generation | Progress lines, `NEW PDF` only after publishing a new edition, then `OPEN <id>` or `ERROR <reason>` |
| `pdf_coverage.py EDITION` | None | JSON report in page order. Never writes to the edition |
| `rewrite_tests.py EDITION [--interactive]`, or `EDITION --provider claude\|codex --helper PATH [--model NAME] [--field KEY]` | Any input on stdin skips AI questions for the tests that are left | Progress lines, of which the last is a sentence about the result, then `OPEN <id>` or `ERROR <reason>`. The first form replaces the bad questions of an imported PDF. In the second a tutor writes whole tests, and SIGTERM keeps the finished ones. Both leave alone every test that somebody has begun, also while it ran, and those of a tutor. The app runs it for an open book. Without the app, close the book first |
| `import_repo.py FOLDER_OR_URL [--branch NAME]` | | Same. Without a branch it reads the files on disk, or the default branch on GitHub |
| `import_repo.py FOLDER_OR_URL --inspect` | | Imports nothing. One line of JSON, `{branches, suggested, disk, reach}`, or `ERROR <reason>`. `reach` is `null` for GitHub |
| `narrate.py EDITION [--m4a]` | One JSON list per line. An entry is a recording slot (passage or listening note), or `"<lesson id>:<step>"` for a step of a lesson | Each entry when its audio is ready, `failed <entry>` when only that one cannot be spoken, or `error` when the voice does not work. Ends after 10 minutes with nothing to do, and the app starts a new one when it needs one |
| `pdf_figures.py EDITION` | None | Writes `regions.js`. Takes a few seconds for a book. A second one for the same book ends at once |
| `shrink_audio.py [EDITION]` | None | What it saved. Turns WAV recordings into M4A, about seven times smaller. It can be stopped and run again |
| `tutor.py plan EDITION` | | Writes `lessons/index.js` if it is missing or out of date, then `DONE` |
| `tutor.py make EDITION --provider claude\|codex --helper PATH [--model NAME]` then lesson ids, or `--file N`, or `--ask TEXT --chapter N [--passage I]`, or `--walk essentials\|thorough [--large]`. `--field KEY` says how to teach a book, and `--again` writes saved lessons anew | | Progress lines, `READY <id>` after each saved lesson, then `DONE` or `ERROR <reason>`. The question is passed as one argument, `--ask=TEXT`, so that a question starting with a dash is not read as an option. Exit code 0 after `DONE`, 1 after `ERROR`, 2 when the app stopped it. Lessons saved before a stop or an error stay |
| `transcribe.py FILE.wav` | 16 kHz mono recording | The transcript |

`import_pdf.py` and `import_repo.py` only control the steps. The `pdf_*` and `repo_*` modules beside them do the reading and write the questions. `pdf_questions.py` finds the sentences of a chapter that explain something. `model_questions.py` asks Apple Intelligence about them one at a time: about one half of the sentence, with the other half as the right answer. It asks only where that answer can be contradicted, and keeps a question only when both wrong answers contradict the right one. `question_rules.py` judges every question by its form. It cannot tell whether an answer is true. One that fails is replaced by a question about another passage, or by one that `text_questions.py` makes from the words of the book. `edition.py` describes the files of an edition, and `paths.py` holds every location. `tutor.py` likewise only controls the steps: `tutor_sources.py` decides what the tutor is given, `tutor_prompts.py` holds the instructions, and `lesson_format.py` checks every answer. A walkthrough has `walkthrough_sources.py` and `walkthrough_prompts.py` for the same two jobs, and `walkthrough.py` for everything that follows from the survey by rule.

**Who writes a test.** `tutor_tests.py` asks a tutor for the whole test of a chapter in one request, with the chapter's text. Each part of the answer names a quote, which is looked up as in a lesson, and passes the rules of `question_rules.py`. An answer with a part missing goes back once, with the reasons. The final test is made from what the other tests explain, because the text of a whole book would not fit. `book.generated` has an entry for each test: the name of the tutor that wrote it, true when Apple Intelligence wrote at least one question, or false. `book.questionRules` is the version of the rules that the questions made on this Mac were checked with. It is missing in older books. It is 0 when Apple Intelligence did not answer about every chapter during the import, or about none when the questions were made again. In all three cases the page offers to try again here. Both values are in `meta.json` too.

Imports are built in a hidden `.building-…` folder and renamed when complete, so a cancelled import leaves nothing half-finished in the library. What a killed import left behind is removed by the next one, once it is a day old. A PDF is copied there first, and its id is made from that copy. Rebuilding the Evals edition keeps the old files in `evals/.previous` until all new ones are in place.

Importing the same PDF again makes what its edition lacks, also a single page image, and leaves everything else as it is. An existing `book.js` or `pages.js` is never replaced, because the saved progress, the lessons and the listening notes count the passages of that `book.js`. Missing questions are written from the same passages. The four question files belong together, so the loss of one makes all of them anew. Those that are left are copied first to names with the date, because a tutor may have written them. `book.newQuestions` holds the date and these names. A saved answer has only the number of its question, so the page then moves your answers from `tests`, `retakes`, `oral` and `cards` to `oldAnswers`, and says so once. When the new questions are the same as before, none of this happens. Without `book.js` the book is made again and starts at the beginning. `progress.json`, `lessons/`, `listening.js` and `regions.js` then get the date in their names, and so do the four question files if the new ones are not the same. `book.setAside` lists these names, and the page shows them until you start listening. If a repair is stopped, the next import finishes it.

## Rules worth keeping

- **A missing file is never taken for an empty one.** Without `book.js`, `pages.js` or `tests.js` the page stops before it can save, names the file and offers your other books. Without `rubrics.js`, `repairs.js` or `cases.js` the book can still be heard, and a panel names the file.
- **Imported code is never run.** It is read as text, and shown escaped with `esc()`. That includes programs named in the settings of a Git repository. A branch is read with `git ls-tree` and `git cat-file`, never with `git archive` or `git checkout`, which start such programs, and the working copy is not touched. Branches and history are only offered when the Git data belongs to the folder: a `.git` file could otherwise name a private repository elsewhere.
- **The page is locked in.** WebKit can read `reader/` only, and navigation elsewhere is refused.
- **Late replies are dropped.** Audio and grading carry a token. If you have moved on, the token no longer matches.
- **No list of models in the code.** `ModelCatalog` asks the provider whenever a model menu is shown or a walkthrough names its model. Claude Code answers the `initialize` message of its stream-json mode, Codex answers `model/list` of `codex app-server`, Gemini prints `agy models`, and an API has an address for it. None of these is a prompt, and nothing of yours is sent. An id that could be read as a command-line option is never offered. If a helper changes its format, the menu says that the list could not be loaded, and **Other…** still works.
- **Setup has no flag of its own.** It asks for the tutor while `tutorProvider` is not in the preferences, and for the grader while `examinerProvider` is not. Both are written on **Continue**, also for nobody, so an absent value means "never asked". Every way to import checks `Provider.needsSetup` first.
- **Signed in is asked, never assumed.** Setup runs `claude auth status --json` or `codex login status`. It tells a plan from an API key, which is billed separately, and shows an answer it does not understand as "could not check". The output can name the account, so it is not kept or logged.
- **No silent online calls.** `CloudExaminer` is used only when a provider is selected. A failure keeps the draft unscored and never tries another provider. `tutor.py make` runs only after you chose a tutor and pressed a button that says what it will create. For imports, **Create** for a PDF or **Study** for a repository confirms what is sent and to whom.
- **A tutor can read, and nothing else.** It never gets a tool that writes, runs a command or goes online. For a book it gets no tools at all. For a repository, Claude may read a temporary copy of the edition's `source/` and no other folder, and ChatGPT gets the files that `tutor_sources.py` picked, inside the prompt. For a walkthrough neither gets a tool, because only then is it known exactly which files were read.
- **A lesson is data, never code.** The page draws it from a fixed set of scene kinds, writes its text with `textContent` or `esc()`, and computes a lab's formula with `Scenes.evaluate`, a small parser. Nothing in a lesson reaches `eval` or `innerHTML` unescaped.
- **A lesson says what it could not confirm.** Quotes and line numbers are looked up in the edition by `lesson_format.py`. A scene whose source was not found is kept and marked, so the page can say so.
- **Leave the version strings alone** unless you mean it. `heart-103-v2` is part of new audio names, so a rebuilt Evals edition would no longer find its recordings. `codebase-v3` is part of a repository's folder name, so importing the same code again would make a second copy. Existing editions are not affected by either.
