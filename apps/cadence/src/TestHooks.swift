#if UITEST
    import AppKit
    import WebKit

    /// Compiled only into the UI test program built by tests/ui/run.sh.
    ///
    /// CADENCE_TEST names a script in tests/ui/. It is injected into every page and drives the
    /// real interface. It prints with `report` and ends the program with `done`.
    extension ReaderWindow {
        func addTestScript(to config: WKWebViewConfiguration) {
            let name = ProcessInfo.processInfo.environment["CADENCE_TEST"]!
            let file = Locations.home.appendingPathComponent("tests/ui/" + name + ".js")
            config.userContentController.addUserScript(
                WKUserScript(
                    source: try! String(contentsOf: file, encoding: .utf8), injectionTime: .atDocumentEnd,
                    forMainFrameOnly: true))
            // A stuck test must not leave a window open.
            DispatchQueue.main.asyncAfter(deadline: .now() + 150) { [weak self] in self?.endTest() }
        }

        /// The app does not quit while a settings sheet is open, so those are closed first.
        private func endTest() {
            for window in app.readers.map(\.window) {
                if let sheet = window.attachedSheet { window.endSheet(sheet, returnCode: .alertSecondButtonReturn) }
            }
            NSApp.terminate(nil)
        }

        func handleTestMessage(_ op: String, _ data: [String: Any]) -> Bool {
            let build = Locations.home.appendingPathComponent("build")
            switch op {
            case "report":
                print(data["value"] ?? "")
                fflush(stdout)
            case "importFixture":
                importSource(
                    Locations.home.appendingPathComponent(
                        data["repository"] as? Bool == true ? "fixture-repo" : "fixture.pdf",
                        isDirectory: data["repository"] as? Bool == true))
            case "transcribeFixture":
                // Stands in for the microphone.
                cancelOral()
                oralToken = data["token"] as! Int
                let copy = build.appendingPathComponent("answer-copy.wav")
                try? FileManager.default.removeItem(at: copy)
                try! FileManager.default.copyItem(at: build.appendingPathComponent("answer.wav"), to: copy)
                recordingURL = copy
                transcribe(copy, oralToken)
            case "snap":
                guard let name = data["name"] as? String else { return true }
                view.takeSnapshot(with: nil) { image, _ in
                    if let tiff = image?.tiffRepresentation,
                        let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:])
                    {
                        try? png.write(to: build.appendingPathComponent(name + ".png"))
                    }
                }
            case "snapSheet":
                // A settings sheet is not part of the page, so `snap` cannot see it.
                guard let name = data["name"] as? String, let content = window.attachedSheet?.contentView,
                    let image = content.bitmapImageRepForCachingDisplay(in: content.bounds)
                else { return true }
                content.cacheDisplay(in: content.bounds, to: image)
                try? image.representation(using: .png, properties: [:])?.write(
                    to: build.appendingPathComponent(name + ".png"))
            case "closeSheet":
                if let sheet = window.attachedSheet { window.endSheet(sheet, returnCode: .alertSecondButtonReturn) }
            case "newWindow":
                // Sent as the menu sends it, without a target, to check that it arrives.
                NSApp.sendAction(#selector(AppController.newWindow), to: nil, from: nil)
            case "menuTarget":
                // Menu commands name no target. The window in front must be the one that gets them.
                // Nothing is in front while another app is active, and then there is nothing to check.
                guard window.isMainWindow else { return true }
                let target = NSApp.target(forAction: #selector(choosePDF), to: nil, from: nil) as AnyObject?
                print((target === self ? "PASS" : "FAIL") + " menu commands go to the window in front")
                fflush(stdout)
            case "closeWindow": window.performClose(nil)
            case "done": endTest()
            default: return false
            }
            return true
        }
    }
#endif
