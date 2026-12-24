// Runs Whisper on one short piece of audio. Cutting audio into pieces is in StreamDecoder.swift.
// The whisper_* functions are C, imported from vendor/whisper.cpp/include/whisper.h by build.sh.

import Foundation
import Metal

/// The model files that build.sh copies into Contents/Resources, without ".bin".
private enum Model {
    static let english = "whisper-base.en"
    static let multilingual = "whisper-large-v3-turbo-q5_0"
}

/// An actor, because a Whisper context must never be used by two threads at once.
actor Speech {
    static let shared = Speech()
    private var context: OpaquePointer?
    private var activeModel = ""
    private var expiry: Task<Void, Never>?

    private func unload() {
        context.map(whisper_free)
        context = nil
    }

    /// Loads the model for a language ("en", "hi" or "auto") unless it is loaded already.
    /// The memory is given back after 90 seconds without a call.
    func prepare(_ language: String) throws {
        let model = language == "en" ? Model.english : Model.multilingual
        if model != activeModel {
            unload()
            activeModel = model
        }
        expiry?.cancel()
        expiry = Task {
            try? await Task.sleep(for: .seconds(90))
            if !Task.isCancelled { unload() }
        }
        guard context == nil else { return }
        whisper_log_set({ _, _, _ in }, nil)
        var parameters = whisper_context_default_params()
        // The small English model runs on the CPU. Only the large one uses the GPU.
        parameters.use_gpu = language != "en" && MTLCreateSystemDefaultDevice() != nil
        guard let url = Bundle.main.url(forResource: model, withExtension: "bin") else {
            throw Failure("Speech model missing. Rebuild the app.")
        }
        context = whisper_init_from_file_with_params(url.path, parameters)
        guard context != nil else { throw Failure("Couldn't load the bundled speech model.") }
    }

    /// Transcribes up to about 14 seconds of 16 kHz samples. `terms` is the vocabulary hint.
    /// Returns "" for silence, because Whisper invents words when it is given none.
    func decode(_ samples: [Float], language: String, terms: String, retry: Bool = false) throws
        -> String
    {
        try Task.checkCancellation()
        guard samples.count >= 4000, samples.contains(where: { abs($0) > 0.006 }) else { return "" }
        try prepare(language)
        var parameters = whisper_full_default_params(WHISPER_SAMPLING_GREEDY)
        parameters.n_threads = 4
        parameters.no_context = true
        parameters.print_progress = false
        parameters.print_timestamps = false
        parameters.suppress_nst = true
        parameters.temperature_inc = 0
        parameters.greedy.best_of = 1
        parameters.abort_callback = { _ in Task.isCancelled }
        // A smaller audio window makes short clips faster. On longer ones it caused looping text, so
        // it stops at nine seconds and is not used for the retry below. 0 means the full window.
        parameters.audio_ctx =
            language != "en" && !retry && samples.count <= speechSampleRate * 9 ? 512 : 0
        let status = language.withCString { language in
            terms.withCString { hint in
                parameters.language = language
                parameters.initial_prompt = terms.isEmpty ? nil : hint
                return whisper_full(context, parameters, samples, Int32(samples.count))
            }
        }
        try Task.checkCancellation()
        guard status == 0 else { throw Failure("Whisper couldn't decode this recording.") }
        let line = (0..<whisper_full_n_segments(context)).map {
            String(cString: whisper_full_get_segment_text(context, $0)).trimmed
        }.joined(separator: " ").trimmed
        // Whisper sometimes gets stuck: the same 2 to 60 characters five or more times in a row.
        // Try once more without the hint and with the full window, then give up.
        if line.has(#"(?i)(.{2,60}?)\1{4,}"#) {
            if retry { throw Failure("Repetitive speech result rejected. Try a clearer recording.") }
            return try decode(samples, language: language, terms: "", retry: true)
        }
        return line
    }
}
