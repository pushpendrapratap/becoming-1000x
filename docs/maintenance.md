# Maintenance

For the owner, some time from now, without help.

## Routine

- **On a new clone, once:** tell Git who you are, or commits fail or carry the wrong name. This address keeps your real one private:

  ```sh
  git config user.name "Pushpendra Pratap"
  git config user.email "9404205+pushpendrapratap@users.noreply.github.com"
  ```

- **Before a change:** `git pull`, then run the app's `test.sh` to confirm that it worked before you touched it. `make test` runs all of them and needs every app to be built.
- **After a change:** the app's `build.sh` and `test.sh`. Also run `make test` if you changed `shared/`.
- **Your data is not in Git.** Pushing code does not back up your books, notes or plans. Time Machine does, or copy the folders listed in [new-mac.md](new-mac.md#bring-your-data).

## Free disk space

| What grew | What to do |
|---|---|
| Compiler caches, test fixtures and unpacked libraries | Once all builds, restores and tests have finished, run `make clean` from the repository root. It keeps the apps, Cadence study helper, downloaded models and personal folders. The next build recreates caches |
| Cadence audio | With Cadence closed, remove only a chosen edition's generated `audio/` folder. Keep progress, listening notes, lessons and cached tutor answers |
| Download in progress | Run setup again to resume the model's `.part` file. Completed models are shared between tools |
| Overnight reports | Keep or privately archive complete jobs. Moving them breaks links from plans and notes. Finish queued or paused work with the version that created it |

Chief, Voice and Memory use [a private build folder](../scripts/build-stage.sh) for each attempt. Failure and normal interruption remove just that attempt. A forced kill or power loss can leave files behind. Keep backups separate and inspect unexpected files before cleaning. Run `tests/build-cleanup.sh` to exercise failure paths with synthetic inputs.

## When something breaks

| You see | Do this |
|---|---|
| Any setup problem | `make doctor` |
| `Missing models/…` | `scripts/fetch-models.sh`. It repairs damaged files too |
| `FAILED … does not match its SHA-256` | The file at that address changed or the network replaced it. Do not edit the hash to make the message go away. Try another network, or copy the file from another Mac into `models/` and run the script again |
| Python errors in Cadence after a macOS update | Delete `apps/cadence/.venv` and run `make cadence` |
| Compiler errors after a macOS update, a Command Line Tools update or moving this folder | Run `make clean build`. The compiler's cache remembers its place. If it still fails, read the first error only. The later ones usually follow from it |
| An app starts without a window, or its library is suddenly empty | Look for a macOS question about access to your Documents folder and allow it. If you refused it earlier, switch it on in System Settings, Privacy & Security, Files & Folders. macOS can ask again after each rebuild |
| macOS opens an old copy of an app | Open the right copy once from its folder in `apps/`. Delete the old one when you no longer need it |
| An app opens and closes at once | Start the program inside it from Terminal to see the error, for example `apps/cadence/Cadence.app/Contents/MacOS/Cadence` |
| macOS keeps asking for permissions | In System Settings, Privacy & Security, remove the app's entry and allow it again |
| Another app cannot be found | The apps look for each other inside this folder. Build the missing one and leave it where it was built |

To find the change that broke something, use `git bisect` with the failing test.

## Update things

**Python packages in Cadence.** `requirements.txt` holds the few packages that Cadence uses directly. `requirements.lock` pins those and everything they need. To update:

```sh
cd apps/cadence
.venv/bin/python3 -m venv /tmp/cadence-update
/tmp/cadence-update/bin/pip install -r requirements.txt
/tmp/cadence-update/bin/pip freeze > requirements.lock
rm -rf .venv
./setup.sh && ./test.sh
```

If a test fails, `git checkout requirements.lock`, `rm -rf .venv` and `./setup.sh` bring the old versions back.

**A model.** Change its line in `scripts/models.tsv`. The new hash is `shasum -a 256 <file>`, and it should match the one its publisher shows. Other checkouts see the new hash and download the file again. Keep the file name, or search for the old one in the app's source and change it there too. Then run the slower evaluation of the app that uses it, because a different model gives different answers.

**The oldest macOS version you support.** It is `-target arm64-apple-macos26.0` in the build and test scripts and `LSMinimumSystemVersion` in each `Info.plist`. `grep -rn macos26 apps` and `grep -rn LSMinimum apps` find them all. Also change the check in `scripts/doctor.sh`.

## Names you cannot change

These appear in data that already exists on your Macs. Changing one makes old data unreachable unless you also convert it.

| Name | Where | What depends on it |
|---|---|---|
| `local.becoming1000x.Cadence` and the other bundle identifiers | each `resources/Info.plist` | Settings, Keychain items and macOS permissions |
| `heart-103-v2` | `apps/cadence/pipeline/voice.py` | Names of new audio files. After a change, a rebuilt Evals edition no longer finds its recordings |
| `fingerprint` | `apps/cadence/reader/recall.js` | Keys of the questions of lessons in `progress.json`. After a change, Recall no longer finds them until you watch the lesson again |
| `codebase-v3` | `apps/cadence/pipeline/import_repo.py` | Folder names of imported repositories. After a change, importing the same code again makes a second copy |
| `computer-systems`, `ai-ml` and the other keys in `FIELDS` | `apps/cadence/pipeline/fields.py` | `field` in `progress.json` and in saved lessons. After a change, Cadence forgets the way you chose and goes back to its guess |
| `w0`, `w1`… and the other lesson ids | `reader/library/*/lessons/` and `progress.json` | Your place in each lesson, and finding the lessons already written |
| Question and passage IDs | `reader/library/*/progress.json` | Your scores and bookmarks |
| `cadence-moment://` links | `shared/Handoff.swift`, Cadence | Links saved in notes and plans |
| `~/Library/Application Support/Cadence Handoffs/` and version 1 of the message format | `shared/Handoff.swift`, `apps/overnight/src/handoff.py` | Messages not opened yet |
| `.chief-data`, `.Memory.noindex`, `VoiceToWork` | the apps that own them | All of their data |

## Add another app

1. Create `apps/<name>/` with the same shape as the others: `README.md`, `build.sh`, `test.sh`, `src/`, `tests/`, `.gitignore`.
2. Add the name to `APPS` in the `Makefile` and to the table in the root `README.md`.
3. List what it writes in its `.gitignore` before you run it for the first time.
4. To let other apps open it, add it to `shared/Repository.swift`. To let it receive messages, follow [handoff.md](handoff.md).
