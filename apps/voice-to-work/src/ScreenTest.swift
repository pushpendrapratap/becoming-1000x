// The `--ui-test FOLDER` check: drives the real panel with a recorded clip instead of the microphone.
//
// FOLDER must contain mic.wav. Pictures of the app's own views are written there as PNG files.
// Exit code 0 means a recording went from the microphone queue to a correct draft and all
// shortcuts registered. Run it with `./test.sh screen`.

import AppKit

extension AppDelegate {
    func runScreenTest(folder: URL) {
        print("Hotkeys", hotKeys?.registered.count ?? 0)
        let sample =
            "Codex, add a retry button to the upload screen. Allow 5 retries. Actually, make that 3 retries. Add a test for timeouts."
        func capture(_ name: String) {
            let view = panel.contentView!
            view.layoutSubtreeIfNeeded()
            guard let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds) else { exit(1) }
            view.cacheDisplay(in: view.bounds, to: bitmap)
            try? bitmap.representation(using: .png, properties: [:])?.write(
                to: folder.appendingPathComponent(name + ".png"))
        }
        // The delays give SwiftUI time to draw each page before it is captured.
        capture("home")
        model.review(sample)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
            capture("review")
            self.model.go(.settings)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
                capture("settings")
                self.model.testAudio = folder.appendingPathComponent("mic.wav")
                self.model.handle(.record)
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) {
                    guard self.model.listening else { exit(1) }
                    capture("recorder")
                    self.model.handle(.record)
                }
                @MainActor func check() {
                    if self.model.busy {
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { check() }
                        return
                    }
                    print(self.model.page, self.model.draftMode, self.model.output, self.model.info)
                    let passed =
                        self.model.page == .review && self.model.draftMode == .codex
                        && self.model.output.contains("3 retries")
                        && self.hotKeys?.registered.count == Shortcut.allCases.count
                    exit(passed ? 0 : 1)
                }
                check()
            }
        }
    }
}
