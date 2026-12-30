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
        // Only first use can start empty. Saving after a failed read would replace the old inbox.
        let fd = open(file.path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
        guard fd >= 0 else {
            if errno == ENOENT { return [] }
            throw Failure("Cannot open the Inbox. Check its location and permissions.")
        }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        var st = stat()
        guard fstat(fd, &st) == 0, st.st_mode & S_IFMT == S_IFREG, let data = try handle.readToEnd()
        else { throw Failure("Cannot read the Inbox.") }
        return try JSONDecoder().decode([Saved].self, from: data)
    }

    /// Replaces the whole list. Only this user can read the folder and file.
    func write(_ list: [Saved]) throws {
        try FileManager.default.createDirectory(
            at: root, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        try JSONEncoder().encode(list).write(to: file, options: .atomic)
        try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file.path)
    }
}
