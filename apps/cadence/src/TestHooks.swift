#if UITEST
    import AppKit
    import WebKit

    /// Compiled only into the UI test program built by tests/ui/run.sh.
    ///
    /// CADENCE_TEST names a script in tests/ui/. It is injected into every page after sheets.js and drives the
    /// real interface. It prints with `report` and ends the program with `done`.
    extension ReaderWindow {
        func prepareTest(_ web: WKWebView) {
            // While the screen is locked or another window lies on top, WebKit hardly draws a page or runs its timers.
            // Here every page counts as seen, so that a test does not depend on what is on your screen.
            web.setValue(false, forKey: "windowOcclusionDetectionEnabled")
            let name = ProcessInfo.processInfo.environment["CADENCE_TEST"]!
            for script in ["sheets", name] {
                let file = Locations.home.appendingPathComponent("tests/ui/" + script + ".js")
                web.configuration.userContentController.addUserScript(
                    WKUserScript(
                        source: try! String(contentsOf: file, encoding: .utf8), injectionTime: .atDocumentEnd,
                        forMainFrameOnly: true))
            }
            // A stuck test must not leave a window open.
            DispatchQueue.main.asyncAfter(deadline: .now() + 150) { [weak self] in self?.endTest() }
        }

        /// The app does not quit while a settings sheet is open, and asks while lessons are being written.
        /// Both are ended first.
        private func endTest() {
            app.stopTutor()
            for window in app.readers.map(\.window) {
                if let sheet = window.attachedSheet { window.endSheet(sheet, returnCode: .alertSecondButtonReturn) }
            }
            NSApp.terminate(nil)
        }

        /// Every view of one kind in the open sheet, in no particular order.
        private func sheetViews<Kind: NSView>(_ kind: Kind.Type) -> [Kind] {
            func inside(_ view: NSView) -> [NSView] { view.subviews.flatMap { [$0] + inside($0) } }
            return (window.attachedSheet?.contentView).map(inside)?.compactMap { $0 as? Kind } ?? []
        }

        private struct Sheet: Encodable {
            struct Menu: Encodable { let titles: [String], chosen: String, enabled: Bool }
            let texts: [String], buttons: [String], menus: [String: Menu]
        }

        /// What the open sheet says and offers. Nil while there is none.
        private func readSheet() -> Sheet? {
            guard window.attachedSheet != nil else { return nil }
            let menus = sheetViews(NSPopUpButton.self).map {
                ($0.accessibilityLabel() ?? "",
                    Sheet.Menu(titles: $0.itemTitles, chosen: $0.titleOfSelectedItem ?? "", enabled: $0.isEnabled))
            }
            return Sheet(
                texts: sheetViews(NSTextField.self).map(\.stringValue),
                buttons: sheetViews(NSButton.self).filter { !$0.isHidden && $0.isEnabled }.map(\.title),
                menus: Dictionary(menus, uniquingKeysWith: { first, _ in first }))
        }

        func handleTestMessage(_ op: String, _ data: [String: Any]) -> Bool {
            let build = Locations.home.appendingPathComponent("build")
            switch op {
            case "report":
                print(data["value"] ?? "")
                fflush(stdout)
            case "checkDamaged":
                // Complete the comparison before the page is allowed to request a reset.
                do {
                    let original = try Data(contentsOf: edition.appendingPathComponent("damaged-original"))
                    let saved = try Data(contentsOf: stateFile)
                    js("window.damageChecked(\(saved == original))")
                } catch {
                    print("FAIL could not compare damaged progress")
                    js("window.damageChecked(false)")
                }
            case "importFixture":
                // Straight to the importer. `offerFixture` asks about the repository first, as the app does.
                let isCode = data["repository"] as? Bool == true
                runImporter(
                    Locations.home.appendingPathComponent(isCode ? "fixture-repo" : "fixture.pdf").path,
                    code: isCode)
            case "offerFixture":
                importSource(Locations.home.appendingPathComponent("fixture-repo", isDirectory: true))
            case "readSheet": js("sheetRead(\(encoded(readSheet())))")
            case "chooseInSheet":
                // {menu, title}: as a click on that title in the menu with that label.
                let menu = sheetViews(NSPopUpButton.self).first {
                    $0.accessibilityLabel() == data["menu"] as? String
                }
                guard let menu, let title = data["title"] as? String else { return true }
                menu.selectItem(withTitle: title)
                menu.sendAction(menu.action, to: menu.target)
            case "chooseSegment":
                // {title}: as a click on that segment, in whichever control has it.
                for control in sheetViews(NSSegmentedControl.self) {
                    for segment in 0..<control.segmentCount
                    where control.label(forSegment: segment) == data["title"] as? String {
                        control.selectedSegment = segment
                        control.sendAction(control.action, to: control.target)
                    }
                }
            case "pressInSheet":
                sheetViews(NSButton.self).first { $0.title == data["button"] as? String }?.performClick(nil)
            case "readBanner":
                // What the line below the title bar says. Null while there is none.
                let texts = banner?.view.subviews.compactMap { $0 as? NSTextField }.map(\.stringValue)
                js("bannerRead(\(encoded(texts?.first)))")
            case "pressInBanner":
                let buttons = banner?.view.subviews.compactMap { $0 as? NSButton } ?? []
                buttons.first { $0.title == data["button"] as? String }?.performClick(nil)
            case "renameFixture":
                // {from, to}: in tests/ of the disposable copy. Then as if you came back from another app.
                let tests = Locations.home.appendingPathComponent("tests")
                guard let from = data["from"] as? String, let to = data["to"] as? String else { return true }
                do {
                    try FileManager.default.moveItem(
                        at: tests.appendingPathComponent(from), to: tests.appendingPathComponent(to))
                } catch { print("FAIL could not rename \(from): \(error)") }
                NotificationCenter.default.post(name: NSApplication.didBecomeActiveNotification, object: NSApp)
            case "transcribeFixture":
                // Stands in for the microphone.
                cancelOral()
                oralToken = data["token"] as! Int
                let copy = build.appendingPathComponent("answer-copy.wav")
                try? FileManager.default.removeItem(at: copy)
                try! FileManager.default.copyItem(at: build.appendingPathComponent("answer.wav"), to: copy)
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
            case "zoomIn": app.zoomIn()
            case "actualSize": app.actualSize()
            case "killPage":
                // As macOS does when memory runs out. Only WebKit itself knows which process runs this page.
                guard let page = view.value(forKey: "_webProcessIdentifier") as? pid_t, page > 0 else {
                    print("FAIL the page's process is not known")
                    return true
                }
                kill(page, SIGKILL)
            case "done": endTest()
            default: return false
            }
            return true
        }
    }
#endif
