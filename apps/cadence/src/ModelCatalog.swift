import Foundation

/// The models a provider offers, as the provider itself lists them.
struct ModelList: Equatable {
    struct Model: Equatable {
        /// What is saved and passed on. Claude's newest models have names such as "opus", which
        /// move on to the next version by themselves.
        let id: String
        let name: String
        var about = ""
        /// Still offered, but there is a newer one of its kind.
        var earlier = false
    }
    var models: [Model]
    /// The name of the model that runs when none is chosen. Empty when the provider does not say.
    var standard = ""

    /// The name of a saved choice, where "" means that none was made. A model that is no longer
    /// listed keeps its id as its name.
    func name(of id: String) -> String {
        id.isEmpty ? standard : models.first { $0.id == id }?.name ?? id
    }
}

/// Asks a provider which models it offers at this moment. There is no list of models in Cadence,
/// because it would be out of date with the next release.
///
/// An installed helper is asked through its own interface and an API at its address for models.
/// Neither is a prompt: nothing of yours is sent, and it does not count against an allowance.
enum ModelCatalog {
    typealias Obj = [String: Any]

    // MARK: Through an installed helper

    static func list(_ provider: Provider, helper: URL, limit: Duration = .seconds(30)) async throws -> ModelList {
        let (arguments, messages) = try question(for: provider)
        let process = Process()
        let input = Pipe()
        let output = Pipe()
        process.executableURL = helper
        process.arguments = arguments
        process.environment = Provider.helperEnvironment
        process.currentDirectoryURL = FileManager.default.temporaryDirectory
        process.standardInput = input
        process.standardOutput = output
        process.standardError = FileHandle.nullDevice
        do { try process.run() } catch { throw GradeFailure.missingCLI }
        // Also ends a helper that has answered but does not quit.
        Task {
            try? await Task.sleep(for: limit)
            if process.isRunning { process.terminate() }
        }
        let writer = input.fileHandleForWriting
        // Writing to a helper that has already quit must be an error here, not the end of the app.
        _ = fcntl(writer.fileDescriptor, F_SETNOSIGPIPE, 1)
        for message in messages {
            try? writer.write(contentsOf: JSONSerialization.data(withJSONObject: message) + Data([10]))
        }
        if messages.isEmpty { try? writer.close() }

        var list = ModelList(models: [])
        for await line in output.lines {
            guard let found = answer(of: provider, line) else { continue }
            list.models += found.models
            list.standard = found.standard
            // Gemini prints one model on each line. The others answer once and then wait for more.
            if provider != .gemini { break }
        }
        // The helper now quits by itself. It is not stopped, because it may be saving a newer list.
        try? writer.close()
        guard !list.models.isEmpty else {
            if process.isRunning { process.terminate() }
            throw GradeFailure.connection
        }
        return list
    }

    /// How each helper is asked: its arguments, and the lines for its standard input.
    private static func question(for provider: Provider) throws -> (arguments: [String], messages: [Obj]) {
        switch provider {
        case .claude:
            // The first message of every program that drives Claude Code. No prompt follows it.
            return (
                [
                    "--safe-mode", "--print", "--verbose", "--input-format", "stream-json", "--output-format",
                    "stream-json", "--no-session-persistence", "--tools", "", "--strict-mcp-config",
                    "--disable-slash-commands",
                ], [["type": "control_request", "request_id": "1", "request": ["subtype": "initialize"]]]
            )
        case .codex:
            return (
                ["app-server"],
                [
                    ["id": 0, "method": "initialize", "params": ["clientInfo": ["name": "cadence", "version": "1"]]],
                    ["method": "initialized"],
                    ["id": 1, "method": "model/list", "params": ["limit": 100]],
                ]
            )
        case .gemini: return (["models"], [])
        default: throw GradeFailure.missingCLI
        }
    }

    /// The models in one line of a helper's output, or nil for a line about something else.
    static func answer(of provider: Provider, _ line: String) -> ModelList? {
        if provider == .gemini {
            let parts = line.split(separator: "\t", maxSplits: 1).map(String.init)
            return parts.count == 2 ? model(parts[0], parts[1]).map { ModelList(models: [$0]) } : nil
        }
        guard let message = (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? Obj else { return nil }
        if provider == .codex {
            guard message["id"] as? Int == 1, let all = (message["result"] as? Obj)?["data"] as? [Obj] else {
                return nil
            }
            let shown = all.filter { $0["hidden"] as? Bool != true }
            let standard = shown.first { $0["isDefault"] as? Bool == true }
            return ModelList(
                models: shown.compactMap { model($0["model"], $0["displayName"], $0["description"]) },
                standard: standard?["displayName"] as? String ?? "")
        }
        guard message["type"] as? String == "control_response",
            let all = ((message["response"] as? Obj)?["response"] as? Obj)?["models"] as? [Obj]
        else { return nil }
        // The entry "default" says which model it stands for, by an id that another entry names.
        let standard = all.first { $0["value"] as? String == "default" }?["resolvedModel"] as? String ?? ""
        let named = all.filter { $0["value"] as? String != "default" }
        return ModelList(
            models: named.compactMap {
                model($0["value"], $0["displayName"], $0["description"], earlier: $0["overflow"] as? Bool == true)
            },
            standard: named.first { $0["resolvedModel"] as? String == standard }?["displayName"] as? String
                ?? standard)
    }

    // MARK: With an API key

    static func list(_ provider: Provider, key: String) async throws -> ModelList {
        let answer: Data
        // Gemini and Grok refuse a wrong key as a bad request, which elsewhere means a wrong model.
        do { answer = try await CloudExaminer.send(request(provider, key: key)) } catch GradeFailure.model {
            throw GradeFailure.key
        }
        let list = try parse(provider, answer)
        guard !list.models.isEmpty else { throw GradeFailure.invalid }
        return list
    }

    static func request(_ provider: Provider, key: String) throws -> URLRequest {
        let address: String
        switch provider {
        case .claude: address = "https://api.anthropic.com/v1/models?limit=1000"
        case .gemini: address = "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000"
        case .grok: address = "https://api.grok.com/v1/models"
        default: throw GradeFailure.invalid
        }
        var request = URLRequest(url: URL(string: address)!, timeoutInterval: 30)
        request.allHTTPHeaderFields = CloudExaminer.headers(provider, key: key)
        return request
    }

    /// Only models that can answer a question in text. The lists also have models for pictures and search.
    static func parse(_ provider: Provider, _ data: Data) throws -> ModelList {
        guard let answer = (try? JSONSerialization.jsonObject(with: data)) as? Obj,
            let all = (answer["data"] ?? answer["models"]) as? [Obj]
        else { throw GradeFailure.invalid }
        switch provider {
        case .claude:
            return ModelList(
                models: all.filter { $0["lifecycle"] as? String != "retired" }.compactMap {
                    model($0["id"], $0["display_name"], earlier: $0["lifecycle"] as? String == "deprecated")
                })
        case .gemini:
            return ModelList(
                models: all.filter {
                    ($0["supportedGenerationMethods"] as? [String])?.contains("generateContent") == true
                }.compactMap {
                    let id = ($0["name"] as? String)?.replacingOccurrences(of: "models/", with: "")
                    return model(id, $0["displayName"], $0["description"])
                })
        case .grok:
            let newest = all.sorted { $0["created"] as? Int ?? 0 > $1["created"] as? Int ?? 0 }
            return ModelList(
                models: newest.filter { $0["completion_text_token_price"] is Int }.compactMap { model($0["id"], nil) })
        default: throw GradeFailure.invalid
        }
    }

    /// Nil for an id that Cadence would refuse to pass on, so that it is never offered.
    private static func model(_ id: Any?, _ name: Any?, _ about: Any? = nil, earlier: Bool = false)
        -> ModelList.Model?
    {
        guard let id = id as? String, TutorMessages.validModel(id) else { return nil }
        let about = about as? String ?? ""
        return ModelList.Model(
            id: id, name: String((name as? String ?? id).prefix(80)),
            about: about.count > 90 ? about.prefix(89) + "…" : about, earlier: earlier)
    }
}
