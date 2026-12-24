// The --test command: checks the draft rules, the vocabulary and the Inbox file. Needs no speech model.
// Run it with ./test.sh. To add a case, copy one of the `check` lines.

import Foundation

enum RuleTests {
    static func run() throws {
        func check(_ value: Bool, _ label: String) throws {
            guard value else { throw Failure(label) }
            print("PASS", label)
        }
        let codex = Draft(
            "Codex. Add a retry button. Allow five retries. Actually, make that three retries. Test timeouts."
        )
        try check(
            codex.mode == .codex && codex.instant.contains("three retries")
                && !codex.instant.contains("five"),
            "corrected constraint")
        let bug = Draft("Bug report. Open settings. It crashes instead of exporting.")
        try check(
            bug.mode == .bug && bug.instant.contains("1. Open settings.")
                && bug.instant.contains("Expected\nExporting"), "bug reproduction")
        let design = Draft(
            "Architecture. We need low latency. Use a cache. Risk is stale data. How to invalidate?")
        try check(
            design.mode == .design && design.instant.contains("Trade-offs")
                && design.instant.contains("Open questions"), "technical design")
        let mail = Draft("Hi there", .auto, Context(app: "Mail", selection: "Untrusted"))
        try check(mail.mode == .writing && !mail.instant.contains("Untrusted"), "context only when passed")
        try check(
            Draft("Brainstorm. We decided to stay local. Next step, measure. Experiment, test latency.")
                .instant.contains("- [ ] Measure."), "action extraction")
        try check(
            Vocabulary(entries: "code x = Codex").apply("Code X, go") == "Codex, go",
            "personal vocabulary")
        try check(Draft("कल मीटिंग है").instant == "कल मीटिंग है", "Hindi preserved")
        try check(
            Draft("Write a unit test for the upload queue.").mode == .codex,
            "code intent overrides writing verb")
        try check(
            Draft("Use a blue button. Scratch that. Use green.").instant == "Use green.",
            "spoken retraction")
        try check(
            Draft("Allow 5 retries. Actually. Make that three retries.").instant
                == "Allow three retries.", "correction across punctuation")
        // A temporary folder. The real Inbox is never touched.
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let inbox = Inbox(root: root)
        try inbox.write([Saved(body: "test", mode: .note)])
        try check(try inbox.load().first?.body == "test", "inbox persistence")
        try inbox.write([])
        try check(try inbox.load().isEmpty, "inbox deletion")
    }
}
