// Starts the app and holds what every view shares: colours, two small view helpers, the
// demo questions and the place where the library is saved.
import SwiftUI

/// Stands in for `@State`. In current macOS SDKs `@State` is a macro whose plugin ships only
/// with Xcode, so it does not compile with the Command Line Tools. This alias names the
/// property wrapper behind it, which does. Use `@LocalState` in every view.
typealias LocalState<T> = SwiftUI.State<T>

let ocean = Color(red: 0.035, green: 0.40, blue: 0.36)
let paper = Color(red: 0.977, green: 0.976, blue: 0.96)
let ink = Color(red: 0.1, green: 0.17, blue: 0.20)

/// The personal library is saved beside the app, so moving the app without this folder starts
/// an empty library. ".noindex" keeps Spotlight out of it.
let storeDir = Bundle.main.bundleURL.deletingLastPathComponent().appendingPathComponent(
    ".Memory.noindex")
let storeURL = storeDir.appendingPathComponent("Library.plist")

/// Project and question on the demo's start page. The notes are in resources/demo.
let samples = [
    ("Puppet Tour", "What time does the final performance at Thornley Hall begin?"),
    ("Puppet Tour", "Who filled in when one of our performers got sick and could not speak?"),
    ("Atlas", "Why did we abandon the faster indexing approach, and did we ever fix it?"),
    ("Reading", "What was that trick for making long technical books easier to finish?"),
    ("Reading", "How do I remember what I studied tomorrow?"),
    ("Orchard", "Is the north irrigation valve open?"),
    ("Atlas", "Who approved the indexing budget?"),
]

@main struct MemoryEngineApp: App {
    var body: some Scene {
        Window("Personal Memory Engine", id: "memory") {
            MainView().frame(minWidth: 900, minHeight: 610).preferredColorScheme(.light).tint(ocean)
        }.defaultSize(width: 1080, height: 740).commands { CommandGroup(replacing: .newItem) {} }
    }
}

func heading(_ s: String) -> some View {
    Text(s.uppercased()).font(.system(size: 11, weight: .bold)).tracking(1.3).foregroundStyle(ocean)
}

extension View {
    /// White rounded card.
    func panel() -> some View {
        self.padding(18).frame(maxWidth: .infinity, alignment: .leading).background(
            .white, in: RoundedRectangle(cornerRadius: 14)
        )
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(.black.opacity(0.075)))
    }
}
