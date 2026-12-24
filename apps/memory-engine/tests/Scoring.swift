// Asks every question of a set in all four search modes. Writes one line per question to
// <scratch>/<set>.txt, which test.sh compares with tests/expected/<set>.txt, and prints
// totals. Timings are printed but not compared.
//
// Verdicts for a question the notes can answer:
//   correct   the first quote offered as an answer is the right one, and is in the file
//   WRONG     another quote was offered as the answer
//   missed    no answer offered (the right quote may still be listed as a lead)
// Verdicts for a question the notes cannot answer:
//   declined  no answer offered
//   FALSE     some quote was offered as the answer
import Foundation

func score(_ set: QuestionSet) throws {
    let modes = ["Keywords", "Classic", "Semantic 2.0", "Checked"]
    var totals = [[String: Int]](repeating: [:], count: modes.count)
    var times = [[Double]](repeating: [], count: modes.count)
    var report = "# " + (modes + ["question", "why Checked declined"]).joined(separator: " | ") + "\n"

    for question in set.questions {
        var cells = [String]()
        func record(_ mode: Int, _ answer: Answer, since start: Double) {
            times[mode].append(milliseconds() - start)
            let verdict = verdict(answer, question)
            totals[mode][verdict, default: 0] += 1
            if isListed(question, in: answer) { totals[mode]["listed", default: 0] += 1 }
            cells.append(verdict + " " + (answer.hits.first?.label ?? "-"))
        }
        var start = milliseconds()
        record(0, set.library.ask(question.text, question.project, keywordsOnly: true), since: start)
        start = milliseconds()
        record(1, set.library.ask(question.text, question.project), since: start)
        start = milliseconds()
        let semantic = set.library.semantic(question.text, question.project)
        record(2, semantic, since: start)
        // Checked starts from the Semantic answer, so its time includes that search.
        let checked = CheckedAnswer.review(question.text, semantic)
        record(3, checked.answer, since: start)

        // Checked may withdraw an answer. It may never add one, reorder or copy a refused quote.
        if semantic.hits.map(\.id) != checked.answer.hits.map(\.id)
            || (checked.answer.certain && !semantic.certain)
            || (!checked.answer.certain && checked.answer.copy(question.project).contains("\n> "))
        {
            check(false, "Checked only withdraws answers: " + question.text)
        }
        cells.append(question.project + ": " + question.text)
        if let reason = checked.note { cells.append(reason) }
        report += cells.joined(separator: " | ") + "\n"
    }
    try report.write(
        to: scratch.appendingPathComponent(set.name + ".txt"), atomically: true, encoding: .utf8)

    let answerable = set.questions.filter { !$0.expected.isEmpty }.count
    print("\n\(set.name): \(answerable) answerable, \(set.questions.count - answerable) unanswerable")
    print("  mode          correct  WRONG  missed  listed    declined  FALSE    median ms")
    for (i, mode) in modes.enumerated() {
        let n = totals[i]
        func column(_ key: String, _ width: Int) -> String {
            let s = String(n[key] ?? 0)
            return String(repeating: " ", count: max(0, width - s.count)) + s
        }
        print(
            "  " + mode.padding(toLength: 13, withPad: " ", startingAt: 0) + column("correct", 8)
                + column("WRONG", 7) + column("missed", 8) + column("listed", 8)
                + column("declined", 12) + column("FALSE", 7)
                + String(format: "%13.1f", times[i].sorted()[times[i].count / 2]))
    }
}

private func verdict(_ answer: Answer, _ question: Question) -> String {
    if question.expected.isEmpty { return answer.certain ? "FALSE" : "declined" }
    guard answer.certain else { return "missed" }
    // As many quotes as the app presents as the answer. The rest are only leads.
    let offered = answer.hits.prefix(answer.resume ? 6 : (answer.supportedCount ?? 1))
    let complete = question.expected.allSatisfy { quote in offered.contains(where: quote.matches) }
    return complete ? "correct" : "WRONG"
}

/// Whether the right quote is among the first three results, as an answer or as a lead.
private func isListed(_ question: Question, in answer: Answer) -> Bool {
    !question.expected.isEmpty
        && question.expected.allSatisfy { quote in answer.hits.prefix(3).contains(where: quote.matches) }
}
