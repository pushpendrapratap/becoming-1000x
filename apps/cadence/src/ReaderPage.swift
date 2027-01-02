import MediaPlayer
import WebKit

/// Loads an edition's index.html into a new web view and passes it the saved progress. The parts
/// that need no window are in PageStart.swift.
extension ReaderWindow {
    /// Run JavaScript in the page. Use `encoded(_:)` for any value inside the string.
    /// A call for a window that has closed meanwhile does nothing.
    func js(_ code: String) {
        DispatchQueue.main.async { [weak self] in
            self?.view?.evaluateJavaScript(code, completionHandler: nil)
        }
    }

    var page: URL { key.isEmpty ? Locations.welcomePage : edition.appendingPathComponent("index.html") }

    func loadReader(newPDF: Bool = false) {
        let start = PageStart(
            newPDF: newPDF, examiner: Provider.label, tutor: Provider.tutorLabel, voices: app.voices,
            progress: SavedProgress(at: stateFile))
        // The page adds its own verdict on the text: see `progressUnreadable` in Bridge.swift.
        progressUnreadable = start.progress == .unreadable

        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name: "cadence")
        config.userContentController.addUserScript(
            WKUserScript(source: start.script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #if UITEST
            addTestScript(to: config)
        #endif

        let web = DropReader(frame: .zero, configuration: config)
        web.registerForDraggedTypes([.fileURL])
        web.receive = { [weak self] url in self?.importSource(url) }
        view = web
        pageWasLoaded = false
        window.contentView = view
        applyZoom()
        view.navigationDelegate = self
        view.loadFileURL(page, allowingReadAccessTo: Locations.reader)
        findFigures()
    }

    /// Have the place of each figure on its page found, for a book imported before Cadence did that.
    /// It takes seconds. Nothing waits for it, because the page asks for the result when it reaches a
    /// figure (`region` in app.js) and shows the whole page until then.
    private func findFigures() {
        func exists(_ name: String) -> Bool {
            FileManager.default.fileExists(atPath: edition.appendingPathComponent(name).path)
        }
        guard !key.isEmpty, exists("source.pdf"), !exists("regions.js") else { return }
        let search = Locations.pythonProcess("pdf_figures.py", [edition.path])
        search.qualityOfService = .utility
        search.standardInput = FileHandle.nullDevice
        search.standardOutput = FileHandle.nullDevice
        do { try search.run() } catch { NSLog("Cadence can’t look for figures: %@", error.localizedDescription) }
    }

    /// Show the open page again, with the progress that is on disk now.
    func reopen() {
        guard mayLeaveReader() else { return }
        closePage()
        loadReader()
    }

    /// Have the page save now what it would save a moment later: the last words of a note, or the place of
    /// the voice. For a page that is about to go. One that hangs is not waited for.
    func saveLastChanges() {
        guard !key.isEmpty, let view else { return }
        var hasAnswered = false
        // What the page sends arrives before the answer to this.
        view.evaluateJavaScript("saveNow()") { _, _ in hasAnswered = true }
        let limit = Date(timeIntervalSinceNow: 1)
        while !hasAnswered, Date() < limit { RunLoop.main.run(mode: .default, before: limit) }
    }

    /// End what the page on screen has started, and stop listening to it.
    func closePage() {
        cancelOral()
        stopCoverage()
        stopSystemVoice()
        stopNarrator()
        // The page is removed without a chance to say that it stopped playing. It even keeps playing
        // its audio file until the web view is gone, which can take a moment.
        if nowPlaying {
            nowPlaying = false
            MPNowPlayingInfoCenter.default().playbackState = .paused
        }
        view?.pauseAllMediaPlayback(completionHandler: nil)
        // The page holds this object through its message handler, so it has to let go.
        view?.configuration.userContentController.removeScriptMessageHandler(forName: "cadence")
        view?.stopLoading()
    }

    /// The page reads this list when it opens its Playback panel and when it needs a Mac voice.
    func offerVoices() { js("window.localVoices = \(encoded(app.voices))") }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView === view else { return }
        offerVoices()  // They may have been found while this page was loading.
        if !notice.isEmpty { js("toast(\(encoded(notice)))") }
        notice = ""
        resumeSharedMoment()
        startQueuedWalk()
    }

    /// The page may never navigate away from the open edition, nor load itself again.
    func webView(
        _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard webView === view else { return decisionHandler(.cancel) }
        let visit = PageVisit(
            to: action.request.url, page: page, isMainFrame: action.targetFrame?.isMainFrame == true,
            isReload: action.navigationType == .reload, wasLoaded: pageWasLoaded)
        if visit == .load { pageWasLoaded = true }
        decisionHandler(visit == .load ? .allow : .cancel)
        // Not from inside this question: `reopen` can ask one of its own, and it drops this web view.
        if visit == .reopen { DispatchQueue.main.async { [weak self] in self?.reopen() } }
    }

    /// macOS ended the process that runs the page, mostly for want of memory. Without this method
    /// WebKit would load the page again by itself, with the progress from when the window opened.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard webView === view else { return }
        notice =
            unsaved
            ? "The page stopped and was opened again. Changes that could not be saved are lost."
            : "The page stopped and was opened again. Your saved progress is safe."
        // What the page still held is gone with it, so there is nothing left to ask about.
        unsaved = false
        closePage()
        guard pageStops.isOneTooMany() else { return loadReader() }
        let question = NSAlert()
        question.messageText = "This page keeps stopping"
        question.informativeText =
            "Your saved progress is safe. Quit other apps to free some memory and try again, or choose something else to study."
        question.addButton(withTitle: "Try Again")
        question.addButton(withTitle: "Show Library")
        question.beginSheetModal(for: window) { [weak self] answer in
            // An import that finished, or a link from another app, may have opened an edition here.
            guard let self, view === webView else { return }
            if answer == .alertSecondButtonReturn {
                key = ""
                bookTitle = ""
                window.title = "Cadence"
                notice = ""
            }
            loadReader()
        }
    }
}

extension NSColor {
    /// The background of every page, by day and by night: --paper in reader/theme.css.
    static let paper = NSColor(name: "paper") { appearance in
        appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            ? NSColor(srgbRed: 0x14 / 255, green: 0x1c / 255, blue: 0x1a / 255, alpha: 1)
            : NSColor(srgbRed: 0xfa / 255, green: 0xf9 / 255, blue: 0xf4 / 255, alpha: 1)
    }
}

/// A web view that accepts one dropped PDF or folder.
final class DropReader: WKWebView {
    var receive: ((URL) -> Void)?

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        showPaper()
    }
    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        showPaper()
    }
    /// What shows where the page is pulled past its end. WebKit takes the value that the colour has at
    /// this moment, so it has to be told again when the Mac changes between light and dark.
    private func showPaper() {
        effectiveAppearance.performAsCurrentDrawingAppearance { underPageBackgroundColor = .paper }
    }

    /// WebKit's own menu offers Reload. Nobody needs it here: what is on screen is always current.
    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
        super.willOpenMenu(menu, with: event)
        menu.items.removeAll { $0.identifier?.rawValue == "WKMenuItemIdentifierReload" }
        // An empty part of the page has nothing else to offer than the line below it.
        while menu.items.first?.isSeparatorItem == true { menu.removeItem(at: 0) }
    }

    private func droppedSource(_ sender: NSDraggingInfo) -> URL? {
        let urls =
            sender.draggingPasteboard.readObjects(
                forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL]
        guard let urls, urls.count == 1,
            urls[0].hasDirectoryPath || urls[0].pathExtension.lowercased() == "pdf"
        else { return nil }
        return urls[0]
    }
    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        droppedSource(sender) == nil ? [] : .copy
    }
    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation { draggingEntered(sender) }
    override func prepareForDragOperation(_ sender: NSDraggingInfo) -> Bool { droppedSource(sender) != nil }
    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        guard let url = droppedSource(sender) else { return false }
        receive?(url)
        return true
    }
}
