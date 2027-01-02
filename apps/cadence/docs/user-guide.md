# Using Cadence

## The first time

Before your first import, **Set up Cadence** asks two things:

| Question | If you choose nobody | If you choose Claude or ChatGPT |
|---|---|---|
| **Who writes your animated lessons?** | No lessons. Listening, questions and practice still work | Lessons are written when you ask for them. See [what is sent](#who-writes-your-lessons) |
| **Who grades an answer that Apple Intelligence declines?** | The answer stays ungraded | Only a declined answer goes to that provider. See [what is sent](#who-grades-your-answers) |

The line under each question says whether that account is ready. If it says **not with your plan**, the helper uses an API key, which is billed separately. **Use my plan** signs in with your subscription instead. **Sign in** opens Terminal with the provider's own sign-in. Finish there and return to Cadence, which checks again. If the desktop app is missing, **Get** opens its download page. You can also continue and sign in later.

**Cancel** saves nothing and stops that import, so Cadence asks again next time. After **Continue** it does not ask again. Change either choice in **Cadence → Tutor Settings** and **Examiner Settings**. A question you already answered there is left out.

The voice that reads books aloud is not part of this. It always runs on this Mac.

## Add something to study

- **PDF:** drop it on the window, or press ⌘O. It needs readable text or clear scans, and must not be password-protected.
- **Your code:** drop a project folder, or press ⇧⌘O. Cadence copies the readable files and never changes or runs the project. In a Git checkout, or a folder inside one, it leaves out the files that Git ignores.
- **Public GitHub repository:** open **Library → GitHub URL**. The address works with or without `https://`.

The first window shows the same three ways in, your library, and how far a running import has come. Inside a book you can close the panel of a running import or open something else. The import goes on, and ⌘O shows it again. When it has ended, a line below the title bar offers to open the new edition. What you are doing is not interrupted.

For code, a sheet asks two things. **Branch** is `main` or `master` unless you pick another, and **Files on disk now** includes changes you have not committed, but not a new file that was never added to Git. Your working copy and the branch you are on stay as they are. **Explained by** is who writes a [walkthrough](#a-walkthrough-of-the-whole-project). With **Nobody**, nothing is sent and you get the tour that Cadence makes on this Mac.

After an import, **Check this book** appears if Cadence had trouble reading the PDF. The warning describes the original extraction and identifies any affected pages with added spoken descriptions. Opening it leaves your saved progress alone. New imports show the scanned page while reading recognized text. Other pages may still contain errors. Use **Check coverage** for a closer look.

Importing a PDF takes a few minutes because Apple Intelligence writes some of the questions for most chapters. Cadence keeps one only if it asks about an idea and both wrong answers contradict the right one. The other questions are made from sentences of the book that explain something. Where a chapter has too few of those, you fill in a missing word. **Use text recall for remaining tests** finishes sooner. Then all questions are made from the book, as also happens if Apple Intelligence is unavailable or gives no answer. A tutor can [write better ones](#better-questions) later. Your Mac does not go to sleep by itself while it imports or while lessons or tests are written. Only its display may go off.

The first time a PDF opens, Cadence offers to prepare its [animated lessons](#animated-lessons). Choose a tutor if needed. Review the counts for chapter lessons and deep dives, then press **Create** once for the book. **Read without lessons** keeps the import local. Reopening the same PDF skips this prompt.

## Several windows

Press ⌘N, or choose **Cadence → New Window**, to study two things side by side: a book in one window and a repository in the other, or a lesson beside the code it explains.

- A new window offers an import and your library. Import, test and take notes in each window as usual. Imports can run in several windows at once.
- A book or repository is open in one window at a time. If you choose one that is already open, Cadence brings that window to the front. The library marks these **In another window**.
- One window speaks at a time. Starting the voice in one window pauses the others. Media keys and headphone buttons control the window that is playing, else the one you used last. An open lesson takes them first: play, pause, previous and next step.
- The **Window** menu lists the open windows. Closing a window stops its voice and its import. Lessons that are being written continue while another window is open, and they are there when you open that book again. Closing the last window quits Cadence. It asks first if lessons are still being written.
- Cadence reopens the book you looked at last, in one window.

## Listen

| Key | Action |
|---|---|
| Space | Play, pause or continue |
| ← → | Previous or next passage, or page and visual when one is open |
| R | Replay |
| B | Bookmark |
| N | Write a note about this passage |
| P | Show the page or the source file |
| / or ⌘F | Search the book, or the files of a repository |
| ⇧⌘S | Share this passage with Chief of Staff or Memory |
| Esc | Close a panel |
| ⌘+ ⌘− | Make everything larger or smaller, in every window. ⌘0 goes back to the actual size |
| ⌃⌘F | Full screen |

When Cadence names a page, it stops and waits, and shows the figure, listing or table large. **Zoom** makes it larger, and **Full page** shows the rest of the page around it. Where Cadence is not sure which part is meant, you see the whole page. Look at it, then press Space. On some pages **Try the math** lets you predict a result before moving the sliders.

Some editions include **listening notes**. You hear the explanation during normal playback. If you jumped directly to a visual stop, choose **Hear explanation** or press **R**. Code, formulas and the cells of most tables are shown and not read aloud. **Read example** opens the extracted source and reads it with a system voice. The original PDF is the best reference for indentation, math symbols and clipped code. On a figure with a spoken description, **P → Read page** reads the description.

Reopen the book after notes are added. An existing mid-passage recording resumes at its saved time. Replay from the beginning to hear the new version. Bookmarks, scores, shared links and the listening plan keep their original passage numbers. Time estimates still use the original script.

**Listening plan** in [Today](#today-and-recall) divides the book into up to seven sittings. The clock button sets a timer for a shorter one. When the time is over, the course or the lesson pauses, also while a panel is open.

The voice takes a short breath between passages, and a longer one before a new section. If Heart, the neural voice, is slow to start, **Use Mac voice now** switches for this session only. If Heart does not answer, a Mac voice reads until it is ready. A passage that Heart cannot read is also read by a Mac voice. Cadence then takes the best American English voice on your Mac. You can add better ones in **System Settings → Accessibility**.

## Today and Recall

**Today**, at the top, answers one question: what now? It names one step, why it helps and how long it takes, with two others below. It opens by itself when you come back on another day, and Space takes you to where you were. Under **Your course**, four marks show what each chapter has been through: **Seen**, **Tried**, **Explained** and **Remembered**. Press a chapter to see everything it offers. **Ask me now** there asks its questions before their day.

**Recall** brings back questions from your lessons and tests shortly before you would forget them. A round takes about three minutes.

1. Read the question and answer it in your head.
2. Press Space to see the choices. Click one or press its number. The last number is **I don’t know**.
3. Read why, then press Space to go on. **See it again** opens the scene that explains it.

A question you knew returns after three days, then after 7, 16, 35, 90 and 180. One you missed is asked once more at the end, and again tomorrow. **Don’t ask again** is for a question that is wrong or not worth remembering. **Undo** beside it takes that back.

At the end of a lesson, Cadence asks the questions you missed once more. **Explain it in one sentence** lets you tell the main idea in your own words.

## Interactive lessons

**Interactive lessons** → **Try it** → **Predict** → **Explore** → **Explain**

Open any edition and use the mint button in the sidebar. Practice is prepared on this Mac. It follows the order of the book and starts with the chapter you are reading. For a book, questions of a chapter test stay out of it until you have taken that test. Open **See scope** for the chapters sampled and gaps.

| What you bring | What to try |
|---|---|
| A PDF book | Follow an argument or drag a slider to see what changes. Invented examples state their assumptions. |
| A PDF paper | Compare reported measurements when Cadence finds a clear pair. Think of another explanation and a way to test it. |
| A repository | Step through lines in the saved snapshot. Open **View code** to check the surrounding source. This is a static trace. |

1. **Predict.** Choose with keys 1–3 or click. Even a wrong guess helps you see the missing step.
2. **Explore.** Change one input or step through the evidence. At the last step, say why before you open it. Open **How it works** for the assumption behind it. **Listen** reads the prompt or feedback.
3. **Recall.** Choose **Test me tomorrow**. When you return, Cadence offers saved exercises before new ones. To work in one day, study another topic, reopen the saved row and choose **Test me now anyway**. Where there is only one case, the next day asks for the same one from memory. A finished exercise comes back later, after a longer break each time you still know it.
4. **Explain.** Type or record a reason and edit the transcript. **Self-check** reveals the criteria locally. **Check answer** uses the examiner shown beside the button. [Check who grades your answers](#who-grades-your-answers) before sending excerpts.

Local activities sample one idea per usable chapter, sometimes just passage recall. Some topics unlock an extra experiment. Very short chapters or chapters without readable text may have no activity. A second case appears only where the book has one about the same idea, or the same file has another such line.

For deeper coverage choose **Lesson options** and create [animated lessons](#animated-lessons). New ones with a verified activity offer **Try it** alongside **Watch**. Existing lessons stay available.

**What counts?** Only tutor activities with a new case enter the 90% goal. A pass needs the first choice right and every point of the first graded explanation. Hints and self-checks leave the attempt unscored. Revising an explanation gives practice feedback. New tutor cases change the total. Local practice, listening and chapter tests have separate histories.

### Try a lab

**Five cards. A stamp takes three seconds per card. A press takes twelve seconds to set up, then one second per card. Which finishes first?**

- **Try the print shop** works offline in every edition. Predict, move the slider or play the race, then find where the two times tie. Try the two-color order from memory. The sample is fictional and unsaved.
- **Choose tutor** connects Claude or ChatGPT through [Tutor Settings](#who-writes-your-lessons). **Build a lab** shows the target chapter and an editable request. Only **Ask** sends the request and source material. This uses your plan, or is billed separately if you signed in with an API key. Practice history stays out of the request.
- Ask a paper to distinguish rival explanations, a book to compare two design choices, or a repository to trace a failed condition. When supported, **What if…** jumps to the first changed step. This is a hypothetical trace. Cadence never executes the imported code.
- Open **Why this choice?** to see the constraint, alternative, trade-off and use. A history excerpt appears only when the tutor supplies matching source text. Feedback can differ for each choice. A tutor can return just an animation if it cannot make a usable exercise. Find saved work under **Lessons → Your questions**.

### Check coverage

Open **Check coverage** on the practice map or in a lesson. The map checks the edition. The player also compares the selected lesson with the whole imported source, even when the lesson was only about one chapter.

| Check | What to inspect |
|---|---|
| PDF or paper | The list opens at the first page that the lesson cites, and **Only flagged rows** hides the rest. Expand a page. Compare its embedded lines with the extracted page text and narration script. Open the original page to inspect gaps, equations, tables and scans. |
| Tutor lesson | Compare the cited passage with the scene narration. Check missing numbers, conditions, uncertainty and exceptions. A paraphrase can trigger a warning. Review uncited passages too. |
| Repository | Expand a file to see lines without primary anchors. Open the snapshot at a cited line to check the reasoning. The report excludes files outside the import. |

**Unmatched** means the check could not confirm a whole line. A word wrapped after a hyphen and common character variants such as `…` and `...` can match. **Check cell order** means all the text is present but two side-by-side cells changed places. Use the original page to read the table. **Watermark omitted** identifies an imprint intentionally skipped in the hand-made Evals course. Neither counts as an unexplained page-text gap. Narration has its own count, including lines skipped for visual stops.

The line count compares the original script. Added explanations and on-demand excerpts are listed separately. An explanation can teach what a diagram shows without quoting any of its labels.

**Already have the book?** Open **Check coverage** in the Mac app. If the edition predates line reports, Cadence compares the saved PDF, page text and narration locally, once per open edition. Reopen the edition to refresh that report. It stays in memory and leaves your progress in place. Older editions lack per-page OCR details. A passage spanning pages or a visual prompt can appear as an extra gap. If the source is missing or unreadable, the panel still offers the saved page images and text.

**A text match cannot prove that a concept was taught correctly.** Check coverage looks at the source and lesson scenes. Tutor exercises are outside that check. Verify assumptions, values, steps and answers against the original. An image or scan may contain information absent from the PDF text layer. Rearranged columns or changed spacing can also cause gaps.

## Animated lessons

A voice explains a picture as it builds up. The picture fits what is explained: a program runs line by line, a queue fills and empties, a formula is rewritten step by step, an argument loses the reason that was refuted. Use the sliders and try predicting each outcome. Lessons concentrate on selected ideas and can miss important details.

Lessons are written by your own Claude or ChatGPT account, so they are off until you choose one.

1. Open **Cadence → Tutor Settings** and pick **Claude** or **ChatGPT**. Cadence uses the helper that comes with the Claude or ChatGPT desktop app and its sign-in. This uses your plan, or is billed separately if you signed in with an API key. Cadence itself needs no key. If you are not signed in yet, press **Sign in via Terminal**. **Model** can stay on **Default** (see [Which model](#which-model)).
2. In a book, press **Create** beside a chapter in **Lessons**, or use the button below the passage. Both make one animation for the entire chapter, wherever you are in the audio.
3. Press **Watch** or **Continue**. The dark button in the list is the lesson to watch now. The line below the picture has a piece for every scene: point at it to read its title, click it to go there. **?** marks a question, a slider marks a lab. **Scene 3 of 12** opens the scenes as a menu, where **Near your audio** marks the one closest to the passage you are listening to.

If Cadence says a lesson was updated while loading, select it again in **Lessons**. This opens the saved replacement without asking the tutor to write it again. If a saved lesson file is damaged, Cadence keeps it under a name ending in `.damaged` and offers to create the lesson again.

**Prepare an existing book.** In **Lessons**, choose **Create everything** or create just the missing chapters or deep dives. If the overviews are ready, choose **Create remaining deep dives**. Confirm the count and tutor. **Keep studying** leaves the job running. Cancel whenever you like. Up to four lessons are written at a time, six on a Mac with 16 GB or more. Each finished lesson is saved and skipped next time. For more than 400 lessons, keep the book open for successive batches. When your plan’s limit is reached or your sign-in has expired, Cadence starts no further requests and says which it was.

**Jump to a topic.** Click the name of the lesson at the top to see the chapter and its deep dives with their pages. **This scene** marks the part linked to the scene’s source. Select **Overview** to resume the chapter. During listening, a saved deep dive appears beside the chapter button.

**Go deeper** shows the full list for that chapter. You can create its missing parts together. Short chapters already fit in one lesson, so **Go deeper** offers an editable question about the scene. Press **Ask** to send it.

**Your old lessons stay available.** A lesson that covered a whole chapter is already its chapter animation. Each older part keeps its own place and quiz answers. Any other earlier book lessons appear under **Saved lessons**. No reimport is needed.

| Key | Action |
|---|---|
| Space | Play and pause, or go on |
| ← → | The sentence before and after |
| ↑ ↓ | The scene before and after |
| 1 2 3 | Choose an answer |
| M | Voice on or off |
| C | Text below the picture on or off |
| T | The whole text, with a search |
| F | Cinema: only the picture and its text |
| D | Read the exact details aloud (walkthroughs) |
| Return | At the end, start what comes next |
| ? | These keys |
| Esc | Leave the cinema, then the lesson |

The lesson waits when it is your turn:

| In the picture | What you can do |
|---|---|
| A question | Choose an answer |
| Sliders | Move them and see what follows. Some pictures also have a button that lets time run |
| A **?** in place of a value | Guess what the program has worked out, then click it |

It does not wait at these, but you can pause and try: drag the line across a crowd of dots to count both sides, drag the dot along a curve, choose any two sizes on a scale to compare them, or click a part of an argument to see what still stands without it.

**Read instead of watching.** **Transcript** shows the whole text beside the picture. Click a sentence to go there, or search for a word. With the voice off, Space or a click on the sentence below the picture shows the next one.

**Cinema** leaves only the picture, its sentence and a thin line. Move the mouse or press a key to bring the controls back.

**The end of a lesson** lists what you should now be able to explain. **See it again** plays a scene and returns to the end. The large button is the next step. A finished lesson asks its questions again when you watch it once more. Your first answers are kept.

**How a book is taught.** **Lessons** says, for example, *Taught as Computer systems* or, for a book about two fields, *Taught as Medicine with Statistics and data*. Cadence guesses this on your Mac from the words of the book, and teaches in a general way when it is not sure. For a repository, your choice only says what the code is about. **Change** picks another way for lessons written from then on. **Write it again…** in the ⋯ menu of a saved lesson writes it anew. The old one stays until the new one is ready. Then your place and your answers in it are gone. What you said about it in your own words stays.

**Check the source.** The button at the top of each scene names the page it rests on and opens it. **Hear the original** in the ⋯ menu beside it takes you to that passage in the audio course. Cadence looks up every scene in the book. A scene it could not find is marked *not found in the text*: treat it with care. If numbers or code in a scene are not in the book, a line beside the button says so.

Lessons on a book with program code show its listings. Cadence looks up every line in the book. A PDF does not keep indentation, so the tutor restores it. Check the page before you copy code.

**Ask a question.** Press **Ask** in a lesson or in the list. The answer comes back as a short lesson of its own and is kept under **Your questions**. Cadence also looks for the words of your question in the other chapters.

Lessons do not count as listening. Your coverage and tests work as before, so you can watch a lesson first and then listen, or the other way round.

## Tests

Each chapter has three choices and one explanation in your own words. A wrong choice leads to a short follow-up.

For the explanation, choose **Record answer** or type. Check the transcript before **Check answer**. Cadence looks for three ideas, asks about missing ones, then gives you a new case. After two misses you can move on, and the question returns tomorrow. Answers you get right on your own return after three days, then after 7, 16, 35, 90 and 180.

Practicing again before a question is due does not postpone it. **Review tomorrow** keeps your draft, also in a chapter test. **Try again** keeps your last result until you finish the new attempt.

If Cadence cannot turn a recording into text, it keeps the recording until you leave the question. **Transcribe again** tries once more.

**Try an offline case** replaces grading with choices. It needs no microphone or AI. The result counts it apart from explanations in your own words.

### Better questions

The questions that Cadence makes while it imports a PDF each come from one sentence, so many only ask for a detail. **Write better questions**, above the list of tests, and **Get better questions**, at the start of a test, offer what can do better:

- **Let Claude write them**, or ChatGPT, is there once you have [chosen a tutor](#who-writes-your-lessons). It reads each chapter and writes a whole test: why something happens, what follows from it, something to explain aloud and a new case to decide. After a wrong choice it asks about the same idea in a simpler case. The final test connects the chapters. A test takes about a minute and counts as usage, like a lesson. If you stop, the finished tests are kept.
- **Let this Mac write them** is there for a book from an earlier version of Cadence, and for one that Apple Intelligence did not answer about in full when it was imported. It replaces only the weak questions. Nothing leaves this Mac.

You can go on reading meanwhile. Tests with an answer, an explanation or a review stay as they are, and so do those of a tutor. Each question with choices says whether it was **Written by Claude** or **Made on this Mac**. A chapter that is only a title or a picture keeps its test, because there is no text to ask about. Either can be wrong, so it also names the page to check.

## Repositories

- **At a stop,** predict the hidden line, then press Space for the explanation.
- **Files** searches by path or symbol, and **Search inside files** finds any text in the snapshot. **Links** shows which files a file imports and which import it, as far as Cadence could match them. Dynamic calls are not resolved.
- **Practice file** asks you to recall a name in context. **Resume practice** takes due files first.

Changed code creates a new edition, so old bookmarks still point at the lines you studied. Your file practice comes along for files that did not change. For vLLM, Cadence adds hand-written chapters when the expected code is present.

### A walkthrough of the whole project

Hearing code read aloud only goes so far. A walkthrough shows how everything fits together, in chapters you watch: the big picture, a few journeys that follow a request from start to end, then each part. Choose who explains it when you import the project, or press **Create walkthrough** in **Lessons** later.

- **Essentials** covers the core of every part. A small project takes five to ten minutes to write.
- **Thorough** sends every file that fits, with several chapters for a large part. A large project can take half an hour or more. A very large one does not fit. Cadence says how much of it does before anything is sent. Import one of its folders to cover all of that folder.

You can watch each chapter as soon as it is ready. If your plan's limit is reached, press **Try the missing chapters again** later: finished chapters stay as they are, except that a journey is told again once a missing part on its way is there. If the limit comes in between, the button is **Try 1 chapter again**. If the project comes out divided differently, Cadence keeps the chapters you have and says how to start over. Another tutor, or another depth with **Change depth**, starts from the beginning and replaces the chapters. Cadence says so first.

**The map stays the same.** Every part keeps its place in every chapter, and only what is being explained lights up. Click a part to see what it calls, what calls it, its files and its chapter.

**Easy first, exact when you want it.** The voice uses plain words. **Exact details** shows the real names, limits and edge cases of a scene, and D reads them aloud.

**Honest about reasons.** A scene that says why something was built that way also says how it knows: from a commit, from a comment in the source, or worked out by the guide with nothing written to confirm it.

**See what was left out.** The button below the chapters shows how much was read. It lists the files that were not read, cut short, or passed over with a reason, and the scenes without proof.

### Single lessons

With a tutor chosen (see [Animated lessons](#animated-lessons)), a repository has three more ways in:

- **The map.** A single lesson that shows the main components and follows real actions through them, one call at a time. A quick start when you do not need a whole walkthrough.
- **A lesson for each area,** on the role of that folder and how its main pieces work.
- **Explain file,** in the file viewer, walks through one file from top to bottom.

Every box, arrow and highlighted line links to the place in the source it describes. The code shown in a lesson is copied from your snapshot, never retyped by the tutor, and the line numbers are looked up again before a lesson is saved. Claude can open any file of the snapshot while it writes. ChatGPT gets the files Cadence picks, so for a large repository Claude gives the better map.

## Who grades your answers

Open **Cadence → Examiner Settings** (⌘,).

- **Apple** (default) grades on this Mac. If Apple Intelligence is off, or macOS is still preparing it, Cadence says what to do.
- **ChatGPT, Claude, Gemini, Grok** are online. Pick **After Apple declines** or **Every answer**. Only the second works while Apple Intelligence is off, because then nothing is declined. Claude and Gemini use an installed command-line helper or an API key. ChatGPT uses the Codex helper inside its desktop app. Grok needs a key.
- **Model** lists what the provider offers (see [Which model](#which-model)). With an API key, enter the key first and then choose a model.

Online grading sends the question, the criteria and your answer. For a PDF these can include short passages of the book, and for a repository they can include code. Audio, the PDF file and your history are never sent.

## Who writes your lessons

Open **Cadence → Tutor Settings**. **Off** is the default, and nothing is sent anywhere.

With **Claude** or **ChatGPT**, pressing **Ask** for a question or lab, **Create**, **Start** for a walkthrough, or **Study** with a guide chosen in the import sheet, sends the requested chapter text, selected passage range or repository files to that provider through its own helper and sign-in. A question or lab about a book also sends up to 24 passages from its other chapters, and a deep dive sends the title, summary, opening and scene titles of the chapter's overview. **Let Claude write them** for the [tests of a book](#better-questions) sends the text of every chapter whose test you haven’t begun, or parts from all of it if it is very long, and for the final test what the other tests explain. Its terms and data policies apply. The work counts against your plan's usage, or is billed separately if you signed in with an API key. Your notes, answers, audio and the PDF file are never sent.

Whole-book creation includes unfinished chapter animations and deep dives. Choosing chapters alone skips the deep dives. Both skip the automatically generated opening cue. Long chapters may need several requests to gather excerpts and then build the animation.

A walkthrough also sends the messages of recent commits, without names or addresses. **Study** keeps your choice of Claude or ChatGPT, and of the model, in Tutor Settings, and **Cancel** changes nothing. While another tutor is still writing lessons, the import goes ahead but the walkthrough may not start. Start it later from **Lessons**.

A tutor can only read. It gets no tool that writes, runs a command or goes online. For a repository, Claude may read a temporary copy of the snapshot and no other folder.

## Which model

Tutor Settings, Examiner Settings and the sheet that imports a repository have a **Model** menu. Cadence has no list of its own. It asks the provider each time the menu is shown, so a new model appears as soon as the provider offers it to your account. Asking sends nothing of yours and uses none of your allowance.

- **Default** is what the provider recommends. Its name is shown beside it, and it changes when the provider changes it.
- For Claude, the models at the top, such as Opus, move on to the next version by themselves. The ones under **Earlier versions** stay as they are.
- **Other…** takes a name that is not on the list. It is also the way to choose when the list cannot be loaded.

A larger model usually explains better, takes longer and uses more of your plan. The window that shows a walkthrough being written names the model that writes it.

## If your progress can’t be read

Your place, notes and answers for each book are in `progress.json`. If that file is damaged or locked, Cadence says so when the book opens. It saves nothing and leaves the file alone until you choose:

- **Try again** after you have put back a copy from a backup such as Time Machine. **Show file** opens the right folder.
- **Start over** renames the old file and begins with empty progress.

## If a book is incomplete

If a file of an edition is missing or damaged, for example because a copy to another Mac stopped half way, Cadence names the file and says how to get it back. Importing the same PDF again adds everything that is missing, also single page images. Your progress is in a file of its own and stays as it is.

The questions are in four files that belong together: `tests.js`, `rubrics.js`, `repairs.js` and `cases.js`. If one is lost, Cadence makes all questions again. The files that are left stay in the folder with the date in their names. Your answers to the old questions are kept in `progress.json`, but no longer count. The book tells you so when it opens.

`book.js` is different. Your place, answers and lessons count the passages in that file, so without it Cadence makes the book again and starts at the beginning. Your old progress, lessons, listening notes and questions stay in the same folder with the date in their names, and the book tells you these names when it opens. If you get the old `book.js` back, replace the new one with it and give those files their old names.

The importer does not repair the hand-made Evals edition. Cadence shows the command that does.

It does not repair a repository either. Get the folder of the edition back from a backup. If you have none, move that folder to the Trash and import the repository again. Your progress, lessons and recordings are in the folder too, so you then start at the beginning.

If the missing file is `meta.json`, the library lists the book as **Unreadable edition** and does not open it. Get the file back from a backup, or import the same PDF again. That keeps your progress, lessons and recordings.

## Privacy

- Recordings are temporary. Each is deleted as soon as it has become text, or when you leave the question.
- Your answers and notes are stored as plain text in `progress.json`.
- A repository import skips files that usually hold secrets, such as `.env` and key files, and any file with a private key in it, except source code, where the tests of real projects keep throwaway keys. **Help** counts what was left out and why, and names the first 200 files. No filter catches every secret.
