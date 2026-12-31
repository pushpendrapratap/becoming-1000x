import AppKit
import Security

/// The "Who grades your answers?" sheet. Choices are saved in UserDefaults and API keys in Keychain.
/// The models come from the provider, see ModelCatalog.
@MainActor final class ExaminerSettings: NSObject, NSTextFieldDelegate {
    let picker = NSSegmentedControl(
        labels: ["Apple", "ChatGPT", "Claude", "Gemini", "Grok"], trackingMode: .selectOne, target: nil,
        action: nil)
    let mode = NSSegmentedControl(
        labels: ["After Apple declines", "Every answer"], trackingMode: .selectOne, target: nil, action: nil)
    let model = ModelPicker(), secret = NSSecureTextField()
    let note = NSTextField(wrappingLabelWithString: "")
    let remove = NSButton(title: "Remove saved key", target: nil, action: nil)
    var provider: Provider { Provider.allCases[picker.selectedSegment] }
    let connection = NSSegmentedControl(
        labels: ["Installed account", "API key"], trackingMode: .selectOne, target: nil, action: nil)
    let login = NSButton(title: "Sign in via Terminal…", target: nil, action: nil)
    var useKey: Bool { provider.supportsAPI && connection.selectedSegment == 1 }
    @objc func refresh() {
        let p = provider
        connection.isEnabled = p == .claude || p == .gemini
        connection.selectedSegment = p.usesAPI ? 1 : 0
        mode.isEnabled = p != .local
        updateConnection()
    }
    @objc func updateConnection() {
        let p = provider
        secret.stringValue = ""
        listModels(keeping: useKey ? p.model : p.helperModel)
        secret.isEnabled = useKey
        remove.isHidden = !useKey
        login.isHidden = useKey || p == .local
        login.isEnabled = p.helper != nil
        if p == .local {
            note.stringValue =
                "Only Apple Intelligence will grade answers. Offline cases work without a model."
        } else if useKey {
            note.stringValue =
                "Uses your " + p.rawValue
                + " API account. API charges may apply. Leave the key blank to reuse a saved key."
        } else if let binary = p.helper {
            note.stringValue = HelperSignIn.note(for: binary)
        } else {
            note.stringValue = GradeFailure.missingCLI.message
        }
    }
    /// With a key, the models of that key: the one typed here, else the one in Keychain.
    func listModels(keeping choice: String) {
        let p = provider
        if useKey {
            let typed = secret.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
            model.offer(choice, mustChoose: true) {
                try await ModelCatalog.list(p, key: typed.isEmpty ? p.key() : typed)
            }
        } else if let helper = p.helper {
            model.offer(choice) { try await ModelCatalog.list(p, helper: helper) }
        } else {
            model.clear()
        }
    }
    /// A key was typed, so its models can be listed now.
    func controlTextDidEndEditing(_ notification: Notification) {
        if useKey, !secret.stringValue.isEmpty { listModels(keeping: model.chosen) }
    }
    @objc func signIn() {
        HelperSignIn.open(provider) { [weak self] message in self?.note.stringValue = message }
    }
    func warn(_ message: String) {
        let alert = NSAlert()
        alert.messageText = message
        alert.runModal()
    }
    @objc func forget() {
        let p = provider
        guard useKey else { return }
        let confirm = NSAlert()
        confirm.messageText = "Remove the " + p.rawValue + " key from Keychain?"
        confirm.addButton(withTitle: "Cancel")
        confirm.addButton(withTitle: "Remove")
        guard confirm.runModal() == .alertSecondButtonReturn else { return }
        let result = SecItemDelete(p.query as CFDictionary)
        if result == errSecSuccess || result == errSecItemNotFound {
            secret.stringValue = ""
            note.stringValue = "No saved key for " + p.rawValue + "."
        } else {
            warn("Keychain could not remove the key.")
        }
    }
    func present(on parent: NSWindow, done: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = "Who grades your answers?"
        alert.informativeText =
            "Online grading sends the submitted text, question and criteria to the selected provider. These can include short passages of the book or code. Audio stays on this Mac. The provider’s terms and data policies apply."
        alert.addButton(withTitle: "Save")
        alert.addButton(withTitle: "Cancel")
        let box = NSView(frame: NSRect(x: 0, y: 0, width: 466, height: 282))
        picker.selectedSegment = Provider.allCases.firstIndex(of: Provider.selected) ?? 0
        login.target = self
        login.action = #selector(signIn)
        connection.target = self
        connection.action = #selector(updateConnection)
        picker.target = self
        picker.action = #selector(refresh)
        mode.selectedSegment = Provider.direct ? 1 : 0
        secret.placeholderString = "Stored in macOS Keychain"
        secret.delegate = self
        remove.target = self
        remove.action = #selector(forget)
        for (i, row) in [
            ("Examiner", picker as NSView), ("Use online", mode), ("Connect via", connection),
            ("API key", secret), ("Model", model),
        ].enumerated() {
            let y = 249 - i * 38
            let label = NSTextField(labelWithString: row.0)
            label.frame = NSRect(x: 0, y: y + 2, width: 86, height: 20)
            row.1.frame = NSRect(x: 90, y: y, width: 374, height: 26)
            row.1.setAccessibilityLabel(row.0)
            box.addSubview(label)
            box.addSubview(row.1)
        }
        remove.frame = NSRect(x: 84, y: 60, width: 180, height: 30)
        box.addSubview(remove)
        login.frame = NSRect(x: 84, y: 60, width: 200, height: 30)
        box.addSubview(login)
        note.frame = NSRect(x: 0, y: 0, width: 455, height: 55)
        note.textColor = .secondaryLabelColor
        box.addSubview(note)
        alert.accessoryView = box
        refresh()
        display(alert, on: parent, done: done)
    }
    func display(_ alert: NSAlert, on parent: NSWindow, done: @escaping () -> Void) {
        alert.beginSheetModal(for: parent) { [self] result in
            guard result == .alertFirstButtonReturn else {
                secret.stringValue = ""
                done()
                return
            }
            let p = provider
            let key = secret.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
            let id = model.chosen
            if p != .local && !useKey && p.helper == nil {
                note.stringValue = GradeFailure.missingCLI.message
                display(alert, on: parent, done: done)
                return
            }
            if useKey {
                guard !id.isEmpty else {
                    note.stringValue = "Choose a model. The menu lists the ones your key can use."
                    display(alert, on: parent, done: done)
                    return
                }
                do {
                    if key.isEmpty { _ = try p.key() } else { try p.store(key) }
                } catch {
                    note.stringValue = (error as? GradeFailure ?? .key).message
                    display(alert, on: parent, done: done)
                    return
                }
                UserDefaults.standard.set(id, forKey: "model." + p.rawValue)
            } else if p != .local {
                UserDefaults.standard.set(id, forKey: "helperModel." + p.rawValue)
            }
            UserDefaults.standard.set(useKey, forKey: "useAPI." + p.rawValue)
            UserDefaults.standard.set(p.rawValue, forKey: "examinerProvider")
            UserDefaults.standard.set(mode.selectedSegment == 1 && p != .local, forKey: "directGrading")
            secret.stringValue = ""
            done()
        }
    }
}
/// Opens Terminal with a provider's own sign-in command. Used by Setup, Examiner and Tutor Settings.
/// Cadence never sees the account: the helper keeps its sign-in itself.
@MainActor enum HelperSignIn {
    /// What both settings sheets say about a helper that was found. They do not ask how it is signed
    /// in, as Setup does, so both ways to pay are named.
    static func note(for helper: URL) -> String {
        "Found \(helper.lastPathComponent). This uses your plan, or is billed separately if you signed in with an API key. Cadence itself needs no key. The provider may save session history."
    }
    static func open(_ provider: Provider, report: @escaping @MainActor (String) -> Void) {
        guard let binary = provider.helper else { return }
        let suffix = provider == .claude ? " auth login --claudeai" : provider == .codex ? " login" : ""
        let path = "'" + binary.path.replacingOccurrences(of: "'", with: "'\\''") + "'"
        let fm = FileManager.default
        let dir = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let url = dir.appendingPathComponent(provider.rawValue + " sign in.command")
        do {
            try fm.createDirectory(
                at: dir, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
            let script = "#!/bin/zsh\ncd \"$HOME\" || exit 1\nexec " + path + suffix + "\n"
            try script.write(to: url, atomically: true, encoding: .utf8)
            try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: url.path)
            guard
                let terminal = NSWorkspace.shared.urlForApplication(
                    withBundleIdentifier: "com.apple.Terminal")
            else { throw GradeFailure.missingCLI }
            NSWorkspace.shared.open(
                [url], withApplicationAt: terminal, configuration: NSWorkspace.OpenConfiguration()
            ) { _, error in
                DispatchQueue.main.async {
                    report(
                        error == nil
                            ? "Complete sign-in in Terminal. Return here and save your selection."
                            : "Terminal could not open the sign-in helper.")
                }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 120) { try? fm.removeItem(at: dir) }
        } catch { report("Could not launch sign-in. Open the provider CLI in Terminal.") }
    }
}

extension ReaderWindow {
    @objc func examSettings() {
        // Every window uses these settings, so none may be in the middle of an answer.
        guard !app.readers.contains(where: \.answering) else {
            NSSound.beep()
            return
        }
        guard window.attachedSheet == nil else { return }
        ExaminerSettings().present(on: window) { [app] in
            app.tellEditions("updateExaminer(\(encoded(Provider.label)))")
        }
    }
}
