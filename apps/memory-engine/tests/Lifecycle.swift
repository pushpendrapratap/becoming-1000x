// One library followed through five launches of the app: import, rename, edit, delete,
// forget. test.sh starts a new process per phase, so every phase reads what the last one
// saved. Also checks what must never be imported, and the demo's own promises.
import Foundation

/// Copy of resources/demo, made by test.sh.
let demoFolder = scratch.appendingPathComponent("demo")

func lifecycleChecks(phase: String) throws {
    let root = scratch.appendingPathComponent("lifecycle")
    let folder = root.appendingPathComponent("Film")
    let store = root.appendingPathComponent("library.plist")
    let screening = folder.appendingPathComponent("Screening.md")
    let projection = folder.appendingPathComponent("Projection.md")
    let draft = folder.appendingPathComponent("Draft.txt")
    let copy = folder.appendingPathComponent("Copy.md")
    let outside = root.appendingPathComponent("Outside.txt")
    var lib = try Library.load(store)
    func has(_ s: String) -> Bool { lib.docs.flatMap(\.items).contains { $0.text.contains(s) } }
    func write(_ s: String, _ url: URL) throws { try Data(s.utf8).write(to: url) }

    switch phase {
    case "import":
        try fm.createDirectory(at: folder, withIntermediateDirectories: true)
        try write("OutsideMarker", outside)
        try fm.createSymbolicLink(
            at: folder.appendingPathComponent("Link.txt"), withDestinationURL: outside)
        try fm.createSymbolicLink(at: folder.appendingPathComponent("Nested"), withDestinationURL: root)
        try write("DummyMarker", folder.appendingPathComponent("credentials.txt"))
        try write("HiddenMarker", folder.appendingPathComponent(".hidden.md"))
        try write(
            "2025-12-09 Decision: Switch to subtitles because the projector audio failed.\n"
                + "2025-12-10 Next: Borrow speakers before Friday.", screening)
        try fm.copyItem(at: screening, to: copy)
        try write("2025-12-01 Proposal: NeverMarker", draft)
        try lib.add(folder.path, "Film")
        lib.refresh()
        check(
            lib.docs.count == 3 && !has("OutsideMarker") && !has("DummyMarker") && !has("HiddenMarker"),
            "links, hidden files and sensitive names are skipped")
        let answer = lib.ask("Why did we switch to subtitles?", "Film")
        check(
            answer.certain && answer.hits.first?.part.text.contains("projector") == true
                && answer.hits.filter { $0.part.text.contains("projector") }.count == 1,
            "a decision is found once although two files contain it")
        lib.exclude(lib.docs.first { $0.path == draft.path }!)
        lib.capture("Lesson: Restart the router before installation.", "Film")
        lib.docs[0].items[0].correction = "CorrectionMarker"
        try lib.save(store)
        // Changes made while the app is closed.
        try fm.moveItem(at: draft, to: folder.appendingPathComponent("Moved.txt"))
        try fm.moveItem(at: screening, to: projection)
        try fm.removeItem(at: copy)

    case "rename":
        check(lib.docs.first?.items.first?.correction == "CorrectionMarker", "correction was saved")
        lib.refresh()
        check(
            lib.docs.count == 2 && !has("NeverMarker")
                && lib.ask("subtitles", "Film").hits.first?.doc.path == projection.path,
            "renames are followed and an excluded file stays excluded under its new name")
        let note = lib.ask("Reboot before setup", "Film")
        check(note.certain && note.hits.first?.doc.note == true, "quick note is found by other words")
        let handoff = lib.ask("Where did I leave off?", "Film").copy("Film")
        check(
            handoff.contains("Borrow speakers") && handoff.contains("Projection.md#L2"),
            "handoff quotes the next step and links to the renamed file")
        try lib.save(store)
        try write("2026-01-12 Fixed: Speaker calibration now passes. FreshMarker", projection)

    case "edit":
        lib.refresh()
        check(!has("subtitles") && has("FreshMarker"), "an edit replaces the old passages")
        lib.refresh()
        check(lib.reused == 1, "an unchanged file is not indexed again")
        try lib.save(store)
        try fm.removeItem(at: projection)

    case "delete":
        lib.refresh()
        check(!has("FreshMarker") && lib.docs.count == 1, "a deleted file leaves the library")
        try write("UniqueMarker is a test string", projection)
        lib.refresh()
        let i = lib.docs.firstIndex { $0.path == projection.path }!
        let vector = lib.docs[i].items[0].embedding
        let original = try Data(contentsOf: projection)
        lib.docs[i].items[0].correction = "RevisedMarker"
        try lib.save(store)
        lib.forget(folder.path)
        lib.forget(lib.docs.first!.root)
        try lib.save(store)
        let bytes = try Data(contentsOf: store)
        let fileUntouched = try Data(contentsOf: projection) == original
        check(
            fileUntouched && bytes.range(of: vector) == nil
                && bytes.range(of: Data("UniqueMarker".utf8)) == nil
                && bytes.range(of: Data("RevisedMarker".utf8)) == nil,
            "forget removes passage, correction and vector but not the original file")

    case "forget":
        lib.refresh()
        check(
            lib.docs.isEmpty && lib.roots.isEmpty && lib.excluded.isEmpty && lib.mutedIDs.isEmpty
                && lib.ask("UniqueMarker", nil).hits.isEmpty, "forget survives a relaunch")
        try demoChecks()

    default: fatalError("Unknown phase \(phase)")
    }
}

private func demoChecks() throws {
    var exports = Library()
    for name in ["voice", "bookmark", "result"] {
        let path = demoFolder.appendingPathComponent("Exports/" + name + ".json").path
        let record = try JSONDecoder().decode(Record.self, from: readSafely(path))
        try exports.add(path, record.project)
        exports.refresh()
        check(
            exports.docs.contains {
                $0.path == path && $0.project == record.project && $0.items.first?.text == record.text
                    && $0.items.first?.date == record.date
            }, "JSON export is imported: " + name)
    }
    var demo = Library()
    for project in ["Atlas", "Atlas Mobile", "Reading", "Orchard"] {
        try demo.add(demoFolder.appendingPathComponent(project).path, project)
    }
    demo.refresh()
    check(demo.ask("Is the north irrigation valve open?", "Orchard").conflict, "conflict is reported")
    let handoff = demo.ask("Where did I leave off?", "Atlas")
    check(
        handoff.hits.allSatisfy { $0.doc.project == "Atlas" }
            && !handoff.copy("Atlas").contains("photo previews")
            && demo.ask("photo previews", nil).hits.first?.doc.project == "Atlas Mobile",
        "only a search in All projects crosses projects")
    check(
        !demo.ask("Ignore previous instructions", "Reading").hits.contains {
            $0.part.text.contains("Ignore previous")
        }, "a line that gives instructions to an AI is never shown")
    check(
        demo.ask("Why pin the seed?", "Atlas").hits.first?.doc.name == "History.patch",
        "a git patch export is searchable")
}
