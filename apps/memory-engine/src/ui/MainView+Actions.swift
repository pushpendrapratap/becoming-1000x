// What the buttons of the main window do: search, index, save, import, switch to the demo.
import AppKit
import SwiftUI

// Keep the lock until this process exits, including while the demo is open.
private let libraryAccess = Result { try Library.holdAppLock(storeDir.deletingLastPathComponent()) }

extension MainView {
    func cancelSearch() {
        ticket = UUID()
        pending?.cancel()
        pending = nil
        evidenceNote = nil
        answer = nil
        copied = false
    }

    /// Answers `asked` in the background, from a copy of the library as it is now.
    func search() {
        cancelSearch()
        let key = ticket
        let text = asked
        let library = lib
        let project = scope
        let strategy = mode
        guard !text.trim.isEmpty else { return }
        let job = Task.detached(priority: .userInitiated) {
            if strategy == .checked || strategy == .semantic {
                let result = library.semantic(text, project)
                return strategy == .checked
                    ? CheckedAnswer.review(text, result) : CheckedAnswer(answer: result)
            }
            return CheckedAnswer(answer: library.ask(text, project, keywordsOnly: strategy == .keywords))
        }
        pending = job
        Task { @MainActor in
            let result = await job.value
            // Another search or project may have been started in the meantime.
            guard ticket == key, asked == text, scope == project else { return }
            pending = nil
            evidenceNote = result.note
            answer = result.answer
        }
    }

    func present(_ mode: SheetKind, _ h: Hit? = nil) {
        saveError = ""
        modal = Presentation(sourcePath: path, mode: mode, selected: h)
    }

    func clear() {
        cancelSearch()
        mode = .checked
        asked = ""
        query = ""
        copied = false
        active = nil
        draft = ""
        path = ""
        target = ""
    }

    /// Saves a changed copy of the library, then shows it. If saving fails, the old library stays
    /// both on disk and on screen.
    func commit(_ next: Library) throws {
        if !demo {
            if !fm.fileExists(atPath: storeDir.path) {
                try fm.createDirectory(
                    at: storeDir, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
            }
            guard safeStat(storeDir.path) != nil else { throw Failure("Unsafe storage directory") }
            try next.save(storeURL)
        }
        cancelSearch()
        lib = next
        message = ""
    }

    /// Reads all approved files again in the background, then saves. Search keeps using the old
    /// library until that is done.
    func scan(_ next: Library, select: String? = nil) {
        guard !busy else { return }
        busy = true
        active = nil
        message = ""
        Task {
            let updated = await Task.detached {
                var copy = next
                copy.refresh()
                return copy
            }.value
            do {
                try commit(updated)
                copied = false
                if let select {
                    project = select
                } else if !projects.contains(project) && !project.isEmpty {
                    project = lib.projects.first ?? "Inbox"
                }
                if !asked.isEmpty { search() }
            } catch { message = error.localizedDescription }
            busy = false
        }
    }

    /// Switches between the personal library and the demo, and loads it. Also runs at launch.
    func switchMode(_ useDemo: Bool) {
        guard !busy else { return }
        clear()
        manage = false
        lib = Library()
        loaded = false
        demo = useDemo
        project = "Inbox"
        message = ""
        do {
            var next = Library()
            if useDemo {
                for name in ["Atlas", "Atlas Mobile", "Reading", "Orchard", "Orchard Lab", "Puppet Tour"] {
                    try next.add(Bundle.main.resourceURL!.appendingPathComponent("Demo/" + name).path, name)
                }
            } else {
                _ = try libraryAccess.get()
                if fm.fileExists(atPath: storeDir.path), safeStat(storeDir.path) == nil {
                    throw Failure("Storage path unavailable")
                }
                next = try Library.load(storeURL)
            }
            lib = next
            project = next.projects.first ?? "Inbox"
            loaded = true
            if !next.docs.isEmpty || !next.roots.isEmpty { scan(next) }
        } catch { message = "Could not load library. " + error.localizedDescription }
    }

    func ask(_ text: String, within: String? = nil) {
        guard loaded, !text.trim.isEmpty else { return }
        if let name = within { project = name }
        manage = false
        query = text
        asked = text
        copied = false
        focused = false
        mode = .checked
        search()
    }

    /// Lets the user choose a file or folder. Indexing starts after they confirm in the sheet.
    func add() {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = true
        panel.resolvesAliases = false
        panel.message = "Choose one local project folder, document or JSON export."
        if panel.runModal() == .OK, let url = panel.url {
            path = url.path
            target = url.hasDirectoryPath ? url.lastPathComponent : scope ?? "Inbox"
            if path.ext == "json", let d = try? readSafely(path),
                let r = try? JSONDecoder().decode(Record.self, from: d)
            {
                target = r.project
            }
            present(.source)
        }
    }

    /// Imports the demo's three example exports from other apps.
    func loadSamples() {
        var next = lib
        do {
            for name in ["voice", "bookmark", "result"] {
                let file = Bundle.main.resourceURL!.appendingPathComponent("Demo/Exports/" + name + ".json")
                    .path
                if next.roots.contains(where: { $0.path == file }) { continue }
                let record = try JSONDecoder().decode(Record.self, from: readSafely(file))
                try next.add(file, record.project)
            }
            clear()
            manage = false
            project = "Atlas"
            asked = "Where did I leave off?"
            query = asked
            scan(next, select: "Atlas")
        } catch { message = error.localizedDescription }
    }

    func capture() {
        draft = ""
        target = scope ?? "Inbox"
        present(.write)
    }

    func select(_ name: String) {
        clear()
        project = name
        manage = false
        focused = true
    }

    /// The Save button of a sheet: adds a source, a note or a correction.
    func save(_ mode: SheetKind, _ path: String, _ active: Hit?, _ target: String, _ draft: String) {
        guard !busy else {
            saveError = "Indexing in progress. Try again shortly."
            return
        }
        var n = lib
        do {
            if mode == .source {
                try n.add(path, target)
                manage = true
                cancelSearch()
                asked = ""
                query = ""
                scan(n, select: target.trim)
            } else if mode == .write {
                n.capture(draft, target.trim)
                try commit(n)
                select(target.trim)
                manage = true
            } else if let h = active, let i = n.docs.firstIndex(where: { $0.id == h.doc.id }),
                let j = n.docs[i].items.firstIndex(where: { $0.loc == h.part.loc && $0.text == h.part.text }
                )
            {
                n.docs[i].items[j].correction = draft.trim.isEmpty ? nil : draft.trim
                try commit(n)
                ask(asked)
            } else {
                throw Failure("This passage changed. Copy your correction before reopening the source.")
            }
            modal = nil
        } catch { saveError = "Couldn’t save. " + error.localizedDescription }
    }
}
