import AppKit

/// The "Study <name>" sheet: which branch of a repository to import, and whether Claude or ChatGPT
/// explains it in a walkthrough. Every way to add a repository goes through here. The import
/// itself is in Library.swift.
///
/// The text of this sheet is the consent to send data, so it must stay complete: what is sent, to
/// whom, what never is, and what it costs. Nothing is saved, sent or imported before Study is pressed.
/// Only the list of models is asked for earlier, and that sends nothing of yours.
@MainActor final class RepositoryOptions: NSObject {
    /// What `import_repo.py LOCATION --inspect` prints about a repository.
    struct Inspection: Decodable {
        let branches: [String]
        /// The branch most people want. Empty when there is none.
        let suggested: String
        /// True for a folder, whose files can be read as they are now.
        let disk: Bool
        /// The share of the text, in percent, that each depth can read. Unknown before a download.
        let reach: [String: Int]?
    }

    /// A walkthrough to start once the imported edition is on screen.
    struct Walkthrough {
        let tutor: Provider
        /// Empty for the tutor's own default.
        let model: String
        let depth: String
        /// The sheet said that less than half of the repository fits, and the person went on.
        let large: Bool
    }

    private static let depthTitles = [
        "Essentials · the core of every part", "Thorough · every file that fits",
    ]

    private let name: String
    private let reach: [String: Int]
    /// What a walkthrough sends. A download from GitHub comes without its history.
    private let material: String
    /// The rows of the branch menu. Nil stands for an import without --branch.
    private let sources: [(title: String, branch: String?)]
    private let guides: [Provider?]
    private let branch = NSPopUpButton()
    private let guide = NSPopUpButton()
    private let model = ModelPicker()
    /// Whose models the menu shows.
    private var listed: Provider?
    private let depth = NSPopUpButton()
    private let note = NSTextField(wrappingLabelWithString: "")

    init(name: String, inspection: Inspection) {
        self.name = name
        reach = inspection.reach ?? [:]
        material = "the text of this repository" + (inspection.disk ? " and its recent commit messages" : "")
        let suggested = inspection.branches.filter { $0 == inspection.suggested }
        let others = inspection.branches.filter { $0 != inspection.suggested }
        var sources: [(title: String, branch: String?)] = (suggested + others).map { ($0, $0) }
        if sources.isEmpty {
            sources = [(inspection.disk ? "Files on disk now" : "Default branch", nil)]
        } else if inspection.disk {
            sources.append(("Files on disk now, with uncommitted changes", nil))
        }
        self.sources = sources
        guides = [nil] + [Provider.claude, .codex].filter { $0.helper != nil }
    }

    private var chosenGuide: Provider? { guides[guide.indexOfSelectedItem] }
    private var chosenDepth: String { TutorMessages.depths[depth.indexOfSelectedItem] }

    private func explanation(guide: Provider?, depth: String) -> String {
        guard let guide else {
            return guides.count > 1
                ? "Nothing is sent. You can start a walkthrough later from Lessons."
                : "Nothing is sent. To get a walkthrough, install the Claude or ChatGPT desktop app and sign in."
        }
        var text =
            "Study sends \(material) to \(guide.title), through its own helper and sign-in. Its terms and data policies apply. The work counts against your plan’s usage, or is billed separately if you signed in with an API key. Your notes, answers and audio are never sent.\n\n"
            + "A small repository takes 5 to 10 minutes, a large one half an hour or more. \(guide.title) and the model are kept as your choice in Tutor Settings."
        if let share = reach[depth], share < 100 {
            text +=
                "\n\nAbout \(max(share, 1))% of this repository fits. Import one folder for a complete walkthrough."
        }
        return text
    }

    @objc private func refresh() {
        listModels()
        depth.isEnabled = chosenGuide != nil
        note.stringValue = explanation(guide: chosenGuide, depth: chosenDepth)
    }

    /// Only when the guide has changed: another list would undo the choice of a model.
    private func listModels() {
        guard let tutor = chosenGuide, let helper = tutor.helper else {
            listed = nil
            return model.clear()
        }
        guard listed != tutor else { return }
        listed = tutor
        model.offer(tutor.tutorModel) { try await ModelCatalog.list(tutor, helper: helper) }
    }

    /// `study` gets the branch, or nil for the files on disk or the default branch, and the
    /// walkthrough that was asked for. It is not called after Cancel.
    func present(on parent: NSWindow, study: @escaping (_ branch: String?, _ walk: Walkthrough?) -> Void) {
        let alert = NSAlert()
        alert.messageText = "Study " + name
        alert.informativeText =
            "Cadence makes a narrated tour of the code. A walkthrough adds animated lessons that explain the whole system."
        alert.addButton(withTitle: "Study")
        alert.addButton(withTitle: "Cancel")
        branch.addItems(withTitles: sources.map(\.title))
        guide.addItems(withTitles: guides.map { $0?.title ?? "Nobody" })
        guide.selectItem(at: guides.firstIndex(of: Provider.tutor) ?? 0)
        depth.addItems(withTitles: Self.depthTitles)

        // Room for the longest note there can be, because an open sheet does not grow.
        let width: CGFloat = 464
        let room = guides.flatMap { guide in TutorMessages.depths.map { explanation(guide: guide, depth: $0) } }
            .map { text -> CGFloat in
                note.stringValue = text
                return note.sizeThatFits(NSSize(width: width, height: .greatestFiniteMagnitude)).height
            }.max() ?? 0
        let rows = [("Branch", branch), ("Explained by", guide), ("Model", model), ("Depth", depth)]
        let height = room + 8 + CGFloat(rows.count) * 38
        let box = NSView(frame: NSRect(x: 0, y: 0, width: width + 2, height: height))
        for (i, row) in rows.enumerated() {
            let y = height - 33 - CGFloat(i) * 38
            let label = NSTextField(labelWithString: row.0)
            label.frame = NSRect(x: 0, y: y + 2, width: 86, height: 20)
            row.1.frame = NSRect(x: 90, y: y, width: 374, height: 26)
            row.1.setAccessibilityLabel(row.0)
            row.1.target = self
            row.1.action = #selector(refresh)
            box.addSubview(label)
            box.addSubview(row.1)
        }
        note.frame = NSRect(x: 0, y: 0, width: width, height: room)
        note.textColor = .secondaryLabelColor
        box.addSubview(note)
        alert.accessoryView = box
        refresh()
        alert.beginSheetModal(for: parent) { [self] result in
            guard result == .alertFirstButtonReturn else { return }
            let walk = chosenGuide.map {
                Walkthrough(
                    tutor: $0, model: model.chosen, depth: chosenDepth, large: (reach[chosenDepth] ?? 100) < 50)
            }
            study(sources[branch.indexOfSelectedItem].branch, walk)
        }
    }
}

extension ReaderWindow {
    /// Look at a repository, ask how to study it, then import it. `source` is a folder or a GitHub URL.
    func offerRepository(_ source: String) {
        guard !Provider.needsSetup else { return setUp { $0.offerRepository(source) } }
        // One look at a time: a second would end in a second sheet.
        guard inspector == nil, mayImport(source) else { return }
        let process = Locations.pythonProcess("import_repo.py", [source, "--inspect"])
        let output = Pipe()
        process.standardOutput = output
        process.standardInput = FileHandle.nullDevice
        do { try process.run() } catch {
            js("closePanel();toast('Could not start the importer. Run setup.sh in apps/cadence.')")
            return
        }
        inspector = process
        let isOnline = source.hasPrefix("https://")
        // GitHub takes a moment to answer. The form with the address would cover the notice.
        if isOnline { js("closePanel();toast('Looking at the repository…')") }
        Task {
            var answer = ""
            for await line in output.lines { answer = line }
            guard inspector === process else { return }
            inspector = nil
            if isOnline { js("toast('')") }
            if let inspection = try? JSONDecoder().decode(
                RepositoryOptions.Inspection.self, from: Data(answer.utf8))
            {
                askHowToStudy(source, inspection)
            } else {
                showImportFailure(answer)
            }
        }
    }

    private func askHowToStudy(_ source: String, _ inspection: RepositoryOptions.Inspection) {
        // Meanwhile a PDF may have been dropped here, or a settings sheet opened.
        guard mayImport(source) else { return }
        guard window.attachedSheet == nil else {
            js("toast('Close the open sheet, then choose the repository again.')")
            return
        }
        let location = URL(fileURLWithPath: source)
        let name = (location.pathExtension == "git" ? location.deletingPathExtension() : location).lastPathComponent
        RepositoryOptions(name: name, inspection: inspection).present(on: window) { [weak self] branch, walk in
            guard let self else { return }
            if let walk { chooseTutor(walk.tutor, model: walk.model) }
            runImporter(source, code: true, branch: branch, walk: walk)
        }
    }

    /// Keep the guide as the tutor, as Tutor Settings does. A running job keeps the tutor it was
    /// started with, so the choice stays as it is until then, and `startQueuedWalk` notices.
    /// Its model was fixed when it started, so that choice can be kept right away.
    private func chooseTutor(_ tutor: Provider, model: String) {
        tutor.tutorModel = model
        guard app.tutorJob == nil, Provider.tutor != tutor else { return }
        Provider.tutor = tutor
        app.tellEditions("updateTutor(\(encoded(Provider.tutorLabel)))")
    }

    /// Show an edition that was just imported and have its page start the walkthrough, if one was
    /// asked for. The page may be in another window, which `select` then brought forward. It is
    /// nowhere if the person chose to stay with unsaved progress, and then nothing starts.
    func openImported(_ edition: String, walk: RepositoryOptions.Walkthrough?) {
        select(edition)
        guard let walk, let reader = app.reader(showing: edition) else { return }
        reader.queuedWalk = walk
        if !reader.view.isLoading { reader.startQueuedWalk() }
    }

    /// Runs now, or from `webView(_:didFinish:)` once the new edition has loaded. `select` drops a
    /// walkthrough that is still waiting, so it can never start for another edition.
    func startQueuedWalk() {
        guard let walk = queuedWalk else { return }
        queuedWalk = nil
        // The sheet named who gets the text. Never send it to anyone else.
        guard Provider.tutor == walk.tutor else {
            js("toast('Walkthrough not started, because your tutor is not \(walk.tutor.title). See Lessons.')")
            return
        }
        js(
            "if (typeof startWalkthrough === 'function') startWalkthrough(\(encoded(walk.depth)), \(walk.large))")
    }
}
