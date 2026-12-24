import Foundation

/// Checks the on-device grader against answers with known results. Run by grading.sh.
@main struct GradingTests {
    static func main() async throws {
        let cases = try JSONDecoder().decode(
            [[String]].self, from: FileHandle.standardInput.readDataToEndOfFile())
        var failures = 0
        for row in cases {
            do {
                let grade = try await LocalExaminer.evaluate(row[1], [row[2]], row[3])[0]
                let ok = (grade["met"] as? Bool) == (row[4] == "yes")
                if !ok { failures += 1 }
                print(ok ? "PASS" : "FAIL", row[0], row[4], grade["decision"] ?? "", grade["reason"] ?? "")
            } catch {
                failures += 1
                print("ERROR", row[0], error)
            }
            fflush(stdout)
        }
        print(failures, "failures in", cases.count)
        if failures > 0 { exit(1) }
    }
}
