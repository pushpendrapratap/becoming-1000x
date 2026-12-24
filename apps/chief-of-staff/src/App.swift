import AVFoundation
import Cocoa
import WebKit

/// The Mac window around the planner page.
///
/// It creates the menu and the window, loads the bundled index.html and refuses to navigate
/// anywhere else. The planner itself is JavaScript in `src/planner/`. Its requests to the Mac
/// are answered in Bridge.swift, and WorkspaceStore.swift keeps the files.
final class App: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    var window: NSWindow!
    var web: WKWebView!
    let voice = AVSpeechSynthesizer()

    #if UITEST
        /// Set only in test builds. Test data goes to ./work/test-<TEST_FOLDER>, never beside the app.
        let testPhase = ProcessInfo.processInfo.environment["CHIEF_TEST"]
    #else
        let testPhase: String? = nil
    #endif
    let scratch = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
        .appendingPathComponent("work")

    /// Where this app keeps its data: the hidden .chief-data folder beside the .app.
    var folder: URL {
        if testPhase == nil {
            return Bundle.main.bundleURL.deletingLastPathComponent().appendingPathComponent(".chief-data")
        }
        let name = ProcessInfo.processInfo.environment["TEST_FOLDER"] ?? "ui-test"
        return scratch.appendingPathComponent("test-" + name)
    }
    var store: WorkspaceStore { WorkspaceStore(folder: folder) }

    func applicationDidFinishLaunching(_ note: Notification) {
        NSApp.mainMenu = makeMenu()

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let screen = NSScreen.main?.visibleFrame.size ?? CGSize(width: 1280, height: 850)
        // Tests use a fixed size so that their snapshots are comparable.
        let size =
            testPhase == nil
            ? NSSize(width: min(1320, screen.width - 36), height: min(870, screen.height - 62))
            : NSSize(width: 1240, height: 790)
        let frame = NSRect(origin: .zero, size: size)

        window = NSWindow(
            contentRect: frame, styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false)
        window.title = "Chief of Staff"
        window.minSize = NSSize(width: 880, height: 600)
        window.isReleasedWhenClosed = false
        web = WKWebView(frame: frame, configuration: configuration)
        web.uiDelegate = self
        web.navigationDelegate = self
        window.contentView = web
        window.center()
        if testPhase == nil {
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
        } else {
            window.orderBack(nil)
        }

        let page = Bundle.main.url(forResource: "index", withExtension: "html")!
        web.loadHTMLString(try! String(contentsOf: page, encoding: .utf8), baseURL: nil)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    /// Allows only the page loaded above, which has the address about:blank.
    func webView(
        _ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        decisionHandler(navigationAction.request.url?.absoluteString == "about:blank" ? .allow : .cancel)
    }

    /// Without an Edit menu, Copy and Paste shortcuts would not work in text fields.
    private func makeMenu() -> NSMenu {
        let menu = NSMenu()
        let main = NSMenu()
        menu.addItem(withTitle: "Chief", action: nil, keyEquivalent: "").submenu = main
        main.addItem(
            withTitle: "Quit Chief of Staff", action: #selector(NSApplication.terminate(_:)),
            keyEquivalent: "q")
        let edit = NSMenu(title: "Edit")
        menu.addItem(withTitle: "Edit", action: nil, keyEquivalent: "").submenu = edit
        let commands = [
            ("Undo", "z", "undo:"), ("Cut", "x", "cut:"), ("Copy", "c", "copy:"),
            ("Paste", "v", "paste:"), ("Select All", "a", "selectAll:"),
        ]
        for (title, key, selector) in commands {
            edit.addItem(withTitle: title, action: Selector(selector), keyEquivalent: key)
        }
        return menu
    }
}
