import AppKit

/// The "Who writes your lessons?" sheet. The choice is saved in UserDefaults: `tutorProvider`
/// ("" for off, else "Claude" or "Codex") and `tutorModel.<provider>`. No key is stored, because
/// a tutor always uses the sign-in of its own command-line helper.
///
/// The text of this sheet is the consent to send data, so it must stay complete: what is sent,
/// what never is, and what a tutor is allowed to do.
@MainActor final class TutorSettings: NSObject {
    static let choices: [Provider?] = [nil, .claude, .codex]
    let picker = NSSegmentedControl(
        labels: ["Off", "Claude", "ChatGPT"], trackingMode: .selectOne, target: nil, action: nil)
    let model = NSTextField()
    let login = NSButton(title: "Sign in via Terminal…", target: nil, action: nil)
    let note = NSTextField(wrappingLabelWithString: "")
    var provider: Provider? { Self.choices[picker.selectedSegment] }

    @objc func refresh() {
        let p = provider
        model.stringValue = p?.tutorModel ?? ""
        model.isEnabled = p != nil
        login.isHidden = p == nil
        login.isEnabled = p?.helper != nil
        guard let p else {
            note.stringValue = "No lessons are written and nothing is sent. Lessons you already have stay."
            return
        }
        if let binary = p.helper {
            note.stringValue =
                "Found " + binary.lastPathComponent
                + ". Uses the helper’s own sign-in and usage allowance. No API key needed. The provider may save session history."
        } else {
            note.stringValue = p.tutorInstallHint
        }
    }

    @objc func signIn() {
        guard let provider else { return }
        HelperSignIn.open(provider) { [weak self] message in self?.note.stringValue = message }
    }

    func present(on parent: NSWindow, done: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = "Who writes your lessons?"
        alert.informativeText =
            "Lessons are written by your own Claude or ChatGPT subscription, through its command-line helper and with that helper’s sign-in and usage allowance.\n\n"
            + "To write a lesson, Cadence sends the text of that part of the book, or files of the repository, to the provider. Its terms and data policies apply. Your notes, answers, audio and the PDF file are never sent.\n\n"
            + "A tutor can only read. For a repository, Claude may read a temporary copy of the snapshot, and ChatGPT gets the files Cadence picks.\n\n"
            + "Lessons can be wrong. Each scene shows whether its source was found."
        alert.addButton(withTitle: "Save")
        alert.addButton(withTitle: "Cancel")
        let box = NSView(frame: NSRect(x: 0, y: 0, width: 466, height: 168))
        picker.selectedSegment = Self.choices.firstIndex(of: Provider.tutor) ?? 0
        picker.target = self
        picker.action = #selector(refresh)
        login.target = self
        login.action = #selector(signIn)
        model.placeholderString = "The helper’s default"
        for (i, row) in [("Tutor", picker as NSView), ("Model", model)].enumerated() {
            let y = 135 - i * 38
            let label = NSTextField(labelWithString: row.0)
            label.frame = NSRect(x: 0, y: y + 2, width: 86, height: 20)
            row.1.frame = NSRect(x: 90, y: y, width: 374, height: 26)
            box.addSubview(label)
            box.addSubview(row.1)
        }
        login.frame = NSRect(x: 84, y: 60, width: 200, height: 30)
        box.addSubview(login)
        note.frame = NSRect(x: 0, y: 0, width: 455, height: 55)
        note.textColor = .secondaryLabelColor
        box.addSubview(note)
        alert.accessoryView = box
        refresh()
        display(alert, on: parent, done: done)
    }

    /// Shown again with the reason whenever the choice cannot be saved.
    func display(_ alert: NSAlert, on parent: NSWindow, done: @escaping () -> Void) {
        alert.beginSheetModal(for: parent) { [self] result in
            guard result == .alertFirstButtonReturn else {
                done()
                return
            }
            let p = provider
            let name = model.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
            if let p {
                if p.helper == nil {
                    note.stringValue = p.tutorInstallHint
                    display(alert, on: parent, done: done)
                    return
                }
                if !name.isEmpty && !TutorMessages.validModel(name) {
                    note.stringValue =
                        "A model name has letters, digits, dots and dashes only. Leave it empty for the helper’s default."
                    display(alert, on: parent, done: done)
                    return
                }
                UserDefaults.standard.set(name, forKey: "tutorModel." + p.rawValue)
            }
            UserDefaults.standard.set(p?.rawValue ?? "", forKey: "tutorProvider")
            done()
        }
    }
}

extension ReaderWindow {
    @objc func tutorSettings() {
        // A running job keeps the tutor it was started with, which this sheet could contradict.
        guard app.tutorJob == nil else {
            NSSound.beep()
            return
        }
        guard window.attachedSheet == nil else { return }
        TutorSettings().present(on: window) { [app] in
            app.tellEditions("updateTutor(\(encoded(Provider.tutorLabel)))")
        }
    }
}
