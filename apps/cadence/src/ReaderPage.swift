import AVFoundation
import WebKit

/// Loads an edition's index.html into a new web view and passes it the saved progress.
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
        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name: "cadence")
        config.userContentController.addUserScript(
            WKUserScript(
                source: startupScript(newPDF: newPDF), injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #if UITEST
            addTestScript(to: config)
        #endif

        let web = DropReader(frame: .zero, configuration: config)
        web.registerForDraggedTypes([.fileURL])
        web.receive = { [weak self] url in self?.importSource(url) }
        view = web
        window.contentView = view
        view.navigationDelegate = self
        view.loadFileURL(page, allowingReadAccessTo: Locations.reader)
    }

    /// The contents of progress.json, "null" for a new edition, or nil when there is a file but it
    /// is damaged or cannot be opened. Those must not look the same: see `progressUnreadable`.
    private func savedProgress() -> Data? {
        do {
            let data = try Data(contentsOf: stateFile)
            return try JSONSerialization.jsonObject(with: data) is [String: Any] ? data : nil
        } catch CocoaError.fileReadNoSuchFile {
            return Data("null".utf8)
        } catch {
            return nil
        }
    }

    /// Pass capabilities and saved state before the page's own scripts run.
    private func startupScript(newPDF: Bool) -> String {
        let preferred = ["Samantha", "Daniel", "Aman", "Tara", "Rishi", "Karen", "Moira", "Tessa"]
        let voices = AVSpeechSynthesisVoice.speechVoices().filter {
            preferred.contains($0.name)
                || ($0.language.hasPrefix("en")
                    && $0.quality.rawValue > AVSpeechSynthesisVoiceQuality.default.rawValue)
        }.map { ["name": $0.name, "id": $0.identifier, "lang": $0.language] }
        let progress = savedProgress()
        progressUnreadable = progress == nil
        // Base64 keeps notes and transcripts from being read as JavaScript.
        let saved = (progress ?? Data("null".utf8)).base64EncodedString()
        return """
            window.newPDF = \(newPDF);
            window.examinerLabel = \(encoded(Provider.label));
            window.tutorLabel = \(encoded(Provider.tutorLabel));
            window.localVoices = \(encoded(voices));
            window.canAuditPDF = true;
            window.progressUnreadable = \(progressUnreadable);
            window.savedState = JSON.parse(new TextDecoder().decode(
              Uint8Array.from(atob('\(saved)'), c => c.charCodeAt(0))));
            """
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView === view else { return }
        resumeSharedMoment()
        startQueuedWalk()
    }

    /// The page may never navigate away from the open edition.
    func webView(
        _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        let allowed = action.request.url?.standardizedFileURL == page.standardizedFileURL
        decisionHandler(allowed ? .allow : .cancel)
    }
}

/// JSON text, which is also a safe JavaScript literal.
func encoded<T: Encodable>(_ value: T) -> String {
    String(decoding: try! JSONEncoder().encode(value), as: UTF8.self)
}

/// A web view that accepts one dropped PDF or folder.
final class DropReader: WKWebView {
    var receive: ((URL) -> Void)?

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
