import AVFoundation
import AppKit
import MediaPlayer

/// The application: the menu, the list of open windows, and the few things there is only one
/// of however many windows are open, which are the media keys and the job that writes lessons.
///
/// Each window is a ReaderWindow with its own edition. The work is in its extensions, one job per file:
///
///   ReaderWindow.swift       one window: the state of its edition, opening and closing it
///   ReaderPage.swift         load an edition into the web view, call its JavaScript
///   PageStart.swift          what that page knows before its scripts run, and when it may load
///   Bridge.swift             handle messages sent by that JavaScript
///   Zoom.swift               how large the page is shown
///   Library.swift            list, open and import editions
///   Shelf.swift              read which editions are on disk
///   Banner.swift             say that an import has ended, without interrupting the page
///   Setup.swift              before the first import, ask who writes lessons and who grades
///   HelperSignIn.swift       see how Claude or ChatGPT is signed in, and sign in
///   RepositoryOptions.swift  ask which branch to import and who explains it
///   GitHubAddress.swift      complete the address of a repository as people type it
///   Narration.swift          read aloud with the neural voice or a Mac system voice
///   NarrationWorker.swift    keep the script of the neural voice running, recognize its files
///   Voices.swift             which voices of the Mac are offered, and how fast they speak
///   OralAssessment.swift     record, transcribe and grade spoken answers
///   Transcription.swift      turn a recording into text, and keep it until that worked
///   SharedMoments.swift      links that other apps use to return to a passage
///   Tutor.swift              have a Claude or ChatGPT account write animated lessons
///   TutorMessages.swift      check the lesson messages of the page and the scripts
///   TutorSettings.swift      choose that account and its model
///   ModelCatalog.swift       ask a provider which models it offers
@main struct Cadence {
    static func main() {
        let app = NSApplication.shared
        let controller = AppController()
        app.setActivationPolicy(.regular)
        app.delegate = controller
        withExtendedLifetime(controller) { app.run() }
    }
}

final class AppController: NSObject, NSApplicationDelegate, NSMenuItemValidation {
    /// Every open window. No two show the same edition: see `select` in Library.swift.
    var readers: [ReaderWindow] = []
    /// The window used last. What arrives from outside the app goes there: links and media keys.
    weak var current: ReaderWindow?

    // Lessons. One job for the whole app, because each already runs several requests on one
    // account. `tutorJob` may outlive the page and the window that asked: `tutorEdition` is
    // the folder it writes into, and only a window that shows that edition hears from it.
    var tutorJob: Process?
    var tutorEdition = ""
    /// The model it was started with. Empty for the tutor's default.
    var tutorModel = ""
    var tutorCancelled = false

    /// The voices of this Mac that a page can offer. Empty for a moment after the start.
    private(set) var voices: [PageStart.Voice] = []
    /// One search after the other, so that the newest list is the one that stays.
    private let voiceSearch = DispatchQueue(label: "Cadence voices", qos: .userInitiated)

    /// How large every window shows its page.
    #if UITEST
        private(set) var zoom = 1.0
    #else
        private(set) var zoom = Zoom.restored(UserDefaults.standard.double(forKey: "pageZoom"))
    #endif

    /// A link that started the app, kept until the first window exists.
    var launchMoment: URL?

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.mainMenu = makeMenu()
        // Windows are for seeing two things side by side. As tabs of one window, which macOS
        // can make of them, they would hide each other.
        NSWindow.allowsAutomaticWindowTabbing = false
        connectMediaKeys()
        findVoices()
        NotificationCenter.default.addObserver(
            self, selector: #selector(findVoices),
            name: AVSpeechSynthesizer.availableVoicesDidChangeNotification, object: nil)
        let first = openWindow()
        first.queuedMoment = launchMoment
        launchMoment = nil
        first.openLastEdition()
    }

    private func makeMenu() -> NSMenu {
        func menu(_ title: String, _ items: [(title: String, action: String, key: String)]) -> NSMenuItem {
            let submenu = NSMenu(title: title)
            for item in items {
                submenu.addItem(
                    withTitle: item.title, action: NSSelectorFromString(item.action), keyEquivalent: item.key)
            }
            let holder = NSMenuItem()
            holder.submenu = submenu
            return holder
        }
        // No item names a target. macOS then offers the action to the window in front, whose
        // delegate is its ReaderWindow, and after that to this object. So Import PDF acts on
        // the window you are looking at, and New Window arrives here.
        // An uppercase key equivalent means Shift is part of the shortcut.
        let main = NSMenu()
        main.addItem(
            menu(
                "Cadence",
                [
                    ("New Window", "newWindow", "n"),
                    ("Import PDF…", "choosePDF", "o"),
                    ("Open Repository…", "chooseRepo", "O"),
                    ("Examiner Settings…", "examSettings", ","),
                    ("Tutor Settings…", "tutorSettings", "t"),
                    ("Hide Cadence", "hide:", "h"),
                    ("Quit Cadence", "terminate:", "q"),
                ]))
        main.addItem(
            menu(
                "Edit",
                [
                    ("Undo", "undo:", "z"), ("Redo", "redo:", "Z"), ("Cut", "cut:", "x"), ("Copy", "copy:", "c"),
                    ("Paste", "paste:", "v"), ("Select All", "selectAll:", "a"),
                ]))
        let view = menu(
            "View",
            [
                ("Actual Size", "actualSize", "0"), ("Zoom In", "zoomIn", "+"), ("Zoom In", "zoomIn", "="),
                ("Zoom Out", "zoomOut", "-"), ("Enter Full Screen", "toggleFullScreen:", "f"),
            ])
        if let items = view.submenu?.items {
            // On many keyboards "+" is Shift and "=". People press that key without Shift too.
            items[2].isHidden = true
            items[2].allowsKeyEquivalentWhenHidden = true
            items[4].keyEquivalentModifierMask = [.control, .command]
        }
        view.submenu?.insertItem(.separator(), at: 4)
        main.addItem(view)
        let windows = menu("Window", [("Minimize", "performMiniaturize:", "m"), ("Close", "performClose:", "w")])
        main.addItem(windows)
        // macOS lists the open windows at the end of this menu.
        NSApp.windowsMenu = windows.submenu
        return main
    }

    // MARK: Windows

    /// A new window beside the one used last. The caller decides what it shows.
    @discardableResult func openWindow() -> ReaderWindow {
        let reader = ReaderWindow(app: self, beside: current)
        readers.append(reader)
        current = reader
        return reader
    }

    /// A new window starts on the welcome page, which offers an import and the library.
    @objc func newWindow() { openWindow().loadReader() }

    @objc func zoomIn() { show(at: Zoom.larger(than: zoom)) }
    @objc func zoomOut() { show(at: Zoom.smaller(than: zoom)) }
    @objc func actualSize() { show(at: 1) }

    /// The same in every window and after the next start.
    private func show(at newZoom: Double) {
        zoom = newZoom
        #if !UITEST
            UserDefaults.standard.set(newZoom, forKey: "pageZoom")
        #endif
        for reader in readers { reader.applyZoom() }
    }

    /// Dims what would change nothing. macOS asks this for the menu items that arrive here.
    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        switch item.action {
        case #selector(zoomIn): zoom < Zoom.larger(than: zoom)
        case #selector(zoomOut): zoom > Zoom.smaller(than: zoom)
        case #selector(actualSize): zoom != 1
        default: true
        }
    }

    /// The window that shows this edition, if there is one.
    func reader(showing edition: String) -> ReaderWindow? {
        edition.isEmpty ? nil : readers.first { $0.key == edition }
    }

    /// Run JavaScript in every window that shows an edition. For settings, which all windows share.
    func tellEditions(_ code: String) {
        for reader in readers where !reader.key.isEmpty { reader.js(code) }
    }

    /// One voice at a time: a window that starts to speak pauses the others.
    func quietAll(except speaker: ReaderWindow) {
        for reader in readers where reader !== speaker && !reader.key.isEmpty {
            reader.js("quietForOtherWindow()")
        }
    }

    /// At the start, and when a voice was added or removed in System Settings. Every window would stand
    /// still meanwhile if this ran on the main thread.
    @objc private func findVoices() {
        voiceSearch.async { [weak self] in
            let found = MacVoice.offered()
            DispatchQueue.main.async {
                guard let self else { return }
                self.voices = found
                for reader in self.readers { reader.offerVoices() }
            }
        }
    }

    /// Keyboard media keys and headphone buttons call the same functions as the page's buttons.
    /// They go to the window that is playing, else to the one used last.
    private func connectMediaKeys() {
        let remote = MPRemoteCommandCenter.shared()
        let commands = [
            (remote.togglePlayPauseCommand, "toggle()"), (remote.playCommand, "remotePlay()"),
            (remote.pauseCommand, "pause()"), (remote.nextTrackCommand, "step(1)"),
            (remote.previousTrackCommand, "step(-1)"),
        ]
        for (command, javaScript) in commands {
            command.addTarget { [weak self] _ in
                DispatchQueue.main.async {
                    guard let self else { return }
                    let target = self.readers.first { $0.nowPlaying } ?? self.current ?? self.readers.first
                    if target?.key.isEmpty == false { target?.js(javaScript) }
                }
                return .success
            }
        }
    }

    /// A cadence-moment link was clicked in another app. It goes to the window that already
    /// shows its edition, else to the one used last, which asks before it switches.
    func application(_ application: NSApplication, open urls: [URL]) {
        guard let url = urls.first, Handoff.validMoment(url.absoluteString) else { return }
        let edition = ReaderWindow.momentEdition(url) ?? ""
        if let reader = reader(showing: edition) ?? current ?? readers.first {
            reader.receiveMoment(url)
        } else {
            launchMoment = url
        }
    }

    // MARK: Quitting

    /// The job that writes lessons ends with the app. A walkthrough can take half an hour, so ask.
    private func mayStopWriting() -> Bool {
        guard tutorJob?.isRunning == true else { return true }
        let question = NSAlert()
        question.messageText = "Lessons are still being written"
        question.informativeText =
            "Quitting ends that. Finished lessons are kept. What is being written now is lost, but still counts as your usage."
        question.addButton(withTitle: "Keep Writing")
        question.addButton(withTitle: "Quit")
        return question.runModal() == .alertSecondButtonReturn
    }

    /// Every window with a failed save asks before the app quits. The first "Stay" ends the asking.
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard mayStopWriting() else { return .terminateCancel }
        for reader in readers { reader.saveLastChanges() }
        let asking = readers.filter(\.unsaved)
        for (position, reader) in asking.enumerated() where !reader.mayLeaveReader() {
            // The app stays open, so the windows that agreed to discard still have changes to lose.
            for earlier in asking[..<position] { earlier.unsaved = true }
            return .terminateCancel
        }
        return .terminateNow
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) {
        for reader in readers { reader.shutDown() }
        stopTutor()
    }
}
