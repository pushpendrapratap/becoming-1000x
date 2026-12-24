import AppKit
import UniformTypeIdentifiers

/// An edition is a folder in reader/library with everything needed to study one source:
/// text, questions, page images, audio and progress.json. Folder names are the SHA-256 of
/// the source, except the hand-made edition, which is called "evals".
extension AppController {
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

    func select(_ id: String) {
        guard let book = books().first(where: { $0.key == id }) else { return }
        if view != nil {
            guard mayLeaveReader() else {
                queuedMoment = nil
                approvedMoment = nil
                js("closePanel()")
                return
            }
            cancelOral()
            stopSystemVoice()
            stopNarrator()
            view.configuration.userContentController.removeScriptMessageHandler(forName: "cadence")
            view.stopLoading()
        }
        key = id
        #if !UITEST
            UserDefaults.standard.set(id, forKey: "currentEdition")
        #endif
        bookTitle = book.title
        window.title = "Cadence  —  " + bookTitle
        loadReader()
    }

    // MARK: Importing

    @objc func choosePDF() {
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
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.prompt = "Study repository"
        panel.message = "Cadence saves a local snapshot of readable files. Choose a project folder."
        panel.beginSheetModal(for: window) { [weak self] response in
            if response == .OK, let url = panel.url { self?.importSource(url) }
        }
    }

    func importSource(_ url: URL) { runImporter(url.path, code: url.hasDirectoryPath) }

    /// Runs import_pdf.py or import_repo.py. The script prints progress lines, then either
    /// "OPEN <edition>" or "ERROR <reason>".
    func runImporter(_ source: String, code: Bool) {
        guard importer == nil else {
            js("importing(\(encoded(importStatus)))")
            return
        }
        let process = Locations.pythonProcess(
            code ? "import_repo.py" : "import_pdf.py", [source] + (code ? [] : ["--interactive"]))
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
        Task {
            var result: String?
            do {
                for try await line in output.fileHandleForReading.bytes.lines {
                    guard importer === process else { return }
                    if line.hasPrefix("OPEN ") {
                        result = String(line.dropFirst(5))
                        continue
                    }
                    importStatus = line
                    js("importing(\(encoded(line)),\(code))")
                }
            } catch {}
            guard importer === process else { return }
            importer = nil
            if let result {
                select(result == "curated" ? Self.handMadeEdition : result)
            } else {
                let error =
                    importStatus.hasPrefix("ERROR ")
                    ? String(importStatus.dropFirst(6)) : "Unable to read this source."
                js(
                    "closePanel();panel('Import failed','<h2>Couldn’t add this edition</h2><p>'+esc(\(encoded(error)))+'</p>')"
                )
            }
        }
    }

    /// A newline tells import_pdf.py to stop generating questions and use text recall.
    func skipGeneratedQuestions() {
        if let pipe = importer?.standardInput as? Pipe {
            try? pipe.fileHandleForWriting.write(contentsOf: Data([10]))
        }
    }

    func stopImport() {
        if importer?.isRunning == true { importer?.terminate() }
        importer = nil
    }
}
