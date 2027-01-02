import AppKit
import UniformTypeIdentifiers

/// An edition is a folder in reader/library with everything needed to study one source:
/// text, questions, page images, audio and progress.json. Folder names are the SHA-256 of
/// the source, except the hand-made edition, which is called "evals". Shelf.swift reads the list.
extension ReaderWindow {
    var edition: URL { Locations.library.appendingPathComponent(key) }
    var stateFile: URL { edition.appendingPathComponent("progress.json") }

    /// Send the page the library. An edition that another window shows says so, because choosing it
    /// goes to that window instead of opening it here.
    func listLibrary() {
        do {
            let books = try Shelf.books(in: Locations.library).map { book in
                guard let other = app.reader(showing: book.key), other !== self else { return book }
                var elsewhere = book
                elsewhere.detail = "In another window · " + book.detail
                return elsewhere
            }
            js("shelf(\(encoded(books)),\(encoded(key)))")
        } catch {
            // Not an empty list, which would look as if every book was lost.
            js("toast(\(encoded("The library can’t be read. " + error.localizedDescription)))")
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
        // The welcome page asks for the library again, and then says why it cannot be read.
        let available = ((try? Shelf.books(in: Locations.library)) ?? []).filter(\.canOpen)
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

    func select(_ id: String) {
        let book = Shelf.book(id, in: Locations.library)
        guard let book, book.canOpen else {
            let reason = book == nil ? "That edition is no longer in the library." : Self.cannotOpen
            js("closePanel();toast(\(encoded(reason)))")
            return
        }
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
            closePage()
        }
        key = id
        rememberEdition()
        bookTitle = book.title
        window.title = "Cadence  —  " + bookTitle
        let wishes = takeImported(id)
        queuedWalk = wishes?.walk
        loadReader(newPDF: wishes?.isNewPDF == true)
    }

    private static let cannotOpen =
        "That edition can’t be opened. Its file meta.json is missing or damaged. Get it back from a backup. If it is a PDF, importing the same file again also repairs it."

    /// One window per edition: two pages would overwrite each other's progress.json. If another
    /// window shows `id`, bring it forward and return true.
    private func yieldToWindow(showing id: String) -> Bool {
        guard let other = app.reader(showing: id), other !== self else { return false }
        other.window.makeKeyAndOrderFront(nil)
        queuedMoment = nil
        approvedMoment = nil
        if let walk = takeImported(id)?.walk {
            other.queuedWalk = walk
            if !other.view.isLoading { other.startQueuedWalk() }
        }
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

    /// What a script that reports like an importer is at work on. The page has other words for each.
    enum Work: String {
        /// `tests` are written by the tutor, and `questions` by this Mac.
        case book, repository, questions, tests

        /// The page opens its panel for a line that starts like these (reader/library.js).
        var start: String {
            switch self {
            case .book: "Opening PDF…"
            case .repository: "Reading repository…"
            case .questions, .tests: "Reading the questions…"
            }
        }
    }

    /// Runs import_pdf.py or import_repo.py. `branch` and `walk` are what RepositoryOptions.swift asked.
    /// Without a branch, a folder is read as it is on disk.
    func runImporter(
        _ source: String, code: Bool, branch: String? = nil, walk: RepositoryOptions.Walkthrough? = nil
    ) {
        // Joined with "=", so a branch can never be read as another option.
        let options = code ? branch.map { ["--branch=" + $0] } ?? [] : ["--interactive"]
        let script = code ? "import_repo.py" : "import_pdf.py"
        run(script, [source] + options, for: source, work: code ? .repository : .book) { reader, end in
            guard let edition = end.edition else {
                return reader.failImport(of: source, Self.reason(in: reader.importStatus), isWatched: end.isWatched)
            }
            let new = Imported(
                edition: edition == "curated" ? Shelf.handMadeEdition : edition, isNewPDF: end.isNewPDF, walk: walk)
            reader.finishImport(new, of: source, isWatched: end.isWatched)
        }
    }

    /// How a script ended. Without an `edition` it failed, and `importStatus` has the reason.
    private struct End { let edition: String?, isNewPDF: Bool, isWatched: Bool }

    /// Runs a script that prints progress lines, then either "OPEN <edition>" or "ERROR <reason>". A window
    /// has one at a time. `then` is not called for one that was stopped.
    private func run(
        _ script: String, _ arguments: [String], for source: String, work: Work,
        then: @escaping (ReaderWindow, End) -> Void
    ) {
        guard mayImport(source) else { return }
        let process = Locations.pythonProcess(script, arguments)
        let output = Pipe()
        process.standardOutput = output
        process.standardInput = Pipe.toScript()
        importStatus = work.start
        js("importing(\(encoded(importStatus)),'\(work.rawValue)')")
        do { try process.run() } catch {
            js("closePanel();toast('Could not start the importer. Run setup.sh in apps/cadence.')")
            return
        }
        importer = process
        importWork = work
        importSource = source
        // A long book takes minutes. The display may go off, but the Mac stays awake.
        let activity = ProcessInfo.processInfo.beginActivity(options: .userInitiated, reason: "Importing")
        Task {
            defer { ProcessInfo.processInfo.endActivity(activity) }
            var result: String?
            var newPDF = false
            for await line in output.lines {
                guard importer === process else { return }
                if work == .book && line == "NEW PDF" {
                    newPDF = true
                    continue
                }
                if line.hasPrefix("OPEN ") {
                    result = String(line.dropFirst(5))
                    continue
                }
                importStatus = line
                js("importing(\(encoded(line)),'\(work.rawValue)')")
            }
            let isWatched = await showsImport()
            guard importer === process else { return }
            importer = nil
            then(self, End(edition: result, isNewPDF: newPDF, isWatched: isWatched))
        }
    }

    /// Runs rewrite_tests.py for the book in this window, which may be read on or closed meanwhile. A page
    /// that shows the book at the end gets the new questions, because it would save answers to the old ones.
    /// A message with the name of a tutor has that account write whole tests. It was confirmed on the page.
    func rewriteQuestions(_ data: [String: Any]) {
        let id = key
        guard !id.isEmpty else { return }
        var arguments = [id, "--interactive"]
        let asksTutor = data["tutor"] != nil
        if asksTutor {
            func refuse(_ reason: String) { js("questionsFailed(\(encoded(reason)))") }
            guard let tutor = Provider.tutor, data["tutor"] as? String == tutor.title,
                let manner = TutorMessages.manner(data)
            else { return refuse("Your tutor changed, so nothing was sent. Choose again in Tests.") }
            guard app.tutorJob == nil else {
                return refuse("Lessons are being written. Try again when they are finished.")
            }
            guard let helper = tutor.helper else {
                return refuse(tutor.title + "’s command-line helper was not found. " + tutor.tutorInstallHint)
            }
            arguments = [id] + TutorMessages.writer(
                manner, provider: tutor.tutorName, helper: helper.path, model: tutor.tutorModel)
        }
        run("rewrite_tests.py", arguments, for: id, work: asksTutor ? .tests : .questions) { reader, end in
            let result = reader.importStatus
            guard end.edition != nil else {
                let problem = Self.reason(in: result, otherwise: "The program that writes them stopped.")
                return reader.js("questionsFailed(\(encoded(problem)))")
            }
            guard let showing = reader.app.reader(showing: id) else { return }
            do {
                // Each file is a script with one constant. In a function they do not meet those of the page.
                let read = { try String(contentsOf: showing.edition.appendingPathComponent($0), encoding: .utf8) }
                let files = try ["tests.js", "rubrics.js", "repairs.js", "cases.js"].map(read)
                let banks = "(() => {\(files.joined(separator: "\n"))\nreturn {tests, rubrics, repairs, caseBank}})()"
                // This one has who wrote each test.
                showing.js("newQuestions(\(banks),\(encoded(result)),\(try read("meta.json")))")
            } catch {
                showing.reopen()
            }
        }
    }

    /// An edition that was just imported, and what its page does when it is opened for the first time.
    struct Imported: Codable {
        let edition: String
        /// A PDF that was not in the library before. Its page offers lessons for the whole book.
        var isNewPDF: Bool
        let walk: RepositoryOptions.Walkthrough?
        /// Offers it while it has to wait.
        weak var banner: Banner?

        private enum CodingKeys: CodingKey { case edition, isNewPDF, walk }

        private static func file(_ edition: String) -> URL {
            Locations.library.appendingPathComponent(edition).appendingPathComponent("first-opening.json")
        }
        /// In the folder of the edition it can wait for days. A window knows only its last import.
        func keep() throws { try JSONEncoder().encode(self).write(to: Self.file(edition), options: .atomic) }

        /// Removed before it is used. A file that stayed would start the walkthrough again and again, and each
        /// counts as usage.
        static func take(_ edition: String) -> Imported? {
            let file = file(edition)
            guard let data = try? Data(contentsOf: file) else { return nil }
            do {
                try FileManager.default.removeItem(at: file)
                return try JSONDecoder().decode(Imported.self, from: data)
            } catch {
                NSLog("Cadence can’t use %@: %@", file.path, error.localizedDescription)
                return nil
            }
        }
    }

    /// Whether the import is what this window shows. An import can take minutes, and meanwhile the window
    /// may be used for a test, a lesson or another book. Its end must not replace those.
    func showsImport() async -> Bool {
        if key.isEmpty { return true }
        let panel = "document.getElementById('importStatus')?.checkVisibility() === true"
        return (try? await view.evaluateJavaScript(panel)) as? Bool == true
    }

    private func finishImport(_ new: Imported, of source: String, isWatched: Bool) {
        guard let book = Shelf.book(new.edition, in: Locations.library), book.canOpen else {
            // A repository that is in the library already is not read again, so its edition stays as it is.
            return failImport(of: source, Self.cannotOpen, isWatched: isWatched)
        }
        var new = new
        // A PDF that was imported again before it was opened is still new to the reader. What to do with a
        // repository is what was asked last.
        if takeImported(new.edition)?.isNewPDF == true { new.isNewPDF = true }
        imported = new
        if isWatched { select(new.edition) }
        // Still there if it has to wait, or if the person chose to stay with unsaved progress.
        guard imported != nil else { return }
        do { try new.keep() } catch {
            NSLog("Cadence remembers only until it quits what to do with %@: %@", new.edition, error.localizedDescription)
        }
        let promise = new.walk == nil ? "" : " Its walkthrough starts when you open it."
        imported?.banner = show("“\(book.title)” is ready.\(promise)", button: "Open", dismiss: "Later") {
            $0.select(new.edition)
        }
    }

    /// What the import of this edition asked for. It happens once, in the window that opens it first.
    private func takeImported(_ id: String) -> Imported? {
        let kept = Imported.take(id)
        guard let reader = app.readers.first(where: { $0.imported?.edition == id }) else { return kept }
        defer { reader.imported = nil }
        reader.imported?.banner?.close()
        return reader.imported
    }

    /// The last line of a script that did not succeed. It has the reason if it starts with "ERROR".
    static func reason(in line: String, otherwise: String = "Unable to read this source.") -> String {
        line.hasPrefix("ERROR ") ? String(line.dropFirst(6)) : otherwise
    }

    func failImport(of source: String, _ reason: String, isWatched: Bool) {
        guard !isWatched else {
            js(
                "closePanel();panel('Import failed','<h2>Couldn’t add this edition</h2><p>'+esc(\(encoded(reason)))+'</p>')"
            )
            return
        }
        let name = URL(fileURLWithPath: source).lastPathComponent
        show("“\(name)” could not be added.", button: "Why?", dismiss: "Close") {
            let answer = NSAlert()
            answer.messageText = "Couldn’t add this edition"
            answer.informativeText = reason
            answer.beginSheetModal(for: $0.window)
        }
    }

    /// Show a banner in this window. It takes the place of an earlier one.
    @discardableResult private func show(
        _ text: String, button: String, dismiss: String, act: @escaping (ReaderWindow) -> Void
    ) -> Banner {
        banner?.close()
        let news = Banner(text, button: button, dismiss: dismiss) { [weak self] in
            if let self { act(self) }
        }
        window.addTitlebarAccessoryViewController(news)
        banner = news
        // It appears without a sound, and not where VoiceOver is reading.
        NSAccessibility.post(
            element: window, notification: .announcementRequested,
            userInfo: [.announcement: text, .priority: NSAccessibilityPriorityLevel.high.rawValue])
        return news
    }

    /// A newline tells import_pdf.py and rewrite_tests.py to stop generating questions and use text recall.
    func skipGeneratedQuestions() {
        if let pipe = importer?.standardInput as? Pipe {
            try? pipe.fileHandleForWriting.write(contentsOf: Data([10]))
        }
    }

    /// Also ends the look at a repository that comes before its import.
    func stopImport() {
        for process in [importer, inspector] where process?.isRunning == true { process?.terminate() }
        // The program that asks a tutor saves what is finished, and then the page has to hear of it.
        if importWork != .tests { importer = nil }
        inspector = nil
    }
}
