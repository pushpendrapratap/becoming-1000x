import AppKit

/// The "Set up Cadence" sheet. It comes before the first import on a Mac, and asks the two things
/// that would otherwise wait unseen in the menu: who writes lessons (Tutor Settings), and who grades
/// an answer that Apple Intelligence declines (Examiner Settings). You can also sign in from here.
///
/// Each question is asked until it is answered, here or in those settings. The saved choice is the
/// only mark of that, so nothing else has to be kept in step: see `Provider.openChoices`.
///
/// The text of this sheet is the consent to send data, so it must stay complete: what is sent, when,
/// to whom and what never is. Nothing is chosen in advance. Asking a helper whether it is signed in
/// sends nothing of yours.
@MainActor final class Setup: NSObject {
    private let alert = NSAlert()
    private let lessons = AccountQuestion(
        "Who writes your animated lessons?", choices: ["Nobody"] + Provider.tutors.map(\.title)
    ) { writer in
        guard let writer else {
            return "Nothing is sent. Listening, questions and practice work without lessons."
        }
        return
            "When you ask for a lesson or for better tests, Cadence sends that part of the book, or files and commit messages of the repository, to \(writer). It counts as your usage of \(writer), whose terms and data policies apply. Your notes, answers, audio and the PDF file are never sent."
    }
    private let grading: AccountQuestion = {
        let obstacle = AppleObstacle.now
        return AccountQuestion(
            "Who grades an answer that Apple Intelligence declines?",
            choices: ["Nobody else"] + Provider.tutors.map { "Ask " + $0.title }
        ) { grader in
            let warning = obstacle.map {
                " " + $0.advice(or: "choose Every answer in Examiner Settings to let \(grader ?? "another examiner") grade")
            }
            guard let grader else {
                return "Nothing is sent. Apple Intelligence grades your spoken or typed answer on this Mac. One it declines stays ungraded." + (warning ?? "")
            }
            return
                "Apple Intelligence grades your spoken or typed answer on this Mac first. Only if it declines, Cadence sends the text of the answer, the question and the criteria to \(grader). These can include short passages of the book or code. It counts as your usage of \(grader), whose terms and data policies apply. Audio stays on this Mac." + (warning ?? "")
        }
    }()

    private var questions: [AccountQuestion] = []

    /// `finish` gets the two choices, nil for nobody or not asked. It is not called after Cancel.
    func present(_ open: [Provider.Choice], on parent: NSWindow, finish: @escaping (_ writer: Provider?, _ grader: Provider?) -> Void) {
        alert.messageText = "Set up Cadence"
        alert.informativeText =
            "Cadence works on this Mac by itself. Your own Claude or ChatGPT account can add to that. You can change this later in the Cadence menu, under Tutor Settings and Examiner Settings."
        alert.addButton(withTitle: "Continue")
        alert.addButton(withTitle: "Cancel")
        questions = open.map { $0 == .tutor ? lessons : grading }
        let gap: CGFloat = 14
        let box = NSView(frame: NSRect(x: 0, y: 0, width: AccountQuestion.width, height: 0))
        for question in questions.reversed() {  // from the bottom up
            question.setFrameOrigin(NSPoint(x: 0, y: box.frame.height == 0 ? 0 : box.frame.height + gap))
            box.setFrameSize(NSSize(width: AccountQuestion.width, height: question.frame.maxY))
            question.changed = { [weak self] in self?.updateContinue() }
            box.addSubview(question)
        }
        alert.accessoryView = box
        // Signing in and installing happen in other apps, so look again when you come back.
        NotificationCenter.default.addObserver(
            self, selector: #selector(lookAgain), name: NSApplication.didBecomeActiveNotification, object: nil)
        // The handler keeps this object, and with it the observer, for as long as the sheet is open.
        alert.beginSheetModal(for: parent) { [self] result in
            NotificationCenter.default.removeObserver(self)
            // Its closing animation could still be running when the next sheet is ready.
            alert.window.orderOut(nil)
            if result == .alertFirstButtonReturn { finish(lessons.provider, grading.provider) }
        }
    }

    @objc private func lookAgain() {
        for question in questions { question.check() }
    }

    /// An account whose helper is missing cannot be used. One that is not signed in can be
    /// chosen, because you can sign in later too.
    private func updateContinue() {
        alert.buttons[0].isEnabled = questions.allSatisfy { $0.provider == nil || $0.provider?.helper != nil }
    }
}

/// One question: nobody, Claude or ChatGPT, with whether that one is ready and what choosing it means.
@MainActor private final class AccountQuestion: NSView {
    static let width: CGFloat = 466
    private static let providers: [Provider?] = [nil] + Provider.tutors

    var changed: () -> Void = {}
    var provider: Provider? { Self.providers[picker.selectedSegment] }

    private let picker: NSSegmentedControl
    private let action = NSButton(title: "", target: nil, action: nil)
    private let state = NSTextField(labelWithString: "")
    private let note = NSTextField(wrappingLabelWithString: "")
    /// What a choice means. It gets the name of the account, or nil for nobody.
    private let explain: (String?) -> String
    private var asking: Task<Void, Never>?

    init(_ title: String, choices: [String], explain: @escaping (String?) -> String) {
        picker = NSSegmentedControl(labels: choices, trackingMode: .selectOne, target: nil, action: nil)
        self.explain = explain
        note.font = .systemFont(ofSize: NSFont.smallSystemFontSize)
        // Room for the longest text there can be, because an open sheet does not grow.
        var room: CGFloat = 0
        for provider in Self.providers {
            note.stringValue = explain(provider?.title)
            let size = note.sizeThatFits(NSSize(width: Self.width, height: .greatestFiniteMagnitude))
            room = max(room, size.height)
        }
        super.init(frame: NSRect(x: 0, y: 0, width: Self.width, height: room + 80))

        let heading = NSTextField(labelWithString: title)
        heading.font = .boldSystemFont(ofSize: NSFont.systemFontSize)
        heading.frame = NSRect(x: 0, y: room + 60, width: Self.width, height: 20)
        picker.frame = NSRect(x: 0, y: room + 28, width: 320, height: 26)
        picker.setAccessibilityLabel(title)
        picker.selectedSegment = 0
        picker.target = self
        picker.action = #selector(choose)
        action.frame = NSRect(x: 326, y: room + 26, width: 140, height: 30)
        action.bezelStyle = .push
        action.target = self
        action.action = #selector(act)
        state.frame = NSRect(x: 0, y: room + 4, width: Self.width, height: 18)
        note.frame = NSRect(x: 0, y: 0, width: Self.width, height: room)
        note.textColor = .secondaryLabelColor
        for view in [heading, picker, action, state, note] { addSubview(view) }
        choose()
    }
    required init?(coder: NSCoder) { fatalError("made in code only") }

    @objc private func choose() {
        note.stringValue = explain(provider?.title)
        show("")
        check()
    }

    /// Show whether the chosen account can be used now, and who pays. Until the answer is there it
    /// says neither, because the sign-in may have changed in the other app.
    func check() {
        asking?.cancel()
        defer { changed() }
        guard let provider else { return }
        guard let helper = provider.helper else {
            show("Not installed. Get the \(provider.title) app, then come back here.", button: "Get \(provider.title)…")
            return
        }
        state.stringValue = "Checking…"
        asking = Task { [weak self] in
            let signIn = await provider.signIn(helper: helper)
            // Another choice may have been made meanwhile.
            guard let self, !Task.isCancelled else { return }
            switch signIn {
            case .plan?: show("✓ Signed in. Uses your plan.")
            case .key?: show("Signed in, but not with your plan. Requests are billed separately.", button: "Use my plan…")
            case Provider.SignIn.none?: show("Not signed in yet.", button: "Sign in…")
            case nil: show("Could not check the sign-in.", button: "Sign in…")
            }
        }
    }

    private func show(_ text: String, button: String? = nil) {
        state.stringValue = text
        action.title = button ?? ""
        action.isHidden = button == nil
    }

    /// The button installs what is missing, else it signs in.
    @objc private func act() {
        guard let provider else { return }
        if provider.helper == nil {
            NSWorkspace.shared.open(provider.downloadPage)
        } else {
            HelperSignIn.open(provider) { [weak self] message in self?.state.stringValue = message }
        }
    }
}

extension ReaderWindow {
    /// Ask first, then go on with what was asked for. Every way to add something to study starts
    /// with this while `Provider.needsSetup`. After Cancel nothing is saved or imported.
    func setUp(then next: @escaping (ReaderWindow) -> Void) {
        guard window.attachedSheet == nil else {
            js("toast('Close the open sheet, then try again.')")
            return
        }
        let asked = Provider.openChoices
        Setup().present(asked, on: window) { [weak self, app] writer, grader in
            // Another window may have answered while this sheet was open. A job could already be
            // running with that answer, so it stays.
            let open = Provider.openChoices
            // Only what was saved is announced: `updateTutor` drops a walkthrough that waits in another window.
            if open.contains(.tutor) {
                Provider.tutor = writer
                app.tellEditions("updateTutor(\(encoded(Provider.tutorLabel)))")
            }
            if open.contains(.examiner) {
                Provider.gradeOnThisMac(whenDeclined: grader)
                app.tellEditions("updateExaminer(\(encoded(Provider.label)))")
            }
            if open != asked { self?.js("toast('Kept what you saved in another window.')") }
            // The next step may open a sheet, which has to wait until this one has let go.
            DispatchQueue.main.async { if let self { next(self) } }
        }
    }
}
