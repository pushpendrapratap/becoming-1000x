// The main window: its state and its overall layout. The parts live in extensions:
//   MainView+Actions.swift       everything that changes state: search, import, save, demo
//   MainView+Navigation.swift    left column, search field, start page
//   MainView+Results.swift       answers and their quotes
//   MainView+Sources.swift       list of indexed files, forget and exclude
//   MainView+SharedInbox.swift   messages from the other apps
import SwiftUI

/// Which sheet is open, and what it is about.
struct Presentation: Identifiable {
    /// The path being added, for `.source`.
    var sourcePath: String
    var mode: SheetKind
    /// The passage being read or corrected.
    var selected: Hit?
    var id: String { mode.rawValue }
}

enum SheetKind: String, Identifiable {
    case write  // new quick note
    case source  // confirm a file or folder to index
    case read  // show the original document
    case correct  // annotate a passage
    var id: String { rawValue }
}

struct MainView: View {
    enum SearchMode: String, CaseIterable {
        case checked = "Checked"
        case semantic = "Semantic 2.0"
        case classic = "Classic"
        case keywords = "Keywords"
    }

    // Library. `commit` in MainView+Actions.swift is the only place that replaces and saves it.
    @LocalState var lib = Library()
    /// The demo uses its own library, which is never saved.
    @LocalState var demo = false
    /// False until the library was read. The window stays disabled, so a library that cannot be
    /// read is never overwritten by an empty one.
    @LocalState var loaded = false
    /// Files are being indexed.
    @LocalState var busy = false
    @LocalState var started = false

    // What is on screen.
    /// Selected project. Empty means all projects.
    @LocalState var project = "Inbox"
    /// The Sources page is open.
    @LocalState var manage = false
    /// Error or receipt shown above the search field.
    @LocalState var message = ""
    @FocusState var focused: Bool

    // Search. `query` is the text being typed, `asked` the question being answered.
    @LocalState var query = ""
    @LocalState var asked = ""
    @LocalState var mode = SearchMode.checked
    @LocalState var answer: Answer?
    /// Why Checked withdrew the answer.
    @LocalState var evidenceNote: String?
    @LocalState var copied = false
    /// The running search, and an ID to recognize results that arrive too late.
    @LocalState var pending: Task<CheckedAnswer, Never>?
    @LocalState var ticket = UUID()

    // Sheets and the remove alert.
    @LocalState var modal: Presentation?
    @LocalState var active: Hit?
    @LocalState var path = ""
    @LocalState var target = ""
    @LocalState var draft = ""
    @LocalState var saveError = ""
    @LocalState var removal: Root?

    // Shared inbox.
    @LocalState var reviewing = false
    @LocalState var sharedRows: [Handoff] = []
    @LocalState var sharedCount = 0
    @LocalState var sharedWarning = ""

    var keywords: Bool { mode == .keywords }
    var scope: String? { project.isEmpty ? nil : project }
    var projects: [String] { Set(lib.projects + ["Inbox"]).sorted() }
    var visible: [Source] { lib.docs.filter { scope == nil || $0.project == project } }

    var body: some View {
        HStack(spacing: 0) {
            rail.disabled(busy)
            VStack(alignment: .leading, spacing: 19) {
                HStack {
                    heading(
                        demo
                            ? "Disposable demo  /  Leave demo to review shared items"
                            : "Personal library  /  on this Mac")
                    Spacer()
                    if demo {
                        Button("Load sample exports") { loadSamples() }.help(
                            "Import three example JSON records into this demo and reopen the Atlas handoff")
                    } else {
                        Button {
                            add()
                        } label: {
                            Label("Add source…", systemImage: "plus")
                        }.keyboardShortcut("o")
                    }
                }.disabled(busy)
                HStack {
                    Text(manage ? "Sources" : scope ?? "All projects").font(
                        .system(size: 33, weight: .semibold, design: .serif)
                    ).lineLimit(1)
                    Spacer()
                    if !manage && scope != nil {
                        Button {
                            ask("Where did I leave off?")
                        } label: {
                            Label("Where did I leave off?", systemImage: "clock.arrow.circlepath")
                        }.keyboardShortcut("j").controlSize(.large)
                    }
                }
                if !message.isEmpty { Text(message).foregroundStyle(.red).textSelection(.enabled) }
                if !manage { searchBar }
                if busy {
                    ProgressView(
                        lib.docs.isEmpty
                            ? "Checking selected sources…"
                            : "Updating sources · search uses the last saved index"
                    )
                    .frame(maxWidth: .infinity)
                }
                if pending != nil && !manage {
                    ProgressView("Checking local evidence…").frame(maxWidth: .infinity)
                    Spacer()
                } else if !busy || (!manage && answer != nil) {
                    ScrollView {
                        Group { if manage { sources } else if let a = answer { results(a) } else { welcome } }
                            .padding(.vertical, 3).padding(.trailing, 6)
                    }.id(asked + project + String(manage))
                }
                HStack {
                    Text("⌘K  Search      ⌘N  Note      ⌘J  Handoff      ⌘L  Sources      ⌘R  Refresh").font(
                        .callout
                    ).foregroundStyle(.secondary)
                    Spacer()
                    // Practically invisible. It exists for its keyboard shortcut.
                    Button("Focus search") {
                        manage = false
                        focused = true
                    }.keyboardShortcut("k").frame(width: 1, height: 1).opacity(0.01)
                }
            }.padding(30).frame(maxWidth: .infinity, maxHeight: .infinity).background(paper)
        }.foregroundStyle(ink).disabled(!loaded)
            .onAppear {
                if !started {
                    started = true
                    refreshCount()
                    switchMode(false)
                    focused = true
                }
            }
            .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) {
                _ in
                if !demo { refreshCount() }
            }
            .sheet(isPresented: $reviewing) { sharedList }
            .sheet(
                item: $modal,
                onDismiss: {
                    active = nil
                    draft = ""
                    path = ""
                    target = ""
                }
            ) { item in
                EditSheet(
                    mode: item.mode, selected: item.selected, path: item.sourcePath, target: $target,
                    draft: $draft, failure: $saveError,
                    submit: { t, d in save(item.mode, item.sourcePath, item.selected, t, d) }
                ).preferredColorScheme(.light).tint(ocean)
            }
            .alert(
                "Remove from this library?",
                isPresented: Binding(get: { removal != nil }, set: { if !$0 { removal = nil } }),
                presenting: removal
            ) { r in
                Button("Cancel", role: .cancel) {}
                Button("Remove", role: .destructive) {
                    var n = lib
                    if let d = n.docs.first(where: { $0.path == r.path }) {
                        n.exclude(d)
                    } else {
                        n.forget(r.path)
                    }
                    do {
                        try commit(n)
                        clear()
                        if !projects.contains(project) { project = "Inbox" }
                    } catch { message = error.localizedDescription }
                }
            } message: { r in
                Text(
                    "Remove \(r.project) and its indexed passages and corrections. External files stay intact. Quick notes are deleted. Separate copies may still match."
                )
            }
    }
}
