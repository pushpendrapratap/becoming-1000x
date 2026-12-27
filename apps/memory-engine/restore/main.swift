// Ask for each approved source explicitly. Never guess by filename or by identical content.
import Foundation

do {
    let backup = URL(fileURLWithPath: CommandLine.arguments[1])
    let here = URL(fileURLWithPath: fm.currentDirectoryPath)
    let staging = URL(fileURLWithPath: CommandLine.arguments[2])
    let library = try restore(backup, into: here, staging: staging) { root in
        print("Old source", root.path.debugDescription)
        print("Paste the new absolute path without quotes, or press Return to keep it.")
        guard let line = readLine() else { throw Failure("Restore cancelled.") }
        return line.isEmpty ? root.path : line
    }
    let notes = library.docs.filter(\.note).count
    let corrections = library.docs.flatMap(\.items).compactMap(\.correction).count
    print("Restored · Files \(library.docs.count - notes) · Notes and messages \(notes) · Corrections \(corrections)")
    print("Keep the backup until you have checked Sources and a corrected quote in the app.")
} catch {
    fputs("Restore stopped. \(error.localizedDescription)\n", stderr)
    exit(1)
}
