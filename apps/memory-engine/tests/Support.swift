// Helpers shared by all tests.
import Foundation
import PDFKit

private var passed = 0
private var failed = 0

/// Records a result and keeps going, so one run shows every failure.
func check(_ value: Bool, _ name: String) {
    if value {
        passed += 1
    } else {
        failed += 1
        print("FAIL", name)
    }
}

func finishChecks() -> Never {
    if passed + failed > 0 { print("  \(passed) checks passed, \(failed) failed") }
    exit(failed == 0 ? 0 : 1)
}

func milliseconds() -> Double { ProcessInfo.processInfo.systemUptime * 1000 }

/// Reopens the original file and confirms that the quote is really at the cited place.
func quoteIsAtItsSource(_ h: Hit) -> Bool {
    guard let d = try? readSafely(h.doc.path) else { return false }
    if h.doc.pdf {
        return PDFDocument(data: d)?.page(at: h.part.loc - 1)?.string?.contains(h.part.text) == true
    }
    let lines = String(decoding: d, as: UTF8.self).lines
    return lines.indices.contains(h.part.loc - 1) && lines[h.part.loc - 1].contains(h.part.text)
}
