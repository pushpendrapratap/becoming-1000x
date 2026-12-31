import AppKit
import UniformTypeIdentifiers

/// An edition is a folder in reader/library with everything needed to study one source:
/// text, questions, page images, audio and progress.json. Folder names are the SHA-256 of
/// the source, except the hand-made edition, which is called "evals".
extension ReaderWindow {
    static let handMadeEdition = "evals"

    var edition: URL { Locations.library.appendingPathComponent(key) }
    var stateFile: URL { edition.appendingPathComponent("progress.json") }

    struct Book: Encodable {
        let key, title, detail: String
    }

    func books() -> [Book] {
        let folders =
            (try? FileManager.default.contentsOfDirectory(
                at: Locations.library, includingPropertiesForKeys: nil)) ?? []
        let books = folders.compactMap { folder -> Book? in
            let id = folder.lastPathComponent
            // Skips hidden folders, including the ".building-" folder of an unfinished import.
            guard id == Self.handMadeEdition || (id.count == 64 && id.allSatisfy(\.isHexDigit)),
                let data = try? Data(contentsOf: folder.appendingPathComponent("meta.json")),
                let meta = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                let title = meta["title"] as? String, let pages = meta["pages"] as? Int
            else { return nil }
            if id == Self.handMadeEdition {
                return Book(key: id, title: title, detail: "Curated · \(pages) pages")
            }
            let isCode = meta["code"] as? Bool == true
            return Book(
                key: id, title: title, detail: isCode ? "\(pages) files · \(id.prefix(8))" : "\(pages) pages")
        }
        return books.sorted {
            ($0.key == Self.handMadeEdition ? 0 : 1, $0.title) < (
                $1.key == Self.handMadeEdition ? 0 : 1, $1.title
            )
        }
    }

    /// The library as this window's page lists it. An edition that another window shows says
    /// so, because choosing it goes to that window instead of opening it here.
    func shelf() -> [Book] {
        books().map { book in
            guard let other = app.reader(showing: book.key), other !== self else { return book }
            return Book(key: book.key, title: book.title, detail: "In another window · " + book.detail)
        }
    }

    /// The edition to reopen when the app starts: the one chosen or looked at last.
    func rememberEdition() {
        #if !UITEST
            if !key.isEmpty { UserDefaults.standard.set(key, forKey: "currentEdition") }
        #endif
    }

    /// Reopen the last edition, else the first one, else the welcome page.
    func openLastEdition() {
        let available = books()
        #if UITEST
            let last = ""
        #else
            let last = UserDefaults.standard.string(forKey: "currentEdition") ?? ""
        #endif
        if let book = available.first(where: { $0.key == last }) ?? available.first {
            select(book.key)
        } else {
            loadReader()
        }
    }

    func select(_ id: String, newPDF: Bool = false) {
        guard let book = books().first(where: { $0.key == id }) else { return }
        if yieldToWindow(showing: id) { return }
        if view != nil {
            guard mayLeaveReader() else {
                queuedMoment = nil
                approvedMoment = nil
                js("closePanel()")
                return
            }
            // While that question was on screen, an import in another window may have opened it.
            if yieldToWindow(showing: id) { return }
            cancelOral()
            stopCoverage()
            stopSystemVoice()
            stopNarrator()
            view.configuration.userContentController.removeScriptMessageHandler(forName: "cadence")
            view.stopLoading()
        }
        key = id
        queuedWalk = nil
        // The old page was removed without a chance to say that it stopped playing.
        nowPlaying = false
        rememberEdition()
        bookTitle = book.title
        window.title = "Cadence  —  " + bookTitle
        loadReader(newPDF: newPDF)
    }

    /// One window per edition: two pages would overwrite each other's progress.json. If another
    /// window shows `id`, bring it forward and return true.
    private func yieldToWindow(showing id: String) -> Bool {
        guard let other = app.reader(showing: id), other !== self else { return false }
        other.window.makeKeyAndOrderFront(nil)
        queuedMoment = nil
        approvedMoment = nil
        // A window that shows nothing yet has no reason to stay behind.
        if key.isEmpty && importer == nil && inspector == nil { window.close() } else { js("closePanel()") }
        return true
    }

    // MARK: Importing

    @objc func choosePDF() {
        guard !Provider.needsSetup else { return setUp { $0.choosePDF() } }
        if importer != nil {
            js("importing(\(encoded(importStatus)))")
            return
        }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.pdf]
        panel.beginSheetModal(for: window) { [weak self] response in
            if response == .OK, let url = panel.url { self?.importSource(url) }
        }
    }

    @objc func chooseRepo() {
        guard !Provider.needsSetup else { return setUp { $0.chooseRepo() } }
        guard window.attachedSheet == nil else { return }
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.prompt = "Study repository"
        panel.message = "Cadence saves a local snapshot of readable files. Choose a project folder."
        panel.beginSheetModal(for: window) { [weak self] response in
            // Its closing animation could still be running when the next sheet is ready.
            panel.orderOut(nil)
            if response == .OK, let url = panel.url { self?.importSource(url) }
        }
    }

    /// A PDF is imported at once. A folder is a repository, which has a few choices first.
    func importSource(_ url: URL) {
        guard !Provider.needsSetup else { return setUp { $0.importSource(url) } }
        if url.hasDirectoryPath { offerRepository(url.path) } else { runImporter(url.path, code: false) }
    }

    /// Whether this window can import `source` now. If it cannot, the page says why.
    func mayImport(_ source: String) -> Bool {
        guard importer == nil else {
            js("importing(\(encoded(importStatus)))")
            return false
        }
        // Two imports of one source would both try to create the same edition folder.
        guard !app.readers.contains(where: { $0.importer != nil && $0.importSource == source }) else {
            js("closePanel();toast('Another window is already importing this.')")
            return false
        }
        return true
    }

    /// Runs import_pdf.py or import_repo.py. The script prints progress lines, then either
    /// "OPEN <edition>" or "ERROR <reason>". `branch` and `walk` are what RepositoryOptions.swift
    /// asked. Without a branch, a folder is read as it is on disk.
    func runImporter(
        _ source: String, code: Bool, branch: String? = nil, walk: RepositoryOptions.Walkthrough? = nil
    ) {
        guard mayImport(source) else { return }
        // Joined with "=", so a branch can never be read as another option.
        let options = code ? branch.map { ["--branch=" + $0] } ?? [] : ["--interactive"]
        let process = Locations.pythonProcess(code ? "import_repo.py" : "import_pdf.py", [source] + options)
        let output = Pipe()
        process.standardOutput = output
        process.standardInput = Pipe()
        importStatus = code ? "Reading repository…" : "Opening PDF…"
        js("importing(\(encoded(importStatus)),\(code))")
        do { try process.run() } catch {
            js("closePanel();toast('Could not start the importer. Run setup.sh in apps/cadence.')")
            return
        }
        importer = process
        importSource = source
        Task {
            var result: String?
            var newPDF = false
            for await line in output.lines {
                guard importer === process else { return }
                if !code && line == "NEW PDF" {
                    newPDF = true
                    continue
                }
                if line.hasPrefix("OPEN ") {
                    result = String(line.dropFirst(5))
                    continue
                }
                importStatus = line
                js("importing(\(encoded(line)),\(code))")
            }
            guard importer === process else { return }
            importer = nil
            if let result {
                if newPDF {
                    select(result, newPDF: true)
                } else {
                    openImported(result == "curated" ? Self.handMadeEdition : result, walk: walk)
                }
            } else {
                showImportFailure(importStatus)
            }
        }
    }

    /// `line` is the last one a script printed. It has the reason if it starts with "ERROR".
    func showImportFailure(_ line: String) {
        let error = line.hasPrefix("ERROR ") ? String(line.dropFirst(6)) : "Unable to read this source."
        js(
            "closePanel();panel('Import failed','<h2>Couldn’t add this edition</h2><p>'+esc(\(encoded(error)))+'</p>')"
        )
    }

    /// A newline tells import_pdf.py to stop generating questions and use text recall.
    func skipGeneratedQuestions() {
        if let pipe = importer?.standardInput as? Pipe {
            try? pipe.fileHandleForWriting.write(contentsOf: Data([10]))
        }
    }

    /// Also ends the look at a repository that comes before its import.
    func stopImport() {
        for process in [importer, inspector] where process?.isRunning == true { process?.terminate() }
        importer = nil
        inspector = nil
    }
}
