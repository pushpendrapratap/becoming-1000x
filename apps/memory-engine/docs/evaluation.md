# How good are the answers?

Short version: the search finds the right passage most of the time, offers it as an answer about two times out of three, and is sometimes wrong. Treat every answer as a quote to check.

All notes and questions here are invented, mostly by an AI model. They are small journals of 8 to 12 lines. Nobody has measured the app on a real library, on long documents or against questions written by people.

## Latest result: Checked 2.1

Twelve new journals with 12 sentences each. Every sentence has one question it answers and one similar question that nothing in the journal answers. The search code was finished before the questions were written, and was not changed afterwards.

| Mode | Right quote, of 144 | Wrong quote | No answer | Unanswerable declined, of 144 | Unanswerable but answered |
|---|---:|---:|---:|---:|---:|
| Keywords | 65 | 42 | 37 | 0 | 144 |
| Classic | 33 | 0 | 111 | 120 | 24 |
| Semantic 2.0 | 99 | 6 | 39 | 131 | 13 |
| **Checked 2.1** | **99** | **6** | **39** | **132** | **12** |

- **Checked barely improves on Semantic 2.0.** On new questions it caught one more unsupported answer and lost no correct one. On questions known during development it caught 35 of 36. That improvement did not carry over. One case is no statistical evidence (McNemar p = 1), and zero losses in 99 still allow a true loss rate of up to 3%.
- **Semantic is the real gain.** It listed the right quote among the first three results for 136 of 144 questions, Keywords for 68.
- **What still goes wrong:** a number that belongs to something else (a print run taken for the number of preorders), and a statement about a first test taken as proof about a later change. The citation always points to real text, so a working link does not mean a correct answer.
- **A simpler idea was worse.** Accepting only answers with a reader margin of 5 or more left 63 correct answers and 5 unsupported ones.

To read every wrong answer: `grep -E 'WRONG|FALSE' tests/expected/checked-3-release.txt`

## Earlier releases

Each was tested once on new questions. After that the questions were used for tuning the next version, so today's scores on them can be better than these and prove little.

| Release test | File in `tests/questions/pairs` | Result at the time |
|---|---|---|
| Classic, 20 + 20 questions | `classic-3-release` | 5 right, 0 wrong, 17 declined. Keywords: 10, 3, 1. Unfamiliar wording was the main weakness |
| Semantic 2.0, 24 + 24 questions | `semantic-2-release` | 15 right, 1 wrong, 17 declined. Classic: 8, 0, 17. Keywords: 10, 9, 0 |

For Semantic 2.0 against Keywords the difference was 5 questions won and 0 lost (McNemar p = 0.06), against Classic 7 and 0 (p = 0.016). With 24 questions, the true rate of right answers could be anywhere from 43% to 79%. Of 14 paraphrased questions it answered 5, of 10 direct ones all 10.

These releases took more than one attempt. Semantic 2.0 first got 14 of 24 right on `semantic-1-first-trial` and was then tuned on it. Two attempts failed before Checked 2.1 passed its test. `checked-1-pilot` showed no improvement (10 unsupported answers before and after). `checked-2-second` went from 14 to 11 but lost a correct answer.

## How it was measured

- For each round, a language model in new, separate chats wrote the journals, questions and answers. It saw neither the code nor earlier results. Every line it delivered was used.
- An answer counts as right only if the first quote offered is the expected line of the expected file, contains the expected words and is really there when the file is reopened. A right quote that is only listed as a lead counts as "missed".
- For an unanswerable question every offered quote is wrong. Keywords always offers its best match, so it looks worse here than it feels in use.
- The app is told which project to search. Finding the right project was not tested.
- Questions about the same journal are not independent, so the error margins above are optimistic.

Speed on the development Mac (Apple silicon, macOS 27, small libraries): a question takes about 10 ms in Classic and 30 to 60 ms in Semantic and Checked, and up to about 200 ms in slow cases. The first question after launch takes about half a second while the models load. Indexing took 11 to 23 seconds for 1,000 lines. Each passage adds about 4 KB to the saved library.

## Rerun it, or add questions

Use a checkout with Memory closed. The test and the app need exclusive access to that folder.
`./test.sh restore` checks conflicting writers and recovery without loading search models.

`./test.sh full` asks all 949 questions in all four modes and compares each answer with `tests/expected`. The columns in those files are Keywords, Classic, Semantic 2.0, Checked, the question, and Checked's reason if it withdrew an answer.

The question files have two formats:

- **`pairs/*.psv`**: one line per passage, `project|passage|question|words of the answer|unanswerable question`. The passages of a project form its notes, in this order.
- **`*.json`**: questions about folders of files. `demo.json` uses `resources/demo`, `workshops.json` uses `tests/notes`. An empty `expect` means the notes do not contain the answer.

Add a line or a new `.psv` file, run `./test.sh record`, and read the new lines in `tests/expected` before you commit them. To judge a new version honestly, write new questions after you have finished the code. Good scores on the questions here only show that nothing got worse.

## What was left out of this repository

The development folder also had frozen source copies, logs of each first run, the prompts for the question writers and two comparisons that the app does not use (BM25 ranking, and ranking without judging). They were not carried over. The numbers for past releases, failed attempts, the margin of 5 and the statistics above come from that record and cannot be recomputed here. The table for Checked 2.1 can.

When the code moved here, every verdict and first citation was compared with the original program and was identical.
