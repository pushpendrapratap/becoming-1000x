// Exercise the offline command in a disposable checkout, then run the app's real refresh.
import Foundation
import CoreGraphics

let scratch = URL(fileURLWithPath: CommandLine.arguments[1]).appendingPathComponent("move")
try fm.createDirectory(at: scratch, withIntermediateDirectories: false)
// A launched app and a restore must exclude each other, in either order.
do {
    let held = try Library.holdAppLock(scratch)
    do {
        _ = try Library.holdAppLock(scratch)
        check(false, "two apps could save competing copies")
    } catch let error as Failure {
        check(error.localizedDescription.contains("Cannot lock"), "second app blocked")
    }
    let contender = Process()
    contender.executableURL = URL(fileURLWithPath: "/usr/bin/lockf")
    contender.arguments = ["-k", "-s", "-t", "0", scratch.path, "/usr/bin/true"]
    try contender.run()
    contender.waitUntilExit()
    check(contender.terminationStatus == 75, "an open app blocks restore even before its first save")
    try held.close()
    let fd = open(scratch.path, O_RDONLY | O_DIRECTORY)
    guard fd >= 0, flock(fd, LOCK_EX | LOCK_NB) == 0 else { throw Failure("Cannot simulate restore") }
    defer { close(fd) }
    do {
        _ = try Library.holdAppLock(scratch)
        check(false, "app must not load during restore")
    } catch let error as Failure {
        check(error.localizedDescription.contains("Cannot lock"), "restore blocks a concurrent app load")
    }
}

do {
    let reopened = try Library.holdAppLock(scratch)
    let file = scratch.appendingPathComponent("Library.plist")
    let empty = try Library.load(file)
    check(empty.docs.isEmpty && empty.roots.isEmpty, "a missing file allows first use after reopening")
    try fm.createSymbolicLink(atPath: file.path, withDestinationPath: "missing")
    for invalid in [file, scratch] {
        do {
            _ = try Library.load(invalid)
            check(false, "invalid library must not open as empty")
        } catch let error as Failure {
            check(error.localizedDescription.contains("Cannot"), "reopened app refuses an invalid library")
        }
    }
    try reopened.close()
}

let backup = scratch.appendingPathComponent("Backup.plist")
let installed = scratch.appendingPathComponent(".Memory.noindex/Library.plist")
let old = scratch.appendingPathComponent("Original")
let moved = scratch.appendingPathComponent("Moved notes")
let note = moved.appendingPathComponent("Study.md")
let hidden = moved.appendingPathComponent("Draft.md")
let single = scratch.appendingPathComponent("One.txt")
let other = scratch.appendingPathComponent("Other.txt")
let body = Data("Try the second lens.".utf8)
let message = Handoff(version: 1, id: UUID().uuidString.lowercased(), origin: "Overnight",
    destination: "memory", project: "Optics", location: "Report", text: "Keep the lens.",
    date: "2026-01-01T00:00:00Z", moment: nil, runID: "0123456789")

func run(_ paths: [String], from input: URL = backup) throws -> (Int32, String) {
    let task = Process()
    task.executableURL = URL(fileURLWithPath: CommandLine.arguments[2])
    task.currentDirectoryURL = scratch
    task.arguments = [input.path, scratch.path]
    let stdin = Pipe(), output = Pipe()
    task.standardInput = stdin
    task.standardOutput = output
    task.standardError = output
    try task.run()
    try stdin.fileHandleForWriting.write(contentsOf: Data(paths.map { $0 + "\n" }.joined().utf8))
    try stdin.fileHandleForWriting.close()
    let result = output.fileHandleForReading.readDataToEndOfFile()
    task.waitUntilExit()
    return (task.terminationStatus, String(decoding: result, as: UTF8.self))
}

func rejects(_ paths: [String], _ reason: String, from input: URL = backup) throws {
    let (code, report) = try run(paths, from: input)
    check(code == 1 && report.contains(reason) && !fm.fileExists(atPath: installed.path),
          "no install on \(reason) — \(report)")
    // Report each bad install independently, without blocking the next scenario.
    if fm.fileExists(atPath: installed.path) { try fm.removeItem(at: installed.deletingLastPathComponent()) }
}

try fm.createDirectory(at: old, withIntermediateDirectories: false)
try body.write(to: old.appendingPathComponent("Study.md"))
try Data("Leave out.".utf8).write(to: old.appendingPathComponent("Draft.md"))
try body.write(to: single)
var lib = Library()
try lib.add(old.path, "Optics")
try lib.add(single.path, "Duplicate text")
lib.refresh(embed: false)
lib.exclude(lib.docs.first { $0.name == "Draft.md" }!)
lib.docs[0].items[0].correction = "Use lens three."
lib.docs[1].items[0].correction = "Separate copy."
lib.capture("Try again tomorrow.", "Optics")
try lib.keepShared(message)
try lib.save(backup)
let original = try Data(contentsOf: backup)
try fm.copyItem(at: old, to: moved)
try fm.removeItem(at: old)
try fm.moveItem(at: single, to: other)
let answers = [moved.path, other.path]

try rejects([], "cancelled")
try rejects([""], "Choose a local")
try rejects([moved.path, note.path], "separate")
try rejects([moved.path, moved.path], "separate")
try rejects(answers, "local backup", from: single)
try rejects(answers, "Restore stopped", from: note)
let extra = moved.appendingPathComponent("Unknown.md")
try fm.moveItem(at: hidden, to: extra)
try rejects(answers, "Unexpected file")

// A formerly excluded file that cannot be read today can become readable tomorrow.
// Bring it back before refresh to demonstrate what a mistaken install would expose.
try fm.setAttributes([.posixPermissions: 0], ofItemAtPath: extra.path)
guard !fm.isReadableFile(atPath: extra.path) else { throw Failure("Expected an unreadable test file") }
let unreadable = try run(answers)
try fm.setAttributes([.posixPermissions: 0o600], ofItemAtPath: extra.path)
check(unreadable.0 == 1 && unreadable.1.contains("exclusion") && !fm.fileExists(atPath: installed.path),
      "unreadable file with missing exclusion must prevent installation")
if fm.fileExists(atPath: installed.path) {
    var leaked = try Library.load(installed)
    leaked.refresh(embed: false)
    check(!leaked.docs.contains { $0.path == extra.path }, "renamed exclusion surfaced on refresh")
    try fm.removeItem(at: installed.deletingLastPathComponent())
}
try fm.moveItem(at: extra, to: scratch.appendingPathComponent("Held.md"))
try Data().write(to: extra)
try rejects(answers, "exclusion")
try fm.removeItem(at: extra)
try fm.createSymbolicLink(at: moved.appendingPathComponent("LinkedFolder"), withDestinationURL: scratch)
try rejects(answers, "exclusion")
try fm.removeItem(at: moved.appendingPathComponent("LinkedFolder"))
// Omitting the excluded file is safe if nothing unaccounted for remains.
let omitted = try run(answers)
let withoutDraft = try Library.load(installed)
check(omitted.0 == 0 && withoutDraft.excluded == [hidden.path], "keep an absent exclusion by path")
try fm.removeItem(at: installed.deletingLastPathComponent())
try fm.moveItem(at: scratch.appendingPathComponent("Held.md"), to: hidden)
let lower = moved.appendingPathComponent("study.md")
try fm.moveItem(at: note, to: lower)
try rejects(answers, "Unexpected file")
try fm.removeItem(at: lower)
try rejects(answers, "Missing original")
try fm.createSymbolicLink(at: note, withDestinationURL: other)
try rejects(answers, "Unreadable")
try fm.removeItem(at: note)
try Data("Try the fourth lens.".utf8).write(to: note)
try rejects(answers, "Changed")
try body.write(to: note)
try fm.setAttributes([.modificationDate: Date(timeIntervalSince1970: 0)], ofItemAtPath: note.path)

let partial = scratch.appendingPathComponent("Partial.plist")
var incomplete = lib
incomplete.docs[0].digest += "|partial"
try incomplete.save(partial)
try rejects(answers, "partially indexed", from: partial)
let result = try run(answers)
guard result.0 == 0 else { throw Failure(result.1) }
var restored = try Library.load(installed)
restored.refresh(embed: false)
check(restored.reused == 2 && restored.docs.count == 4, "all files reused after refresh")
check(restored.docs.first { $0.path == note.path }?.items.first?.correction == "Use lens three."
    && restored.docs.first { $0.path == other.path }?.items.first?.correction == "Separate copy.",
    "different corrections for identical content, including changed copy date")
try restored.keepShared(message)
check(restored.docs.filter(\.note).count == 2 && restored.docs.contains { $0.sharedRun == message.runID }
    && restored.docs.contains { $0.items.first?.text == "Try again tomorrow." }, "note and kept report survive")
try fm.moveItem(at: hidden, to: extra)
try body.write(to: hidden)
restored.refresh(embed: false)
check(restored.docs.count == 4 && restored.excluded == [hidden.path], "both exclusion keys follow the move")
try fm.removeItem(at: hidden)
try fm.moveItem(at: extra, to: hidden)
let first = try Data(contentsOf: installed)
let retry = try run(answers)
let unchanged = try Data(contentsOf: installed) == first && Data(contentsOf: backup) == original
check(retry.0 == 1 && retry.1.contains("fresh checkout") && unchanged, "no overwrite on retry")
let leftovers = try fm.contentsOfDirectory(atPath: scratch.path)
check(!leftovers.contains { $0.hasPrefix(".Memory-restore-") }, "no temporary libraries left")
let onlyNotes = scratch.appendingPathComponent("Notes.plist")
lib.forget(old.path)
lib.forget(single.path)
try lib.save(onlyNotes)
try fm.removeItem(at: installed.deletingLastPathComponent())
let notesResult = try run([], from: onlyNotes)
let notesLibrary = try Library.load(installed)
check(notesResult.0 == 0 && notesLibrary.docs.count == 2 && notesLibrary.roots.isEmpty,
      "library with only notes and kept messages")

// A faithful copy may include many entries that refresh never indexed.
try fm.removeItem(at: installed.deletingLastPathComponent())
let ignored = moved.appendingPathComponent("helper.md")
try fm.createSymbolicLink(at: ignored, withDestinationURL: other)
try Data().write(to: moved.appendingPathComponent("__init__.py"))
try Data([0, 255]).write(to: moved.appendingPathComponent("binary.txt"))
let blankPDF = moved.appendingPathComponent("blank.pdf")
var box = CGRect(x: 0, y: 0, width: 100, height: 100)
let pdf = CGContext(blankPDF as CFURL, mediaBox: &box, nil)!
pdf.beginPDFPage(nil)
pdf.endPDFPage()
pdf.closePDF()
let withSkipped = try run(answers)
check(withSkipped.0 == 0, "ignore links, empty files, binary text and blank PDFs: \(withSkipped.1)")
if withSkipped.0 == 0 {
    var checked = try Library.load(installed)
    checked.refresh(embed: false)
    check(checked.docs.count == 4 && checked.reused == 2, "skipped files stay out on launch")
    try fm.removeItem(at: installed.deletingLastPathComponent())
}

// Build a real partial file at the library boundary. The next file never fit.
let capped = scratch.appendingPathComponent("Capped")
try fm.createDirectory(at: capped, withIntermediateDirectories: false)
for n in 0...4 {
    let count = n == 4 ? 5999 : 6000
    try Data(String(repeating: "Line.\n", count: count).utf8).write(to: capped.appendingPathComponent("\(n).txt"))
}
let tail = capped.appendingPathComponent("5.txt")
try Data("Final line\nOverflow".utf8).write(to: tail)
try body.write(to: capped.appendingPathComponent("6.txt"))
var full = Library()
try full.add(capped.path, "Capped")
full.refresh(embed: false)
guard full.docs.count == 6 && full.docs[5].items.count == 1 && full.docs[5].digest.hasSuffix("|partial")
else { throw Failure("Wrong test boundary") }
full.docs[5].items[0].correction = "Last correction"
try full.save(partial)
let relocated = scratch.appendingPathComponent("Relocated")
try fm.moveItem(at: capped, to: relocated)
// If an old exclusion went missing, an overflow file could be that renamed
// exclusion. Do not let a later expansion index it without the owner checking.
let ambiguous = scratch.appendingPathComponent("Ambiguous.plist")
var uncertain = full
uncertain.excluded.insert(capped.appendingPathComponent("Private.md").path)
try uncertain.save(ambiguous)
try rejects([relocated.path], "exclusion", from: ambiguous)
let overflow = relocated.appendingPathComponent("6.txt")
try Data().write(to: overflow)
try rejects([relocated.path], "exclusion", from: ambiguous)
try body.write(to: overflow)
let atLimit = try run([relocated.path], from: partial)
check(atLimit.0 == 0, "restore at passage cap: \(atLimit.1)")
if atLimit.0 == 0 {
    var copy = try Library.load(installed)
    copy.refresh(embed: false)
    check(copy.docs.count == 6 && copy.docs.last?.items.first?.correction == "Last correction"
        && copy.docs.last?.digest.hasSuffix("|partial") == true, "partial correction survives first refresh")
    try fm.removeItem(at: relocated.appendingPathComponent("0.txt"))
    copy.refresh(embed: false)
    let expanded = copy.docs.first { $0.name == "5.txt" }
    check(expanded?.items.count == 2 && expanded?.items.first?.correction == "Last correction",
          "partial correction survives expansion")
}
finishChecks()
