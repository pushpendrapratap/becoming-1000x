// Records the default input. It only copies buffers into a queue: the audio thread must never wait
// for Whisper. Converting and decoding happen in StreamDecoder.swift, on another thread.

import AVFoundation

final class Microphone {
    typealias Channel = AsyncThrowingStream<AVAudioPCMBuffer, Error>
    private let engine = AVAudioEngine()
    /// Holds 600 buffers of 4,096 frames, about 51 seconds at 48 kHz, in case decoding falls behind.
    let channel = Channel.makeStream(bufferingPolicy: .bufferingOldest(600))
    private var observer: NSObjectProtocol?
    private var started = false

    /// Copies a buffer into the queue. AVAudioEngine reuses its own buffer after the callback returns.
    static func enqueue(_ buffer: AVAudioPCMBuffer, _ sink: Channel.Continuation) {
        let format = buffer.format
        guard buffer.frameLength > 0,
            let copy = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: buffer.frameLength)
        else { return }
        copy.frameLength = buffer.frameLength
        for i in 0..<Int(format.channelCount) {
            copy.floatChannelData![i].update(
                from: buffer.floatChannelData![i], count: Int(buffer.frameLength))
        }
        if case .dropped = sink.yield(copy) {
            sink.finish(throwing: Failure("Audio processing fell behind. Partial transcript retained."))
        }
    }

    func start() throws {
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0, format.commonFormat == .pcmFormatFloat32,
            !format.isInterleaved
        else { throw Failure("Select a working input in Sound settings.") }
        let sink = channel.continuation
        input.installTap(onBus: 0, bufferSize: 4096, format: format) { buffer, _ in
            Self.enqueue(buffer, sink)
        }
        started = true
        do { try engine.start() } catch {
            stop()
            throw error
        }
        // For example, headphones were unplugged. The format may have changed, so end here.
        observer = NotificationCenter.default.addObserver(
            forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil
        ) { _ in
            sink.finish(throwing: Failure("Input changed. Check the transcript and record the rest."))
        }
    }

    /// Ends the recording. Buffers already in the queue are still decoded.
    func stop() {
        guard started else { return }
        started = false
        if let observer { NotificationCenter.default.removeObserver(observer) }
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        channel.continuation.finish()
    }
    deinit { stop() }
}
