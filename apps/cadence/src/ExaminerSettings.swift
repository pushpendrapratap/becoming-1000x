import AppKit
import Security

/// The "Who grades your answers?" sheet. Choices are saved in UserDefaults and API keys in Keychain.
@MainActor final class ExaminerSettings: NSObject {
    let picker = NSSegmentedControl(
        labels: ["Apple", "Codex", "Claude", "Gemini", "Grok"], trackingMode: .selectOne, target: nil,
        action: nil)
    let mode = NSSegmentedControl(
        labels: ["After Apple declines", "Every answer"], trackingMode: .selectOne, target: nil, action: nil)
    let model = NSTextField(), secret = NSSecureTextField()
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
        model.stringValue = useKey ? p.model : ""
        model.isEnabled = useKey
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
            note.stringValue =
                "Found " + binary.lastPathComponent
                + ". Uses the helper’s own sign-in and usage allowance. No API key needed. The provider may save session history."
        } else {
            note.stringValue = GradeFailure.missingCLI.message
        }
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
        model.placeholderString = "Provider default"
        remove.target = self
        remove.action = #selector(forget)
        for (i, row) in [
            ("Examiner", picker as NSView), ("Use online", mode), ("Connect via", connection),
            ("Model ID", model), ("API key", secret),
        ].enumerated() {
            let y = 249 - i * 38
            let label = NSTextField(labelWithString: row.0)
            label.frame = NSRect(x: 0, y: y + 2, width: 86, height: 20)
            row.1.frame = NSRect(x: 90, y: y, width: 374, height: 26)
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
            let id = model.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
            if p != .local && !useKey && p.helper == nil {
                note.stringValue = GradeFailure.missingCLI.message
                display(alert, on: parent, done: done)
                return
            }
            if useKey {
                do {
                    _ = try CloudExaminer.request(p, "test", "test", id.isEmpty ? p.defaultModel : id)
                    if key.isEmpty { _ = try p.key() } else { try p.store(key) }
                } catch {
                    note.stringValue = (error as? GradeFailure ?? .key).message
                    display(alert, on: parent, done: done)
                    return
                }
                UserDefaults.standard.set(id.isEmpty ? p.defaultModel : id, forKey: "model." + p.rawValue)
            }
            UserDefaults.standard.set(useKey, forKey: "useAPI." + p.rawValue)
            UserDefaults.standard.set(p.rawValue, forKey: "examinerProvider")
            UserDefaults.standard.set(mode.selectedSegment == 1 && p != .local, forKey: "directGrading")
            secret.stringValue = ""
            done()
        }
    }
}
/// Opens Terminal with a provider's own sign-in command. Used by Examiner and Tutor Settings.
/// Cadence never sees the account: the helper keeps its sign-in itself.
@MainActor enum HelperSignIn {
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

extension AppController {
    @objc func examSettings() {
        guard grading == nil, recorder == nil, transcriber == nil else {
            NSSound.beep()
            return
        }
        guard window.attachedSheet == nil else { return }
        ExaminerSettings().present(on: window) { [weak self] in
            self?.js(
                "updateExaminer(" + String(decoding: try! JSONEncoder().encode(Provider.label), as: UTF8.self)
                    + ")")
        }
    }
}
