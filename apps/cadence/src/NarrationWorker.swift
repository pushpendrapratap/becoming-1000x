import Foundation

/// The neural voice of one edition: pipeline/narrate.py, which stays running because loading the
/// voice takes seconds. It gets one JSON list per line and prints each entry when its recording is
/// there. After ten quiet minutes it ends by itself, to give back the memory.
///
/// Needs no window. tests/swift/ProviderTests.swift runs it with scripts that answer like narrate.py.
@MainActor final class NarrationWorker {
    typealias Spoken = TutorMessages.Spoken

    enum News: Equatable {
        /// The recording is there. `kind` is how its file name ends: "m4a" or "wav".
        case ready(Spoken, kind: String)
        /// Only this one cannot be spoken.
        case unspeakable(Spoken)
        /// The voice does not work at all.
        case broken
    }

    private let folder: URL
    private let make: () -> Process
    private let tell: (News) -> Void
    private var process: Process?
    private var input: Pipe?
    /// What was asked for last and is not answered yet, most urgent first.
    private var open: [Spoken] = []
    /// The file name, without its ending, of everything that was ever asked for.
    private var names: [Spoken: String] = [:]
    /// True from a second start for the same request until the first answer to it.
    private var isSecondTry = false

    /// `folder` is where the recordings are. `make` gives a new process for the script, not yet started.
    init(folder: URL, make: @escaping () -> Process, tell: @escaping (News) -> Void) {
        self.folder = folder
        self.make = make
        self.tell = tell
    }

    /// Tell which recordings are there, and have the others made. A new list replaces the one before,
    /// for passages and steps of a lesson alike.
    func ask(for wanted: [(what: Spoken, name: String)]) {
        open = []
        for (what, name) in wanted {
            names[what] = name
            if let kind = AudioFile.kind(name, in: folder) {
                tell(.ready(what, kind: kind))
            } else {
                open.append(what)
            }
        }
        isSecondTry = false
        send()
    }

    func stop() {
        let stopped = process
        process = nil  // From here on, nothing it prints is heard.
        input = nil
        open = []
        if stopped?.isRunning == true { stopped?.terminate() }
    }

    private func send() {
        if process?.isRunning != true {
            process = nil
            input = nil
            guard !open.isEmpty else { return }
            do { try start() } catch {
                open = []
                tell(.broken)
                return
            }
        }
        let list = open.map { what -> Any in
            switch what {
            case .passage(let item): item
            case .step(let lesson, let step): "\(lesson):\(step)"
            }
        }
        // Also an empty list, because it replaces the one the worker is busy with. If the worker has
        // ended in this moment, the write fails and `ended` asks again.
        try? input?.fileHandleForWriting.write(
            contentsOf: JSONSerialization.data(withJSONObject: list) + Data([10]))
    }

    private func start() throws {
        let process = make()
        let input = Pipe.toScript()
        let output = Pipe()
        process.standardInput = input
        process.standardOutput = output
        let (endings, ending) = AsyncStream.makeStream(of: Int32.self)
        process.terminationHandler = {
            ending.yield($0.terminationStatus)
            ending.finish()
        }
        try process.run()
        self.process = process
        self.input = input
        // First everything it printed, then how it ended.
        Task { [weak self] in
            for await line in output.lines { self?.heard(line, from: process) }
            for await status in endings { self?.ended(process, status) }
        }
    }

    private func heard(_ line: String, from worker: Process) {
        guard worker === process, let news = TutorMessages.narrated(line) else { return }
        switch news {
        case .ready(let what):
            // A lesson may have been written anew meanwhile. Then this was the old text, and the new
            // one is still on the list.
            guard let name = names[what], let kind = AudioFile.kind(name, in: folder) else { return }
            answered(what)
            tell(.ready(what, kind: kind))
        case .unspeakable(let what):
            answered(what)
            tell(.unspeakable(what))
        case .failed:
            // It would say so again for every other entry, and try to load the voice each time.
            guard !open.isEmpty else { return }
            open = []
            send()
            tell(.broken)
        }
    }

    private func answered(_ what: Spoken) {
        open.removeAll { $0 == what }
        isSecondTry = false
    }

    private func ended(_ worker: Process, _ status: Int32) {
        guard worker === process else { return }
        process = nil
        input = nil
        // While nobody waits for it, nothing is wrong. The next request starts another one.
        guard !open.isEmpty else { return }
        // The quiet minutes were over in the moment of the request, which got lost.
        if status == 0, !isSecondTry {
            isSecondTry = true
            return send()
        }
        open = []
        tell(.broken)
    }
}

/// A recording in the audio folder of an edition. narrate.py writes <name>.m4a, or <name>.wav when it
/// could not compress it.
enum AudioFile {
    /// Fewer bytes of sound than this mean that the voice failed. MINIMUM_BYTES in narrate.py.
    private static let minimum: UInt64 = 4000

    /// "m4a" or "wav", whichever is there in one piece. Nil when the recording has to be made.
    static func kind(_ name: String, in folder: URL) -> String? {
        ["m4a", "wav"].first { isWhole(folder.appendingPathComponent(name + "." + $0)) }
    }

    /// Not empty and not cut off, as after a copy that was interrupted. Such a file would otherwise
    /// count as ready and never be made again. The same rule as is_whole in narrate.py. Only the
    /// lengths in the file are read, not its sound.
    static func isWhole(_ file: URL) -> Bool {
        guard let handle = try? FileHandle(forReadingFrom: file) else { return false }
        defer { try? handle.close() }
        let end = (try? handle.seekToEnd()) ?? 0
        func bytes(_ position: UInt64, _ count: Int) -> [UInt8] {
            guard (try? handle.seek(toOffset: position)) != nil else { return [] }
            return (try? handle.read(upToCount: count)).map { [UInt8]($0) } ?? []
        }
        return file.pathExtension == "wav" ? isWholeWAV(end, bytes) : isWholeM4A(end, bytes)
    }

    /// RIFF, a length, WAVE, and then parts: a name, a length, the content. "fmt " comes before "data".
    private static func isWholeWAV(_ size: UInt64, _ bytes: (UInt64, Int) -> [UInt8]) -> Bool {
        func number(_ part: ArraySlice<UInt8>) -> UInt64 { part.reversed().reduce(0) { $0 << 8 | UInt64($1) } }
        let head = bytes(0, 12)
        guard head.count == 12, head[0..<4].elementsEqual("RIFF".utf8), head[8...].elementsEqual("WAVE".utf8)
        else { return false }
        let end = min(size, 8 + number(head[4..<8]))
        var position: UInt64 = 12
        var frame: UInt64 = 0
        while position + 8 <= end {
            let part = bytes(position, 24)
            guard part.count >= 8 else { return false }
            let length = number(part[4..<8])
            // Format 1 is plain sound, which is all that narrate.py writes.
            if part[0..<4].elementsEqual("fmt ".utf8), part.count == 24, number(part[8..<10]) == 1 {
                frame = number(part[10..<12]) * ((number(part[22..<24]) + 7) / 8)
            }
            if part[0..<4].elementsEqual("data".utf8) {
                guard frame > 0 else { return false }
                let sound = length / frame * frame
                return sound >= minimum && position + 8 + sound <= end
            }
            position += 8 + length + length % 2
        }
        return false
    }

    /// A row of boxes, each starting with its length and name. A file that was cut off ends inside one,
    /// or lacks the box that describes the sound (moov) or holds it (mdat).
    private static func isWholeM4A(_ end: UInt64, _ bytes: (UInt64, Int) -> [UInt8]) -> Bool {
        func number(_ part: ArraySlice<UInt8>) -> UInt64 { part.reduce(0) { $0 << 8 | UInt64($1) } }
        var position: UInt64 = 0
        var boxes = Set<String>()
        while position < end {
            let head = bytes(position, 16)
            guard head.count >= 8 else { return false }
            var length = number(head[0..<4])
            // A long box keeps its length after its name.
            if length == 1 && head.count == 16 { length = number(head[8...]) }
            guard length >= 8, length <= end - position else { return false }
            boxes.insert(String(decoding: head[4..<8], as: UTF8.self))
            position += length
        }
        return boxes.isSuperset(of: ["ftyp", "moov", "mdat"])
    }
}
