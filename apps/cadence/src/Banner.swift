import AppKit

/// A line below the title bar for news that can wait, with one thing to do about it. It makes the page
/// a little lower instead of covering it, so a test, a lesson or a recording goes on undisturbed.
final class Banner: NSTitlebarAccessoryViewController {
    private let act: () -> Void

    init(_ text: String, button: String, dismiss: String, act: @escaping () -> Void) {
        self.act = act
        super.init(nibName: nil, bundle: nil)
        let label = NSTextField(labelWithString: text)
        label.toolTip = text
        // The title of a book can be long. It gives way to the buttons.
        label.lineBreakMode = .byTruncatingMiddle
        label.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        let row = NSStackView(views: [
            label, NSButton(title: button, target: self, action: #selector(use)),
            NSButton(title: dismiss, target: self, action: #selector(close)),
        ])
        row.edgeInsets = NSEdgeInsets(top: 6, left: 20, bottom: 6, right: 20)
        view = row
        layoutAttribute = .bottom
        // In full screen it would otherwise be hidden together with the title bar.
        fullScreenMinHeight = row.fittingSize.height
    }

    required init?(coder: NSCoder) { nil }

    @objc private func use() {
        close()
        act()
    }

    @objc func close() { removeFromParent() }
}
