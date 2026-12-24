import Foundation

/// The native half of the apps without their windows, so that tests can use the real message code.
///
/// It is compiled together with shared/*.swift and apps/memory-engine/src/core/*.swift. The Share
/// dialog (Handoff.compose) is the one part that this cannot cover. INBOXES is a disposable folder:
///
///     message-tool send INBOXES              reads one message as JSON from standard input
///     message-tool pending INBOXES chief     prints the waiting messages as a JSON list
///     message-tool clear INBOXES chief ID    what an app does after saving a message
///     message-tool valid-links               one link per line in, true or false per line out
///     message-tool keep INBOXES LIBRARY      Memory: keep all messages, twice, then clear them
///     message-tool ask LIBRARY PROJECT TEXT  Memory: prints the best hit as JSON
@main struct MessageTool {
    static func main() {
        do { try run(Array(CommandLine.arguments.dropFirst())) } catch {
            FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
            exit(1)
        }
    }

    static func run(_ arguments: [String]) throws {
        func argument(_ index: Int) throws -> String {
            guard arguments.indices.contains(index) else { throw Handoff.Problem("See MessageTool.swift.") }
            return arguments[index]
        }
        func file(_ index: Int) throws -> URL { URL(fileURLWithPath: try argument(index)) }

        switch try argument(0) {
        case "send":
            let message = try JSONDecoder().decode(
                Handoff.self, from: FileHandle.standardInput.readDataToEndOfFile())
            try message.write(root: file(1))
        case "pending":
            try printJSON(Handoff.pending(argument(2), root: file(1)))
        case "clear":
            try Handoff.acknowledge(argument(2), argument(3), root: file(1))
        case "valid-links":
            while let line = readLine() { print(Handoff.validMoment(line)) }
        case "keep":
            try keep(inboxes: file(1), library: file(2))
        case "ask":
            let answer = try Library.load(file(1)).ask(argument(3), argument(2))
            guard let hit = answer.hits.first else { throw Handoff.Problem("No answer.") }
            try printJSON(
                Found(text: hit.part.text, run: hit.doc.sharedRun, links: hit.doc.sharedMoments ?? []))
        default:
            throw Handoff.Problem("See MessageTool.swift.")
        }
    }

    struct Found: Encodable {
        let text: String
        let run: String?
        let links: [String]
    }

    static func printJSON(_ value: some Encodable) throws {
        print(String(decoding: try JSONEncoder().encode(value), as: UTF8.self))
    }

    /// Keeps every message two times, because a crash between saving and clearing repeats the step.
    /// Prints how many documents the library has after it was reloaded from disk.
    static func keep(inboxes: URL, library: URL) throws {
        let messages = try Handoff.pending("memory", root: inboxes)
        var memory = try Library.load(library)
        for message in messages + messages { try memory.keepShared(message) }
        try memory.save(library)
        for message in messages { try Handoff.acknowledge("memory", message.id, root: inboxes) }
        print(try Library.load(library).docs.count)
    }
}
