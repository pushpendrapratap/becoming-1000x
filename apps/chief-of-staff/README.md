# Chief of Staff

A daily planner for the Mac. It holds your tasks, decisions, waits and ideas, and it fits the work that is ready into
the free time between your meetings. It says what to do first and why. It works offline and sends nothing over the
network.

## What it does

- **Brief** shows the first action, what needs attention and the day plan.
- **Plan** lists every item. Open one to change its estimate, deadline, prerequisites or priority lock, or to protect
  an exact start time.
- **Review** closes the day: mark things done, carry or drop them, and see tomorrow's first action.
- **Focus** shows one item with its time budget. Time running out never marks work as done.
- **Shared inbox** receives items that you send from Cadence, Voice to Work, Overnight or Memory. You decide whether to
  keep an item as an idea, plan it, combine several, or attach an experiment result to its idea.

There are two workspaces. **Demo** is a made-up Tuesday with a fixed clock, for trying things out. **Personal** starts
empty and uses the real time. Shared inbox works only in Personal.

Switching first loads and plans the target, then saves the selection before showing it. If either step fails,
the old workspace stays open. A missing workspace starts fresh. An empty or unreadable file needs repair
or a private backup before you can open it.

## Run it

```sh
./build.sh                      # needs only Apple's Command Line Tools
open "Chief of Staff.app"
```

The first build can take a minute or two, because Swift prepares its cache. Later builds take seconds.

The first launch opens Demo. Click **Demo ⌄ → Personal workspace** for your own day, then:

1. Press **S** and check working hours and time zone.
2. Press **I** to import a calendar export (.ics), if you have one.
3. Press **C**, enter one goal and paste one thought per line, such as `I promised Mira the checklist 30m` or
   `Waiting for the test roster`. Check the guessed types before saving. Unclear lines stay notes.

| Key | Action | Key | Action |
|---|---|---|---|
| B, P, R | Brief, Plan, Review | S | Settings |
| F | Start or reopen focus | U | Undo, up to six steps |
| C | Capture | Esc | Close a panel |
| I | Import a file | ? | Show the shortcuts |

## Where things are

| File | What is in it |
|---|---|
| `build.sh`, `test.sh` | Build the app, test it |
| `src/ChiefMain.swift` | Starts the app |
| `src/App.swift` | The window and menu |
| `src/Bridge.swift` | Answers the page's requests: file picker, speech, clipboard, Shared inbox, opening other apps |
| `src/WorkspaceStore.swift` | Reads and writes the files in `.chief-data` |
| `src/bundle.py` | Joins the planner files into one `index.html` |
| `src/planner/page.html` | The page, and **the only list of planner files in load order** |
| `src/planner/style.css` | All styling |
| `src/planner/rules/time.js` | Dates, times and time zones |
| `src/planner/rules/scheduler.js` | The day plan. Its header describes every data field |
| `src/planner/rules/explain.js` | "Why this?" and the list of changes |
| `src/planner/rules/imports.js` | Reads pasted notes, .ics files and JSON feeds |
| `src/planner/rules/demo.js` | Sets up the demo day |
| `src/planner/ui/workspace.js` | Current state, saving, undo history, dialogs and messages |
| `src/planner/ui/pages.js` | Draws Brief, Plan, Review and Focus |
| `src/planner/ui/dialogs.js` | Details, editing, capture, settings, import, drafts |
| `src/planner/ui/shared-inbox.js` | Items from and to the other apps |
| `src/planner/ui/actions.js` | What each button and key does, and the start of the page |
| `src/planner/ui/html.js`, `artwork.js` | HTML helpers, icons and drawings |
| `resources/` | `Info.plist`, the icon with the script that draws it, and the demo day's files |
| `tests/` | See "Test it" |
| `docs/import-formats.md` | The .ics and JSON formats you can import |
| `docs/acceptance-cases.md` | What the planner must do, and measured results |

The app also compiles `shared/*.swift` from the top of the repository: `Handoff.swift` (messages between apps) and
`Repository.swift` (finds the other apps).

## How it works

The Mac app is a thin window. The planner is plain JavaScript without any library or framework.

```
click or key ─> action()  ─> commit() ─> plan() ─> save to disk ─> render()
                actions.js   workspace.js  scheduler.js  │            pages.js
                                                         └ native("save-personal", …)
                                                           ─> Bridge.swift ─> WorkspaceStore.swift ─> .chief-data/
```

1. Each button has a `data-act` name and a `data-id`. One listener in `actions.js` passes both to `action()`.
2. A change goes through `commit()`. It edits a copy, replans, saves, and only then shows the result. If saving fails,
   nothing changes.
3. `render()` rebuilds the whole page from two global values: `s`, the open workspace, and `p`, the plan made from it.
4. The page talks to the Mac through `native(op, value)`. It uses the browser's `prompt()`, because that call waits
   for an answer. `Bridge.swift` receives it. An answer that starts with `!` is an error message.

`plan()` uses fixed rules and no AI. It first reserves meetings with their buffers, a running focus session and
protected blocks. Then it fills the free time in this order: priority lock, impact, goal, deadline pressure. It takes a
preferred item only if every firm deadline still fits afterwards. An item is never split across meetings.

## Change it

After any change run `./test.sh`, quit the app, run `./build.sh` and open it again.

- **Rank work differently:** `rank` inside `plan()` in `rules/scheduler.js`. One line per factor.
- **Recognise other words in Quick capture:** the word lists in `parseNotes()` in `rules/imports.js`. Waiting items, for example, start with
  "waiting", "await" or "blocked on", or contain "owes me".
- **Add a button:** call `button('myAction', 'Label', 'secondary', '', x.id)` where it should appear, in `ui/pages.js`
  or `ui/dialogs.js`. Then add `case 'myAction':` to `action()` in `ui/actions.js`. Change data only inside `commit()`.
- **Add a field to an item:** set it in `openEditor()` in `ui/dialogs.js` and add it to the list at the top of
  `rules/scheduler.js`. Older saved items will not have it, so treat a missing value as normal.
- **Ask the Mac for something new:** add a case to `answer()` in `src/Bridge.swift` and call it with `native()`.
- **Add a planner file:** put it in `src/planner/` and add a `<script>` line to `page.html`. Nothing else lists files.
  Always pass text from people or files through `esc()` before putting it in the page.

To change the icon, edit `resources/make-icon.swift` and run `swift resources/make-icon.swift`.

## Test it

Builds keep their compiler cache and remove temporary packaging files on exit. See [Free disk space](../../docs/maintenance.md#free-disk-space).

```sh
./test.sh           # a few seconds, no window. Needs node
./test.sh window    # also runs the real app three times, behind your other windows
```

| File in `tests/` | Checks |
|---|---|
| `rules.test.js` | Scheduling and imports, with a separate audit of every plan |
| `page.test.js` | Clicks through the page with stand-in elements: first the source files, then the built page |
| `storage.test.js`, `storage-cli.swift` | Real files, with a new process for each step |
| `WindowTest.swift`, `window-walkthrough.js` | The real window, including a restart. Pictures go to `build/window/work/` |
| `load-planner.js` | Gives tests the source files in load order. `tests/integration/` at the top also uses it |

The tests use made-up data in `build/` and never read `.chief-data` or your real Shared inbox. They do not press
**Listen**, use the clipboard or open the file picker. Try those by hand after changing `Bridge.swift`.

## Where your data lives

In the hidden folder `.chief-data` beside the app. Git ignores it. Never commit it, because it holds your real plans.

| File | Contents |
|---|---|
| `personal.json`, `demo.json` | One workspace each: items, calendar blocks, undo history |
| `personal-selected` | An empty file that exists while Personal is the open workspace |

**To move to another Mac:** quit the app on both. Copy the whole `.chief-data` folder into `apps/chief-of-staff/` of the
other checkout, then open the app there. In Finder, press ⇧⌘. to see hidden folders. There is no sync, so use one Mac
at a time. If you move the app to another folder, move `.chief-data` with it.

The folder is readable only by your Mac user, but it is not encrypted. If a cloud service or backup covers this folder,
it copies the data too. **Settings → Reset personal** deletes the personal workspace and its undo history for good.
Items that you have not accepted yet wait in `~/Library/Application Support/Cadence Handoffs/chief/`.

## Known limits

- The plan knows only what you enter. Estimates, deadlines and imported claims are not checked.
- The search for a safe order stops at 13 urgent items or 8,000 steps. The page then says "Large workload · verify
  deadlines". There is no promise that a plan is the best possible one.
- Calendar import is a one-time copy without sync. Recurring events are refused. See `docs/import-formats.md`.
- A workspace holds up to 500 items, including finished ones.
- Focus has no alarm, and it counts wall-clock minutes only.
- Reports and Review Experiments open only while the app is inside this repository, because it finds the other apps by
  their place in the checkout.
- The app has only a local (ad hoc) signature. On another Mac, clone the repository and build it there instead of
  copying the app.
