import AppKit

/// One message sent from one app to another. See docs/handoff.md for the format.
///
/// Messages are immutable copies that a person explicitly sends. They are plain JSON
/// files in ~/Library/Application Support/Cadence Handoffs/<inbox>/. Nothing watches
/// the folder, reads the clipboard or executes message text.
struct Handoff: Codable {
    let version: Int
    let id: String
    let origin, destination, project, location, text, date: String
    let moment: String?
    var moments: [String]? = nil
    var parent: String? = nil
    var runID: String? = nil
    var links: [String] { moments ?? moment.map { [$0] } ?? [] }

    static func validRun(_ id: String) -> Bool {
        id.utf8.count == 10 && id.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
    }
    static func report(_ id: String) throws -> URL {
        guard validRun(id) else { throw Problem("Invalid experiment reference.") }
        guard let file = Repository.experimentReport(id) else {
            throw Problem("Keep this app inside its repository to open reports.")
        }
        var st = stat()
        guard fstatat(AT_FDCWD, file.path, &st, AT_SYMLINK_NOFOLLOW_ANY) == 0,
            st.st_mode & S_IFMT == S_IFREG, st.st_uid == getuid()
        else { throw Problem("The local report is missing or moved. Run " + id) }
        return file
    }
    // Only labels already in the local pending inboxes. No extra history of projects.
    static func suggestions(_ initial: String) -> [String] {
        let pending = ["chief", "memory", "overnight"].flatMap { (try? Self.pending($0)) ?? [] }
        var names = [initial]
        for row in pending.sorted(by: { $0.date > $1.date }) where !names.contains(row.project) {
            names.append(row.project)
            if names.count == 8 { break }
        }
        return names
    }

    struct Problem: LocalizedError {
        let msg: String
        var errorDescription: String? { msg }
        init(_ s: String) { msg = s }
    }
    static let folder = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("Library/Application Support/Cadence Handoffs")
    static func directory(_ dest: String, root: URL) throws -> URL {
        guard ["memory", "chief", "overnight"].contains(dest) else { throw Problem("Unknown inbox.") }
        let dir = root.appendingPathComponent(dest)
        for path in [root, dir] {
            if mkdir(path.path, 0o700) != 0 && errno != EEXIST { throw Problem("Cannot create local inbox.") }
            var st = stat()
            guard fstatat(AT_FDCWD, path.path, &st, AT_SYMLINK_NOFOLLOW_ANY) == 0,
                st.st_mode & S_IFMT == S_IFDIR, st.st_uid == getuid(), st.st_mode & 0o077 == 0
            else { throw Problem("Inbox must be a private local folder.") }
        }
        return dir
    }
    static func validMoment(_ s: String) -> Bool {
        s.range(
            of:
                #"^cadence-moment://read/(curated|[a-f0-9]{64})/[0-9]{1,8}/[a-f0-9]{18}(?:/pdf/[0-9]{1,8}|/file/[0-9]{1,8}/[0-9]{1,8})?\z"#,
            options: .regularExpression) != nil
    }
    static func validID(_ s: String) -> Bool {
        UUID(uuidString: s)?.uuidString.lowercased() == s
    }
    func validate(_ dest: String) throws {
        guard version == 1, Handoff.validID(id), destination == dest,
            [project, origin, location].allSatisfy({
                !$0.isEmpty && $0.count <= 320 && $0.rangeOfCharacter(from: .controlCharacters) == nil
            }),
            !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, text.utf8.count <= 16000,
            moment.map(Handoff.validMoment) ?? true, links.count <= 8,
            links.allSatisfy(Handoff.validMoment), Set(links).count == links.count,
            moments == nil || moment == links.first, parent.map(Handoff.validID) ?? true,
            runID.map(Handoff.validRun) ?? true, ISO8601DateFormatter().date(from: date) != nil
        else { throw Problem("Check the source, project and message. Use up to 16 KB of text.") }
    }
    func write(root: URL = folder) throws {
        try validate(destination)
        let dir = try Self.directory(destination, root: root)
        let data = try JSONEncoder().encode(self)
        guard data.count <= 64000 else { throw Problem("Shorten this message.") }
        let temp = dir.appendingPathComponent("." + UUID().uuidString)
        try data.write(to: temp, options: .withoutOverwriting)
        defer { try? FileManager.default.removeItem(at: temp) }
        let target = dir.appendingPathComponent(id + ".json")
        guard renamex_np(temp.path, target.path, UInt32(RENAME_EXCL)) == 0 else {
            throw Problem("Already queued or unavailable.")
        }
    }
    static func count(_ dest: String, root: URL = folder) throws -> Int {
        let path = try directory(dest, root: root)
        return try FileManager.default.contentsOfDirectory(atPath: path.path).filter { $0.hasSuffix(".json") }
            .count
    }
    static func discard(_ dest: String, _ key: String) throws {
        guard validID(key) else { throw Problem("Invalid item.") }
        let file = try directory(dest, root: folder).appendingPathComponent(key + ".json")
        try FileManager.default.trashItem(at: file, resultingItemURL: nil)
    }
    static func pending(_ dest: String, root: URL = folder) throws -> [Handoff] {
        let dir = try directory(dest, root: root)
        var rows = [Handoff]()
        for name in try FileManager.default.contentsOfDirectory(atPath: dir.path)
        where name.hasSuffix(".json") {
            let key = String(name.dropLast(5))
            guard validID(key) else { continue }
            let fd = open(dir.appendingPathComponent(name).path, O_RDONLY | O_NOFOLLOW_ANY | O_NONBLOCK)
            if fd < 0 { continue }
            defer { close(fd) }
            var st = stat()
            guard fstat(fd, &st) == 0, st.st_mode & S_IFMT == S_IFREG, st.st_size <= 64000,
                st.st_uid == getuid(), st.st_nlink == 1
            else { continue }
            let file = FileHandle(fileDescriptor: fd, closeOnDealloc: false)
            guard let data = try? file.read(upToCount: 64001),
                let row = try? JSONDecoder().decode(Self.self, from: data),
                row.id == key, (try? row.validate(dest)) != nil
            else { continue }
            rows.append(row)
        }
        return rows.sorted { ($0.date, $0.id) < ($1.date, $1.id) }
    }
    static func acknowledge(_ dest: String, _ key: String, root: URL = folder) throws {
        guard validID(key) else { throw Problem("Invalid item.") }
        let dir = try directory(dest, root: root)
        guard unlink(dir.appendingPathComponent(key + ".json").path) == 0 || errno == ENOENT else {
            throw Problem("Could not clear inbox copy.")
        }
    }

    @MainActor static func compose(
        origin: String, location: String, text: String, project: String,
        moment: String? = nil, moments: [String]? = nil, parent: String? = nil, runID: String? = nil,
        raw: String? = nil, targets: [String] = ["memory", "chief"]
    ) -> String? {
        let names = ["memory": "Memory", "chief": "Chief", "overnight": "Overnight"]
        let dialog = NSAlert()
        dialog.messageText = "Share from " + origin
        dialog.informativeText = location
        dialog.window.level = .floating
        let box = NSView(frame: NSRect(x: 0, y: 0, width: 420, height: raw == nil ? 246 : 336))
        func area(_ value: String, _ y: CGFloat, _ height: CGFloat, _ editable: Bool) -> NSTextView {
            let scroll = NSScrollView(frame: NSRect(x: 0, y: y, width: 420, height: height))
            scroll.borderType = .bezelBorder
            scroll.hasVerticalScroller = true
            let t = NSTextView(frame: NSRect(origin: .zero, size: scroll.contentSize))
            t.isRichText = false
            t.isEditable = editable
            t.font = .systemFont(ofSize: 14)
            t.textContainerInset = NSSize(width: 6, height: 6)
            t.autoresizingMask = [.width]
            t.string = value
            scroll.documentView = t
            box.addSubview(scroll)
            return t
        }
        if let raw {
            let label = NSTextField(labelWithString: "Original transcript · for comparison only")
            label.frame = NSRect(x: 0, y: 314, width: 420, height: 20)
            box.addSubview(label)
            _ = area(raw, 250, 60, false)
        }
        let isGoal = targets == ["overnight"]
        let initial =
            origin == "Voice-to-Work"
            ? UserDefaults.standard.string(forKey: "handoffProject") ?? project : project
        let namesForProject = suggestions(initial)
        let field = NSComboBox(frame: NSRect(x: 74, y: 211, width: 346, height: 26))
        field.addItems(withObjectValues: namesForProject)
        field.stringValue = initial
        field.placeholderString = "Choose or enter a project"
        field.setAccessibilityLabel("Project")
        let label = NSTextField(labelWithString: "Project")
        label.frame = NSRect(x: 0, y: 213, width: 70, height: 21)
        box.addSubview(label)
        box.addSubview(field)
        let links = moments ?? moment.map { [$0] } ?? []
        if !links.isEmpty {
            dialog.informativeText +=
                "  ·  " + String(links.count) + (links.count == 1 ? " source link" : " source links")
        }
        let open = NSButton(
            checkboxWithTitle: isGoal
                ? "Open Review Experiments after drafting" : "Open the receiving app after sending",
            target: nil, action: nil)
        open.frame = NSRect(x: 0, y: 24, width: 420, height: 22)
        box.addSubview(open)
        let body = area(text, 52, 147, true)
        body.setAccessibilityLabel("Text to share")
        let hint = NSTextField(labelWithString: "Local copy only · Review in Shared inbox before keeping.")
        hint.frame = NSRect(x: 0, y: 0, width: 420, height: 21)
        hint.textColor = .secondaryLabelColor
        var observation: NSObjectProtocol?
        if isGoal {
            func updateLimit() {
                let n = body.string.unicodeScalars.count
                hint.stringValue = "\(n) / 240 · Goal and links only. RUN required to execute."
                hint.textColor = n > 240 ? .systemRed : .secondaryLabelColor
            }
            updateLimit()
            observation = NotificationCenter.default.addObserver(
                forName: NSText.didChangeNotification, object: body, queue: .main
            ) { _ in
                MainActor.assumeIsolated { updateLimit() }
            }
        }
        defer { if let observation { NotificationCenter.default.removeObserver(observation) } }
        box.addSubview(hint)
        dialog.accessoryView = box
        for d in targets {
            dialog.addButton(withTitle: d == "overnight" ? "Draft experiment" : "Send to " + names[d]!)
        }
        dialog.addButton(withTitle: "Cancel").keyEquivalent = "\u{1b}"
        dialog.buttons.first?.keyEquivalent = ""
        dialog.window.initialFirstResponder = body
        while true {
            let i = dialog.runModal().rawValue - NSApplication.ModalResponse.alertFirstButtonReturn.rawValue
            guard targets.indices.contains(i) else { return nil }
            let d = targets[i]
            let item = Handoff(
                version: 1, id: UUID().uuidString.lowercased(), origin: origin, destination: d,
                project: field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines),
                location: location,
                text: body.string.trimmingCharacters(in: .whitespacesAndNewlines),
                date: Date().ISO8601Format(), moment: moment, moments: moments, parent: parent, runID: runID)
            do {
                if isGoal
                    && (item.text.unicodeScalars.count > 240
                        || item.text.rangeOfCharacter(from: .controlCharacters) != nil)
                {
                    throw Problem("Use a single line of up to 240 characters.")
                }
                try item.write()
                if origin == "Voice-to-Work" {
                    UserDefaults.standard.set(item.project, forKey: "handoffProject")
                }
                if open.state == .on {
                    let url =
                        isGoal
                        ? Repository.experimentLauncher
                        : d == "chief" ? Repository.chiefApp : Repository.memoryApp
                    guard let url, NSWorkspace.shared.open(url) else {
                        return "Sent. Open " + names[d]! + " manually."
                    }
                    if isGoal { return "Experiment review opened" }
                }
                return "Sent to " + names[d]! + " · "
                    + (d == "overnight" ? "draft only" : "check Shared inbox")
            } catch { dialog.informativeText = error.localizedDescription }
        }
    }
}
