// Entry point. Starts the menu-bar app, or runs one command-line check and exits.
// The menu bar and window are in AppDelegate.swift.

import AppKit

@main struct Main {
    /// Command-line use, without any window:
    ///
    ///     VoiceToWork --test                 check the draft rules and the Inbox file
    ///     VoiceToWork --bench  FILE...       transcribe and draft, automatic language
    ///     VoiceToWork --english FILE...      the same with the small English model
    ///     VoiceToWork --polish FILE...       --bench plus an Apple Intelligence rewrite
    ///
    /// `--ui-test FOLDER` is different: it starts the real app. See ScreenTest.swift.
    @MainActor static func main() {
        let args = CommandLine.arguments
        if args.count > 1 && ["--bench", "--polish", "--english", "--test"].contains(args[1]) {
            Task {
                do {
                    if args[1] == "--test" {
                        try RuleTests.run()
                    } else {
                        try await Bench.run(
                            Array(args.dropFirst(2)), polish: args[1] == "--polish",
                            language: args[1] == "--english" ? "en" : "auto")
                    }
                    exit(0)
                } catch {
                    print(error)
                    exit(1)
                }
            }
            RunLoop.main.run()
            return
        }
        // Two copies would fight over the shortcuts and the Inbox, so bring the first one forward instead.
        let app = NSApplication.shared
        if let id = Bundle.main.bundleIdentifier,
            let other = NSRunningApplication.runningApplications(withBundleIdentifier: id).first(where: {
                $0.processIdentifier != getpid()
            })
        {
            other.activate()
            return
        }
        let delegate = AppDelegate()
        app.delegate = delegate
        app.setActivationPolicy(.accessory)
        withExtendedLifetime(delegate) { app.run() }
    }
}
