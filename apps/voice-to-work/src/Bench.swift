// The --bench, --english and --polish commands: transcribe files and print one JSON object per line.
// tests/check_speech.py reads this output. The command line itself is described in Main.swift.

import AVFoundation
import Foundation

enum Bench {
    /// Times are in seconds from opening the file. `asr` is the finished transcript, `first` the first
    /// partial text and `draftSeconds` the finished draft. `seconds` is the length of the audio.
    /// Uses the built-in vocabulary, so personal preferences do not change the results.
    static func run(_ paths: [String], polish: Bool, language: String) async throws {
        for path in paths {
            let url = URL(fileURLWithPath: path)
            let file = try AVAudioFile(forReading: url)
            let seconds = Double(file.length) / file.processingFormat.sampleRate
            let vocab = Vocabulary(entries: Vocabulary.initial)
            let start = now()
            var first = 0.0
            var stream = StreamDecoder(
                language: language, terms: vocab.hint,
                partial: { _ in if first == 0 { first = now() - start } })
            let raw = try await stream.file(url)
            let asr = now() - start
            let draft = Draft(vocab.apply(raw))
            let body = draft.instant
            let elapsed = now() - start
            var data: [String: Any] = [
                "name": url.lastPathComponent, "seconds": seconds, "asr": asr, "first": first,
                "draftSeconds": elapsed, "text": raw, "mode": draft.mode.rawValue, "draft": body,
            ]
            if polish && !raw.isEmpty {
                do { data["rewrite"] = try await draft.polished() } catch {
                    data["error"] = error.localizedDescription
                }
                data["total"] = now() - start
            }
            print(
                String(
                    decoding: try JSONSerialization.data(withJSONObject: data, options: .sortedKeys),
                    as: UTF8.self))
            fflush(stdout)
        }
    }
}
