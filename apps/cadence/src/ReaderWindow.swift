import AVFoundation
import AppKit
import WebKit

/// One window: the edition it shows, and everything that belongs to that edition while it is
/// open. Windows do not depend on each other, so you can listen to a book in one, import a
/// repository in a second and take a test in a third. AppController.swift lists the files
/// that hold the work.
///
/// Two rules keep windows out of each other's way:
/// - An edition is open in one window at most, because two pages would overwrite each other's
///   progress.json. Choosing an edition that is open elsewhere brings that window forward.
/// - One window speaks at a time. A page that starts to speak sends `speaking`, and the app
///   calls `quietForOtherWindow()` in the others.
final class ReaderWindow: NSObject, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate,
    AVSpeechSynthesizerDelegate
{
    unowned let app: AppController
    let window: NSWindow
    var view: WKWebView!
    /// True once `view` has been given its page. It gets that page only once: see PageVisit.
    var pageWasLoaded = false
    var pageStops = PageStops()
    /// Something to say as soon as the page that is loading now can show it.
    var notice = ""

    // Library: the open edition and the import in progress.
    /// Folder name inside reader/library. Empty on the welcome page.
    var key = ""
    var bookTitle = ""
    var importer: Process?
    var importWork = Work.book
    var coverageProcess: Process?
    var importSource = ""
    var importStatus = ""
    /// Reads the branches of a repository before its sheet opens (RepositoryOptions.swift).
    var inspector: Process?
    /// Asked for with the import of the edition that is loading now.
    var queuedWalk: RepositoryOptions.Walkthrough?
    /// The last import of this window, until its edition is opened.
    var imported: Imported?
    /// Says that an import has ended while this window was used for something else.
    weak var banner: Banner?

    // Narration.
    var narrator: NarrationWorker?
    let speaker = AVSpeechSynthesizer()
    var utterance: AVSpeechUtterance?
    var utteranceToken = 0
    /// True while the page reports that it is playing. Media keys go to that window.
    var nowPlaying = false

    // Spoken answers. The page sends a token with each request. A reply is dropped
    // unless its token is still current, so a cancelled task can never change the screen.
    var oralToken = -1
    var recorder: AVAudioRecorder?
    /// The file of the recording in progress. A finished one belongs to `transcription`.
    var recordingURL: URL?
    /// The page gives up after 90 seconds. The app is faster, so it can say that the recording is kept.
    let transcription = Transcription(limit: .seconds(80)) {
        Locations.pythonProcess("transcribe.py", [$0.path])
    }
    var grading: Task<Void, Never>?

    // Lessons. The job that writes them belongs to the app. Listing them is quick and is done here.
    var tutorPlan: Process?
    /// True when a plan was asked for while another one was still running.
    var planAgain = false

    // Links from other apps, waiting for the right edition to load.
    var queuedMoment: URL?
    var approvedMoment: URL?

    /// True after a failed save, until a later save succeeds or the user discards the changes.
    var unsaved = false
    /// True while the open edition has a progress.json that cannot be opened or that the page cannot
    /// read. Nothing is saved then, because the page starts empty and saving that would destroy what
    /// the file still holds.
    var progressUnreadable = false

    /// The first window remembers its place on screen. Later ones open a step down and to the
    /// right of `neighbour`, the same size.
    init(app: AppController, beside neighbour: ReaderWindow?) {
        self.app = app
        let screen = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1240, height: 840)
        window = NSWindow(
            contentRect: NSRect(
                x: 0, y: 0, width: min(screen.width - 30, 1280), height: min(screen.height - 58, 850)),
            styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false)
        super.init()
        speaker.delegate = self
        window.title = "Cadence"
        // What shows before a page is there. White would be a flash at night.
        window.backgroundColor = .paper
        // This object owns the window. AppKit's default would free it a second time on close.
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.center()
        // Only one window at a time can have this name. It is free again when that window closes.
        if !window.setFrameAutosaveName("CadenceMain"), let neighbour {
            window.setFrame(neighbour.window.frame, display: false)
            _ = window.cascadeTopLeft(from: neighbour.window.cascadeTopLeft(from: .zero))
        }
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    /// Show the page as large as the View menu says. Every new web view needs this. A larger page also
    /// needs a larger window.
    func applyZoom() {
        view?.pageZoom = app.zoom
        let screen = (window.screen ?? NSScreen.main)?.visibleFrame ?? window.frame
        let room = Zoom.leastRoom(at: app.zoom, available: window.contentRect(forFrameRect: screen).size)
        window.contentMinSize = room
        // A window in full screen gets its turn when it leaves it.
        guard !window.styleMask.contains(.fullScreen) else { return }
        let least = window.frameRect(forContentRect: NSRect(origin: .zero, size: room)).size
        let frame = Zoom.grow(window.frame, to: least, on: screen)
        if frame != window.frame { window.setFrame(frame, display: true) }
    }

    func windowDidExitFullScreen(_ notification: Notification) { applyZoom() }

    /// Ask before closing, quitting or switching editions while a save has failed.
    func mayLeaveReader() -> Bool {
        saveLastChanges()
        guard unsaved else { return true }
        // With several windows open, show which one is asking.
        window.makeKeyAndOrderFront(nil)
        let prompt = NSAlert()
        prompt.messageText = "Leave with unsaved progress?"
        prompt.informativeText =
            "Stay to retry saving your place, notes and test answers. Leaving discards changes since the last successful save."
        prompt.addButton(withTitle: "Stay").keyEquivalent = "\r"
        prompt.addButton(withTitle: "Discard changes").hasDestructiveAction = true
        guard prompt.runModal() == .alertSecondButtonReturn else { return false }
        unsaved = false
        return true
    }

    func windowDidBecomeMain(_ notification: Notification) {
        app.current = self
        rememberEdition()
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        guard app.readers.count == 1 else { return mayLeaveReader() }
        // Closing the last window quits the app. That has questions of its own, and asks this window's
        // too. Afterwards it would be too late to keep the window.
        NSApp.terminate(nil)
        return false
    }

    func windowWillClose(_ notification: Notification) {
        shutDown()
        app.readers.removeAll { $0 === self }
        // Links and media keys must not reach a window that is gone.
        if app.current === self { app.current = app.readers.last }
        // The list held this object, and AppKit is still in the middle of closing its window.
        // Keep both until that is over.
        DispatchQueue.main.async { withExtendedLifetime(self) {} }
    }

    /// Stop everything this window started, when it closes or the app quits. A job that writes
    /// lessons belongs to the app and goes on while another window is open.
    func shutDown() {
        stopImport()
        stopPlan()
        closePage()
        banner?.close()
    }
}
