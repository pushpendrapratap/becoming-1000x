import AVFoundation
import MediaPlayer

/// Two ways to read aloud:
/// - "Heart", a neural voice. pipeline/narrate.py writes one WAV per passage, or per step of a
///   lesson, into the edition's audio folder and the page plays the files.
/// - A Mac system voice, spoken here. It starts at once and is the fallback.
extension ReaderWindow {
    /// Make sure passages `items` have audio. `audioIDs` are their file names without ".wav".
    func warm(_ items: [Int], audioIDs: [String]) {
        var missing = [Int]()
        for (item, id) in zip(items, audioIDs) where id.count == 18 && id.allSatisfy(\.isHexDigit) {
            if hasAudio(id) {
                js("ready(\(item))")
            } else {
                missing.append(item)
            }
        }
        askNarrator(for: missing)
    }

    /// The same for steps of a lesson, counted as Scenes.flatten does in reader/scenes.js.
    /// The message was checked by TutorMessages.steps.
    func warmLesson(_ lesson: String, steps: [Int], audioIDs: [String]) {
        var missing = [String]()
        for (step, id) in zip(steps, audioIDs) {
            if hasAudio(id) {
                js("lessonAudio(\(encoded(lesson)),\(step))")
            } else {
                missing.append("\(lesson):\(step)")
            }
        }
        askNarrator(for: missing)
    }

    private func hasAudio(_ id: String) -> Bool {
        FileManager.default.fileExists(atPath: edition.appendingPathComponent("audio/" + id + ".wav").path)
    }

    /// `missing` holds passage numbers or "<lesson id>:<step>" strings. The worker has one
    /// queue for both, so passages and lesson steps replace each other.
    private func askNarrator(for missing: [Any]) {
        do {
            if !missing.isEmpty && narrator?.isRunning != true { try startNarrator() }
            // Always send the list, even when empty: it replaces the worker's old queue.
            if let input = narratorInput {
                try input.fileHandleForWriting.write(
                    contentsOf: JSONSerialization.data(withJSONObject: missing) + Data([10]))
            }
        } catch { js("fallback()") }
    }

    /// narrate.py stays running because loading the model is slow. It reads one JSON list per
    /// line and prints each entry when its file is ready, or "error". TutorMessages.narrated
    /// tells a passage number from a step of a lesson.
    private func startNarrator() throws {
        let process = Locations.pythonProcess("narrate.py", [edition.path])
        let input = Pipe()
        let output = Pipe()
        process.standardInput = input
        process.standardOutput = output
        output.fileHandleForReading.readabilityHandler = { [weak self, weak process] handle in
            let data = handle.availableData
            if data.isEmpty {
                handle.readabilityHandler = nil
                return
            }
            guard let process, let text = String(data: data, encoding: .utf8) else { return }
            for line in text.split(separator: "\n") {
                switch TutorMessages.narrated(line) {
                case .passage(let item): self?.tellPage("ready(\(item))", from: process)
                case .step(let lesson, let step):
                    self?.tellPage("lessonAudio(\(encoded(lesson)),\(step))", from: process)
                case .failed: self?.tellPage("fallback()", from: process)
                case nil: break
                }
            }
        }
        process.terminationHandler = { [weak self] process in
            if process.terminationStatus != 0 { self?.tellPage("fallback()", from: process) }
        }
        try process.run()
        narrator = process
        narratorInput = input
    }

    /// Pass on a worker's message, which arrives on a background thread. By the time the main
    /// thread gets to it another edition may be open, whose passage numbers mean something else.
    /// Worker and page are only ever replaced on the main thread, so checking there is enough.
    private func tellPage(_ code: String, from worker: Process) {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.narrator === worker else { return }
            self.view?.evaluateJavaScript(code, completionHandler: nil)
        }
    }

    func stopNarrator() {
        narrator?.terminationHandler = nil
        if narrator?.isRunning == true { narrator?.terminate() }
        narrator = nil
        narratorInput = nil
    }

    func speakWithSystemVoice(_ text: String, voice: String, rate: Float, token: Int) {
        stopSystemVoice()
        app.quietAll(except: self)
        let next = AVSpeechUtterance(string: text)
        next.voice = AVSpeechSynthesisVoice(identifier: voice) ?? AVSpeechSynthesisVoice(language: "en-US")
        next.rate = min(0.65, 0.49 * rate)
        utteranceToken = token
        utterance = next
        speaker.speak(next)
    }

    func stopSystemVoice() {
        utterance = nil
        speaker.stopSpeaking(at: .immediate)
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish finished: AVSpeechUtterance) {
        if finished === utterance { js("spoken(\(utteranceToken))") }
    }

    /// The title shown in Control Center and on the lock screen.
    func showNowPlaying(title: String, active: Bool) {
        let info = MPNowPlayingInfoCenter.default()
        info.nowPlayingInfo = [MPMediaItemPropertyTitle: title, MPMediaItemPropertyArtist: bookTitle]
        info.playbackState = active ? .playing : .paused
    }
}
