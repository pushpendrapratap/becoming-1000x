// Turns a stream of audio into text: converts it to Whisper's format, cuts it at pauses and joins the
// results. The microphone and imported files both go through here.

import AVFoundation

/// Converts any input format to 16 kHz mono. Use one converter per recording: it carries the
/// resampler's state from one buffer to the next.
final class SpeechConverter {
    private let converter: AVAudioConverter
    init(_ format: AVAudioFormat) throws {
        guard format.channelCount > 0, format.sampleRate > 0,
            let converter = AVAudioConverter(from: format, to: speechFormat)
        else { throw Failure("Unsupported audio input.") }
        self.converter = converter
    }

    func samples(_ buffer: AVAudioPCMBuffer) throws -> [Float] {
        let frames = Double(buffer.frameLength) * 16000 / buffer.format.sampleRate
        guard
            let output = AVAudioPCMBuffer(
                pcmFormat: speechFormat, frameCapacity: AVAudioFrameCount(frames + 128))
        else { throw Failure("No audio buffer.") }
        var given = false
        var error: NSError?
        // The converter asks for input until told there is none. Hand over this buffer exactly once.
        let status = converter.convert(to: output, error: &error) { _, state in
            if given {
                state.pointee = .noDataNow
                return nil
            }
            given = true
            state.pointee = .haveData
            return buffer
        }
        if let error { throw error }
        guard status != .error else { throw Failure("Couldn't convert this audio.") }
        return Array(
            UnsafeBufferPointer(start: output.floatChannelData![0], count: Int(output.frameLength)))
    }
}

struct StreamDecoder {
    private var samples = [Float]()
    private(set) var text = ""
    private let language: String
    private let terms: String
    /// Called with the whole text so far, after each piece.
    private let partial: ((String) -> Void)?

    init(language: String, terms: String, partial: ((String) -> Void)? = nil) {
        self.language = language
        self.terms = terms
        self.partial = partial
    }

    /// Adds samples and decodes once 14 seconds are waiting, or everything left if `finish` is true.
    ///
    /// Each piece ends at the quietest point between about 8 and 14 seconds, so that a word is rarely
    /// cut in half. A speaker who never pauses is still cut, which can damage the word at that point.
    mutating func push(_ block: [Float], finish: Bool = false) async throws {
        samples += block
        while samples.count >= speechSampleRate * 14 || (finish && !samples.isEmpty) {
            let limit = min(speechSampleRate * 14, samples.count)
            var cut = limit
            if !finish || samples.count > limit {
                var quietest = Float.infinity
                // Look back from the limit in steps of 50 ms, measuring windows of 150 ms.
                for end in stride(from: limit, through: speechSampleRate * 8, by: -800) {
                    let energy = samples[end - 2400..<end].reduce(Float.zero) { $0 + $1 * $1 }
                    if energy < quietest {
                        quietest = energy
                        cut = end - 1200
                    }
                    if energy < 0.02 { break }
                }
            }
            let line = try await Speech.shared.decode(
                Array(samples.prefix(cut)), language: language, terms: terms)
            samples.removeFirst(cut)
            if !line.isEmpty {
                text += (text.isEmpty ? "" : " ") + line
                partial?(text)
            }
        }
    }

    /// Transcribes a whole audio file, in any format macOS can read.
    mutating func file(_ url: URL) async throws -> String {
        let file = try AVAudioFile(forReading: url)
        let converter = try SpeechConverter(file.processingFormat)
        guard let block = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: 16384)
        else { throw Failure("No file buffer.") }
        while file.framePosition < file.length {
            try Task.checkCancellation()
            try file.read(into: block)
            if block.frameLength == 0 { break }
            try await push(converter.samples(block))
        }
        try await push([], finish: true)
        return text
    }
}
