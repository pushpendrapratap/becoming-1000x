import AVFoundation
import AppKit
import FoundationModels

/// The spoken-answer pipeline: record (macOS) → transcribe (pipeline/transcribe.py) → grade.
/// Grading uses LocalExaminer, or CloudExaminer if the user chose one in Examiner Settings.
/// Every step reports to the page through `oralEvent(token, kind, value)` in reader/oral.js.
extension ReaderWindow: AVAudioRecorderDelegate {
    func oralReply(_ token: Int, _ kind: String, _ value: Any = "") {
        guard token == oralToken,
            let data = try? JSONSerialization.data(withJSONObject: [token, kind, value]),
            let payload = String(data: data, encoding: .utf8)
        else { return }
        js("oralEvent(...\(payload))")
    }
    /// True from the first word of a spoken answer until its grade.
    var answering: Bool { grading != nil || recorder != nil || transcriber != nil }
    func discardRecording() {
        recorder?.delegate = nil
        recorder?.stop()
        recorder = nil
        if let url = recordingURL { try? FileManager.default.removeItem(at: url) }
        recordingURL = nil
    }
    func cancelOral() {
        oralToken = -1
        discardRecording()
        grading?.cancel()
        grading = nil
        if let speech = transcriber, speech.isRunning { speech.terminate() }
        transcriber = nil
    }
    func beginAnswer(_ token: Int) {
        cancelOral()
        oralToken = token
        AVAudioApplication.requestRecordPermission { [weak self] allowed in
            DispatchQueue.main.async {
                guard let self = self, token == self.oralToken else { return }
                guard allowed else {
                    self.oralReply(
                        token, "error",
                        "Microphone access is off. Enable Cadence in System Settings › Privacy & Security › Microphone, or type your answer."
                    )
                    return
                }
                let url = FileManager.default.temporaryDirectory.appendingPathComponent(
                    "cadence-\(UUID().uuidString).wav")
                self.recordingURL = url
                let format: [String: Any] = [
                    AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 16000.0, AVNumberOfChannelsKey: 1,
                    AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false,
                    AVLinearPCMIsBigEndianKey: false,
                ]
                do {
                    let r = try AVAudioRecorder(url: url, settings: format)
                    self.recorder = r
                    r.delegate = self
                    guard r.record(forDuration: 120) else { throw NSError(domain: "Audio", code: 1) }
                    self.oralReply(token, "recording")
                } catch {
                    self.discardRecording()
                    self.oralReply(
                        token, "error",
                        "Couldn’t start recording. Check the input device or type your answer.")
                }
            }
        }
    }
    func audioRecorderDidFinishRecording(_ r: AVAudioRecorder, successfully ok: Bool) {
        guard recorder === r else { return }
        recorder = nil
        if ok, let url = recordingURL {
            transcribe(url, oralToken)
        } else {
            discardRecording()
            oralReply(oralToken, "error", "Recording interrupted. Try again or type your answer.")
        }
    }
    func audioRecorderEncodeErrorDidOccur(_ r: AVAudioRecorder, error: Error?) {
        guard recorder === r else { return }
        discardRecording()
        oralReply(oralToken, "error", "Audio input failed. Please retry.")
    }
    func transcribe(_ url: URL, _ token: Int) {
        oralReply(token, "transcribing")
        let p = Locations.pythonProcess("transcribe.py", [url.path])
        let out = Pipe()
        p.standardOutput = out
        p.standardError = FileHandle.nullDevice
        transcriber = p
        p.terminationHandler = { [weak self] task in
            let data = out.fileHandleForReading.readDataToEndOfFile()
            let text = String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
            DispatchQueue.main.async {
                guard let self = self, self.transcriber === task else { return }
                self.transcriber = nil
                self.discardRecording()
                if task.terminationStatus != 0 {
                    self.oralReply(
                        token, "error", "Transcription couldn’t run. Type your answer to continue.")
                } else if text.isEmpty {
                    self.oralReply(
                        token, "error", "I didn’t hear a clear answer. Check your microphone and try again.")
                } else {
                    self.oralReply(token, "text", text)
                }
            }
        }
        do { try p.run() } catch {
            discardRecording()
            transcriber = nil
            oralReply(token, "error", "Local transcription unavailable. Type your answer instead.")
        }
    }
    func examine(_ token: Int, _ data: [String: Any]) {
        cancelOral()
        oralToken = token
        guard let question = data["question"] as? String, let criteria = data["criteria"] as? [String],
            (1...4).contains(criteria.count), let response = data["answer"] as? String, response.count <= 2400
        else {
            oralReply(token, "error", "Use an answer under 2,400 characters.")
            return
        }
        let provider = Provider.selected
        let direct = Provider.direct
        grading = Task { @MainActor [weak self] in
            guard let self else { return }
            defer { if self.oralToken == token { self.grading = nil } }
            @MainActor func online() async {
                guard !Task.isCancelled, self.oralToken == token else { return }
                self.oralReply(token, "online", provider.rawValue)
                do {
                    let results = try await CloudExaminer.evaluate(provider, question, criteria, response)
                    if !Task.isCancelled { self.oralReply(token, "graded", results) }
                } catch {
                    if !Task.isCancelled {
                        self.oralReply(
                            token, "unscored",
                            provider.rawValue + " couldn’t grade the answer. "
                                + (error as? GradeFailure ?? .connection).message
                                + " Your draft is saved and unscored.")
                    }
                }
            }
            if direct {
                await online()
                return
            }
            do {
                let results = try await LocalExaminer.evaluate(question, criteria, response)
                if !Task.isCancelled { self.oralReply(token, "graded", results) }
            } catch {
                guard !Task.isCancelled else { return }
                let failure = LocalExaminer.Failure(error)
                if failure.isDeclined && provider != .local {
                    await online()
                    return
                }
                let message = failure.message
                self.oralReply(token, "unscored", message + " Your draft is saved and unscored.")
            }
        }
    }
}
