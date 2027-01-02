import Foundation

/// The checks around lessons that need no window: what the page may ask for, the arguments
/// that become of it for pipeline/tutor.py, and the lines that tutor.py and narrate.py print.
/// Kept apart from Tutor.swift so that tests/swift/ProviderTests.swift can run them.
/// docs/architecture.md describes the messages and both scripts.
enum TutorMessages {
    /// What a `lessonMake` message asks for.
    enum Request: Equatable {
        case lessons([String])
        case file(Int)
        case question(String, chapter: Int, passage: Int?, lab: Bool = false)
        /// Explain the whole repository. `large` means that less than half of it fits and the
        /// person knows.
        case walk(depth: String, large: Bool)
    }

    /// How a `lessonMake` message wants it written.
    struct Manner: Equatable {
        /// How the book is taught, such as "computer-systems". Nil leaves it to tutor.py.
        var field: String?
        /// Write lessons that are there already anew.
        var again = false
    }

    /// One line printed by `tutor.py make`.
    enum Line: Equatable {
        case ready(String)
        case done
        case failed(String)
        case progress(String)
    }

    /// What narrate.py makes a recording of: a passage, or one step of a lesson.
    enum Spoken: Hashable {
        case passage(Int)
        case step(lesson: String, Int)
    }

    /// One line printed by narrate.py.
    enum Narrated: Equatable {
        case ready(Spoken)
        /// Only this one cannot be spoken.
        case unspeakable(Spoken)
        /// The voice itself does not work.
        case failed
    }

    /// A lesson the plan offers, such as c3p1.
    static let plannedID = "c[0-9]{1,4}p[0-9]{1,3}"
    /// Any saved lesson: planned, about one file (f120), an answer (q4) or part of a walkthrough (w2).
    static let lessonID = plannedID + "|f[0-9]{1,7}|q[0-9]{1,5}|w[0-9]{1,3}"
    /// How much of a repository a walkthrough reads.
    static let depths = ["essentials", "thorough"]

    /// Whether all of `text` matches. Swift's `$` would also accept a trailing line break.
    static func matches(_ text: String, _ pattern: String) -> Bool {
        text.range(of: "\\A(?:" + pattern + ")\\z", options: .regularExpression) != nil
    }

    /// JavaScript's `true` also arrives as a number, and Swift reads 1 as `true`. This tells them apart.
    private static func isBoolean(_ value: Any?) -> Bool {
        (value as? NSNumber).map { CFGetTypeID($0) == CFBooleanGetTypeID() } ?? false
    }

    /// A whole number of zero or more.
    private static func count(_ value: Any?) -> Int? {
        guard !isBoolean(value), let whole = value as? Int, whole >= 0 else { return nil }
        return whole
    }

    /// The request in a `lessonMake` message, or nil if anything about it is unexpected.
    /// Exactly one of `ids`, `file`, `question` and `walk` must be present.
    static func request(_ data: [String: Any]) -> Request? {
        let given = ["ids", "file", "question", "walk"].filter { data[$0] != nil && !(data[$0] is NSNull) }
        guard given.count == 1 else { return nil }
        if let lab = data["lab"], given[0] != "question" || !isBoolean(lab) { return nil }
        switch given[0] {
        case "ids":
            guard let ids = data["ids"] as? [String], (1...400).contains(ids.count),
                ids.allSatisfy({ matches($0, plannedID) })
            else { return nil }
            // Two jobs for one lesson would write the same file.
            var seen = Set<String>()
            return .lessons(ids.filter { seen.insert($0).inserted })
        case "file":
            return count(data["file"]).map { .file($0) }
        case "walk":
            guard let depth = data["walk"] as? String, depths.contains(depth) else { return nil }
            let large = data["large"]
            if large == nil || large is NSNull { return .walk(depth: depth, large: false) }
            return isBoolean(large) ? .walk(depth: depth, large: large as? Bool == true) : nil
        default:
            guard let text = data["question"] as? String, let chapter = count(data["ch"]) else { return nil }
            let passage = data["i"]
            let hasPassage = passage != nil && !(passage is NSNull)
            if hasPassage && count(passage) == nil { return nil }
            // One line without control characters: it becomes a command-line argument and a title.
            let spaced = text.unicodeScalars.map {
                CharacterSet.whitespacesAndNewlines.contains($0) ? " " : Character($0)
            }
            let visible = String(spaced).unicodeScalars.filter { !CharacterSet.controlCharacters.contains($0) }
            let question = String(String.UnicodeScalarView(visible)).split(separator: " ").joined(separator: " ")
            guard (3...600).contains(question.count) else { return nil }
            return .question(
                question, chapter: chapter, passage: hasPassage ? count(passage) : nil,
                lab: data["lab"] as? Bool == true)
        }
    }

    /// The manner in a `lessonMake` message, or nil if anything about it is unexpected. A page that
    /// does not know about it sends neither `field` nor `again`.
    static func manner(_ data: [String: Any]) -> Manner? {
        func isGiven(_ name: String) -> Bool { data[name] != nil && !(data[name] is NSNull) }
        var manner = Manner()
        if isGiven("field") {
            guard let field = data["field"] as? String, matches(field, "[a-z][a-z-]{0,39}") else { return nil }
            manner.field = field
        }
        if isGiven("again") {
            guard isBoolean(data["again"]) else { return nil }
            manner.again = data["again"] as? Bool == true
            // tutor.py refuses the two together. A walkthrough keeps what it has and writes the rest.
            if manner.again && isGiven("walk") { return nil }
        }
        return manner
    }

    /// A model name that is safe as a command-line argument. The same characters as for the
    /// graders (CloudExaminer.request), and a first character that cannot start an option.
    static func validModel(_ name: String) -> Bool {
        matches(name, "[A-Za-z0-9][A-Za-z0-9._-]{0,99}")
    }

    /// Who writes, for tutor.py and rewrite_tests.py. `provider` is "claude" or "codex". An empty or
    /// odd model name is left out, and the helper then uses its own default.
    static func writer(_ manner: Manner, provider: String, helper: String, model: String) -> [String] {
        ["--provider", provider, "--helper", helper] + (validModel(model) ? ["--model", model] : [])
            + (manner.field.map { ["--field", $0] } ?? [])
    }

    /// The arguments of `tutor.py make`.
    static func arguments(
        for request: Request, _ manner: Manner = Manner(), edition: String, provider: String, helper: String,
        model: String
    ) -> [String] {
        var arguments = ["make", edition] + writer(manner, provider: provider, helper: helper, model: model)
        if manner.again { arguments.append("--again") }
        switch request {
        case .lessons(let ids): arguments += ids
        case .file(let number): arguments += ["--file", String(number)]
        case .question(let text, let chapter, let passage, let lab):
            // Joined with "=", so a question that starts with a dash is not read as an option.
            arguments += ["--ask=" + text, "--chapter", String(chapter)]
            if let passage { arguments += ["--passage", String(passage)] }
            if lab { arguments.append("--lab") }
        case .walk(let depth, let large): arguments += ["--walk", depth] + (large ? ["--large"] : [])
        }
        return arguments
    }

    /// What one output line of `tutor.py make` means. Anything unknown is progress to show.
    static func line(_ text: String) -> Line {
        if text == "DONE" { return .done }
        if text == "ERROR" || text.hasPrefix("ERROR ") {
            let reason = text.dropFirst(6).trimmingCharacters(in: .whitespaces)
            return .failed(reason.isEmpty ? "The tutor could not write the lesson." : reason)
        }
        if text.hasPrefix("READY ") {
            let id = String(text.dropFirst(6))
            if matches(id, lessonID) { return .ready(id) }
        }
        return .progress(String(text.prefix(300)))
    }

    /// The steps in a `warmLesson` message, or nil if anything about it is unexpected.
    /// `keys` become file names, so they must look exactly like audio ids.
    static func steps(_ data: [String: Any]) -> (lesson: String, steps: [Int], keys: [String])? {
        guard let lesson = data["lesson"] as? String, matches(lesson, lessonID),
            let wanted = data["steps"] as? [Any], wanted.count <= 8,
            let keys = data["keys"] as? [String], keys.count == wanted.count,
            keys.allSatisfy({ matches($0, "[0-9a-f]{18}") })
        else { return nil }
        let steps = wanted.compactMap { count($0) }
        guard steps.count == wanted.count else { return nil }
        return (lesson, steps, keys)
    }

    /// What one output line of narrate.py means: an entry, "failed <entry>" or "error".
    static func narrated(_ line: String) -> Narrated? {
        if line == "error" { return .failed }
        if line.hasPrefix("failed ") { return spoken(String(line.dropFirst(7))).map(Narrated.unspeakable) }
        return spoken(line).map(Narrated.ready)
    }

    /// An entry: a passage number or "<lesson id>:<step>".
    private static func spoken(_ text: String) -> Spoken? {
        if matches(text, "[0-9]{1,9}"), let item = Int(text) { return .passage(item) }
        let parts = text.split(separator: ":", omittingEmptySubsequences: false)
        guard parts.count == 2, matches(String(parts[0]), lessonID), matches(String(parts[1]), "[0-9]{1,6}"),
            let step = Int(parts[1])
        else { return nil }
        return .step(lesson: String(parts[0]), step)
    }
}
