// Exercise the offline command in a disposable checkout, then run the app's real refresh.
import Foundation

let scratch = URL(fileURLWithPath: CommandLine.arguments[1]).appendingPathComponent("move")
try fm.createDirectory(at: scratch, withIntermediateDirectories: false)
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
try fm.moveItem(at: extra, to: hidden)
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
finishChecks()
