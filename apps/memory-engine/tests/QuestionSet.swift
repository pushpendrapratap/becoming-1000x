// Loads questions with their known answers, and builds the library they are asked of.
// Two formats, both explained in docs/evaluation.md:
//   .json  questions about folders of notes: the bundled demo or tests/notes
//   .psv   one line per passage: project|passage|question|answer words|unanswerable question
import Foundation

struct ExpectedQuote {
    let file: String
    let line: Int
    let text: String
    func matches(_ h: Hit) -> Bool {
        h.doc.name == file && h.part.loc == line && h.part.text.contains(text) && quoteIsAtItsSource(h)
    }
}

struct Question {
    let project: String
    let text: String
    /// Every quote needed for a full answer. Empty means the notes do not contain the answer.
    let expected: [ExpectedQuote]
}

struct QuestionSet {
    let name: String
    let library: Library
    let questions: [Question]

    init(file: URL) throws {
        name = file.deletingPathExtension().lastPathComponent
        let loaded = try file.pathExtension == "json" ? Self.folders(file) : Self.pairs(file)
        questions = loaded.questions
        // Search a saved and reloaded library, as the app does after a relaunch.
        var library = Library()
        for (project, path) in loaded.sources.sorted(by: { $0.key < $1.key }) {
            try library.add(path, project)
        }
        library.refresh()
        let store = scratch.appendingPathComponent(name + ".plist")
        try library.save(store)
        self.library = try Library.load(store)
    }

    private typealias Loaded = (questions: [Question], sources: [String: String])

    private static func folders(_ file: URL) throws -> Loaded {
        struct Row: Decodable {
            struct Quote: Decodable { let file: String, line: Int, text: String }
            let project: String, question: String, expect: [Quote]
        }
        let rows = try JSONDecoder().decode([Row].self, from: Data(contentsOf: file))
        let notes =
            file.lastPathComponent == "demo.json" ? demoFolder : scratch.appendingPathComponent("notes")
        let questions = rows.map { row in
            Question(
                project: row.project, text: row.question,
                expected: row.expect.map { ExpectedQuote(file: $0.file, line: $0.line, text: $0.text) })
        }
        let projects = Set(rows.map(\.project))
        return (
            questions,
            Dictionary(uniqueKeysWithValues: projects.map { ($0, notes.appendingPathComponent($0).path) })
        )
    }

    /// Only the passages are written to disk and indexed, one file per project. Questions
    /// and answers never reach the library.
    private static func pairs(_ file: URL) throws -> Loaded {
        let folder = scratch.appendingPathComponent(file.deletingPathExtension().lastPathComponent)
        var questions = [Question]()
        var passages = [String: [String]]()
        for line in try String(contentsOf: file, encoding: .utf8).lines where !line.isEmpty {
            let field = line.components(separatedBy: "|")
            precondition(
                field.count == 5 && field.allSatisfy { !$0.trim.isEmpty } && field[1].contains(field[3])
                    && field[1].count <= 650, "Bad line in \(file.lastPathComponent): \(line)")
            passages[field[0], default: []].append(field[1])
            let quote = ExpectedQuote(file: "notes.md", line: passages[field[0]]!.count, text: field[3])
            questions.append(Question(project: field[0], text: field[2], expected: [quote]))
            questions.append(Question(project: field[0], text: field[4], expected: []))
        }
        var sources = [String: String]()
        for (project, lines) in passages {
            let path = folder.appendingPathComponent(project)
            try fm.createDirectory(at: path, withIntermediateDirectories: true)
            try lines.joined(separator: "\n").write(
                to: path.appendingPathComponent("notes.md"), atomically: true, encoding: .utf8)
            sources[project] = path.path
        }
        return (questions, sources)
    }
}
