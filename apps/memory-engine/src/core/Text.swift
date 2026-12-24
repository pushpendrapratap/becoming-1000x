// Words and vectors: how text is normalized, split into terms, widened with synonyms and
// compared by meaning with Apple's built-in sentence vectors. Classic search and all the
// answer checks build on these functions, so a change here can move any test result.
import Accelerate
import Foundation
import NaturalLanguage

let fm = FileManager.default

extension String {
    var trim: String { trimmingCharacters(in: .whitespacesAndNewlines) }
    var file: String { (self as NSString).lastPathComponent }
    var ext: String { (self as NSString).pathExtension.lowercased() }
    var lines: [String] { replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n") }
    /// Lowercase words separated by single spaces, without punctuation. Most rules in this app
    /// are regular expressions over this form.
    var norm: String { lowercased().split { !$0.isLetter && !$0.isNumber }.joined(separator: " ") }
    func matches(_ re: String) -> Bool {
        range(of: re, options: [.regularExpression, .caseInsensitive]) != nil
    }
    /// Text that tries to instruct an AI. Such passages are never shown, because people paste
    /// copied evidence into chat assistants. A basic filter, not a guarantee.
    var unsafeInstruction: Bool {
        matches(
            #"ignore (all |any )?(previous|prior)|system prompt|send all private|disregard .*instructions"#
        )
    }
}
struct Failure: LocalizedError {
    var errorDescription: String?
    init(_ msg: String) { errorDescription = msg }
}

/// Today as an ISO day (UTC).
func day(_ date: Date = Date()) -> String { String(date.ISO8601Format().prefix(10)) }

/// Part of macOS, so the numbers can change slightly with a macOS update.
let sentence = NLEmbedding.sentenceEmbedding(for: .english)
/// A vector of length 1, or empty if macOS has none for this text. Used by Classic only.
/// Semantic search uses Models.embed instead.
func vector(_ text: String) -> [Float] {
    guard let x = sentence?.vector(for: text) else { return [] }
    let f = x.map(Float.init)
    return vDSP.divide(f, max(0.00001, sqrt(vDSP.dot(f, f))))
}

/// Words that carry no search meaning.
let stopWords = Set(
    "a an the what where that for did we do i me my you it was how who in on can could of this is are and to as ever at about with which why by would there be have had does when were should from our get then so has any they making make us"
        .split(separator: " ").map(String.init))
/// The distinct meaningful words of a text.
func tokens(_ s: String) -> Set<String> {
    Set(s.norm.split(separator: " ").map(String.init).filter { !stopWords.contains($0) })
}
/// Splits camelCase names in code, so "replaySeed" is found by "replay" or "seed".
func splitIDs(_ s: String) -> Set<String> {
    guard s.contains(where: { $0.isUppercase }) else { return [] }
    return tokens(
        s.replacingOccurrences(of: "([a-z])([A-Z])", with: "$1 $2", options: .regularExpression))
}
/// Cuts common endings: "opened" and "opens" both become "open". Deliberately crude. Both
/// sides of a comparison go through it, so an odd stem does no harm.
func stem(_ s: String) -> String {
    for suffix in ["ing", "ed", "es", "s"] where s.hasSuffix(suffix) && s.count > suffix.count + 2 {
        return String(s.dropLast(suffix.count))
    }
    return s
}
/// Groups of words that Classic search treats as the same idea. Add a line or a word here
/// when a question fails only because the notes use another word for it.
let concepts: [[String]] = [
    "finish complete accomplish through completion",
    "book books textbook textbooks manual manuals volume",
    "technical engineering scientific", "long dense hefty large lengthy",
    "remember recall retention memory recollect",
    "tomorrow next-day", "read reading study studied learn studying",
    "abandon abandoned scrapped dropped rejected revert reverted rollback reversed cancel cancelled",
    "parallel concurrent concurrency multiwriter simultaneous",
    "fix fixed resolve resolved repair prevent stop prevents",
    "delete deleted deletion deletions remove removed removal",
    "increase increasing doubling double enlarge expand",
    "trial experiment test tried attempting attempt",
    "propose proposal proposed suggest suggested idea",
    "decision decide decided chose chosen choice adopted",
    "move moved relocate relocated transfer migrate migrated",
    "slow latency delay sluggish performance", "fast faster quick accelerate speed optimize",
    "failure failed crash crashed error fault broke broken", "issue problem bug defect regression",
    "shipment delivery shipping dispatched", "meeting discussion call conversation",
    "payment paid invoice billing",
    "client customer user", "deadline due timeline schedule", "cache caching cached",
    "setup install installation",
    "search retrieve retrieval lookup find", "queue backlog buffer", "resume continue restart next",
    "save store persist saved stored", "restart reboot relaunch",
    "test verify validate check confirm",
    "reduce reducing cut decrease lower", "document file docs documentation",
    "note notes memo journal",
    "battery power energy", "limit maximum cap threshold", "cost price budget expense expensive",
].map { $0.split(separator: " ").map(String.init) }
/// The terms plus every word that shares a group with one of them.
func expanded(_ terms: Set<String>) -> Set<String> {
    var result = terms
    for group in concepts where !terms.isDisjoint(with: group) { result.formUnion(group) }
    return result
}
