import Foundation

/// The planner's files on disk.
///
///     personal.json, demo.json   one workspace each: its state, undo history and last change
///     personal-selected          an empty file that exists while Personal is the open workspace
///
/// The contents are written by `save()` in src/planner/ui/workspace.js. This type does not look inside.
struct WorkspaceStore {
    let folder: URL

    private var personalFlag: URL { folder.appendingPathComponent("personal-selected") }
    var personalIsSelected: Bool { FileManager.default.fileExists(atPath: personalFlag.path) }

    /// Answers one storage request from the page, or returns nil if it is not about storage.
    func answer(_ op: String, _ value: String) throws -> String? {
        let file = folder.appendingPathComponent(op.hasSuffix("personal") ? "personal.json" : "demo.json")
        switch op {
        case "load-personal", "load-demo":
            // An empty response tells the page to start from scratch. Only absence means that.
            let fd = open(file.path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
            guard fd >= 0 else {
                if errno == ENOENT { return "" }
                throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
            }
            let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
            var st = stat()
            guard fstat(fd, &st) == 0, st.st_mode & S_IFMT == S_IFREG,
                let data = try handle.readToEnd(), let value = String(data: data, encoding: .utf8),
                !value.isEmpty
            else { throw CocoaError(.fileReadCorruptFile) }
            return value
        case "save-personal", "save-demo":
            try createFolder()
            try Data(value.utf8).write(to: file, options: .atomic)
        case "clear-personal", "clear-demo":
            try removeIfPresent(file)
        case "workspace":
            return personalIsSelected ? "personal" : "demo"
        case "select":
            if value == "personal" {
                try createFolder()
                try Data().write(to: personalFlag, options: .atomic)
            } else {
                try removeIfPresent(personalFlag)
            }
        default:
            return nil
        }
        return "OK"
    }

    /// Only this Mac user can open the folder.
    private func createFolder() throws {
        try FileManager.default.createDirectory(
            at: folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    }

    private func removeIfPresent(_ url: URL) throws {
        if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
    }
}
