# Files you can import

Press **I** and choose one file. The app shows what would change, and nothing is saved until you confirm. It reads only
that file. It keeps no link to it and runs nothing from it. The code is in `src/planner/rules/imports.js`.

Working examples are in `resources/demo-day/`. To try one by hand in Demo, finish the pilot handoff in focus so that the
clock moves to 09:40, then import `failure.json`.

## JSON feed, version 1

UTF-8, under 2 MB, up to 300 items. A workspace holds up to 500 items, including finished ones.

```json
{
  "version": 1,
  "source": "Pilot journal · sample",
  "stamp": "2026-12-22T08:00",
  "items": [
    { "id": "journal_approval", "title": "Waiting on approval", "kind": "wait" },
    {
      "id": "journal_send",
      "title": "Prepare sign-off",
      "kind": "task",
      "priority": 3,
      "minutes": 20,
      "due": "2026-12-22T14:00",
      "hard": true,
      "goal": true,
      "deps": ["journal_approval"],
      "detail": "Promised for today's review."
    }
  ]
}
```

All times are wall-clock times in the workspace's time zone, to the minute. Convert them before exporting. `stamp` says
when the source was exported and may not be later than the workspace clock.

| Field | Meaning |
|---|---|
| `id` | Required. 1–64 letters, digits, `_` or `-`. Keep it stable and unique across all sources |
| `title` | Required. Up to 500 characters |
| `kind` | Required. `task`, `decision`, `wait`, `idea` or `note`. Only the first two take time |
| `priority` | 1 to 3, default 2 |
| `minutes` | 1 to 720, default 30 |
| `due`, `hard` | A time, and `true` if missing it breaks a promise. Without `hard` it is only a target |
| `goal` | `true` if the item supports the current goal |
| `deps` | Ids that must be done first. Missing, canceled or circular ones block the item |
| `block` | A blocker in plain words |
| `detail` | Plain text |
| `status` | Only `"canceled"`, to withdraw an item. Then `id` is enough |

Rules for importing again:

- The newer `stamp` wins. Older and repeated records are ignored, and items missing from the file stay.
- A new record replaces the whole imported item. If you edited, dropped or finished that item, the new data waits in its
  details until you choose **Use update**. A cancellation applies even to an edited item. Undo brings it back.
- Two sources may not use the same id. Give each source its own name and id prefix.
- Imported items older than seven days need your confirmation (Edit, then Save) before they are planned.
- Names, dates and claims are shown as the file states them. The app cannot verify them.

## Calendar file (.ics)

UTF-8, under 2 MB. This is a small reader for exported events, not a full calendar client.

- Each event needs `UID`, `DTSTART` and `DTEND`. `SUMMARY` is optional. All-day events may leave out `DTEND`.
- Times may be UTC (`Z`), in a named zone (`TZID`) or without a zone, which means the workspace's zone. Whole minutes only.
- Times are converted once, during import. Set the right time zone first. To change it later, clear the calendar blocks
  and import again.
- A time that a clock change skips or repeats is refused. Export such events in UTC.
- `UID` is the key: importing the same event again replaces it. `STATUS:CANCELLED` and `TRANSP:TRANSPARENT` remove it.
  Leaving an event out of the file does not.
- Recurring events make the whole import fail. Export each occurrence as its own event with its own `UID`.
- Custom time zone definitions, alarms, attendees, links and attachments are ignored.
