import Foundation

/// Turns a recorded answer into text with pipeline/transcribe.py, and looks after the recording. It is
/// deleted as soon as its words are known or nobody wants them any more. When they could not be found
/// out it stays, because nobody can give the same two-minute answer twice.
///
/// Needs no window. tests/swift/ProviderTests.swift runs it with scripts that answer like transcribe.py.
@MainActor final class Transcription {
    enum Result: Equatable {
        case text(String)
        /// Too short or too quiet to hold an answer. Trying again would not change that.
        case silence
        /// The recording is still there, and `startAgain` takes it once more.
        case failed, tooSlow
    }

    private let limit: Duration
    private let make: (URL) -> Process
    private var process: Process?
    private var recording: URL?

    /// `make` gives a new process for the script, not yet started.
    init(limit: Duration, make: @escaping (URL) -> Process) {
        self.limit = limit
        self.make = make
    }

    var isRunning: Bool { process != nil }

    /// Takes over the file of a new recording, in place of the one before.
    func start(_ recording: URL, tell: @escaping (Result) -> Void) {
        stop(keepRecording: false)
        self.recording = recording
        run(recording, tell)
    }

    /// The same recording once more. False when there is none.
    func startAgain(tell: @escaping (Result) -> Void) -> Bool {
        stop(keepRecording: true)
        guard let recording else { return false }
        run(recording, tell)
        return true
    }

    func stop(keepRecording: Bool) {
        let stopped = process
        process = nil  // From here on, nothing it prints is heard.
        if stopped?.isRunning == true { stopped?.terminate() }
        guard !keepRecording, let recording else { return }
        try? FileManager.default.removeItem(at: recording)
        self.recording = nil
    }

    private func run(_ recording: URL, _ tell: @escaping (Result) -> Void) {
        let process = make(recording)
        let output = Pipe()
        process.standardOutput = output
        let (endings, ending) = AsyncStream.makeStream(of: Int32.self)
        process.terminationHandler = {
            ending.yield($0.terminationStatus)
            ending.finish()
        }
        do { try process.run() } catch { return tell(.failed) }
        self.process = process
        // First everything it printed, then how it ended.
        Task { [weak self] in
            var text: [String] = []
            for await line in output.lines { text.append(line) }
            for await status in endings { self?.ended(process, status, text.joined(separator: " "), tell) }
        }
        Task { [weak self, limit] in
            try? await Task.sleep(for: limit)
            guard let self, self.process === process else { return }
            self.stop(keepRecording: true)
            tell(.tooSlow)
        }
    }

    private func ended(_ script: Process, _ status: Int32, _ text: String, _ tell: (Result) -> Void) {
        guard script === process else { return }
        process = nil
        guard status == 0 else { return tell(.failed) }
        stop(keepRecording: false)
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
        tell(words.isEmpty ? .silence : .text(words))
    }
}
