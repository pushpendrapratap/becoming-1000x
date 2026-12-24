# Measurements

Use these numbers to notice when a change makes something worse. They are from one Apple M1 Mac and generated voices, not
real speech. `./test.sh speech` prints the same figures for your Mac.

Times start with an audio file on disk and end with a finished draft.

| 22 December 2026, idle Mac | Median time | Wrong words, English | Wrong words, mixed clip |
| --- | ---: | ---: | ---: |
| English · Fast (`base.en`, CPU) | 0.40 s | 4 of 83 | not for Hindi |
| Automatic (`large-v3-turbo`, GPU) | 1.42 s | 5 of 83 | 3 of 17 |
| For comparison: Cadence's English script | 1.10 s | 4 of 83 | 13 of 17 |

- The first draft after a pause also loads the model: about 3 seconds for Automatic.
- A busy Mac changes everything. Medians between 0.4 and 1.1 s (fast) and 1.4 and 2.0 s (Automatic) are normal. One cold
  start during a compile took 33 seconds.
- A 157-second import took 61 and 82 seconds and lost nothing.
- Two test clips (`bug` and `mail`) were generated again on 24 December with newer versions of the same voices. A run on
  a busy Mac then gave 3 of 83 (fast) and 2 of 83 (Automatic), so compare error counts only with runs after that date.

## What the testing changed

- **Why the large model.** A fast wrong transcript costs more time to repair than the extra second. A smaller multilingual
  model got stuck repeating a Hindi vowel sign.
- **Why the short audio window stops at nine seconds.** It is faster, but on longer clips it produced looping text. A
  result that repeats itself is decoded once more with the full window (`Speech.decode`).
- **Why Refine is optional.** Apple's model invented a dictation feature, lost the word "tomorrow" and marked open tasks as
  done. The checks in `Rewrite.swift` come from those cases. It still adds details nobody said.
- **What still goes wrong.** "Bug report" is often heard as "Berg Report" (the rules accept both). Short polite words such
  as "Um, can we" and "Thanks" can disappear, which changes the tone of a message.

Not measured: real voices, noise, and whether the app saves time in daily work.
