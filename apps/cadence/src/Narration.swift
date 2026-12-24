import AVFoundation
import MediaPlayer

/// Two ways to read aloud:
/// - "Heart", a neural voice. pipeline/narrate.py writes one WAV per passage into the
///   edition's audio folder and the page plays the files.
/// - A Mac system voice, spoken here. It starts at once and is the fallback.
extension AppController {
    /// Make sure passages `items` have audio. `audioIDs` are their file names without ".wav".
    func warm(_ items: [Int], audioIDs: [String]) {
        var missing = [Int]()
        for (item, id) in zip(items, audioIDs) where id.count == 18 && id.allSatisfy(\.isHexDigit) {
            let file = edition.appendingPathComponent("audio/" + id + ".wav")
            if FileManager.default.fileExists(atPath: file.path) {
                js("ready(\(item))")
            } else {
                missing.append(item)
            }
        }
        do {
            if !missing.isEmpty && narrator?.isRunning != true { try startNarrator() }
            // Always send the list, even when empty: it replaces the worker's old queue.
            if let input = narratorInput {
                try input.fileHandleForWriting.write(
                    contentsOf: JSONSerialization.data(withJSONObject: missing) + Data([10]))
            }
        } catch { js("fallback()") }
    }

    /// narrate.py stays running because loading the model is slow. It reads one JSON list
    /// of passage numbers per line and prints each number when its file is ready, or "error".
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
                if let item = Int(line) {
                    self?.tellPage("ready(\(item))", from: process)
                } else if line == "error" {
                    self?.tellPage("fallback()", from: process)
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
            self.view.evaluateJavaScript(code, completionHandler: nil)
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
