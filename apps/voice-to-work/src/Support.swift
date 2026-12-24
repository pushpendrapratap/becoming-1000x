// Small helpers used by several files: the error type, text matching, the clock and the audio format.

import AVFoundation

/// An error whose message is shown to the user as it is.
struct Failure: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
    /// Capitalizes the first letter only.
    var capped: String { prefix(1).uppercased() + dropFirst() }
    /// Splits after . ! ? and the Hindi full stop, and at line breaks.
    var sentences: [String] {
        sub("(?<=[.!?।])\\s+|\\n+", "\n").split(separator: "\n").map { String($0).trimmed }
    }
    /// True if a regular expression matches anywhere. Ignores case.
    func has(_ pattern: String) -> Bool {
        range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil
    }
    /// Replaces every match of a regular expression. Case matters unless the pattern starts with (?i).
    func sub(_ pattern: String, _ replacement: String) -> String {
        replacingOccurrences(of: pattern, with: replacement, options: .regularExpression)
    }
}

/// Whisper accepts only 16 kHz mono samples.
let speechSampleRate = 16000
let speechFormat = AVAudioFormat(standardFormatWithSampleRate: 16000, channels: 1)!

/// Seconds since the Mac started. Unlike the wall clock, it never jumps, so it is safe for timing.
func now() -> Double { ProcessInfo.processInfo.systemUptime }
