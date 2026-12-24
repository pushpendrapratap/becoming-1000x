import Cocoa

/// Starts the app. It is in a file of its own so that tests can compile the rest of `src/`
/// with a different entry point.
@main struct ChiefMain {
    @MainActor static func main() {
        let app = NSApplication.shared
        let delegate = App()
        app.delegate = delegate
        // The window test must not take the keyboard or a place in the Dock.
        app.setActivationPolicy(delegate.testPhase == nil ? .regular : .accessory)
        withExtendedLifetime(delegate) { app.run() }
    }
}
