// Saved notes and drafts: one plain JSON file in ~/Library/Application Support/VoiceToWork/.
// Preferences (language and vocabulary) are not here. They are in UserDefaults, see PanelView.swift.

import Foundation

/// The property names are the JSON keys. Renaming one makes existing Inbox files unreadable.
struct Saved: Codable, Identifiable {
    var id = UUID()
    var date = Date()
    let body: String
    let mode: Mode
}

struct Inbox {
    let root: URL
    init(
        root: URL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("VoiceToWork", isDirectory: true)
    ) { self.root = root }

    var file: URL { root.appendingPathComponent("Inbox.json") }

    func load() throws -> [Saved] {
        guard FileManager.default.fileExists(atPath: file.path) else { return [] }
        return try JSONDecoder().decode([Saved].self, from: Data(contentsOf: file))
    }

    /// Replaces the whole list. Only this user can read the folder and file.
    func write(_ list: [Saved]) throws {
        try FileManager.default.createDirectory(
            at: root, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        try JSONEncoder().encode(list).write(to: file, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
    }
}
