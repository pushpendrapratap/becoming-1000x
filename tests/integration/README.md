# Tests between the apps

```sh
tests/integration/run.sh
```

They follow a question through all the apps with the real code of each one, in a temporary folder. Your inboxes, libraries and run history are not touched, and no window opens. [docs/handoff.md](../../docs/handoff.md) describes the messages.

| File | Job |
|---|---|
| `run.sh` | Compiles `MessageTool.swift` and runs everything |
| `message-flow.test.js` | The two stories: one note, and three sources combined. Also checks that Swift and Python accept the same links |
| `launcher_test.py` | Answers the questions of `Review Experiments.command`, with typing mistakes. Runs on its own too |
| `planner-page.js` | Runs Chief's planner scripts in Node, with just enough of a page |
| `MessageTool.swift` | A small command around `shared/Handoff.swift` and Memory's library |

## What they use from each app

| App | Real code | Not covered here |
|---|---|---|
| Cadence, Voice to Work | Message format and link rules | Reading the page, speech and their buttons |
| Chief of Staff | All planner scripts, through `apps/chief-of-staff/tests/load-planner.js` | The window and `Bridge.swift`. `openChief` in the test answers in its place |
| Overnight | `oe`, `Review Experiments.command` and the sandbox | Nothing |
| Memory | `src/core/`: keep, save, reload, search | The window and the language models |

The Share dialog is not covered either. After you change it, send yourself one message from each app.

## When a test fails

- **`Unsupported operation`**: the planner asks the Mac app for something new. Add it to `openChief`.
- **An error in `planner-page.js`**: the planner reads its page in a new way. Add that to the stand-in.
- **A compile error in `MessageTool.swift`**: `Handoff`, `Library` or `Library.ask` changed. Fix the call there.
- **`adopt` was expected**: the benchmark timings are real. Try again when the Mac is less busy.
