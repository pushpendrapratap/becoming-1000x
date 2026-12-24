// The semantic vectors saved with each passage: they must survive a reload, be replaced
// when a file changes and disappear when a file is excluded, deleted or forgotten.
import Foundation

func vectorChecks(sizes: [Int]) throws {
    let note = "We folded the tents before sunrise because the ranger warned us about a storm."
    let question = "Why did we pack up the tents before dawn?"
    let folder = scratch.appendingPathComponent("vectors")
    try fm.createDirectory(at: folder, withIntermediateDirectories: true)
    let file = folder.appendingPathComponent("alpha.md")
    let store = scratch.appendingPathComponent("vectors.plist")

    // The same answer must be found among more and more similar notes.
    for size in sizes {
        let similar = (1..<size).map {
            "On trip \($0) we packed up the canoes near the ranger station at dawn."
        }
        try ([note] + similar).joined(separator: "\n").write(to: file, atomically: true, encoding: .utf8)
        var lib = Library()
        try lib.add(folder.path, "Field")
        let start = milliseconds()
        lib.refresh()
        try lib.save(store)
        let indexed = milliseconds()
        lib = try Library.load(store)
        lib.refresh()
        let reloaded = milliseconds()
        let answer = lib.semantic(question, "Field")
        let answered = milliseconds()
        check(answer.certain && answer.hits.first?.part.text == note, "right note among \(size)")
        print(
            String(
                format: "  %d notes: index %.0f ms, reload %.0f ms, question %.0f ms", size,
                indexed - start, reloaded - indexed, answered - reloaded))
    }

    var lib = try Library.load(store)
    let renamed = folder.appendingPathComponent("beta.md")
    try fm.moveItem(at: file, to: renamed)
    lib.refresh()
    check(lib.docs.count == 1 && lib.docs.first?.path == renamed.path, "renamed file is followed")

    let oldVector = lib.docs[0].items[0].bgeSmallV1!
    try "The lighthouse opens at midnight.".write(to: renamed, atomically: true, encoding: .utf8)
    lib.refresh()
    try lib.save(store)
    lib = try Library.load(store)
    check(
        !lib.semantic(question, "Field").certain && lib.docs[0].items[0].bgeSmallV1 != oldVector,
        "changed file gets a new vector")

    lib.exclude(lib.docs[0])
    try lib.save(store)
    lib = try Library.load(store)
    lib.refresh()
    check(lib.docs.isEmpty, "excluded file stays out after a reload")

    lib.forget(folder.path)
    try lib.add(folder.path, "Field")
    lib.refresh()
    try fm.removeItem(at: renamed)
    lib.refresh()
    try lib.save(store)
    lib = try Library.load(store)
    check(lib.docs.isEmpty, "deleted file leaves the library")

    // Libraries saved before version 2.0 have no semantic vectors. Refresh adds them.
    lib.capture(note, "Field")
    lib.docs[0].items[0].bgeSmallV1 = nil
    try lib.save(store)
    lib = try Library.load(store)
    lib.refresh()
    check(lib.docs[0].items[0].bgeSmallV1 == oldVector, "older library is upgraded")
    check(lib.semantic(question, "Other").hits.isEmpty, "projects stay separate")

    lib.forget(lib.docs[0].root)
    try lib.save(store)
    let bytes = try Data(contentsOf: store)
    check(
        bytes.range(of: oldVector) == nil && bytes.range(of: Data(note.utf8)) == nil,
        "forgotten note and vector are gone from the saved file")
}
