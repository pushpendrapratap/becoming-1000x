import AppKit

// Signing in to Claude or ChatGPT through the command-line helper of its app: how the helper is
// signed in now, what that means for who pays, and how to sign in. Used by Setup, Tutor Settings,
// Examiner Settings and RepositoryOptions.

extension Provider {
    var downloadPage: URL {
        URL(string: self == .codex ? "https://openai.com/chatgpt/download/" : "https://claude.ai/download")!
    }

    /// How a helper is signed in. With `key` it works too, but each request is billed to an API
    /// account, so nobody may be told that it uses their plan.
    enum SignIn { case plan, key, none }

    /// How the helper says it is signed in, or nil when it does not say. This is not a prompt:
    /// nothing of yours is sent. What it prints can name the account, so it is read here and dropped.
    func signIn(helper: URL, limit: Duration = .seconds(15)) async -> SignIn? {
        let process = Process()
        let output = Pipe()
        process.executableURL = helper
        process.arguments = self == .codex ? ["login", "status"] : ["auth", "status", "--json"]
        process.environment = Self.helperEnvironment
        process.currentDirectoryURL = FileManager.default.temporaryDirectory
        process.standardInput = FileHandle.nullDevice
        process.standardOutput = output
        // Codex answers there. From Claude it could only be a warning in the middle of the JSON.
        process.standardError = self == .codex ? output : FileHandle.nullDevice
        do { try process.run() } catch { return nil }
        let reading = Task {
            var text = ""
            for await line in output.lines { text += line + "\n" }
            return text
        }
        let timer = Task {
            try await Task.sleep(for: limit)
            // It has nothing to save, so it is not asked to stop. A program that it started could
            // keep the output open, so the reading ends too.
            if process.isRunning { kill(process.processIdentifier, SIGKILL) }
            reading.cancel()
        }
        let text = await reading.value
        timer.cancel()
        return signIn(from: text)
    }

    /// An answer that is not understood is nil, never a guess: a helper with a broken configuration
    /// also fails, and signing in again would not repair that.
    func signIn(from text: String) -> SignIn? {
        if self == .codex {
            if text.contains("Logged in using ChatGPT") { return .plan }
            if text.contains("API key") { return .key }
            return text.contains("Not logged in") ? SignIn.none : nil
        }
        guard let answer = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any],
            let isSignedIn = answer["loggedIn"] as? Bool
        else { return nil }
        guard isSignedIn else { return SignIn.none }
        let method = answer["authMethod"] as? String ?? ""
        return method == "claude.ai" ? .plan : method.hasPrefix("api_key") ? .key : nil
    }
}

/// Opens Terminal with a provider's own sign-in command. Used by Setup, Examiner and Tutor Settings.
/// Cadence never sees the account: the helper keeps its sign-in itself.
@MainActor enum HelperSignIn {
    /// Who pays for a request, for texts that do not know how the helper is signed in. The page has
    /// the same sentence in lesson.js.
    static let cost = "This uses your plan, or is billed separately if you signed in with an API key."

    /// What both settings sheets say about a helper that was found.
    static func note(for helper: URL) -> String {
        "Found \(helper.lastPathComponent). \(cost) Cadence itself needs no key. The provider may save session history."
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
