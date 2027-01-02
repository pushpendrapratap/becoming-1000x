import Foundation

/// The output of a running script, line by line.
///
/// `FileHandle.bytes.lines` looks like the same thing, but all its readers in an app take turns.
/// One that waits for a silent script, such as a tutor that thinks for minutes, holds up every
/// other, and an import in the next window would seem to hang.
extension Pipe {
    /// Every line that is not empty. Ends when the script closes its output. Can be read once.
    var lines: AsyncStream<String> {
        let output = fileHandleForReading
        return AsyncStream { continuation in
            var unfinished = Data()  // the start of a line whose end has not arrived
            continuation.onTermination = { _ in output.readabilityHandler = nil }
            output.readabilityHandler = { handle in
                let data = handle.availableData
                unfinished += data.isEmpty ? Data([10]) : data
                let parts = unfinished.split(separator: 10, omittingEmptySubsequences: false)
                for line in parts.dropLast() where !line.isEmpty {
                    continuation.yield(String(decoding: line, as: UTF8.self))
                }
                unfinished = Data(parts.last ?? Data())
                if data.isEmpty { continuation.finish() }
            }
        }
    }

    /// A pipe to the input of a script. macOS ends an app that writes to a script which is no longer
    /// there. With this flag the write is an error instead.
    static func toScript() -> Pipe {
        let pipe = Pipe()
        _ = fcntl(pipe.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
        return pipe
    }
}
