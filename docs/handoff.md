# Messages between the apps

The apps never read each other's data. When you press Send, one app writes a small JSON file into the other app's inbox folder. The other app shows it the next time you open its Shared inbox, and you decide whether to keep it.

There is no server, background process or clipboard use. The two implementations are short and worth reading:

| File | Used by |
|---|---|
| [`shared/Handoff.swift`](../shared/Handoff.swift) | Cadence, Voice to Work, Chief of Staff, Personal Memory Engine |
| [`apps/overnight/src/handoff.py`](../apps/overnight/src/handoff.py) | Overnight |

## Who sends what

```
Cadence, Voice to Work ──> Chief of Staff, Memory
Chief of Staff         ──> Memory, Overnight
Memory                 ──> Chief of Staff
Overnight              ──> Chief of Staff, Memory
```

The longest path uses all of them. A passage from Cadence and a spoken draft become one idea in Chief. Chief sends the goal to Overnight. The verdict returns to the idea, and Chief sends it on to Memory, where you can find it again together with the links to its sources.

| Sender | `origin` in the message | Inboxes | Content |
|---|---|---|---|
| Cadence | `Universal Cadence` (books) or `Codebase Cadence` (repositories) | `chief`, `memory` | The passage or code excerpt you see, with a link back to it |
| Voice to Work | `Voice-to-Work` | `chief`, `memory` | The reviewed draft. The recording and the transcript stay behind |
| Personal Memory Engine | `Personal Memory Engine` | `chief` | One search result, with its links |
| Chief of Staff | `Chief of Staff` | `memory` | An item or an experiment's verdict |
| Chief of Staff | `Chief of Staff` | `overnight` | One line that states what to speed up. Never code or test files |
| Overnight | `Overnight Engineering` | `chief` or `memory` | The verdict of a finished run, with its run ID |

## Where messages are

```
~/Library/Application Support/Cadence Handoffs/
    chief/       <id>.json
    memory/      <id>.json
    overnight/   <id>.json
```

A file in a folder is a message that nobody has accepted yet. The folders are created on first use and only your Mac user may open them (mode 700). The files are plain text and not encrypted.

## The format

```json
{
  "version": 1,
  "id": "0b0f9a52-3c0e-4c53-9b8e-5d7d6f1f2a10",
  "origin": "Codebase Cadence",
  "destination": "chief",
  "project": "Symbol lookup",
  "location": "Sample · core.py line 3",
  "text": "A set alone loses duplicate positions.",
  "date": "2026-01-02T03:04:05Z",
  "moment": "cadence-moment://read/curated/0/752003d34a3ac5842a",
  "moments": ["cadence-moment://read/curated/0/752003d34a3ac5842a"]
}
```

| Field | Needed | Meaning | Rule |
|---|---|---|---|
| `version` | yes | Version of this format | `1` |
| `id` | yes | Identity of this message | A UUID in lower case. The file is called `<id>.json` |
| `origin` | yes | Name of the sending app, shown to you | 1 to 320 characters, no control characters |
| `destination` | yes | The inbox it belongs in | `chief`, `memory` or `overnight`, the same as its folder |
| `project` | yes | A label you choose, used to group items | As `origin` |
| `location` | yes | Where the text comes from, for people | As `origin` |
| `text` | yes | The message | Not blank, at most 16,000 bytes of UTF-8 |
| `date` | yes | When it was sent | ISO 8601 in whole seconds, such as `2026-01-02T03:04:05Z` |
| `moment` | no | Link to the passage in Cadence | See below. Always the first entry of `moments` when both are present |
| `moments` | no | All links, when an idea combines several sources | At most 8, no duplicates |
| `parent` | no | The Chief item that a goal or verdict belongs to | A UUID in lower case |
| `runID` | no | The Overnight run that produced the text | 10 characters, `0-9` and `a-f` |

A file may be at most 64,000 bytes. Unknown extra fields are ignored.

**Links** look like `cadence-moment://read/<edition>/<cue>/<audio id>`, with `/pdf/<page>` or `/file/<number>/<line>` at the end when one page or line was shared. macOS opens Cadence for such a link, and Cadence asks before it moves to the passage.

**Reports** are found through `runID`: Chief and Memory open `apps/overnight/runs/<runID>/brief.html` in this repository. If you delete or archive the run, the message keeps its text but the report no longer opens.

### Stricter rules for `overnight`

A goal must be a single line of at most 240 characters, and its `origin` must be `Chief of Staff`.

## What happens to a message

1. **Send.** The app writes the file under a hidden temporary name and then renames it, so a reader never sees half a message. An existing ID is never overwritten.
2. **Review.** The receiving app lists the files that pass every rule in the table. It leaves the others alone and tells you that some could not be read.
3. **Keep.** The app saves the item in its own data first and deletes the inbox file second. If the save fails, the message is still there. If the app stops between the two steps, the same ID arrives again and is recognised.
4. **Discard.** Chief and Memory move the file to the Finder Trash. `./oe discard` deletes a goal for good.

From then on the copies are independent. Editing or deleting an item in one app changes nothing in another.

Details that matter when you change something:

- Chief stores the message ID as the item's ID, or in `sourceIDs` when you combine several. Memory stores it as `handoff-<id>`. That is how both recognise a repeated message, even after you edited or completed the item.
- Undo in Chief writes the original message back into the inbox.
- Overnight derives the ID of a verdict from the run and the destination, so a retry is the same message. `./oe share ID chief --again` sends a separate copy on purpose.
- Chief offers **Attach to idea** only when `origin` is `Overnight Engineering`, `runID` is set, `parent` is one of its items, and the links are the same as that item's.
- Chief suggests the text of a `Voice-to-Work` message as the goal when you combine sources.

## Safety

- **A message can never start anything.** It is shown as text. A goal in the `overnight` inbox becomes a queued run only after you pick a project and a test file, and it runs only after you type `RUN` or use `--approve`.
- **Nothing is sent without you.** Each message leaves through a dialog that shows its text. The one automatic message is a verdict, sent to the app that you chose when you approved the run.
- **Do not trust `origin`.** Any program running as you can write into these folders. The rules above keep a bad file from breaking an app, but they do not prove who wrote it.
- **Files must be ordinary.** Symbolic links, hard links, other users' files and folders that others can open are refused.
- **Check the text for secrets** before you send. The inbox is not encrypted, and the copy stays in the other app until you delete it there.

## Change it

### Add a sender

In a Mac app, compile `shared/*.swift` into it, as the `build.sh` of the other apps does. Then call one function, which shows the dialog, validates and writes:

```swift
let receipt = Handoff.compose(
    origin: "My App", location: "Where the text comes from", text: text, project: "Inbox")
// nil if the person cancelled, else a sentence to show
```

From anything else, write the file yourself. This Python program is complete:

```python
import datetime, json, os, pathlib, uuid

inbox = pathlib.Path.home() / "Library/Application Support/Cadence Handoffs/chief"
for folder in (inbox.parent, inbox):
    folder.mkdir(mode=0o700, exist_ok=True)
message = dict(
    version=1, id=str(uuid.uuid4()), origin="My script", destination="chief",
    project="Inbox", location="Terminal", text="Something to plan",
    date=datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"))
temporary = inbox / ("." + message["id"])
temporary.write_text(json.dumps(message))
os.rename(temporary, inbox / (message["id"] + ".json"))
```

If the message does not appear in the app, one of its fields breaks a rule in the table.

### Add a receiver

1. In `shared/Handoff.swift`, add the inbox name in `directory`, `suggestions` and the `names` of `compose`. In `compose`, also choose which app the "Open the receiving app" checkbox opens, and add that app to `shared/Repository.swift`.
2. In `apps/overnight/src/handoff.py`, add the name to `DESTINATIONS`. If verdicts may go there, also add it to the `choices` of `draft` and `share` in `main.py` and to the questions in `review_experiments.py`.
3. In the new app, call `Handoff.pending("name")` to list messages, save the one that the person keeps, and only then call `Handoff.acknowledge("name", id)`. Store the ID with the saved item and check for it, so that a repeated message is not kept twice. `apps/memory-engine/src/core/KeepShared.swift` is the shortest example.
4. In the apps that should send to it, add the name to `targets` in their call to `compose`.

### Change the format

- **A new optional field** keeps version 1. In `Handoff.swift`, give it a default and add its rule to `validate`. In `handoff.py`, add the rule to `read_draft`, and to `share_verdict` if verdicts should carry it. Add a row to the table above, and tests to `apps/overnight/tests/test_handoff.py` and `tests/integration/message-flow.test.js`. Check that both languages accept the same values: Swift reads `2.0` as a whole number. Apps built earlier ignore it.
- **A new required field or a different meaning** needs version 2. Accept both versions for as long as old messages may be waiting.

Rebuild every app after changing `shared/`, because each contains its own compiled copy.

### Test it

```sh
tests/integration/run.sh
```

It takes a goal through all the steps with the real message code, planner scripts, library and benchmark runner, in a temporary folder. It also checks failed saves, repeated messages, Undo, lost deliveries, and that the Swift and Python code agree about links. It does not show the Share dialog. After changing `compose`, send yourself one message from each app.
