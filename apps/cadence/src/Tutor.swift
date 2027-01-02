import AppKit

/// Runs pipeline/tutor.py, which has the chosen Claude or ChatGPT account write lessons
/// into the open edition's lessons/ folder, and tells the page how it is going.
///
/// The app decides only who writes and when. What the tutor is given and how its answer is
/// checked is tutor.py's job. TutorMessages.swift checks everything that crosses this boundary.
///
/// A window lists the lessons of its own edition. The job that writes them is kept by the
/// app (see AppController), so there is one at a time however many windows are open.
extension ReaderWindow {
    /// Bring lessons/index.js up to date. Quick and offline, so it may run beside a writing job.
    func lessonPlan() {
        guard !key.isEmpty else { return }
        guard tutorPlan == nil else {
            // The running plan is for another edition if the page was switched meanwhile.
            planAgain = true
            return
        }
        let planned = key
        let process = Locations.pythonProcess("tutor.py", ["plan", edition.path])
        process.standardOutput = FileHandle.nullDevice
        process.terminationHandler = { [weak self] finished in
            DispatchQueue.main.async {
                guard let self, self.tutorPlan === finished else { return }
                self.tutorPlan = nil
                if self.key == planned {
                    self.planAgain = false
                    self.js(finished.terminationStatus == 0 ? "lessonsChanged('')" : "lessonPlanFailed()")
                } else if self.planAgain {
                    self.planAgain = false
                    self.lessonPlan()
                }
            }
        }
        do {
            try process.run()
            tutorPlan = process
        } catch {
            js("lessonPlanFailed()")
        }
    }

    /// For closing the window: end the script without telling a page.
    func stopPlan() {
        tutorPlan?.terminationHandler = nil
        if tutorPlan?.isRunning == true { tutorPlan?.terminate() }
        tutorPlan = nil
    }

    /// Start writing what a `lessonMake` message asks for. One job at a time, because each
    /// already runs several requests on one account.
    func makeLessons(_ data: [String: Any]) {
        guard !key.isEmpty else { return }
        guard let request = TutorMessages.request(data), let manner = TutorMessages.manner(data) else {
            // Without an answer the page would wait for ever. During another job the same answer would
            // mean that this one is over.
            let reason = encoded("Cadence did not understand this request, so nothing was sent.")
            js(app.tutorJob == nil ? "lessonDone(\(reason))" : "toast(\(reason))")
            return
        }
        guard app.tutorJob == nil else {
            // Not lessonDone: the page would take that as the end of the job that is running.
            // Only the window that shows the job's edition can cancel it.
            js(
                key == app.tutorEdition
                    ? "toast('Lessons are already being written. Wait for them to finish or cancel.')"
                    : "toast('Lessons are being written for another book. Wait for them to finish, or cancel them there.')"
            )
            return
        }
        guard let tutor = Provider.tutor else {
            js("lessonDone('Choose a tutor first.')")
            tutorSettings()
            return
        }
        if let expected = data["tutor"], expected as? String != tutor.title {
            js("lessonDone('Tutor changed. Confirm the remaining lessons again.')")
            return
        }
        guard let helper = tutor.helper else {
            let reason = tutor.title + "’s command-line helper was not found. " + tutor.tutorInstallHint
            js("lessonDone(\(encoded(reason)))")
            return
        }
        let process = Locations.pythonProcess(
            "tutor.py",
            TutorMessages.arguments(
                for: request, manner, edition: edition.path, provider: tutor.tutorName, helper: helper.path,
                model: tutor.tutorModel))
        let output = Pipe()
        process.standardOutput = output
        process.standardInput = FileHandle.nullDevice
        do { try process.run() } catch {
            js("lessonDone('Could not start the tutor. Run setup.sh in apps/cadence.')")
            return
        }
        app.tutorJob = process
        app.tutorEdition = key
        app.tutorModel = tutor.tutorModel
        app.tutorCancelled = false
        app.tellLessonPage("lessonProgress(\(encoded("Asking " + tutor.title + "…")))")
        // Nobody sits beside this for half an hour. The display may go off, but the Mac stays awake.
        let activity = ProcessInfo.processInfo.beginActivity(options: .userInitiated, reason: "Writing lessons")
        // The job reports through `app` and never through this window, which may close first.
        Task { [app] in
            defer { ProcessInfo.processInfo.endActivity(activity) }
            var result: String?
            for await line in output.lines {
                switch TutorMessages.line(line) {
                case .ready(let id): app.tellLessonPage("lessonsChanged(\(encoded(id)))")
                case .done: result = ""
                case .failed(let reason): result = reason
                case .progress(let text): app.tellLessonPage("lessonProgress(\(encoded(text)))")
                }
            }
            guard app.tutorJob === process else { return }
            let message =
                result == "" ? ""
                : app.tutorCancelled ? "Cancelled. Finished lessons are kept."
                : result ?? "The tutor stopped before it finished."
            app.tellLessonPage("lessonDone(\(encoded(message)))")
            app.tutorJob = nil
            app.tutorEdition = ""
        }
    }

    /// Tell the page which model writes, by the name its provider gives it. The setting has only an
    /// id, or nothing for the default. While this edition's lessons are being written it is the
    /// model they were started with.
    func nameTutorModel() {
        guard let tutor = Provider.tutor, let helper = tutor.helper else { return }
        let isWriting = app.tutorJob != nil && key == app.tutorEdition
        let id = isWriting ? app.tutorModel : tutor.tutorModel
        Task {
            let list = try? await ModelCatalog.list(tutor, helper: helper)
            js("tutorModelNamed(\(encoded(list?.name(of: id) ?? id)))")
        }
    }

    /// Stop writing. tutor.py ends its helpers and keeps every lesson that was already saved.
    /// The page hears `lessonDone` from the job itself, once its output has ended.
    /// Only the window that shows the job's edition may stop it.
    func cancelLessons() {
        guard key == app.tutorEdition, let process = app.tutorJob, process.isRunning, !app.tutorCancelled
        else { return }
        app.tutorCancelled = true
        process.terminate()
        // A script that ignores the request would keep every later lesson waiting.
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [app] in
            if app.tutorJob === process, process.isRunning { kill(process.processIdentifier, SIGKILL) }
        }
    }
}

extension AppController {
    /// A job keeps running when another edition is opened or its window is closed, because
    /// lessons take minutes. Its messages are for the page of its own edition only. Back
    /// there, the page asks for the plan again and finds what was saved meanwhile.
    func tellLessonPage(_ code: String) {
        reader(showing: tutorEdition)?.js(code)
    }

    /// For quitting: end the job without telling a page.
    func stopTutor() {
        tutorJob?.terminationHandler = nil
        if tutorJob?.isRunning == true { tutorJob?.terminate() }
        tutorJob = nil
    }
}
