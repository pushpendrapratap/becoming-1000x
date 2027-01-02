import AppKit

/// A "moment" is a link to one passage: cadence-moment://read/<edition>/<index>/<audio id>[/pdf/<page>|/file/<n>/<line>]
/// Cadence attaches it to text shared with other apps, and macOS opens Cadence when it is clicked.
/// The format is checked by Handoff.validMoment. The hand-made edition is called "curated" in links.
extension ReaderWindow {
    func shareMoment(
        position: Int, segment: String, location: String, text: String, suffix: String, isCode: Bool
    ) {
        let id = key == Shelf.handMadeEdition ? "curated" : key
        let receipt = Handoff.compose(
            origin: isCode ? "Codebase Cadence" : "Universal Cadence",
            location: String(location.prefix(300)), text: text, project: bookTitle,
            moment: "cadence-moment://read/\(id)/\(position)/\(segment)" + suffix)
        if let receipt { js("toast(\(encoded(receipt)))") }
    }

    /// The edition a link points to, as a folder name in reader/library.
    static func momentEdition(_ url: URL) -> String? {
        let parts = url.pathComponents  // ["/", edition, index, audio id, optional suffix…]
        guard parts.count >= 4 else { return nil }
        return parts[1] == "curated" ? Shelf.handMadeEdition : parts[1]
    }

    /// A link arrived for this window (AppController chose it). The link was checked there.
    func receiveMoment(_ url: URL) {
        window.makeKeyAndOrderFront(nil)
        queuedMoment = url
        if view != nil && !view.isLoading { resumeSharedMoment() }
    }

    /// Runs now, or again from `webView(_:didFinish:)` once the linked edition has loaded.
    func resumeSharedMoment() {
        guard let url = queuedMoment else { return }
        queuedMoment = nil
        let parts = url.pathComponents
        guard let id = Self.momentEdition(url), let index = Int(parts[2]) else { return }
        guard let book = Shelf.book(id, in: Locations.library), book.canOpen else {
            js("toast('That edition or snapshot is no longer available.')")
            return
        }
        if approvedMoment != url {
            let prompt = NSAlert()
            prompt.messageText = "Return to shared passage?"
            prompt.informativeText = book.title
            prompt.addButton(withTitle: "Open passage")
            prompt.addButton(withTitle: "Cancel")
            guard prompt.runModal() == .alertFirstButtonReturn else { return }
        }
        approvedMoment = nil
        if id != key {
            queuedMoment = url
            approvedMoment = url
            select(id)
            return
        }
        let suffix = parts.count > 4 ? "/" + parts.dropFirst(4).joined(separator: "/") : ""
        js("openMoment(\(index),\(encoded(parts[3])),\(encoded(suffix)))")
    }
}
