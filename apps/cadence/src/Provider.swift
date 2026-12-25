import Foundation
import Security

/// The services that can grade an answer, how to find each one's command-line helper, and
/// where its settings live. To add a service, add a case here, then handle it in
/// CloudExaminer (`request` and `extract`, or `account`) and in ExaminerSettings.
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

    var defaultModel: String {
        switch self {
        case .claude: return "claude-sonnet-4-6"
        case .gemini: return "gemini-3.5-flash"
        case .grok: return "grok-4.7"
        default: return ""
        }
    }
    static var selected: Provider {
        #if UITEST
            return .local
        #else
            return Provider(rawValue: UserDefaults.standard.string(forKey: "examinerProvider") ?? "")
                ?? .local
        #endif
    }
    var model: String { UserDefaults.standard.string(forKey: "model." + rawValue) ?? defaultModel }
    static var direct: Bool { selected != .local && UserDefaults.standard.bool(forKey: "directGrading") }
    static var label: String {
        selected == .local
            ? "On this Mac" : direct ? selected.rawValue : "Apple → " + selected.rawValue + " on refusal"
    }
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
/// helpers run on a subscription's own sign-in. Codex is the helper inside the ChatGPT app,
/// so people see it as "ChatGPT". Chosen in TutorSettings or RepositoryOptions, used by Tutor.swift.
extension Provider {
    /// Nil until a tutor is chosen, which is the default. Nothing is sent anywhere before that.
    #if UITEST
        // UI tests never read or change your settings. tests/ui/run.sh names a provider here instead.
        static var tutor: Provider? = [Provider.claude, .codex].first {
            $0.tutorName == ProcessInfo.processInfo.environment["CADENCE_TUTOR"]
        }
    #else
        static var tutor: Provider? {
            get {
                let stored = Provider(rawValue: UserDefaults.standard.string(forKey: "tutorProvider") ?? "")
                return stored == .claude || stored == .codex ? stored : nil
            }
            set { UserDefaults.standard.set(newValue?.rawValue ?? "", forKey: "tutorProvider") }
        }
    #endif
    /// What the page shows: "" while no tutor is chosen, else "Claude" or "ChatGPT".
    static var tutorLabel: String { tutor?.tutorTitle ?? "" }
    var tutorTitle: String { self == .codex ? "ChatGPT" : rawValue }
    /// The value of tutor.py's --provider.
    var tutorName: String { self == .codex ? "codex" : self == .claude ? "claude" : "" }
    /// Empty means the helper's own default model.
    var tutorModel: String { UserDefaults.standard.string(forKey: "tutorModel." + rawValue) ?? "" }
    var tutorHelper: URL? {
        #if UITEST
            // A script that answers like the real helper, without a network or an account.
            let fake = Locations.home.appendingPathComponent("tests/fake_tutor.py")
            return FileManager.default.fileExists(atPath: fake.path) ? fake : nil
        #else
            return helper
        #endif
    }
    var tutorInstallHint: String {
        self == .codex
            ? "Install the ChatGPT desktop app, then choose Sign in via Terminal in Tutor Settings."
            : "Install the Claude desktop app or Claude Code, then choose Sign in via Terminal in Tutor Settings."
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
        case .connection: return "Check your connection, account sign-in and usage limits."
        case .model: return "Check model availability and the model ID in Examiner Settings."
        case .limit: return "The provider’s rate or usage limit was reached."
        }
    }
}
