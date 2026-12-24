// The "Checked" mode, the app's default: takes a Semantic answer and withdraws it if the quote
// measures something else, belongs to another subject or shows another point in time.
// It can only withdraw. It never adds, changes or reorders quotes, so a withdrawn answer
// still shows its passages as leads, and "Copy evidence" disappears.
import Foundation

struct CheckedAnswer {
    let answer: Answer
    /// Why the answer was withdrawn, for display. Nil if nothing changed.
    var note: String?

    /// Only answers with a single quote are checked. Handoffs, conflicts, two-part answers and
    /// refusals pass through.
    static func review(_ question: String, _ baseline: Answer) -> CheckedAnswer {
        let unchanged = CheckedAnswer(answer: baseline)
        guard baseline.certain, !baseline.resume, !baseline.conflict,
            baseline.supportedCount == 1, let first = baseline.hits.first,
            question.count <= 600
        else { return unchanged }
        let rules = CheckedRules(question: question, text: first.part.textWithoutStamp)
        guard let issue = rules.mismatch() else { return unchanged }
        return CheckedAnswer(answer: Answer(hits: baseline.hits, supportedCount: 0), note: issue)
    }
}
