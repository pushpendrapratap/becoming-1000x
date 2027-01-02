import AVFoundation

/// The voices that come with macOS: which ones a page offers beside Heart, and how fast they speak.
/// Narration.swift speaks with them. Kept apart so that tests/swift/ProviderTests.swift can run it.
enum MacVoice {
    /// A few that every Mac can have, and every English voice in a better quality, which people add in
    /// System Settings. macOS needs up to a quarter of a second for its list, so this is not for the
    /// main thread.
    static func offered() -> [PageStart.Voice] {
        let known = ["Samantha", "Daniel", "Aman", "Tara", "Rishi", "Karen", "Moira", "Tessa"]
        return AVSpeechSynthesisVoice.speechVoices().filter {
            known.contains($0.name)
                || ($0.language.hasPrefix("en")
                    && $0.quality.rawValue > AVSpeechSynthesisVoiceQuality.default.rawValue)
        }.map { PageStart.Voice(name: $0.name, id: $0.identifier, lang: $0.language) }
    }

    /// The `rate` of an utterance for a speed that was chosen in the page, such as 1.6.
    ///
    /// The scale of macOS has steps and is not even: 0.6 is not a fifth but more than half faster than
    /// 0.5. These are the lengths of one passage in macOS 27, which were the same for all six voices that
    /// were tried. Every rate is from the middle of its step.
    static func rate(for speed: Float) -> Float {
        let measured: [(speed: Float, rate: Float)] = [
            (0.83, 0.325), (1, 0.49), (1.12, 0.525), (1.24, 0.538), (1.43, 0.575), (1.59, 0.605), (1.83, 0.645),
            (1.96, 0.665),
        ]
        return measured.min { abs($0.speed - speed) < abs($1.speed - speed) }!.rate
    }
}
