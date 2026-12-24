// The personal vocabulary from Preferences: preferred terms and "heard = replacement" corrections.

import Foundation

struct Vocabulary {
    /// The text exactly as typed in Preferences, one entry per line.
    var entries: String
    static let initial = "Codex\nCadence\nSwiftUI\nGitHub\ncodecs = Codex"

    /// (what Whisper may write, what it should be). A line without "=" maps a term to itself, which
    /// still fixes its capitalization.
    var pairs: [(String, String)] {
        entries.split(separator: "\n").compactMap {
            let parts = $0.split(separator: "=", maxSplits: 1).map { String($0).trimmed }
            guard let heard = parts.first, let wanted = parts.last, !heard.isEmpty, !wanted.isEmpty else {
                return nil
            }
            return (heard, wanted)
        }
    }

    /// Preferred terms for Whisper's prompt. Kept short because a long prompt slows every decode.
    var hint: String {
        var seen = Set<String>()
        let hint = String(
            pairs.map { $0.1 }.filter { seen.insert($0).inserted }.joined(separator: ", ").prefix(260))
        return hint.isEmpty ? "" : hint + "."
    }

    /// Corrects a finished transcript. Whole words only. \p{L} keeps this right for Hindi letters.
    func apply(_ text: String) -> String {
        pairs.reduce(text) { result, pair in
            result.sub(
                "(?i)(?<![\\p{L}\\d])" + NSRegularExpression.escapedPattern(for: pair.0) + "(?![\\p{L}\\d])",
                NSRegularExpression.escapedTemplate(for: pair.1))
        }
    }
}
