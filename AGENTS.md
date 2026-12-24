# Instructions for AI assistants

Read [README.md](README.md) first for what the five apps are, then the README of the app you are changing. The same documents serve people and assistants, so there is no separate AI documentation to keep in step.

## Commands

| Task | Command |
|---|---|
| Set up or rebuild one app | `make cadence` (or another folder name in `apps/`) |
| Test one app | `apps/<name>/test.sh` |
| Test everything | `make test` |
| Check the machine | `make doctor` |

## Rules

- **Private data stays out of Git.** Each app's `.gitignore` lists what it writes beside itself: books, notes, recordings, plans, run history. Never weaken those files, and never paste such data into tests or docs.
- **Do not quit a running app or replace its data.** The owner may be in the middle of something. Tests must use temporary copies.
- **The apps must stay understandable without AI.** Prefer plain code over new dependencies. Start each source file with a comment that says what it is responsible for. Explain why, not what.
- **Documentation changes with the code.** If you move a file, change a message or change a data format, update that app's README and `docs/` in the same commit.
- **Paths are relative.** Another app is found through `shared/Repository.swift`. No absolute paths.
- **Files over 1 MB are downloaded, not committed.** Add them to `scripts/models.tsv` with their SHA-256.
- **Some names are stored in people's data** and cannot be renamed freely. [docs/maintenance.md](docs/maintenance.md#names-you-cannot-change) lists them.

## Working preference

[docs/working-principles.md](docs/working-principles.md) describes how the owner likes work done.

When the user says “ambitious,” apply [Felix Rieseberg’s framework](https://felixrieseberg.com/how-to-be-more-ambitious-a-tutorial-for-humans-with-models/). Choose the dimensions that best serve the goal.

- **Altitude** — Identify what the user wants to happen after the task. Look for a way to achieve that outcome directly or make it repeatable.
- **Depth** — Start from primary evidence, use expert methods, challenge assumptions, and test the result against an independent measure.
- **Range** — Describe what the work needs to accomplish and borrow useful techniques from other disciplines.
- **Speed** — Shorten the path to a verified result.

Keep the scope focused. More features or a longer answer alone do not count as ambition.
