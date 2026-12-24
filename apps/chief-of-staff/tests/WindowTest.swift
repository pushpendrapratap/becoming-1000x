import Cocoa
import WebKit

/// Drives the real window. Compiled only by `test.sh window`, together with src/ and -D UITEST.
///
/// CHIEF_TEST names the phase: "first" and "restart" check that work survives a relaunch, and
/// "small" uses a smaller window. The clicks and checks are in window-walkthrough.js.
/// Each phase saves a picture before and after in ./work/ and exits with 0 on success.
extension App {
    // Named explicitly, because Swift does not infer the Objective-C name across files.
    @objc(webView:didFinishNavigation:)
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard let phase = testPhase, ["first", "restart", "small"].contains(phase) else { return }
        if phase == "small" { window.setContentSize(NSSize(width: 960, height: 670)) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.65) {
            self.snapshot(phase) {
                let file = Bundle.main.url(forResource: "window-walkthrough", withExtension: "js")!
                let script = try! String(contentsOf: file, encoding: .utf8)
                self.web.evaluateJavaScript("(()=>{const phase='\(phase)';\(script)\n})()") { value, error in
                    print(value ?? String(describing: error))
                    let passed = error == nil && (value as? String)?.hasPrefix("PASS") == true
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                        self.snapshot(phase + "-end") { exit(passed ? 0 : 1) }
                    }
                }
            }
        }
    }

    private func snapshot(_ name: String, done: @escaping () -> Void) {
        web.takeSnapshot(with: nil) { image, _ in
            if let tiff = image?.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff),
                let png = bitmap.representation(using: .png, properties: [:])
            {
                try? png.write(to: self.scratch.appendingPathComponent(name + ".png"))
            }
            done()
        }
    }
}
