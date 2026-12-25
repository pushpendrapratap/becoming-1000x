import AVFoundation
import AppKit
import MediaPlayer
import WebKit

/// Owns the window, the menu and all shared state. The work is in extensions, one job per file:
///
///   ReaderPage.swift      load an edition into the web view, call its JavaScript
///   Bridge.swift          handle messages sent by that JavaScript
///   Library.swift         list, open and import editions
///   Narration.swift       neural voice worker and Mac system voices
///   OralAssessment.swift  record, transcribe and grade spoken answers
///   SharedMoments.swift   links that other apps use to return to a passage
///   Tutor.swift           have a Claude or ChatGPT subscription write animated lessons
///   TutorMessages.swift   check the lesson messages of the page and the scripts
///   TutorSettings.swift   choose that subscription
@main struct Cadence {
    static func main() {
        let app = NSApplication.shared
        let controller = AppController()
        app.setActivationPolicy(.regular)
        app.delegate = controller
        withExtendedLifetime(controller) { app.run() }
    }
}

final class AppController: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler,
    WKNavigationDelegate, AVSpeechSynthesizerDelegate
{
    var window: NSWindow!
    var view: WKWebView!

    // Library: the open edition and the import in progress.
    /// Folder name inside reader/library. Empty while the library is empty.
    var key = ""
    var bookTitle = ""
    var importer: Process?
    var importStatus = ""

    // Narration.
    var narrator: Process?
    var narratorInput: Pipe?
    let speaker = AVSpeechSynthesizer()
    var utterance: AVSpeechUtterance?
    var utteranceToken = 0

    // Spoken answers. The page sends a token with each request. A reply is dropped
    // unless its token is still current, so a cancelled task can never change the screen.
    var oralToken = -1
    var recorder: AVAudioRecorder?
    var recordingURL: URL?
    var transcriber: Process?
    var grading: Task<Void, Never>?

    // Lessons. `tutorJob` writes them and may outlive the page that asked: `tutorEdition` is the
    // folder it writes into, and only that edition's page hears from it. `tutorPlan` lists them.
    var tutorJob: Process?
    var tutorEdition = ""
    var tutorCancelled = false
    var tutorPlan: Process?
    /// True when a plan was asked for while another one was still running.
    var planAgain = false

    // Links from other apps, waiting for the right edition to load.
    var queuedMoment: URL?
    var approvedMoment: URL?

    /// True after a failed save, until a later save succeeds or the user discards the changes.
    var unsaved = false
    /// True while the open edition has a progress.json that cannot be read. Nothing is saved then,
    /// because the page starts empty and saving that would destroy what the file still holds.
    var progressUnreadable = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.mainMenu = makeMenu()
        speaker.delegate = self
        makeWindow()
        connectMediaKeys()
        openLastEdition()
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
        // An uppercase key equivalent means Shift is part of the shortcut.
        let main = NSMenu()
        main.addItem(
            menu(
                "Cadence",
                [
                    ("Import PDF…", "choosePDF", "o"),
                    ("Open Repository…", "chooseRepo", "O"),
                    ("Examiner Settings…", "examSettings", ","),
                    ("Tutor Settings…", "tutorSettings", "t"),
                    ("Quit Cadence", "terminate:", "q"),
                ]))
        main.addItem(
            menu(
                "Edit",
                [
                    ("Undo", "undo:", "z"), ("Cut", "cut:", "x"), ("Copy", "copy:", "c"),
                    ("Paste", "paste:", "v"), ("Select All", "selectAll:", "a"),
                ]))
        main.addItem(
            menu("Window", [("Minimize", "performMiniaturize:", "m"), ("Close", "performClose:", "w")]))
        // Every item except Quit, which belongs to the application.
        for item in main.items[0].submenu!.items.dropLast() { item.target = self }
        return main
    }

    private func makeWindow() {
        let screen = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1240, height: 840)
        window = NSWindow(
            contentRect: NSRect(
                x: 0, y: 0, width: min(screen.width - 30, 1280), height: min(screen.height - 58, 850)),
            styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false)
        window.title = "Cadence"
        window.minSize = NSSize(width: 900, height: 620)
        window.delegate = self
        window.center()
        window.setFrameAutosaveName("CadenceMain")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    /// Keyboard media keys and headphone buttons call the same functions as the page's buttons.
    private func connectMediaKeys() {
        let remote = MPRemoteCommandCenter.shared()
        let commands = [
            (remote.togglePlayPauseCommand, "toggle()"), (remote.playCommand, "remotePlay()"),
            (remote.pauseCommand, "pause()"), (remote.nextTrackCommand, "step(1)"),
            (remote.previousTrackCommand, "step(-1)"),
        ]
        for (command, javaScript) in commands {
            command.addTarget { [weak self] _ in
                self?.js(javaScript)
                return .success
            }
        }
    }

    /// Ask before closing, quitting or switching editions while a save has failed.
    func mayLeaveReader() -> Bool {
        guard unsaved else { return true }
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

    func windowShouldClose(_ sender: NSWindow) -> Bool { mayLeaveReader() }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        mayLeaveReader() ? .terminateNow : .terminateCancel
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) {
        stopImport()
        cancelOral()
        stopNarrator()
        stopTutor()
    }
}
