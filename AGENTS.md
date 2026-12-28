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

## Reviewing and reporting

- **A review finding names the line and the failure.** Give the file and line, the input or state that triggers it, and what goes wrong. Read the callers and tests first, because many apparent problems are handled one step up. If you cannot name the trigger, leave the finding out. A review with no findings is a valid review.
- **A check passed only if it ran.** Say which commands you ran, such as `apps/<name>/test.sh` or `make test`, and what they printed. Report anything you could not run as "not run" with the reason, never as passed. `make -k test` carries on past apps that are not set up, so name the ones it did not test.
- **Errors must not disappear.** Look for an empty `catch`, a Swift `try?` whose failure is ignored, a Python `except: pass`, and a default value that hides a failed read. The dangerous case here is a file that fails to load and is then treated as empty, because the next save overwrites the owner's data. Stop and show the error instead.
- **Instructions must work in both Claude Code and Codex.** Keep them in this file, and write commands as plain shell run from the repository root. Avoid placeholders that only one assistant fills in, such as `${CLAUDE_PROJECT_DIR}`.

## Working preference

For work the owner requests in this repository, review the diff and run the relevant checks. Once they pass, commit your changes and push to `origin/main` without asking again. Verify the remote commit. Keep private data and others’ changes out of the push. Stop if the push requires rewriting history or the owner asks to keep the work local.

[docs/working-principles.md](docs/working-principles.md) describes how the owner likes work done.

When the user says “ambitious,” apply [Felix Rieseberg’s framework](https://felixrieseberg.com/how-to-be-more-ambitious-a-tutorial-for-humans-with-models/). Choose the dimensions that best serve the goal.

- **Altitude** — Identify what the user wants to happen after the task. Look for a way to achieve that outcome directly or make it repeatable.
- **Depth** — Start from primary evidence, use expert methods, challenge assumptions, and test the result against an independent measure.
- **Range** — Describe what the work needs to accomplish and borrow useful techniques from other disciplines.
- **Speed** — Shorten the path to a verified result.

Keep the scope focused. More features or a longer answer alone do not count as ambition.
