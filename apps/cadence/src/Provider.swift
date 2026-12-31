import Foundation
import Security

/// The services that can grade an answer, how to find each one's command-line helper, and
/// where its settings live. To add a service, add a case here, then handle it in
/// CloudExaminer (`request` and `extract`, or `account`), ModelCatalog and ExaminerSettings.
enum Provider: String, CaseIterable {
    case local = "Apple Intelligence"
    case codex = "Codex"
    case claude = "Claude"
    case gemini = "Gemini"
    case grok = "Grok"
    var supportsAPI: Bool { self == .claude || self == .gemini || self == .grok }
    var usesAPI: Bool {
        if self == .grok { return true }
        return supportsAPI && UserDefaults.standard.bool(forKey: "useAPI." + rawValue)
    }
    var helper: URL? {
        #if UITEST
            // A script that answers like the real helpers, without a network or an account.
            let fake = Locations.home.appendingPathComponent("tests/fake_tutor.py")
            return [.codex, .claude, .gemini].contains(self) && FileManager.default.fileExists(atPath: fake.path)
                ? fake : nil
        #else
            return installedHelper
        #endif
    }
    private var installedHelper: URL? {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser.path
        var paths = [String]()
        let name: String
        switch self {
        case .local, .grok: return nil
        case .codex:
            name = "codex"
            paths = [
                "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex",
                "/Applications/Codex.app/Contents/Resources/codex",
            ]
        case .claude:
            name = "claude"
            let root = home + "/Library/Application Support/Claude/claude-code"
            let versions = (try? fm.contentsOfDirectory(atPath: root)) ?? []
            for version in versions.sorted(by: { $0.compare($1, options: .numeric) == .orderedDescending })
            where version.first?.isNumber == true {
                let folder = root + "/" + version
                for build in (try? fm.contentsOfDirectory(atPath: folder)) ?? [] {
                    paths.append(folder + "/" + build + "/claude.app/Contents/MacOS/claude")
                }
            }
        case .gemini:
            name = "agy"
            paths = [
                "/Applications/Gemini.app/Contents/Helpers/agy",
                home + "/Applications/Gemini.app/Contents/Helpers/agy",
            ]
        }
        paths += [
            "/opt/homebrew/bin/", "/usr/local/bin/", home + "/.local/bin/",
            home + "/.antigravity/antigravity-cli/bin/",
        ].map { $0 + name }
        return paths.first { fm.isExecutableFile(atPath: $0) }.map { URL(fileURLWithPath: $0) }
    }

    /// The environment a helper runs in. pipeline/tutor.py does the same for lessons.
    static var helperEnvironment: [String: String] {
        var environment = ProcessInfo.processInfo.environment
        // The app is not started from a shell, so it has no PATH that finds what a helper needs.
        environment["PATH"] =
            "/opt/homebrew/bin:/usr/local/bin:" + FileManager.default.homeDirectoryForCurrentUser.path
            + "/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        // With a key in the environment a helper bills that key's account, not your subscription.
        for key in [
            "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "GOOGLE_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY",
            "CODEX_API_KEY",
        ] { environment.removeValue(forKey: key) }
        return environment
    }
    #if UITEST
        // UI tests never read or change your settings.
        private static var testExaminer: Provider?
        static var selected: Provider { testExaminer ?? .local }
        /// tests/ui/run.sh sets CADENCE_SETUP for the test of the setup sheet. The others start after it.
        static var needsSetup: Bool {
            testExaminer == nil && tutor == nil && ProcessInfo.processInfo.environment["CADENCE_SETUP"] != nil
        }
        static func gradeOnThisMac(whenDeclined other: Provider?) { testExaminer = other ?? .local }
    #else
        static var selected: Provider {
            Provider(rawValue: UserDefaults.standard.string(forKey: "examinerProvider") ?? "") ?? .local
        }
        /// True until a tutor or an examiner was saved on this Mac, even if the choice was nobody.
        static var needsSetup: Bool {
            ["tutorProvider", "examinerProvider"].allSatisfy { UserDefaults.standard.object(forKey: $0) == nil }
        }
        /// Apple Intelligence grades, and `other` only what it declines. Nil for nobody. Used by Setup,
        /// before Examiner Settings has saved anything, so there is no API key or model to replace.
        static func gradeOnThisMac(whenDeclined other: Provider?) {
            UserDefaults.standard.set((other ?? .local).rawValue, forKey: "examinerProvider")
            UserDefaults.standard.set(false, forKey: "directGrading")
        }
    #endif
    /// The model that grades with an API key. ExaminerSettings saves none without one.
    var model: String { UserDefaults.standard.string(forKey: "model." + rawValue) ?? "" }
    /// The model that grades through the installed helper. Empty means the helper's own default.
    var helperModel: String { UserDefaults.standard.string(forKey: "helperModel." + rawValue) ?? "" }
    static var direct: Bool { selected != .local && UserDefaults.standard.bool(forKey: "directGrading") }
    static var label: String {
        selected == .local
            ? "On this Mac" : direct ? selected.title : "Apple → " + selected.title + " on refusal"
    }
    /// The name people see. Codex is the helper inside the ChatGPT app, so it is "ChatGPT" to them.
    /// The raw values are stored in settings and Keychain, and stay as they are.
    var title: String { self == .codex ? "ChatGPT" : rawValue }
    var query: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "local.becoming1000x.Cadence.examiner",
            kSecAttrAccount as String: rawValue,
        ]
    }
    func key() throws -> String {
        var q = query
        q[kSecReturnData as String] = true
        var value: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &value) == errSecSuccess, let d = value as? Data,
            let key = String(data: d, encoding: .utf8), !key.isEmpty
        else { throw GradeFailure.key }
        return key
    }
    func store(_ key: String) throws {
        let update = [kSecValueData as String: Data(key.utf8)]
        var result = SecItemUpdate(query as CFDictionary, update as CFDictionary)
        if result == errSecItemNotFound {
            result = SecItemAdd(query.merging(update) { _, b in b } as CFDictionary, nil)
        }
        guard result == errSecSuccess else { throw GradeFailure.key }
    }
}

/// The tutor: the subscription that writes lessons. Only Claude and Codex can, because their
/// helpers run on a subscription's own sign-in. Chosen in Setup, TutorSettings or RepositoryOptions,
/// used by Tutor.swift.
extension Provider {
    /// Nil until a tutor is chosen, which is the default. Nothing is sent anywhere before that.
    #if UITEST
        // UI tests never read or change your settings. tests/ui/run.sh names a provider here instead.
        static var tutor: Provider? = [Provider.claude, .codex].first {
            $0.tutorName == ProcessInfo.processInfo.environment["CADENCE_TUTOR"]
        }
        private static var testModels: [Provider: String] = [:]
        var tutorModel: String {
            get { Self.testModels[self] ?? "" }
            nonmutating set { Self.testModels[self] = newValue }
        }
    #else
        static var tutor: Provider? {
            get {
                let stored = Provider(rawValue: UserDefaults.standard.string(forKey: "tutorProvider") ?? "")
                return stored == .claude || stored == .codex ? stored : nil
            }
            set { UserDefaults.standard.set(newValue?.rawValue ?? "", forKey: "tutorProvider") }
        }
        /// Empty means the helper's own default model.
        var tutorModel: String {
            get { UserDefaults.standard.string(forKey: "tutorModel." + rawValue) ?? "" }
            nonmutating set { UserDefaults.standard.set(newValue, forKey: "tutorModel." + rawValue) }
        }
    #endif
    /// What the page shows: "" while no tutor is chosen, else "Claude" or "ChatGPT".
    static var tutorLabel: String { tutor?.title ?? "" }
    /// The value of tutor.py's --provider.
    var tutorName: String { self == .codex ? "codex" : self == .claude ? "claude" : "" }
    var tutorInstallHint: String {
        self == .codex
            ? "Install the ChatGPT desktop app, then choose Sign in via Terminal in Tutor Settings."
            : "Install the Claude desktop app or Claude Code, then choose Sign in via Terminal in Tutor Settings."
    }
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

enum GradeFailure: Error {
    case missingCLI, invalid, key, connection, model, limit, signIn
    var message: String {
        switch self {
        case .signIn: return "Open Examiner Settings and choose Sign in via Terminal for this provider."
        case .missingCLI:
            return "Install the selected command-line helper, then sign in from Examiner Settings."
        case .invalid: return "The examiner returned an incomplete assessment."
        case .key: return "Check the provider’s API key and Keychain access in Examiner Settings."
        case .connection: return "Check your connection, account sign-in, chosen model and usage limits."
        case .model: return "Choose a model in Examiner Settings. The one used is not offered to this account."
        case .limit: return "The provider’s rate or usage limit was reached."
        }
    }
}
