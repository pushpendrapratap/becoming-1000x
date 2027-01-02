import Foundation
import JavaScriptCore

/// Checks the parts of the app that need no window: how a page starts (src/PageStart.swift), each
/// online grader's request and reply handling with fake data, and the messages around lessons
/// (src/TutorMessages.swift). No network, no keys. The only helper that is run is tests/fake_tutor.py.
@main struct ProviderTests {
    static func main() async throws {
        pageStart()
        pageVisits()
        audioFiles()
        await narration()
        await transcription()
        macVoices()
        shelf()
        gitHubAddresses()
        zoom()
        try graders()
        gradesInsideOtherText()
        reasonsOfAFailure()
        await gradingByAHelper()
        lessonRequests()
        tutorArguments()
        scriptLines()
        lessonAudio()
        try modelsOfAnAPI()
        try await modelsOfAHelper()
        await signInOfAHelper()
        setupIsAskedOnce()
    }

    /// A new empty folder, which is gone again afterwards.
    static func inFolder(_ work: (URL) -> Void) {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try! FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: folder) }
        work(folder)
    }

    /// A page that starts empty saves that over progress.json with the next click. So every kind of
    /// file goes through the real start script and JavaScript's own parser.
    static func pageStart() {
        func open(_ file: URL) -> (saved: String, refused: Bool) {
            let page = JSContext()!
            page.evaluateScript(
                "var window = this, told = []; var webkit = { messageHandlers: { cadence: { postMessage: (m) => told.push(m.op) } } }"
            )
            let start = PageStart(progress: SavedProgress(at: file))
            page.evaluateScript(start.script)
            precondition(page.exception == nil, "\(page.exception!)")
            let knows = page.evaluateScript("window.progressUnreadable").toBool()
            let told = page.evaluateScript("told.join()").toString() == "progressUnreadable"
            // The page shows the warning, and the app refuses to save. They have to agree.
            precondition(knows == (start.progress == .unreadable || told))
            return (page.evaluateScript("JSON.stringify(window.savedState)").toString(), knows)
        }
        inFolder { folder in
            let file = folder.appendingPathComponent("progress.json")
            precondition(open(file) == ("null", false), "a new edition")
            // The order of the cards decides which of two equal ones is asked first. Half an emoji is
            // what is left when a page cuts a text in the middle of one.
            for good in [
                #"{"i":3,"cards":{"2-1":{"due":5},"1-0":{"due":5}}}"#, #"{"notes":{"1":"half \ud83d"}}"#,
                #"{"notes":{"1":"\"quoted\" \\ </script> ${x} `y` \u2028 \#u{2028} ’ 🙂"}}"#, "{}",
            ] {
                try! Data(good.utf8).write(to: file)
                let opened = open(file)
                let same = JSContext()!.evaluateScript("JSON.stringify(JSON.parse(\(encoded(good))))").toString()!
                precondition(opened == (same, false) && same != "undefined", good)
            }
            let text = #"{"i":2000,"tests":{"1":[1]}}"#
            try! (Data([0xEF, 0xBB, 0xBF]) + Data(text.utf8)).write(to: file)
            precondition(open(file) == (text, false), "the mark some editors put in front")
            let bad: [(String, Data)] = [
                ("a comma too many", Data(#"{"i":2000,"tests":{"1":[1]},}"#.utf8)),
                ("UTF-16", text.data(using: .utf16)!), ("UTF-16 without a mark", text.data(using: .utf16LittleEndian)!),
                ("cut off", Data(text.utf8.prefix(20))), ("empty", Data()), ("not an object", Data("[1]".utf8)),
                ("null", Data("null".utf8)), ("a number", Data("3".utf8)),
                ("a byte that is no text", Data(#"{"notes":{"1":""#.utf8) + Data([0xC3]) + Data(#""}}"#.utf8)),
            ]
            for (what, data) in bad {
                try! data.write(to: file)
                precondition(open(file) == ("null", true), what)
            }
            try! FileManager.default.setAttributes([.posixPermissions: 0], ofItemAtPath: file.path)
            precondition(open(file) == ("null", true), "a file that may not be read")
            try! FileManager.default.removeItem(at: file)
            try! FileManager.default.createDirectory(at: file, withIntermediateDirectories: false)
            precondition(open(file) == ("null", true), "something else than a file")
        }
        let page = JSContext()!
        page.evaluateScript("var window = this")
        page.evaluateScript(
            PageStart(
                newPDF: true, examiner: "On this Mac", tutor: "it's \"Claude\"",
                voices: [PageStart.Voice(name: "Tara", id: "x.tara", lang: "en-IN")]
            ).script)
        precondition(
            page.evaluateScript(
                "const voice = localVoices[0]; JSON.stringify([newPDF, examinerLabel, tutorLabel, voice.name, voice.id, voice.lang, canAuditPDF, canChooseField, canRewriteQuestions, savedState, progressUnreadable])"
            ).toString()
                == #"[true,"On this Mac","it's \"Claude\"","Tara","x.tara","en-IN",true,true,true,null,false]"#)
        print("PASS start of a page")
    }

    /// A web view gets its page once, because what the page starts with is as old as the view.
    static func pageVisits() {
        let page = URL(fileURLWithPath: "/library/a b/index.html")
        func visit(_ address: String, main: Bool = true, reload: Bool = false, loaded: Bool = true) -> PageVisit {
            PageVisit(
                to: URL(string: address), page: page, isMainFrame: main, isReload: reload, wasLoaded: loaded)
        }
        let address = "file:///library/a%20b/index.html"
        precondition(visit(address, loaded: false) == .load)
        precondition(visit(address, reload: true) == .reopen, "Reload in the menu of WebKit")
        precondition(visit(address) == .reopen, "WebKit itself after a crash, or a script")
        precondition(visit(address + "?q=1") == .reopen, "a form without an address")
        precondition(visit(address + "#notes") == .load, "a link that scrolls")
        precondition(visit(address + "#notes", reload: true) == .reopen)
        for loaded in [false, true] {
            for other in ["file:///library/b/index.html", "https://example.com/index.html", "about:blank"] {
                precondition(visit(other, loaded: loaded) == .refuse, other)
            }
            precondition(visit(address, main: false, loaded: loaded) == .refuse, "a frame inside the page")
        }

        let start = Date()
        func stops(after seconds: [Double]) -> [Bool] {
            var stops = PageStops()
            return seconds.map { stops.isOneTooMany(at: start + $0) }
        }
        precondition(stops(after: [0, 20, 50]) == [false, false, true], "three within a minute")
        precondition(stops(after: [0, 40, 80, 120]) == [false, false, false, false], "now and then")
        precondition(stops(after: [0, 1, 2, 3, 4, 5]) == [false, false, true, false, false, true], "counts anew")
        print("PASS visits to a page")
    }

    /// A WAV file as narrate.py writes it: 24,000 numbers of 16 bits for each second.
    static func wav(_ seconds: Double, before extra: Data = Data()) -> Data {
        func number(_ value: Int, _ bytes: Int) -> Data { Data((0..<bytes).map { UInt8(value >> ($0 * 8) & 255) }) }
        let sound = Data((0..<Int(seconds * 24000)).flatMap { n in number(Int(8000 * sin(Double(n) / 9)), 2) })
        let format = Data("fmt ".utf8) + number(16, 4) + number(1, 2) + number(1, 2) + number(24000, 4)
        let parts =
            format + number(48000, 4) + number(2, 2) + number(16, 2) + extra + Data("data".utf8)
            + number(sound.count, 4) + sound
        return Data("RIFF".utf8) + number(4 + parts.count, 4) + Data("WAVE".utf8) + parts
    }

    /// The same compressed, by the encoder that narrate.py uses.
    static func m4a(_ seconds: Double, in folder: URL) -> Data {
        let (source, result) = (folder.appendingPathComponent("s.wav"), folder.appendingPathComponent("s.m4a"))
        try! wav(seconds).write(to: source)
        let encoder = Process()
        encoder.executableURL = URL(fileURLWithPath: "/usr/bin/afconvert")
        encoder.arguments = ["-f", "m4af", "-d", "aac", "-b", "48000", source.path, result.path]
        try! encoder.run()
        encoder.waitUntilExit()
        precondition(encoder.terminationStatus == 0)
        return try! Data(contentsOf: result)
    }

    /// A recording that was cut off must be made again, not reported as ready.
    static func audioFiles() {
        inFolder { folder in
            let (sound, small) = (wav(1), m4a(1, in: folder))
            func kind(wav: Data?, m4a: Data?) -> String? {
                for (data, ending) in [(wav, "wav"), (m4a, "m4a")] {
                    let file = folder.appendingPathComponent("a." + ending)
                    try? FileManager.default.removeItem(at: file)
                    if let data { try! data.write(to: file) }
                }
                return AudioFile.kind("a", in: folder)
            }
            precondition(kind(wav: nil, m4a: nil) == nil)
            precondition(kind(wav: sound, m4a: nil) == "wav" && kind(wav: nil, m4a: small) == "m4a")
            precondition(kind(wav: sound, m4a: small) == "m4a", "the smaller one")
            for length in [0, 7, 8, 40, 700, small.count / 2, small.count - 1] {
                precondition(kind(wav: nil, m4a: small.prefix(length)) == nil, "\(length) bytes of an m4a")
                precondition(kind(wav: sound, m4a: small.prefix(length)) == "wav", "the other one is whole")
            }
            for length in [0, 4, 12, 30, 44, 6000, sound.count - 1] {
                precondition(kind(wav: sound.prefix(length), m4a: nil) == nil, "\(length) bytes of a wav")
            }
            precondition(kind(wav: wav(0.05), m4a: nil) == nil, "the voice failed")
            // Other programs add notes before the sound. They take an even number of bytes.
            let note = Data("LIST".utf8) + Data([3, 0, 0, 0]) + Data("abc".utf8) + Data([0])
            precondition(kind(wav: wav(1, before: note), m4a: nil) == "wav")
            precondition(kind(wav: Data("<html>".utf8) + sound, m4a: Data("<html>".utf8) + small) == nil)
            try! FileManager.default.createDirectory(at: folder.appendingPathComponent("b.wav"), withIntermediateDirectories: false)
            precondition(AudioFile.kind("b", in: folder) == nil)
        }
        print("PASS audio files")
    }

    /// The worker that speaks, with scripts that answer like narrate.py. Each has its requests in the
    /// file "asked" and its starts in "starts". It makes a recording by copying one.
    @MainActor static func narration() async {
        typealias News = NarrationWorker.News
        let fm = FileManager.default
        let folder = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        let audio = folder.appendingPathComponent("audio")
        try! fm.createDirectory(at: audio, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: folder) }
        try! wav(0.2).write(to: folder.appendingPathComponent("good.wav"))
        try! m4a(0.2, in: folder).write(to: folder.appendingPathComponent("good.m4a"))

        let answer = """
            for entry in $(echo "$list" | tr -d '[]"' | tr ',' ' '); do
              case $entry in
                7) echo "failed $entry" ;;
                8) cp good.wav audio/name8.wav; echo "$entry" ;;
                9) echo error ;;
                *) cp good.m4a "audio/name$entry.m4a"; printf '%s' "$entry"; sleep 0.05; echo ;;
              esac
            done
            """
        var heard: [News] = []
        func worker(_ script: String) -> NarrationWorker {
            heard = []
            for name in ["asked", "starts"] { fm.createFile(atPath: folder.appendingPathComponent(name).path, contents: nil) }
            for file in try! fm.contentsOfDirectory(at: audio, includingPropertiesForKeys: nil) { try! fm.removeItem(at: file) }
            return NarrationWorker(folder: audio) {
                let process = Process()
                process.executableURL = URL(fileURLWithPath: "/bin/sh")
                process.currentDirectoryURL = folder
                process.arguments = ["-c", "echo start >> starts\n" + script]
                return process
            } tell: { heard.append($0) }
        }
        func lines(_ name: String) -> [String] {
            String(decoding: try! Data(contentsOf: folder.appendingPathComponent(name)), as: UTF8.self)
                .split(separator: "\n").map(String.init)
        }
        func until(_ ready: () -> Bool) async {
            for _ in 0..<400 where !ready() { try! await Task.sleep(for: .milliseconds(10)) }
        }
        func passages(_ numbers: [Int]) -> [(what: TutorMessages.Spoken, name: String)] {
            numbers.map { (.passage($0), "name\($0)") }
        }

        let serve = "while read -r list; do echo \"$list\" >> asked; \(answer)\ndone"
        var narrator = worker(serve)
        let step = TutorMessages.Spoken.step(lesson: "c3p1", 4)
        narrator.ask(for: passages([1, 7, 8]) + [(step, "namec3p1:4")])
        await until { heard.count == 4 }
        precondition(
            heard == [
                .ready(.passage(1), kind: "m4a"), .unspeakable(.passage(7)), .ready(.passage(8), kind: "wav"),
                .ready(step, kind: "m4a"),
            ], "\(heard)")
        // What is there is told at once. The worker still hears that nothing else is wanted now.
        narrator.ask(for: passages([8, 1]))
        precondition(heard.suffix(2) == [.ready(.passage(8), kind: "wav"), .ready(.passage(1), kind: "m4a")])
        await until { lines("asked").count == 2 }
        precondition(lines("asked") == [#"[1,7,8,"c3p1:4"]"#, "[]"] && lines("starts").count == 1)
        // The voice does not work: said once, and the worker is not left trying the others.
        narrator.ask(for: passages([9, 2]))
        await until { lines("asked").count == 4 }
        precondition(lines("asked").suffix(2) == ["[9,2]", "[]"])
        precondition(heard.filter { $0 == .broken }.count == 1, "\(heard)")
        narrator.stop()

        // It ended in the moment of the request. That request is made once more.
        narrator = worker("[ $(wc -l < starts) = 1 ] && read -r list && exit 0\n" + serve)
        narrator.ask(for: passages([1, 2]))
        await until { heard.count == 2 }
        precondition(heard == [.ready(.passage(1), kind: "m4a"), .ready(.passage(2), kind: "m4a")], "\(heard)")
        precondition(lines("starts").count == 2 && lines("asked") == ["[1,2]"])
        narrator.stop()
        // Not for ever.
        narrator = worker("read -r list; exit 0")
        narrator.ask(for: passages([1]))
        await until { !heard.isEmpty }
        precondition(heard == [.broken] && lines("starts").count == 2)

        // Ended after its quiet minutes, or killed: no reason to give up the voice. A write to it
        // would end this program, as it once ended the app.
        for ending in ["exit 0", "kill -9 $$"] {
            narrator = worker("read -r list; echo \"$list\" >> asked; \(answer)\n\(ending)")
            narrator.ask(for: passages([1]))
            await until { heard.count == 1 }
            try! await Task.sleep(for: .milliseconds(200))
            narrator.ask(for: passages([1]))
            narrator.ask(for: [])
            precondition(heard == [.ready(.passage(1), kind: "m4a"), .ready(.passage(1), kind: "m4a")], "\(heard)")
            precondition(lines("starts").count == 1, "no voice is loaded for what is there already")
            narrator.ask(for: passages([2]))
            await until { heard.count == 3 }
            precondition(heard.last == .ready(.passage(2), kind: "m4a") && lines("starts").count == 2)
        }
        // It no longer listens, but has not ended yet.
        narrator = worker("exec 0<&-; sleep 0.3; exit 3")
        narrator.ask(for: passages([1]))
        try! await Task.sleep(for: .milliseconds(150))
        narrator.ask(for: passages([2]))
        await until { !heard.isEmpty }
        precondition(heard == [.broken], "it ended with an error while somebody waited")
        // Nothing is heard from one that was stopped.
        narrator = worker("read -r list; sleep 0.2; cp good.wav audio/name1.wav; echo 1")
        narrator.ask(for: passages([1]))
        try! await Task.sleep(for: .milliseconds(50))
        narrator.stop()
        try! await Task.sleep(for: .milliseconds(300))
        precondition(heard.isEmpty)
        let missing = NarrationWorker(folder: audio) {
            let process = Process()
            process.executableURL = URL(fileURLWithPath: "/nowhere")
            return process
        } tell: { heard.append($0) }
        missing.ask(for: passages([5]))
        precondition(heard == [.broken])
        print("PASS narration")
    }

    /// A recording is deleted when its words are known and when nobody wants them, and never before.
    @MainActor static func transcription() async {
        typealias Result = Transcription.Result
        let fm = FileManager.default
        let folder = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try! fm.createDirectory(at: folder, withIntermediateDirectories: false)
        defer { try? fm.removeItem(at: folder) }
        func record(_ name: String) -> URL {
            let file = folder.appendingPathComponent(name)
            try! Data(name.utf8).write(to: file)
            return file
        }
        var script = ""
        var heard: [Result] = []
        func transcription(limit: Duration = .seconds(20)) -> Transcription {
            heard = []
            return Transcription(limit: limit) { file in
                let process = Process()
                process.executableURL = URL(fileURLWithPath: script.isEmpty ? "/nowhere" : "/bin/sh")
                process.arguments = ["-c", script, "sh", file.path]
                return process
            }
        }
        func until(_ ready: () -> Bool) async {
            for _ in 0..<400 where !ready() { try! await Task.sleep(for: .milliseconds(10)) }
        }
        func isThere(_ file: URL) -> Bool { fm.fileExists(atPath: file.path) }

        var speech = transcription()
        for (words, result) in [(" Twelve, because…\n", Result.text("Twelve, because…")), ("\n", .silence)] {
            let answer = record("answer")
            script = "printf '\(words)'"
            speech.start(answer) { heard.append($0) }
            precondition(speech.isRunning && isThere(answer))
            await until { !speech.isRunning }
            precondition(heard.last == result && !isThere(answer), "\(heard)")
            precondition(!speech.startAgain { heard.append($0) }, "nothing is left to transcribe")
        }

        // It fails in each way there is. The recording stays, and the next try finds its words.
        for (way, limit, result) in [
            ("echo half an answer; exit 1", Duration.seconds(20), Result.failed), ("kill -9 $$", .seconds(20), .failed),
            ("", .seconds(20), .failed), ("echo half an answer; exec sleep 30", .milliseconds(200), .tooSlow),
        ] {
            let answer = record("the whole answer")
            speech = transcription(limit: limit)
            script = way
            speech.start(answer) { heard.append($0) }
            await until { !heard.isEmpty }
            precondition(heard == [result] && !speech.isRunning && isThere(answer), "\(way): \(heard)")
            script = "cat \"$1\""
            precondition(speech.startAgain { heard.append($0) })
            await until { heard.count == 2 }
            precondition(heard.last == .text("the whole answer") && !isThere(answer), "\(way): \(heard)")
        }

        // Stopped by the learner, by the page when it gives up first, and by a new recording.
        speech = transcription(limit: .milliseconds(300))
        script = "sleep 0.2; echo late"
        let (first, second) = (record("first"), record("second"))
        speech.start(first) { heard.append($0) }
        speech.stop(keepRecording: true)
        precondition(!speech.isRunning && isThere(first))
        speech.start(second) { heard.append($0) }
        precondition(!isThere(first) && isThere(second), "the new one takes its place")
        speech.stop(keepRecording: false)
        precondition(!speech.isRunning && !isThere(second))
        try! await Task.sleep(for: .milliseconds(500))
        precondition(heard.isEmpty, "nothing is heard from one that was stopped")
        print("PASS transcription")
    }

    /// Setup must never say "signed in" without having been told so, nor promise that a request uses
    /// a plan when an API account pays for it.
    static func signInOfAHelper() async {
        // What the real helpers print besides the answers below. Claude Code 2.1 and Codex of December 2026.
        let answers: [(Provider, String, Provider.SignIn?)] = [
            (.codex, "API key configured - sk-1***2\nAuthentication is checked when you send a request.", .key),
            (.codex, "Error loading configuration: config.toml:1:9: extra `=`, expected nothing", nil),
            (.claude, #"{"loggedIn": true, "authMethod": "api_key_helper"}"#, .key),
            (.claude, #"{"loggedIn": true, "authMethod": "api_key"}"#, .key),
            (.claude, #"{"loggedIn": true, "authMethod": "something new"}"#, nil),
            (.claude, #"{"loggedIn": true}"#, nil),
            (.claude, "error: unknown command", nil),
        ]
        for (provider, text, expected) in answers {
            precondition(provider.signIn(from: text) == expected, provider.title + ": " + text)
        }

        let fake = URL(fileURLWithPath: "tests/fake_tutor.py")
        for provider in [Provider.claude, .codex] {
            let signedIn = await provider.signIn(helper: fake)
            precondition(signedIn == .plan, provider.title)
            setenv("FAKE_TUTOR", "signin", 1)
            let signedOut = await provider.signIn(helper: fake)
            unsetenv("FAKE_TUTOR")
            precondition(signedOut == Provider.SignIn.none, provider.title)
        }
        // One that is not there, one that ignores being asked to stop, and one whose own child
        // keeps the output open after it was stopped.
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try! FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: folder) }
        for (name, script) in [("stubborn", "trap '' TERM; while :; do :; done"), ("parent", "sleep 6; true")] {
            let program = folder.appendingPathComponent(name)
            try! "#!/bin/sh\n\(script)\n".write(to: program, atomically: true, encoding: .utf8)
            try! FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: program.path)
        }
        for name in ["missing", "stubborn", "parent"] {
            let start = ContinuousClock.now
            let answer = await Provider.claude.signIn(
                helper: folder.appendingPathComponent(name), limit: .seconds(1))
            precondition(answer == nil && ContinuousClock.now - start < .seconds(4), name)
        }
        print("PASS sign-in of a helper")
    }

    /// Setup asks each question once per Mac, and never one that was answered in the settings before. This program is not the app,
    /// so it has preferences of its own, which are empty again afterwards.
    static func setupIsAskedOnce() {
        let settings = UserDefaults.standard
        let keys = ["tutorProvider", "examinerProvider", "directGrading"]
        func clear() { for key in keys { settings.removeObject(forKey: key) } }
        precondition(Bundle.main.bundleIdentifier == nil)
        clear()
        defer { clear() }
        precondition(Provider.needsSetup, "a new Mac")
        Provider.tutor = nil
        Provider.gradeOnThisMac(whenDeclined: nil)
        precondition(!Provider.needsSetup && Provider.selected == .local, "nobody is an answer too")
        Provider.gradeOnThisMac(whenDeclined: .codex)
        precondition(settings.string(forKey: "examinerProvider") == "Codex", "the stored name stays")
        precondition(Provider.label == "Apple → ChatGPT on refusal" && !Provider.direct)
        // Settings saved before there was a setup.
        for (key, value, open) in [("tutorProvider", "", Provider.Choice.examiner), ("examinerProvider", "Gemini", .tutor)] {
            clear()
            settings.set(value, forKey: key)
            precondition(Provider.openChoices == [open], "only the other one is asked")
        }
        print("PASS setup is asked once")
    }

    /// What each API answers when it is asked for its models. Only those that can grade are offered.
    static func modelsOfAnAPI() throws {
        typealias Model = ModelList.Model
        func parse(_ provider: Provider, _ json: String) throws -> [Model] {
            try ModelCatalog.parse(provider, Data(json.utf8)).models
        }
        let claude = try parse(
            .claude,
            #"{"data":[{"id":"claude-new-9","display_name":"Claude New 9","lifecycle":"active"},{"id":"claude-old-1","display_name":"Claude Old 1","lifecycle":"deprecated"},{"id":"claude-gone-0","display_name":"Gone","lifecycle":"retired"},{"id":"../../bad","display_name":"Bad"}]}"#)
        precondition(
            claude == [
                Model(id: "claude-new-9", name: "Claude New 9"),
                Model(id: "claude-old-1", name: "Claude Old 1", earlier: true),
            ])
        let gemini = try parse(
            .gemini,
            #"{"models":[{"name":"models/gemini-9","displayName":"Gemini 9","description":"Fast","supportedGenerationMethods":["generateContent"]},{"name":"models/embed-1","displayName":"Embed","supportedGenerationMethods":["embedContent"]}]}"#)
        precondition(gemini == [Model(id: "gemini-9", name: "Gemini 9", about: "Fast")])
        let grok = try parse(
            .grok,
            #"{"data":[{"id":"grok-8","created":8,"completion_text_token_price":1},{"id":"grok-image","created":10,"image_price":1},{"id":"grok-9","created":9,"completion_text_token_price":1}]}"#)
        precondition(grok.map(\.id) == ["grok-9", "grok-8"], "newest first, without the image model")
        for provider in [Provider.claude, .gemini, .grok] {
            precondition((try? ModelCatalog.parse(provider, Data("{}".utf8))) == nil)
            precondition((try? ModelCatalog.parse(provider, Data("<html>".utf8))) == nil)
            let request = try ModelCatalog.request(provider, key: "fake-test-key")
            let grading = try CloudExaminer.request(provider, "question", "fake-test-key", "example-model")
            precondition(request.url!.scheme == "https" && request.url!.host == grading.url!.host)
            precondition(request.httpMethod == "GET" && !request.url!.absoluteString.contains("fake-test-key"))
            precondition(request.allHTTPHeaderFields!.values.contains { $0.hasSuffix("fake-test-key") })
        }
        print("PASS models of an API")
    }

    /// The whole conversation with a helper, with a program that answers like each of them.
    static func modelsOfAHelper() async throws {
        let fake = URL(fileURLWithPath: "tests/fake_tutor.py")
        let claude = try await ModelCatalog.list(.claude, helper: fake)
        precondition(claude.models.map(\.id) == ["opus", "sonnet", "claude-opus-8"], "an id with [ is left out")
        precondition(claude.models.map(\.earlier) == [false, false, true])
        precondition(claude.standard == "Opus 9" && claude.models[0].about == "For complex work")
        precondition(claude.name(of: "") == "Opus 9" && claude.name(of: "sonnet") == "Sonnet 9")
        precondition(claude.name(of: "claude-gone-1") == "claude-gone-1")
        let codex = try await ModelCatalog.list(.codex, helper: fake)
        precondition(codex.models.map(\.id) == ["gpt-9", "gpt-8"] && codex.standard == "GPT-9")
        let gemini = try await ModelCatalog.list(.gemini, helper: fake)
        precondition(gemini.models.map(\.name) == ["Gemini 9 (High)", "Gemini 9 (Low)"] && gemini.standard.isEmpty)

        // One that quits at once, one that never answers, and one that is not there.
        for path in ["/usr/bin/false", "/bin/cat", "/nowhere"] {
            let list = try? await ModelCatalog.list(
                .claude, helper: URL(fileURLWithPath: path), limit: .seconds(1))
            precondition(list == nil, path)
        }
        print("PASS models of a helper")
    }

    static func graders() throws {
        let json =
            #"{"results":[{"met":false,"feedback":"You changed two variables.","followUp":"What must stay fixed?"}]}"#
        let content: [String: Any] = ["type": "text", "text": json]
        typealias Obj = [String: Any]
        let fixtures: [(Provider, String, String, Obj)] = [
            (.claude, "api.anthropic.com", "x-api-key", ["content": [content]]),
            (
                .gemini, "generativelanguage.googleapis.com", "x-goog-api-key",
                ["candidates": [["content": ["parts": [["thought": true, "text": "skip"], content]]]]]
            ),
            (
                .grok, "api.grok.com", "Authorization",
                ["output": [["type": "message", "content": [["type": "output_text", "text": json]]]]]
            ),
        ]
        for (p, host, header, fixture) in fixtures {
            let req = try CloudExaminer.request(p, "question", "fake-test-key", "example-model")
            precondition(req.url!.host == host && req.url!.scheme == "https")
            precondition(req.value(forHTTPHeaderField: header)!.hasSuffix("fake-test-key"))
            precondition(!req.url!.absoluteString.contains("fake-test-key"))
            precondition(!String(decoding: req.httpBody!, as: UTF8.self).contains("fake-test-key"))
            let data = try CloudExaminer.extract(p, JSONSerialization.data(withJSONObject: fixture))
            let grade = try CloudExaminer.parse(data, 1, "answer", p)
            precondition(
                grade.count == 1 && grade[0]["met"] as? Bool == false
                    && grade[0]["source"] as? String == p.rawValue)
            precondition((try? CloudExaminer.parse(data, 2, "answer", p)) == nil)
            precondition((try? CloudExaminer.extract(p, Data("{}".utf8))) == nil)
            precondition((try? CloudExaminer.request(p, "question", "unused", "../../bad")) == nil)
            print("PASS", p.rawValue)
        }
        // The thinking of a model counts against this limit, and its answer comes last.
        let asked = try CloudExaminer.request(.claude, "question", "fake-test-key", "example-model")
        let body = try JSONSerialization.jsonObject(with: asked.httpBody!) as! Obj
        precondition(body["max_tokens"] as? Int == 16000 && body["thinking"] == nil, "older models refuse `thinking`")
        for content in [[], [["type": "text", "text": "I can’t help with that."]]] as [[Obj]] {
            let refusal: Obj = ["content": content, "stop_reason": "refusal"]
            do {
                _ = try CloudExaminer.extract(.claude, JSONSerialization.data(withJSONObject: refusal))
                preconditionFailure("a refusal is no answer")
            } catch { precondition(error as? GradeFailure == .declined) }
        }
    }

    /// What examiners write around the grades, and what they leave out.
    static func gradesInsideOtherText() {
        let missing = #"{"met":false,"feedback":"You left out the cause."}"#
        let grades = #"{"results":[{"met":true,"feedback":"Right, {because} it waits.","followUp":""},\#(missing)]}"#
        func read(_ text: String, _ count: Int = 2) -> [[String: Any]]? {
            try? CloudExaminer.parse(Data(text.utf8), count, "my answer", .claude)
        }
        for text in [
            grades, "\n \(grades)\n", "```json\n\(grades)\n```", "```\(grades)```", "Here are the grades:\n\(grades)",
            "Here they are:\n```json\n\(grades)\n```\nI hope that helps.", "\(grades)\nI hope that helps.",
        ] {
            let found = read(text)
            precondition(found?.map { $0["met"] as? Bool } == [true, false], text)
            precondition(found?[0]["evidence"] as? String == "my answer" && found?[1]["evidence"] as? String == "")
            precondition(found?[1]["followUp"] as? String == "", "it forgot to ask, which is no reason to lose both")
        }
        for text in ["", "{", "}{", "I cannot grade this.", "[\(missing)]", grades.replacingOccurrences(of: "You left out the cause.", with: " ")] {
            precondition(read(text) == nil, text)
        }
        precondition(read(grades, 1) == nil && read(grades, 3) == nil, "one grade for each criterion")
        print("PASS grades inside other text")
    }

    /// The learner is told the cause that the provider gives, because each needs something else done.
    static func reasonsOfAFailure() {
        let said: [(String, GradeFailure)] = [
            // The sign-in ended. What Claude Code 2.1 and Codex of December 2026 print.
            ("Not logged in · Please run /login", .signIn), ("Login expired · Please run /login", .signIn),
            ("OAuth token revoked · Please run /login", .signIn),
            ("Login reached its time limit · Please run /login", .signIn),
            ("Failed to authenticate: OAuth token revoked. Log in again.", .signIn),
            ("Error: Not logged in. Run `codex login` or set CODEX_API_KEY.", .signIn),
            (#"API Error: 401 {"error":{"type":"authentication_error"}}"#, .signIn),
            // Nothing is wrong with the account.
            ("API Error: Server is temporarily limiting requests (not your usage limit) · Rate limited", .busy),
            ("Our servers are currently overloaded. Please try again later.", .busy),
            ("We’re currently experiencing high demand, which may cause temporary errors.", .busy),
            // Nothing more can be graded for now.
            ("You've hit your session limit", .limit), ("You’ve hit your usage limit", .limit),
            ("You've hit your limit · resets 5pm", .limit), ("You've reached your weekly limit.", .limit),
            ("You're out of usage credits.", .limit), ("Your quota will reset after 3h.", .limit),
            ("stream disconnected before completion", .connection), ("", .connection),
        ]
        for (text, reason) in said { precondition(GradeFailure(helperSaid: text) == reason, text) }

        let statuses: [(Int, GradeFailure?, GradeFailure?)] = [  // from Claude, then from Gemini and Grok
            (200, nil, nil), (400, .model, .keyOrModel), (401, .key, .key), (402, .billing, .billing),
            (403, .key, .key), (404, .model, .model), (429, .limit, .limit), (500, .busy, .busy), (503, .busy, .busy),
            (529, .busy, .busy), (302, .connection, .connection), (0, .connection, .connection),
        ]
        for (status, claude, others) in statuses {
            precondition(CloudExaminer.failure(status, from: .claude) == claude, "\(status)")
            for p in [Provider.gemini, .grok] { precondition(CloudExaminer.failure(status, from: p) == others, "\(status)") }
        }

        let off = AppleObstacle(fact: "It is off.", remedy: "Turn it on")
        precondition(off.advice(for: .local) == "It is off. Turn it on, or continue with the offline case.")
        precondition(
            off.advice(for: .codex)
                == "It is off. Turn it on, or choose Every answer in Examiner Settings to let ChatGPT grade.")
        precondition(
            AppleObstacle(fact: "It cannot run here.", remedy: "").advice(for: .local)
                == "It cannot run here. You can continue with the offline case.")
        print("PASS reasons of a failure")
    }

    /// Grading with an installed helper, with programs that print what each real one prints.
    static func gradingByAHelper() async {
        // The question is about the very words that a helper uses for its own troubles.
        let prompt = "Explain authentication.\nWhy does a server say \"unauthorized\", and when is a quota or usage limit reached?\n"
        let fm = FileManager.default
        let folder = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try! fm.createDirectory(at: folder, withIntermediateDirectories: false)
        defer { try? fm.removeItem(at: folder) }
        func ask(_ provider: Provider, _ script: String, limit: Duration = .seconds(20)) async -> (answer: String?, failure: GradeFailure?) {
            let program = folder.appendingPathComponent("helper")
            try! "#!/bin/sh\nprompt=$(cat)\n\(script)\n".write(to: program, atomically: true, encoding: .utf8)
            try! fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: program.path)
            do {
                let answer = try await CloudExaminer.account(provider, prompt, helper: program, limit: limit)
                return (String(decoding: answer, as: UTF8.self), nil)
            } catch { return (nil, error as? GradeFailure) }
        }

        // Codex writes its answer to the file after -o. Everything else, and first of all the prompt, goes to standard error.
        let codex = "echo 'INFO rate limit snapshot: quota 3%' >&2; printf 'user\\n%s\\n' \"$prompt\" >&2\n"
        let codexEndings: [(String, GradeFailure)] = [
            ("echo 'Error: Not logged in. Run `codex login`.' >&2; exit 1", .signIn),
            ("echo \"ERROR: You've hit your usage limit. Try again at 5 pm.\" >&2; exit 1", .limit),
            ("echo 'stream error: servers overloaded; retrying 1/5' >&2; echo 'the quota in my book' >&2; exit 1", .busy),
            ("echo 'Error: No such file or directory' >&2; exit 1", .connection), ("exit 1", .connection),
            ("echo \"ERROR: You've hit your usage limit.\" >&2; exit 0", .limit),
        ]
        for (ending, reason) in codexEndings {
            let result = await ask(.codex, codex + ending)
            precondition(result.failure == reason, "\(ending): \(result)")
        }
        let written = await ask(.codex, codex + "while [ \"$1\" != -o ]; do shift; done; printf 'graded' > \"$2\"")
        precondition(written.answer == "graded", "\(written)")

        // Claude answers on standard output, and says there what went wrong too.
        for (script, reason) in [
            ("echo 'Login expired · Please run /login'; exit 1", GradeFailure.signIn),
            ("echo \"You've hit your session limit\"; exit 1", .limit), ("echo 'API Error: Overloaded'; exit 1", .busy),
            ("echo 'could not reach the server' >&2; exit 1", .connection), ("exit 0", .connection),
        ] {
            let result = await ask(.claude, script)
            precondition(result.failure == reason, "\(script): \(result)")
        }
        let answer = await ask(.claude, "echo 'You explained the quota. Please log in is right.'")
        precondition(answer.answer == "You explained the quota. Please log in is right.\n", "an answer is never judged")

        // Gemini prints events, among them the prompt. It can fail with a status of 0.
        let gemini = #"printf '%s\n' '{"event":"user","message":{"content":"Why is a quota reached? Please log in."}}'"# + "\n"
        for (result, reason) in [
            (#"{"status":"ERROR","error":"Your quota will reset after 3h."}"#, GradeFailure.limit),
            (#"{"status":"ERROR","error":{"message":"not logged in"}}"#, .signIn), (#"{"status":"ERROR"}"#, .connection),
            (#"{"status":"SUCCESS","response":""}"#, .connection),
        ] {
            let failed = await ask(.gemini, gemini + "printf '%s\\n' '{\"event\":\"result\",\"result\":\(result)}'")
            precondition(failed.failure == reason, "\(result): \(failed)")
        }
        let success = await ask(.gemini, gemini + #"echo '{"event":"result","result":{"status":"SUCCESS","response":"graded"}}'; echo later"#)
        precondition(success.answer == "graded", "\(success)")

        let start = ContinuousClock.now
        for provider in [Provider.codex, .claude, .gemini] {
            let result = await ask(provider, "exec sleep 30", limit: .milliseconds(300))
            precondition(result.failure == .slow, "\(provider): \(result)")
        }
        precondition(ContinuousClock.now - start < .seconds(10))
        do {
            _ = try await CloudExaminer.account(.claude, prompt, helper: folder.appendingPathComponent("missing"))
            preconditionFailure("there is no such helper")
        } catch { precondition(error as? GradeFailure == .missingCLI) }
        print("PASS grading by a helper")
    }

    /// What the page may ask a tutor for: exactly one of ids, file, question and walk.
    static func lessonRequests() {
        typealias Request = TutorMessages.Request
        let request = TutorMessages.request
        precondition(request(["ids": ["c3p1", "c0p1", "c3p1"]]) == .lessons(["c3p1", "c0p1"]))
        precondition(request(["ids": ["c9999p999"]]) == .lessons(["c9999p999"]))
        for bad: [Any] in [
            [], ["c3"], ["c3p1 "], ["c3p1\n"], ["f12"], ["q1"], ["w1"], ["../c3p1"], ["c12345p1"], ["c1p1234"],
            ["c٣p1"], [3], ["c1p1", 3],
        ] {
            precondition(request(["ids": bad]) == nil, "refuse ids \(bad)")
        }
        precondition(request(["ids": (1...401).map { "c\($0 % 9000)p1" }]) == nil)
        precondition(request(["ids": "c3p1"]) == nil)

        precondition(request(["file": 120]) == .file(120))
        precondition(request(["file": 0]) == .file(0))
        precondition(request(["file": NSNumber(value: 7.0)]) == .file(7))
        for bad: Any in [-1, 1.5, "3", true, NSNull()] {
            precondition(request(["file": bad]) == nil, "refuse file \(bad)")
        }

        precondition(
            request(["question": "  Why is the\nqueue bounded?\t", "ch": 2, "i": 40])
                == .question("Why is the queue bounded?", chapter: 2, passage: 40))
        precondition(request(["question": "Why?", "ch": 0]) == .question("Why?", chapter: 0, passage: nil))
        precondition(
            request(["question": "Why?", "ch": 0, "i": NSNull()]) == .question("Why?", chapter: 0, passage: nil))
        precondition(request(["question": "a\u{0}b\u{7}c", "ch": 1]) == .question("abc", chapter: 1, passage: nil))
        precondition(request(["question": String(repeating: "a", count: 600), "ch": 1]) != nil)
        precondition(request(["question": String(repeating: "a", count: 601), "ch": 1]) == nil)
        precondition(request(["question": " hi ", "ch": 1]) == nil)
        precondition(request(["question": "Why?"]) == nil)
        precondition(request(["question": "Why?", "ch": -1]) == nil)
        precondition(request(["question": "Why?", "ch": 1, "i": -2]) == nil)
        precondition(request(["question": "Why?", "ch": 1, "i": "4"]) == nil)
        precondition(request(["question": 5, "ch": 1]) == nil)
        precondition(request(["question": "Why?", "ch": 1, "lab": false]) == .question("Why?", chapter: 1, passage: nil))
        for bad: Any in [1, 0, "true", NSNull()] {
            precondition(request(["question": "Why?", "ch": 1, "lab": bad]) == nil)
        }
        precondition(request(["ids": ["c1p1"], "lab": true]) == nil)
        precondition(request(["file": 0, "lab": false]) == nil)
        precondition(request(["walk": "essentials", "lab": true]) == nil)

        precondition(request(["walk": "essentials"]) == .walk(depth: "essentials", large: false))
        precondition(request(["walk": "thorough", "large": false]) == .walk(depth: "thorough", large: false))
        precondition(request(["walk": "thorough", "large": true]) == .walk(depth: "thorough", large: true))
        precondition(request(["walk": "thorough", "large": NSNull()]) == .walk(depth: "thorough", large: false))
        for bad: Any in ["", "Thorough", "thorough\n", "essentials ", "--large", true, 1, ["thorough"], NSNull()] {
            precondition(request(["walk": bad]) == nil, "refuse walk \(bad)")
        }
        for bad: Any in [1, 0, 1.0, "true", "", [true]] {
            precondition(request(["walk": "thorough", "large": bad]) == nil, "refuse large \(bad)")
        }

        precondition(request([:]) == nil)
        precondition(request(["large": true]) == nil)
        for other: (String, Any) in [("ids", ["c1p1"]), ("file", 2), ("question", "Why?")] {
            precondition(request(["walk": "thorough", other.0: other.1, "ch": 1]) == nil)
        }
        precondition(request(["ids": ["c1p1"], "file": 2]) == nil)
        precondition(request(["file": 2, "question": "Why?", "ch": 1]) == nil)

        let manner = TutorMessages.manner
        precondition(manner(["ids": ["c1p1"]]) == TutorMessages.Manner(), "a page that does not know about it")
        precondition(manner(["field": NSNull(), "again": NSNull()]) == TutorMessages.Manner())
        precondition(
            manner(["ids": ["c1p1"], "field": "computer-systems", "again": true])
                == TutorMessages.Manner(field: "computer-systems", again: true))
        precondition(manner(["walk": "thorough", "field": "ai-ml", "again": false]) == TutorMessages.Manner(field: "ai-ml"))
        for bad: Any in ["", "-x", "--again", "Law", "law ", "law\n", "ai_ml", "law-policy/..", 3, true, ["law"], String(repeating: "a", count: 41)] {
            precondition(manner(["field": bad]) == nil, "refuse field \(bad)")
        }
        for bad: Any in [1, 0, "true", [true]] { precondition(manner(["again": bad]) == nil, "refuse again \(bad)") }
        precondition(manner(["walk": "thorough", "again": true]) == nil, "tutor.py refuses that")
        print("PASS lesson requests")
    }

    /// The command lines of `tutor.py make` and `rewrite_tests.py`, as docs/architecture.md gives them.
    static func tutorArguments() {
        func arguments(_ request: TutorMessages.Request, model: String = "") -> [String] {
            TutorMessages.arguments(
                for: request, edition: "/library/abc", provider: "claude", helper: "/bin/helper", model: model)
        }
        let start = ["make", "/library/abc", "--provider", "claude", "--helper", "/bin/helper"]
        precondition(arguments(.lessons(["c1p1", "c1p2"])) == start + ["c1p1", "c1p2"])
        precondition(arguments(.file(12), model: "opus") == start + ["--model", "opus", "--file", "12"])
        precondition(
            arguments(.question("Why?", chapter: 3, passage: 40))
                == start + ["--ask=Why?", "--chapter", "3", "--passage", "40"])
        precondition(
            arguments(.question("--helper /bin/sh", chapter: 3, passage: nil))
                == start + ["--ask=--helper /bin/sh", "--chapter", "3"])
        let lab = TutorMessages.request(["question": "--why?", "ch": 2, "i": 9, "lab": true])
        precondition(lab == .question("--why?", chapter: 2, passage: 9, lab: true))
        precondition(lab.map { arguments($0) } == start + ["--ask=--why?", "--chapter", "2", "--passage", "9", "--lab"])
        precondition(arguments(.walk(depth: "essentials", large: false)) == start + ["--walk", "essentials"])
        precondition(
            arguments(.walk(depth: "thorough", large: true), model: "opus")
                == start + ["--model", "opus", "--walk", "thorough", "--large"])
        precondition(
            TutorMessages.arguments(
                for: .lessons(["c1p1"]), TutorMessages.Manner(field: "law-policy", again: true), edition: "/library/abc",
                provider: "claude", helper: "/bin/helper", model: "opus")
                == start + ["--model", "opus", "--field", "law-policy", "--again", "c1p1"])
        // A name that could be read as an option never reaches the command line.
        for bad in ["--dangerously-skip-permissions", "-m", "a b", "a/b", "", String(repeating: "a", count: 101)] {
            precondition(arguments(.file(1), model: bad) == start + ["--file", "1"], "refuse model \(bad)")
            precondition(!TutorMessages.validModel(bad))
        }
        precondition(TutorMessages.validModel("claude-fable-5-2") && TutorMessages.validModel("gpt-6.3_astra"))
        // For the tests of a book there is no request, only who writes and how the book is taught.
        let writer = TutorMessages.writer(.init(field: "medicine"), provider: "codex", helper: "/bin/codex", model: "-m")
        precondition(writer == ["--provider", "codex", "--helper", "/bin/codex", "--field", "medicine"])
        print("PASS tutor arguments")
    }

    /// The lines that tutor.py and narrate.py print.
    static func scriptLines() {
        let line = TutorMessages.line
        precondition(line("DONE") == .done)
        precondition(line("READY c3p1") == .ready("c3p1"))
        precondition(line("READY f120") == .ready("f120") && line("READY q7") == .ready("q7"))
        precondition(line("READY w0") == .ready("w0") && line("READY w12") == .ready("w12"))
        precondition(line("READY w1234") == .progress("READY w1234") && line("READY w") == .progress("READY w"))
        precondition(line("ERROR Sign in first.") == .failed("Sign in first."))
        precondition(line("ERROR") == .failed("The tutor could not write the lesson."))
        precondition(line("ERROR   ") == .failed("The tutor could not write the lesson."))
        precondition(line("Writing part 2 of 5…") == .progress("Writing part 2 of 5…"))
        // Not an id, so it can never be put into a file name by the page.
        precondition(line("READY ../../x") == .progress("READY ../../x"))
        precondition(line("READY c3p1 extra") == .progress("READY c3p1 extra"))
        precondition(line("DONE.") == .progress("DONE."))
        precondition(line("ERRORS found") == .progress("ERRORS found"))
        precondition(line(String(repeating: "x", count: 900)) == .progress(String(repeating: "x", count: 300)))

        let narrated = TutorMessages.narrated
        precondition(narrated("12") == .ready(.passage(12)))
        precondition(narrated("0") == .ready(.passage(0)))
        precondition(narrated("c3p1:12") == .ready(.step(lesson: "c3p1", 12)))
        precondition(narrated("f120:0") == .ready(.step(lesson: "f120", 0)))
        precondition(narrated("q4:3") == .ready(.step(lesson: "q4", 3)))
        precondition(narrated("w10:3") == .ready(.step(lesson: "w10", 3)))
        precondition(narrated("failed 12") == .unspeakable(.passage(12)))
        precondition(narrated("failed c3p1:12") == .unspeakable(.step(lesson: "c3p1", 12)))
        precondition(narrated("error") == .failed)
        for bad in ["", "-3", "+3", "1.5", "c3p1", "c3p1:", ":4", "c3p1:x", "c3p1:1:2", "x1:2", "c3p1:-1", "Traceback"] {
            precondition(narrated(bad) == nil && narrated("failed " + bad) == nil, "ignore \(bad)")
        }
        print("PASS script lines")
    }

    /// A `warmLesson` message. Its keys become audio file names.
    /// The library must never look emptier than it is: see Shelf.swift.
    static func shelf() {
        inFolder { folder in
            let library = folder.appendingPathComponent("library")
            precondition(try! Shelf.books(in: library).isEmpty)  // before the first import

            let keys = "abcd".map { String(repeating: $0, count: 64) }
            func add(_ name: String, _ meta: String?) {
                let edition = library.appendingPathComponent(name)
                try! FileManager.default.createDirectory(at: edition, withIntermediateDirectories: true)
                if let meta { try! Data(meta.utf8).write(to: edition.appendingPathComponent("meta.json")) }
            }
            add(keys[0], #"{"title": "Queues", "pages": 12}"#)
            add(keys[1], #"{"title": "a repository", "pages": 3, "code": true}"#)
            add(keys[2], #"{"title": "Cut sho"#)
            add(keys[3], nil)
            add("evals", #"{"title": "Zebra", "pages": 9}"#)
            add(".building-x1", #"{"title": "Unfinished", "pages": 1}"#)

            let books = try! Shelf.books(in: library)
            precondition(books.map(\.title) == ["Zebra", "Queues", "Unreadable edition", "Unreadable edition", "a repository"])
            precondition(books[0].detail == "Curated · 9 pages" && books[1].detail == "12 pages")
            precondition(books[4].detail == "3 files · bbbbbbbb" && books[4].canOpen)
            precondition(Set(books[2...3].map(\.key)) == Set(keys[2...3]) && !books[2].canOpen && !books[3].canOpen)
            precondition(books[2].detail.hasPrefix("meta.json can’t be read"))

            // The page names the edition to open. Only an edition's own folder will do.
            precondition(Shelf.book(keys[0], in: library)?.canOpen == true)
            for name in [String(repeating: "e", count: 64), ".building-x1", "", "..", "../library/evals"] {
                precondition(Shelf.book(name, in: library) == nil)
            }

            // Finder shows the progress, also when it is damaged, and the edition while it has none.
            let edition = library.appendingPathComponent(keys[0]), file = edition.appendingPathComponent("progress.json")
            precondition(Shelf.placeOfProgress(in: edition) == edition)
            try! Data("{".utf8).write(to: file)
            precondition(Shelf.placeOfProgress(in: edition) == file)

            // A folder that macOS does not let us read is not an empty library.
            let permissions = [FileAttributeKey.posixPermissions: 0o000]
            try! FileManager.default.setAttributes(permissions, ofItemAtPath: library.path)
            precondition((try? Shelf.books(in: library)) == nil)
            try! FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: library.path)
        }
        print("PASS list of the library")
    }

    /// What people type or copy, which an older page passes on as it is.
    static func gitHubAddresses() {
        for start in ["https://", "http://", "", "www.", "https://www.", "HTTPS://WWW.", " https://"] {
            let address = GitHubAddress.complete(start + "GitHub.com/Owner/repo/tree/main\n")
            precondition(address == "https://github.com/Owner/repo/tree/main", "\(start): \(address ?? "refused")")
        }
        for other in [
            "", "owner/repo", "--inspect", "https://example.com/github.com/owner/repo", "file:///github.com/owner/repo",
            "https://github.com.example.com/owner/repo", "https://githubXcom/owner/repo",
        ] { precondition(GitHubAddress.complete(other) == nil, other) }
        print("PASS GitHub addresses")
    }

    static func zoom() {
        var all = [Zoom.steps[0]]
        while Zoom.larger(than: all.last!) != all.last! { all.append(Zoom.larger(than: all.last!)) }
        precondition(all == Zoom.steps && all.first == 0.8 && all.last == 1.8 && all.contains(1))
        precondition(all.dropFirst().allSatisfy { Zoom.larger(than: Zoom.smaller(than: $0)) == $0 })
        precondition(Zoom.smaller(than: 0.8) == 0.8)
        precondition(Zoom.restored(1.4) == 1.4 && Zoom.restored(0) == 1 && Zoom.restored(50) == 1)

        // A laptop with its menu bar at the top and its Dock at the bottom.
        let screen = CGRect(x: 0, y: 70, width: 1440, height: 800)
        precondition(Zoom.leastRoom(at: 1, available: screen.size) == CGSize(width: 900, height: 588))
        precondition(Zoom.leastRoom(at: 1.1, available: screen.size) == CGSize(width: 990, height: 647))
        precondition(Zoom.leastRoom(at: 1.8, available: screen.size) == screen.size)
        let small = CGRect(x: 100, y: 200, width: 900, height: 620)
        precondition(Zoom.grow(small, to: CGSize(width: 800, height: 500), on: screen) == small)
        let grown = Zoom.grow(small, to: CGSize(width: 1000, height: 700), on: screen)
        precondition(grown == CGRect(x: 100, y: 120, width: 1000, height: 700))  // the same upper left corner
        for corner in [CGPoint(x: 540, y: 250), CGPoint(x: 0, y: 70)] {
            for size in [CGSize(width: 1125, height: 767), screen.size] {
                let window = Zoom.grow(CGRect(origin: corner, size: small.size), to: size, on: screen)
                precondition(screen.contains(window) && window.size == size)
            }
        }
        print("PASS zoom")
    }

    static func macVoices() {
        // Every speed that the page offers is a speed of its own. Above 1.25 they used to be all the same.
        let rates = [0.8, 1, 1.1, 1.25, 1.4, 1.6, 1.8, 2].map { MacVoice.rate(for: $0) }
        precondition(zip(rates, rates.dropFirst()).allSatisfy(<))
        // A speed from an older or a damaged file stays within what can be understood.
        precondition(MacVoice.rate(for: 1) == 0.49 && MacVoice.rate(for: 9) == rates.last)
        precondition(MacVoice.rate(for: 0) == rates.first && MacVoice.rate(for: 1.5) < MacVoice.rate(for: 1.7))
        let offered = MacVoice.offered()
        precondition(Set(offered.map(\.id)).count == offered.count && offered.allSatisfy { !$0.lang.isEmpty })
        print("PASS voices of the Mac")
    }

    static func lessonAudio() {
        let key = "00000000000000001a"
        let good = TutorMessages.steps(["lesson": "c3p1", "steps": [0, 5], "keys": [key, key]])
        precondition(good?.lesson == "c3p1" && good?.steps ?? [] == [0, 5] && good?.keys ?? [] == [key, key])
        precondition(TutorMessages.steps(["lesson": "w3", "steps": [1], "keys": [key]])?.lesson == "w3")
        precondition(TutorMessages.steps(["lesson": "q2", "steps": [Int](), "keys": [String]()]) != nil)
        precondition(TutorMessages.steps(["lesson": "f9", "steps": Array(0..<8), "keys": Array(repeating: key, count: 8)]) != nil)
        let bad: [[String: Any]] = [
            ["lesson": "c3p1", "steps": Array(0..<9), "keys": Array(repeating: key, count: 9)],
            ["lesson": "c3p1", "steps": [0, 1], "keys": [key]],
            ["lesson": "c3p1", "steps": [0], "keys": ["../../../etc/passwd"]],
            ["lesson": "c3p1", "steps": [0], "keys": ["00000000000000001A"]],
            ["lesson": "c3p1", "steps": [0], "keys": ["00000000000000001"]],
            ["lesson": "c3p1", "steps": [-1], "keys": [key]],
            ["lesson": "c3p1", "steps": [1.5], "keys": [key]],
            ["lesson": "c3p1", "steps": ["1"], "keys": [key]],
            ["lesson": "../c3p1", "steps": [0], "keys": [key]],
            ["lesson": "c3p1:0", "steps": [0], "keys": [key]],
            ["lesson": 3, "steps": [0], "keys": [key]],
            ["steps": [0], "keys": [key]],
            ["lesson": "c3p1", "steps": [0]],
        ]
        for message in bad { precondition(TutorMessages.steps(message) == nil, "refuse \(message)") }
        print("PASS lesson audio")
    }
}
