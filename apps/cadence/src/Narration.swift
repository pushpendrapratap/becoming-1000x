import AVFoundation
import MediaPlayer

/// Two ways to read aloud:
/// - "Heart", a neural voice. pipeline/narrate.py writes one recording per passage, or per step of a
///   lesson, into the edition's audio folder and the page plays the files. NarrationWorker.swift
///   keeps that script running.
/// - A Mac system voice, spoken here. It starts at once and is the fallback.
extension ReaderWindow {
    /// Make sure passages `items` have audio. `audioIDs` are their file names without the ending.
    func warm(_ items: [Int], audioIDs: [String]) {
        askNarrator(
            for: zip(items, audioIDs).filter { $1.count == 18 && $1.allSatisfy(\.isHexDigit) }
                .map { (.passage($0), $1) })
    }

    /// The same for steps of a lesson, counted as Scenes.flatten does in reader/scenes.js.
    /// The message was checked by TutorMessages.steps.
    func warmLesson(_ lesson: String, steps: [Int], audioIDs: [String]) {
        askNarrator(for: zip(steps, audioIDs).map { (.step(lesson: lesson, $0), $1) })
    }

    /// The worker belongs to the open edition. Passages and steps of a lesson share its one queue.
    private func askNarrator(for wanted: [(what: TutorMessages.Spoken, name: String)]) {
        let edition = edition
        let worker =
            narrator
            ?? NarrationWorker(
                folder: edition.appendingPathComponent("audio"),
                make: { Locations.pythonProcess("narrate.py", [edition.path, "--m4a"]) },
                tell: { [weak self] news in self?.tellPage(news) })
        narrator = worker
        worker.ask(for: wanted)
    }

    /// Not through `js(_:)`, which waits for its turn. By then another edition may be open, whose
    /// passage numbers mean something else. Worker and page are only replaced together.
    /// A page that is older than the app gives up the voice for one passage that cannot be spoken.
    private func tellPage(_ news: NarrationWorker.News) {
        let code =
            switch news {
            case .ready(.passage(let item), let kind): "ready(\(item),'\(kind)')"
            case .ready(.step(let lesson, let step), let kind): "lessonAudio(\(encoded(lesson)),\(step),'\(kind)')"
            case .unspeakable(.passage(let item)): "window.unspeakable ? unspeakable(\(item)) : fallback()"
            case .unspeakable(.step(let lesson, let step)):
                "window.lessonUnspeakable ? lessonUnspeakable(\(encoded(lesson)),\(step)) : fallback()"
            case .broken: "fallback()"
            }
        view?.evaluateJavaScript(code, completionHandler: nil)
    }

    func stopNarrator() {
        narrator?.stop()
        narrator = nil
    }

    func speakWithSystemVoice(_ text: String, voice: String, speed: Float, token: Int) {
        stopSystemVoice()
        app.quietAll(except: self)
        let next = AVSpeechUtterance(string: text)
        next.voice = AVSpeechSynthesisVoice(identifier: voice) ?? AVSpeechSynthesisVoice(language: "en-US")
        next.rate = MacVoice.rate(for: speed)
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
