// The data that is saved in Library.plist: passages, sources, approved paths. Also the JSON
// record that other apps can export.
//
// The property names are the file format. Renaming one makes existing libraries unreadable.
// A new property must be optional or have a default value for the same reason.
import Accelerate
import Foundation

/// One line of text (or up to 650 characters of a long line or PDF page). The unit of search:
/// an answer is always one or more whole passages, quoted unchanged.
struct Passage: Codable {
    var text: String
    /// Line number, or page number in a PDF. Starts at 1.
    var loc: Int
    /// ISO day found in the text, otherwise the source's date. "modified 2026-01-31" means that
    /// only the file date was known, and rules about earlier and later facts ignore it.
    var date: String
    /// What the wording suggests: Decision, Fix, Next, Trial, Lesson, Report, Proposal or Excerpt.
    var kind: String
    /// Apple sentence vector, used by Classic.
    var embedding: Data
    /// Vector of the BGE model (384 floats), used by Semantic and Checked. Nil in libraries
    /// saved before version 2.0 until the next refresh.
    var bgeSmallV1: Data?
    /// Distinct meaningful words, for keyword matching.
    var terms: Set<String>
    /// The user's note from the Correct button.
    var correction: String?
    /// Words inside camelCase names, if the text has any.
    var identifiers: Set<String>?
    /// The app that exported or shared this text, if any.
    var origin: String?

    init(_ s: String, _ n: Int, _ fallback: String, _ embed: Bool = true) {
        text = s
        loc = n
        date =
            s.range(of: #"\b\d{4}-\d\d-\d\d\b"#, options: .regularExpression).map { String(s[$0]) }
            ?? fallback
        // The first match wins. Proposal is first so that a proposal which mentions a decision
        // or a fix is not taken for one.
        let tags = [
            ("Proposal", #"\b(propos\w*|suggested|considering|might try)\b"#),
            ("Next", #"\b(next|todo|follow.up|resume)\s*[: ]"#),
            ("Fix", #"\b(fixed|resolved|shipped|result:)"#),
            ("Decision", #"\b(decision|decided|chose|adopted|abandoned)\b"#),
            ("Trial", #"\b(trial|attempt|tried|failed)\b"#),
            ("Lesson", #"\b(lesson|learned|takeaway)\b"#),
            ("Report", #"\breport:"#),
        ]
        kind = tags.first { s.matches($0.1) }?.0 ?? "Excerpt"
        terms = tokens(s)
        if embed && s.range(of: "[a-z][A-Z]", options: .regularExpression) != nil {
            identifiers = splitIDs(s)
        }
        // A leading "2026-01-31 Decision:" says nothing about the meaning of the sentence.
        let clean = s.replacingOccurrences(
            of: #"^\d{4}-\d\d-\d\d\s*(\w+:\s*)?"#, with: "", options: .regularExpression)
        embedding = (embed ? vector(clean) : []).withUnsafeBytes { Data($0) }
        #if LOCAL_MODELS
            if embed { prepareEmbedding() }
        #endif
    }

    /// Cosine similarity with a question's Apple sentence vector. 0 if either has none.
    func similarity(_ q: [Float]) -> Float {
        guard !q.isEmpty, embedding.count == q.count * 4 else { return 0 }
        return embedding.withUnsafeBytes { b in
            let x = b.bindMemory(to: Float.self)
            return vDSP.dot(q, x)
        }
    }
}

/// One indexed file, quick note or kept inbox message.
struct Source: Codable, Identifiable {
    /// File path. For notes a made-up key: a UUID, or "handoff-<id>" for inbox messages.
    var path: String
    var project: String
    /// The approved path this file was found under. Equal to `path` for a single file or note.
    var root: String
    /// Hash of the content and its date, to skip unchanged files on refresh. Empty for notes.
    var digest: String
    var items: [Passage]
    var note = false
    /// Links back to Cadence and Overnight that came with an inbox message.
    var sharedMoment: String? = nil
    var sharedMoments: [String]? = nil
    var sharedRun: String? = nil

    var id: String { path }
    var name: String { note ? "Quick note" : path.file }
    var pdf: Bool { !note && path.ext == "pdf" }
}

/// A file or folder the user approved for indexing.
struct Root: Codable, Identifiable {
    var path: String
    var project: String
    var id: String { path }
}

/// The JSON file format for exports from other apps. See "How it works" in README.md.
struct Record: Codable {
    var project: String
    var origin: String
    var date: String
    var text: String
}
