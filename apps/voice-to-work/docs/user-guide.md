# Using Voice to Work

## First minute

1. In any app, press **⌃⌥Space** (Control, Option, Space). Allow the microphone the first time. Wait for **Listening**.
2. Say: "Codex, add a retry button to the upload screen. Allow five retries. Actually, make that three retries. Add a
   test for timeouts."
3. Press the same shortcut again. The draft should say three retries. Edit it if needed and press **⌘↩** to copy.
   Then paste it where you want it.

**Finish** in the small recorder, or a click on the red menu-bar icon, also ends a recording. **Discard…** throws it away.

| Shortcut | What it does |
| --- | --- |
| ⌃⌥Space | Start or finish a recording, then review the draft |
| ⌃⌥I | Start or finish a quick note. It goes to the Inbox without opening the draft. |
| ⌃⌥⇧Space | Record, and include the text selected in the current app |
| ⌘↩ | Copy the draft and close. On the home page: make a draft from the text box. |
| ⇧⌘↩ | Copy a Codex draft and open the Codex app |
| Esc | Close the panel, or cancel a rewrite and keep your draft |

If another app owns a shortcut, the home page says so. Use the menu-bar icon instead.

## Better drafts

**Start with the format.** Auto looks at your words. These openings are reliable: "Codex", "Bug report", "Architecture",
"Brainstorm", "Write an email to ...". You can also pick a format at the top left of the draft. This rebuilds the draft
and replaces your edits. To fix a wrong word at its source, switch to **Transcript**, edit it, and press
**Rebuild draft**.

**Correct yourself aloud.** "Five retries. Actually, make that three retries" keeps three. "Scratch that" drops the
sentence before it.

**Refine** asks Apple Intelligence on this Mac to rewrite the transcript. Use it for a ramble, a change of tone or a reply
to selected text. The arrow beside it switches between both versions. Check names, dates, negations and tasks: the model
can invent or omit details. Without Apple Intelligence, the normal draft still works.

**Long recordings.** Record in Voice Memos on your phone, bring the file to this Mac and choose **Import audio**. Say "we
decided", "next step", "experiment" and your questions as they come up, and pick Brainstorm. Keep the original file.

**Languages.** In Preferences (the sliders icon), Automatic handles Hindi and English together. Choose हिन्दी for mostly
Hindi speech, or English · Fast for the quickest English drafts.

**Vocabulary.** In Preferences, enter one name or term per line. A line such as `code x = Codex` corrects a word that is
often misheard. Remove a line if it gets in the way of normal text. Terms near the top matter most, because only the first
260 characters are given to the speech model.

## Selected text

⌃⌥⇧Space needs the Accessibility permission: Preferences, then **Accessibility settings**. macOS grants broad access with
it, but this app reads the selection once, when you press the shortcut, and checks it again only if you press
**Replace selection**. Password fields, selections over 4,000 characters and some apps give only the app's name.

Selected text is added below Codex, bug, design and brainstorm drafts. For a message or note it is not added. Press
**Refine** to have it taken into account (the first 1,100 characters).

## Privacy

- Microphone audio is never written to disk. An imported file stays where it is.
- Drafts are saved only as quick notes or when you press Save. The Inbox is a plain text file. Delete items there.
  If it cannot be read, save and delete stop to protect your earlier notes.
- Copied text is visible to clipboard managers and to Universal Clipboard.
- The share button shows the text first and then puts a local copy in the inbox of Chief of Staff or Memory Engine.
- Nothing is sent over the network by this app.
