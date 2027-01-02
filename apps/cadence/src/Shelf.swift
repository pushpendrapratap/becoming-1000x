import Foundation

/// What is in reader/library: one folder per edition. Library.swift shows the list and opens them.
/// Kept apart so that tests/swift/ProviderTests.swift can run it.
enum Shelf {
    static let handMadeEdition = "evals"

    struct Book: Encodable {
        let key, title: String
        var detail: String
        /// False if meta.json cannot be read. The book and its progress are still in the folder, so it is
        /// listed. Leaving it out would look as if it was lost.
        var canOpen = true
    }

    /// Every edition, or an error when the library itself cannot be read. One that does not exist yet is
    /// empty.
    static func books(in library: URL) throws -> [Book] {
        let names: [String]
        do { names = try FileManager.default.contentsOfDirectory(atPath: library.path) } catch
            CocoaError.fileReadNoSuchFile
        { return [] }
        return names.compactMap { book($0, in: library) }.sorted {
            ($0.key == handMadeEdition ? 0 : 1, $0.title) < ($1.key == handMadeEdition ? 0 : 1, $1.title)
        }
    }

    /// The edition in the folder of this name. Nil if there is none.
    static func book(_ name: String, in library: URL) -> Book? {
        // Not the ".building-" folder of an unfinished import, and not a path that leads elsewhere.
        guard name == handMadeEdition || (name.count == 64 && name.allSatisfy(\.isHexDigit)) else { return nil }
        let folder = library.appendingPathComponent(name)
        guard FileManager.default.fileExists(atPath: folder.path) else { return nil }
        guard let data = try? Data(contentsOf: folder.appendingPathComponent("meta.json")),
            let meta = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let title = meta["title"] as? String, let pages = meta["pages"] as? Int
        else {
            return Book(
                key: name, title: "Unreadable edition", detail: "meta.json can’t be read · \(name.prefix(8))",
                canOpen: false)
        }
        if name == handMadeEdition { return Book(key: name, title: title, detail: "Curated · \(pages) pages") }
        let isCode = meta["code"] as? Bool == true
        return Book(key: name, title: title, detail: isCode ? "\(pages) files · \(name.prefix(8))" : "\(pages) pages")
    }

    /// What Finder shows when the page asks for the saved progress. A new edition has no such file yet, so
    /// that is its folder then. The page also asks for this when another file of the edition is missing.
    static func placeOfProgress(in edition: URL) -> URL {
        let file = edition.appendingPathComponent("progress.json")
        return FileManager.default.fileExists(atPath: file.path) ? file : edition
    }
}
