// The state of the app and everything the user can do: record, stop, draft, rewrite, save and copy.
// PanelView.swift shows this state, AppDelegate.swift owns the window. Text rules are in Draft.swift.
//
// One capture goes: begin -> openMicrophone -> transcribe (background) -> render -> review page.

import AVFoundation
import SwiftUI
import UniformTypeIdentifiers

enum Page { case home, listen, review, inbox, settings }

@MainActor final class AppModel: ObservableObject {
    // What is on screen.
    @Published var page = Page.home
    @Published var info = ""
    /// A warning if another app owns one of the shortcuts.
    @Published var shortcutProblem = ""
    /// Home page: the text box, and the format chosen for the next draft.
    @Published var input = ""
    @Published var preferredMode = Mode.auto
    /// Inbox page.
    @Published var entries = [Saved]()
    @Published var filter = ""
    @Published var pendingRemove: Saved?

    // The current capture. `busy` lasts from pressing the shortcut until the draft is ready.
    // `listening` is the part of it when the microphone is on.
    @Published private var activity = Activity.idle
    var busy: Bool { activity.captureID != nil }
    var listening: Bool {
        if case .listening = activity { return true }
        return false
    }
    var rewriting: Bool {
        if case .rewriting = activity { return true }
        return false
    }
    /// A quick note goes to the Inbox without the review page.
    @Published var quickNote = false
    /// The heading in the small recorder, such as "Listening".
    @Published var state = ""
    @Published var started = Date()
    /// Recent loudness for the live meter, oldest first, from 0 to 1.
    @Published var level = Array(repeating: 0.02, count: 40)
    /// The other app and its selected text, if the user asked to include them.
    @Published var context = Context()
    var selection: Selection?
    /// Why there is no selected text although the user asked for it.
    @Published var unavailable = ""

    // The current draft.
    @Published var transcript = ""
    @Published var output = ""
    @Published var draftMode = Mode.note
    /// The review page shows the transcript instead of the draft.
    @Published var showRaw = false
    /// The popover with the selected text is open.
    @Published var preview = false
    /// The other version after a rewrite, for the undo arrow.
    @Published var previous = ""
    /// The draft was neither copied nor saved. The next capture keeps it as `lastDraft`.
    @Published var draftPending = false
    @Published var lastDraft = ""

    /// The last other app that was in front, for "Record with selection from ...".
    @Published var contextTarget: NSRunningApplication?
    /// The app to go back to when the panel closes.
    private var origin: NSRunningApplication?

    // Connected by AppDelegate.
    var present: (_ compact: Bool) -> Void = { _ in }
    var dismiss: () -> Void = {}
    var showRecording: (Bool) -> Void = { _ in }

    private var microphone: Microphone?
    private var job: Task<Void, Never>?
    private var pendingOpen: UUID?
    private var stopTime = 0.0
    private let inbox = Inbox()

    /// Only for ScreenTest.swift: this file is played into the queue in place of the microphone.
    var testAudio: URL?
    private var testStream: Microphone.Channel.Continuation?

    private var language: String { UserDefaults.standard.string(forKey: "lang") ?? "auto" }
    private var vocabulary: Vocabulary {
        Vocabulary(entries: UserDefaults.standard.string(forKey: "words") ?? Vocabulary.initial)
    }

    // MARK: Pages

    func go(_ next: Page) {
        if busy || rewriting {
            present(page == .listen)
            return
        }
        pendingOpen = nil
        page = next
        if next == .inbox {
            do { entries = try inbox.load() } catch { info = error.localizedDescription }
        }
        present(false)
    }

    func close() {
        if busy || rewriting {
            cancel()
            return
        }
        pendingOpen = nil
        dismiss()
        if NSApp.isActive { origin?.activate() }
    }

    /// Cancels a rewrite and keeps the draft, or throws the whole capture away.
    func cancel() {
        let keepDraft = rewriting
        guard activity.apply(.cancel) else { return }
        job?.cancel()
        job = nil
        endInput()
        if keepDraft {
            info = "Rewrite cancelled"
            return
        }
        reset()
        page = .home
        dismiss()
    }

    private func reset() {
        pendingOpen = nil
        transcript = ""
        output = ""
        info = ""
        state = ""
        showRaw = false
        previous = ""
        selection = nil
        context = Context()
        unavailable = ""
        draftPending = false
    }

    // MARK: Capture

    /// A shortcut or its button. While recording, any of them means "stop".
    func handle(_ shortcut: Shortcut) {
        if listening {
            stop()
            return
        }
        if busy || rewriting {
            present(page == .listen)
            return
        }
        begin(shortcut)
    }

    /// Starts a capture from the microphone, or from `file` if there is one.
    /// `target` is the app to read the selection from, if it is not the frontmost one.
    func begin(_ shortcut: Shortcut, file: URL? = nil, from target: NSRunningApplication? = nil) {
        let id = UUID()
        guard activity.apply(file == nil ? .record(id) : .file(id)) else { return }
        if draftPending && !output.isEmpty { lastDraft = output }
        reset()
        let front = target ?? NSWorkspace.shared.frontmostApplication
        if front?.processIdentifier != getpid() { origin = front }
        if shortcut == .withSelection, let app = front, app.processIdentifier != getpid() {
            context.app = app.localizedName ?? ""
            selection = Selection.read(app.processIdentifier)
            context.selection = selection?.text ?? ""
            if selection == nil {
                unavailable =
                    AXIsProcessTrusted()
                    ? "App only · no readable selection up to 4,000 characters"
                    : "App only · enable Accessibility to include selected text"
            }
        }
        quickNote = shortcut == .quickNote
        // Read once, so that changing Preferences during a recording cannot mix two settings.
        let language = self.language
        let vocabulary = self.vocabulary
        state = file == nil ? "Preparing microphone…" : "Transcribing file…"
        page = .listen
        level = Array(repeating: 0.02, count: 40)
        present(true)
        stopTime = now()
        job = Task { [self] in
            do {
                // Cancel can arrive before this task gets its first turn on the main actor.
                try Task.checkCancellation()
                let channel: Microphone.Channel?
                if let testAudio, file == nil {
                    guard activity.apply(.listen(id)) else { return }
                    channel = try playTestAudio(testAudio)
                } else if file == nil {
                    channel = try await openMicrophone(id: id, language: language)
                } else {
                    channel = nil
                }
                let worker = transcribe(
                    channel: channel, file: file, id: id, language: language, vocabulary: vocabulary)
                let value = try await withTaskCancellationHandler(
                    operation: { try await worker.value }, onCancel: { worker.cancel() })
                guard !value.isEmpty else {
                    throw Failure("No clear speech detected. Try again or check the input device.")
                }
                guard activity.apply(.finish(id)) else { return }
                endInput()
                transcript = value
                render(quickNote ? .note : preferredMode)
                info = String(format: "%.2f s · on device", now() - stopTime)
                if draftMode == .writing && selection != nil { info += " · Refine to use selection" }
                if quickNote && save() {
                    reset()
                    page = .home
                    state = "Saved to Inbox"
                    dismiss()
                } else {
                    go(.review)
                }
            } catch {
                guard activity.apply(.finish(id)) else { return }
                endInput()
                // Keep whatever was understood before the problem.
                if !transcript.isEmpty { render(preferredMode) }
                info = error.localizedDescription
                go(transcript.isEmpty ? .home : .review)
            }
        }
    }

    private func openMicrophone(id: UUID, language: String) async throws -> Microphone.Channel {
        guard await AVAudioApplication.requestRecordPermission() else {
            throw Failure(
                "Allow the microphone in System Settings → Privacy & Security → Microphone. You can also import audio or paste text."
            )
        }
        try Task.checkCancellation()
        let input = Microphone()
        try input.start()
        guard activity.apply(.listen(id)) else { throw CancellationError() }
        microphone = input
        showRecording(true)
        started = Date()
        state = quickNote ? "Quick note" : "Listening"
        // Load the model while the user speaks, so that the first draft does not wait for it.
        Task { try? await Speech.shared.prepare(language) }
        return input.channel.stream
    }

    private func playTestAudio(_ url: URL) throws -> Microphone.Channel {
        let file = try AVAudioFile(forReading: url)
        let pair = Microphone.Channel.makeStream()
        testStream = pair.continuation
        started = Date()
        state = "Simulated input"
        while file.framePosition < file.length {
            let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: 4096)!
            try file.read(into: buffer)
            if buffer.frameLength == 0 { break }
            Microphone.enqueue(buffer, pair.continuation)
        }
        return pair.stream
    }

    /// Converts and decodes in the background until the file or the microphone queue ends.
    private func transcribe(
        channel: Microphone.Channel?, file: URL?, id: UUID, language: String, vocabulary: Vocabulary
    ) -> Task<String, Error> {
        Task.detached(priority: .userInitiated) { [weak self] () throws -> String in
            var stream = StreamDecoder(
                language: language, terms: vocabulary.hint,
                partial: { [weak self] partial in
                    DispatchQueue.main.async { [weak self] in
                        if let self, self.activity.captureID == id { self.transcript = partial }
                    }
                })
            if let file { return try await stream.file(file) }
            guard let channel else { throw Failure("No microphone.") }
            var converter: SpeechConverter?
            for try await block in channel {
                try Task.checkCancellation()
                if converter == nil { converter = try SpeechConverter(block.format) }
                guard let converter else { continue }
                let samples = try converter.samples(block)
                let peak = Double(samples.reduce(Float.zero) { max($0, abs($1)) })
                DispatchQueue.main.async { [weak self] in
                    if let self, self.activity == .listening(id) {
                        self.level.removeFirst()
                        // The square root makes quiet speech visible on the meter.
                        self.level.append(min(1, sqrt(peak) * 1.7))
                    }
                }
                try await stream.push(samples)
            }
            try await stream.push([], finish: true)
            return stream.text
        }
    }

    func stop() {
        guard activity.apply(.stop) else { return }
        stopTime = now()
        endInput()
        state = "Making draft…"
    }

    private func endInput() {
        testStream?.finish()
        testStream = nil
        microphone?.stop()
        microphone = nil
        showRecording(false)
    }

    func chooseFile() {
        let picker = NSOpenPanel()
        picker.allowedContentTypes = [.audio]
        picker.allowsMultipleSelection = false
        if picker.runModal() == .OK, let url = picker.url { begin(.record, file: url) }
    }

    // MARK: Draft

    /// Rebuilds the draft from the transcript. This replaces edits made to the draft.
    func render(_ preferred: Mode) {
        let draft = Draft(vocabulary.apply(transcript), preferred, context)
        draftMode = draft.mode
        output = draft.instant
        showRaw = false
        previous = ""
        draftPending = true
    }

    /// Opens the review page for typed text, or for a finished draft from the Inbox (`asDraft`).
    func review(_ body: String, _ mode: Mode = .auto, asDraft: Bool = false) {
        guard activity == .idle else { return }
        if draftPending && !output.isEmpty { lastDraft = output }
        reset()
        transcript = body
        if asDraft {
            draftMode = mode
            output = body
        } else {
            render(mode)
        }
        go(.review)
    }

    /// The Refine button. On any failure the current draft stays.
    func rewrite() {
        let id = UUID()
        guard activity.apply(.rewrite(id)) else { return }
        pendingOpen = nil
        let source = Draft(vocabulary.apply(transcript), draftMode, context)
        let initial = output
        info = "Rewriting on this Mac…"
        job = Task { [self] in
            do {
                try Task.checkCancellation()
                let value = try await source.polished()
                guard activity.apply(.finish(id)) else { return }
                previous = initial
                output = value
                draftPending = true
                info = "Apple Intelligence · check names and dates"
            } catch {
                guard activity.apply(.finish(id)) else { return }
                info = error.localizedDescription
            }
        }
    }

    // MARK: Save and copy

    func save() -> Bool {
        do {
            var items = try inbox.load()
            items.insert(
                Saved(body: showRaw ? transcript : output, mode: showRaw ? .note : draftMode), at: 0)
            try inbox.write(items)
            entries = items
            info = "Saved to Inbox"
            draftPending = false
            return true
        } catch {
            info = error.localizedDescription
            return false
        }
    }

    func remove(_ item: Saved) {
        do {
            let remaining = try inbox.load().filter { $0.id != item.id }
            try inbox.write(remaining)
            entries = remaining
        } catch { info = error.localizedDescription }
    }

    /// Copies what is visible. Pasting and sending are always left to the user.
    func copy(toCodex: Bool = false) {
        let value = showRaw ? transcript : output
        guard !value.isEmpty else { return }
        NSPasteboard.general.clearContents()
        if NSPasteboard.general.setString(value, forType: .string) {
            draftPending = false
            if toCodex {
                guard
                    let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.openai.codex")
                else {
                    info = "Copied. Open Codex to paste."
                    return
                }
                let request = UUID()
                pendingOpen = request
                dismiss()
                NSWorkspace.shared.openApplication(at: url, configuration: .init()) { _, error in
                    if error != nil {
                        DispatchQueue.main.async {
                            guard self.pendingOpen == request,
                                value == (self.showRaw ? self.transcript : self.output)
                            else { return }
                            self.info = "Copied. Open Codex to paste."
                            self.go(.review)
                        }
                    }
                }
            } else {
                close()
            }
        } else {
            info = "Clipboard unavailable. Select and copy manually."
        }
    }
}
