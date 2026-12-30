# What the planner must do

These cases were written before the planner. `tests/rules.test.js` and `tests/page.test.js` check them with made-up data.

| Case | Expected |
|---|---|
| Tuesday, 09:00–17:00 | Prepare the pilot handoff before the 10:30 call. A minor item with an early target must not outrank it. Show the open decision and the unanswered promise. Keep ideas out of commitments. |
| Tuesday, after a failure | At 09:40 a failed overnight check must be diagnosed before results are shared. Start with the diagnosis. Keep finished work and the locked priority. Explain what moved. Importing the same file again, or adding an unrelated note, moves nothing. Undo restores the exact plan. |
| Travel in New York | Convert UTC and named-zone invitations across a clock change. Merge overlapping events and keep buffers on both sides. Finish a prerequisite in time for a firm delivery, even when a more attractive task competes. |
| Too much work | Show the missed deadlines. Blocked work cannot start. Repeats count once, and cancelling removes an item. An old report alone cannot justify a recommendation. |
| Interruption | Add a last-minute meeting. Keep finished work, locks and protected time. Move the rest and say why. |
| Empty or hostile input | Invent nothing. Pasted text and markup stay plain text. Report unsupported calendar data. Personal starts empty and is stored separately. |
| Switching workspaces | If loading, planning or saving the selection fails, keep the previous plan, Undo and open dialog. A retry must show the same workspace that reopens on launch. |

## Measured results

The test compares the planner with a plain rule, "earliest stated time first", on the same input. A miss is an open firm
deadline without a finished slot in time.

| Case | Planner starts with | Plain rule starts with | Misses, planner / plain | Minutes planned, each |
|---|---|---|---|---|
| Tuesday | Pilot handoff | Recall cards | 0 / 0 | 180 |
| After the failure | Diagnosis | Recall cards | 0 / 0 | 175 |
| Travel | Outline | Pitch | 0 / 1 | 140 |
| Interruption | Pitch | Pitch | 1 / 1 | 110 |
| Too much work | Pitch | Pitch | 2 / 2 | 110 |

The test also tries 240 generated days with one prerequisite, one firm delivery and one competing item. A separate
search shows that 182 of them can be solved. The planner missed none of those, and the plain rule missed 62. The days were
built to stress this one pattern, so they say nothing about everyday productivity.

Not measured: how long a real morning takes, how quickly a person understands the brief, and whether the plans help in
real life.
