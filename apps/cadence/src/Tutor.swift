import AppKit

/// Runs pipeline/tutor.py, which has the chosen Claude or ChatGPT subscription write lessons
/// into the open edition's lessons/ folder, and tells the page how it is going.
///
/// The app decides only who writes and when. What the tutor is given and how its answer is
/// checked is tutor.py's job. TutorMessages.swift checks everything that crosses this boundary.
extension AppController {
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
                    self.js("lessonsChanged('')")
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
            js("toast('Could not look for lessons. Run setup.sh in apps/cadence.')")
        }
    }

    /// Start writing what a `lessonMake` message asks for. One job at a time, because each
    /// already runs several requests on one subscription.
    func makeLessons(_ data: [String: Any]) {
        guard !key.isEmpty, let request = TutorMessages.request(data) else { return }
        guard tutorJob == nil else {
            // Not lessonDone: the page would take that as the end of the job that is running.
            js("toast('Lessons are already being written. Wait for them to finish or cancel.')")
            return
        }
        guard let tutor = Provider.tutor else {
            js("lessonDone('Choose a tutor first.')")
            tutorSettings()
            return
        }
        guard let helper = tutor.tutorHelper else {
            let reason = tutor.tutorTitle + "’s command-line helper was not found. " + tutor.tutorInstallHint
            js("lessonDone(\(encoded(reason)))")
            return
        }
        let process = Locations.pythonProcess(
            "tutor.py",
            TutorMessages.arguments(
                for: request, edition: edition.path, provider: tutor.tutorName, helper: helper.path,
                model: tutor.tutorModel))
        let output = Pipe()
        process.standardOutput = output
        process.standardInput = FileHandle.nullDevice
        do { try process.run() } catch {
            js("lessonDone('Could not start the tutor. Run setup.sh in apps/cadence.')")
            return
        }
        tutorJob = process
        tutorEdition = key
        tutorCancelled = false
        tellLessonPage("lessonProgress(\(encoded("Asking " + tutor.tutorTitle + "…")))")
        Task {
            var result: String?
            do {
                for try await line in output.fileHandleForReading.bytes.lines {
                    switch TutorMessages.line(line) {
                    case .ready(let id): tellLessonPage("lessonsChanged(\(encoded(id)))")
                    case .done: result = ""
                    case .failed(let reason): result = reason
                    case .progress(let text): tellLessonPage("lessonProgress(\(encoded(text)))")
                    }
                }
            } catch {}
            guard tutorJob === process else { return }
            let message =
                result == "" ? ""
                : tutorCancelled ? "Cancelled. Finished lessons are kept."
                : result ?? "The tutor stopped before it finished."
            tellLessonPage("lessonDone(\(encoded(message)))")
            tutorJob = nil
            tutorEdition = ""
        }
    }

    /// A job keeps running when another edition is opened, because lessons take minutes.
    /// Its messages are for the page of its own edition only. Back there, the page asks for
    /// the plan again and finds what was saved meanwhile.
    private func tellLessonPage(_ code: String) {
        if key == tutorEdition { js(code) }
    }

    /// Stop writing. tutor.py ends its helpers and keeps every lesson that was already saved.
    /// The page hears `lessonDone` from the job itself, once its output has ended.
    func cancelLessons() {
        guard let process = tutorJob, process.isRunning, !tutorCancelled else { return }
        tutorCancelled = true
        process.terminate()
        // A script that ignores the request would keep every later lesson waiting.
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in
            if self?.tutorJob === process, process.isRunning { kill(process.processIdentifier, SIGKILL) }
        }
    }

    /// For quitting: end both scripts without telling a page.
    func stopTutor() {
        for process in [tutorJob, tutorPlan] {
            process?.terminationHandler = nil
            if process?.isRunning == true { process?.terminate() }
        }
        tutorJob = nil
        tutorPlan = nil
    }
}
