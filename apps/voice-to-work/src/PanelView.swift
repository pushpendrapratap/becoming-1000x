// Everything visible in the panel: one property for each page (home, recorder, review, settings, inbox).
// Views only show the state in AppModel.swift and call its functions. No decisions are made here.

import AppKit
import SwiftUI

// The three colors of the app. Everything else is white with some transparency.
let mint = Color(red: 0.52, green: 0.93, blue: 0.77)
let ink = Color(red: 0.055, green: 0.105, blue: 0.108)
let subdued = Color.white.opacity(0.66)

/// The rounded button. `primary` is the filled one, used once on each page.
struct Chip: ButtonStyle {
    var primary = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.system(size: 13, weight: .semibold)).padding(.horizontal, 13).frame(
            height: 34
        )
        .foregroundStyle(primary ? ink : Color.white)
        .background(primary ? mint : Color.white.opacity(0.09), in: RoundedRectangle(cornerRadius: 10))
        .opacity(configuration.isPressed ? 0.6 : 1)
    }
}

/// The same as writing `@State`. In recent SDKs `@State` is a macro, and its compiler plugin comes only
/// with the full Xcode. Naming the property wrapper type directly keeps the app buildable with the
/// Command Line Tools alone.
typealias VoiceState<T> = SwiftUI.State<T>

struct PanelView: View {
    @ObservedObject var model: AppModel
    /// The recorder is asking whether to throw the recording away.
    @VoiceState private var discard = false
    // Saved in UserDefaults as soon as they change. AppModel reads the same two keys.
    @AppStorage("lang") var lang = "auto"
    @AppStorage("words") var words = Vocabulary.initial

    var body: some View {
        VStack(spacing: 16) {
            if model.page == .listen {
                recorder
            } else {
                header
                switch model.page {
                case .home: home
                case .settings: settings
                case .review: review
                case .inbox: inbox
                case .listen: EmptyView()
                }
            }
        }.padding(model.page == .listen ? 16 : 22)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .foregroundStyle(Color.white).buttonStyle(.plain).tint(mint)
            .background(
                LinearGradient(
                    colors: [
                        Color(red: 0.108, green: 0.169, blue: 0.178),
                        Color(red: 0.071, green: 0.087, blue: 0.11),
                    ], startPoint: .topLeading, endPoint: .bottomTrailing)
            )
            .clipShape(RoundedRectangle(cornerRadius: 22)).overlay(
                RoundedRectangle(cornerRadius: 22).stroke(.white.opacity(0.14))
            )
            .environment(\.colorScheme, .dark)
    }

    // MARK: Shared pieces

    /// A small button with only an icon. The title is its tooltip and VoiceOver label.
    func tool(_ icon: String, _ title: String, _ act: @escaping () -> Void) -> some View {
        Button(action: act) {
            Image(systemName: icon).frame(width: 30, height: 30).contentShape(Rectangle())
        }.help(title).accessibilityLabel(title)
    }

    func caption(_ label: String) -> some View {
        Text(label.uppercased()).font(.system(size: 10, weight: .bold)).tracking(1.35).foregroundStyle(
            mint
        ).frame(maxWidth: .infinity, alignment: .leading)
    }

    /// One of the large rows on the home page, with its shortcut on the right.
    func row(_ symbol: String, _ title: String, _ keys: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: symbol).frame(width: 19).foregroundStyle(mint)
                Text(title).font(.system(size: 14, weight: .medium)).lineLimit(1).truncationMode(.middle)
                Spacer()
                Text(keys).font(.system(size: 13, weight: .medium, design: .rounded)).foregroundStyle(
                    .white.opacity(0.88)
                ).padding(.vertical, 4).padding(.horizontal, 9).background(
                    .white.opacity(0.08), in: RoundedRectangle(cornerRadius: 6))
            }.frame(minHeight: 32).contentShape(Rectangle())
        }.buttonStyle(.borderless).accessibilityLabel(title).accessibilityHint(keys)
    }

    var header: some View {
        HStack(spacing: 7) {
            Button {
                model.go(.home)
            } label: {
                HStack(spacing: 9) {
                    Image(systemName: "waveform").font(.system(size: 19, weight: .bold)).foregroundStyle(mint)
                    Text("Voice to Work").font(.system(size: 16, weight: .semibold, design: .rounded))
                }
            }
            Spacer()
            if model.page != .home { tool("house", "Home") { model.go(.home) } }
            if !model.output.isEmpty && model.page != .review {
                tool("doc.text", "Current draft") { model.go(.review) }
            }
            tool("tray", "Inbox") { model.go(.inbox) }
            tool("slider.horizontal.3", "Preferences") { model.go(.settings) }
            tool("xmark", "Close") { model.close() }.keyboardShortcut(.escape, modifiers: [])
        }
    }

    // MARK: Home

    var home: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                VStack(alignment: .leading, spacing: 5) {
                    Text("What’s on your mind?").font(.system(size: 26, weight: .semibold, design: .rounded))
                    Text("Speak freely in Hindi, English or both.").foregroundStyle(subdued)
                }
                Spacer()
            }.padding(.top, 6)
            VStack(spacing: 9) {
                row("waveform", "Record and review", "⌃ ⌥ Space") { model.handle(.record) }
                row("bookmark", "Record a quick note to Inbox", "⌃ ⌥ I") { model.handle(.quickNote) }
                if let app = model.contextTarget, !app.isTerminated, let name = app.localizedName {
                    row("text.cursor", "Record with selection from " + name, "⌃ ⌥ ⇧ Space") {
                        guard !app.isTerminated else {
                            model.info = "Reopen the source app first."
                            return
                        }
                        model.begin(.withSelection, from: app)
                    }
                } else {
                    Text("In another app, press ⌃ ⌥ ⇧ Space to include its selection.")
                        .font(.callout).foregroundStyle(subdued).frame(
                            maxWidth: .infinity, alignment: .leading)
                }
            }.padding(16).background(.white.opacity(0.055), in: RoundedRectangle(cornerRadius: 15))
            HStack {
                caption("Output")
                Picker("", selection: $model.preferredMode) {
                    ForEach(Mode.allCases, id: \.self) { m in Text(m.rawValue).tag(m) }
                }.labelsHidden().pickerStyle(.menu).frame(width: 141)
                Image(systemName: "chevron.down").font(.caption2).foregroundStyle(mint).allowsHitTesting(
                    false)
            }
            ZStack(alignment: .topLeading) {
                if model.input.isEmpty {
                    Text("Or paste a rough thought here…").foregroundStyle(subdued).padding(.horizontal, 6)
                }
                TextEditor(text: $model.input).scrollContentBackground(.hidden).font(.system(size: 14))
            }.padding(10).background(.black.opacity(0.17), in: RoundedRectangle(cornerRadius: 11))
            if !model.info.isEmpty || !model.shortcutProblem.isEmpty {
                Text(model.shortcutProblem.isEmpty ? model.info : model.shortcutProblem).font(.callout)
                    .foregroundStyle(
                        .orange
                    ).lineLimit(3).help(model.info)
            }
            HStack {
                Button {
                    model.chooseFile()
                } label: {
                    Label("Import audio", systemImage: "waveform.badge.plus")
                }.buttonStyle(Chip())
                if !model.lastDraft.isEmpty {
                    Button("Previous draft") { model.review(model.lastDraft, .note, asDraft: true) }
                        .foregroundStyle(subdued)
                }
                Spacer()
                Button("Make draft") {
                    model.review(model.input, model.preferredMode)
                    model.input = ""
                }.buttonStyle(Chip(primary: true)).disabled(model.input.trimmed.isEmpty).keyboardShortcut(
                    .return, modifiers: .command)
            }
        }
    }

    // MARK: Recorder

    var recorder: some View {
        VStack(spacing: 10) {
            if discard {
                HStack {
                    Text(model.listening ? "Still recording" : "Still processing").font(.headline)
                    Spacer()
                    Button("Discard", role: .destructive) {
                        discard = false
                        model.cancel()
                    }.buttonStyle(Chip())
                    Button("Keep") { discard = false }.buttonStyle(Chip(primary: true))
                }
            } else {
                HStack(spacing: 9) {
                    if model.listening {
                        Button {
                            model.stop()
                        } label: {
                            Label("Finish", systemImage: "stop.fill")
                        }.buttonStyle(Chip(primary: true)).help("Finish recording")
                    } else {
                        ProgressView().controlSize(.small)
                    }
                    VStack(alignment: .leading, spacing: 3) {
                        Text(model.state).font(.headline)
                        if model.listening {
                            Text(model.started, style: .timer).monospacedDigit().foregroundStyle(subdued)
                        }
                    }.frame(minWidth: 95, alignment: .leading)
                    Spacer()
                    if model.listening {
                        HStack(spacing: 2) {
                            ForEach(0..<20, id: \.self) { i in
                                Capsule().fill(mint.opacity(0.3 + Double(i) / 60)).frame(
                                    width: 2, height: max(3, model.level[i + 20] * 34))
                            }
                        }
                    }
                    Button("Discard…") { discard = true }.buttonStyle(Chip())
                }
            }
            Text(
                !model.unavailable.isEmpty
                    ? model.unavailable
                    : model.transcript.isEmpty
                        ? (model.context.app.isEmpty
                            ? "On this Mac  ·  Press the shortcut again to finish"
                            : model.context.app + "  ·  Selection included")
                        : String(model.transcript.suffix(84))
            ).font(.system(size: 12)).foregroundStyle(subdued).lineLimit(2).frame(
                maxWidth: .infinity, alignment: .leading)
        }.onDisappear { discard = false }.onChange(of: model.listening) { discard = false }
    }

    // MARK: Review

    var review: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Menu {
                    ForEach(Mode.allCases, id: \.self) { m in Button(m.rawValue) { model.render(m) } }
                } label: {
                    HStack {
                        Label(model.draftMode.rawValue, systemImage: model.draftMode.symbol)
                        Image(systemName: "chevron.down").font(.caption2)
                    }
                }.frame(width: 145).disabled(model.rewriting).help("Rebuild from transcript")
                if !model.context.app.isEmpty {
                    Button(model.context.app) { model.preview.toggle() }.foregroundStyle(mint).popover(
                        isPresented: $model.preview
                    ) {
                        ScrollView {
                            Text(
                                model.context.selection.isEmpty ? model.unavailable : model.context.selection
                            )
                            .textSelection(.enabled).padding()
                        }.frame(width: 320, height: 180)
                    }
                }
                Spacer()
                Picker("", selection: $model.showRaw) {
                    Text("Draft").tag(false)
                    Text("Transcript").tag(true)
                }.pickerStyle(.segmented).labelsHidden().frame(width: 180).disabled(model.rewriting)
            }
            TextEditor(text: model.showRaw ? $model.transcript : $model.output)
                .font(.system(size: 15)).lineSpacing(4).scrollContentBackground(.hidden).padding(12)
                .background(.black.opacity(0.19), in: RoundedRectangle(cornerRadius: 13)).disabled(
                    model.rewriting)
            Text(model.unavailable.isEmpty ? model.info : model.unavailable + " · " + model.info).font(
                .callout
            ).foregroundStyle(subdued).lineLimit(2).help(model.info).textSelection(.enabled)
            HStack(spacing: 9) {
                if model.showRaw {
                    Button("Rebuild draft") { model.render(model.draftMode) }.buttonStyle(Chip())
                } else if model.rewriting {
                    ProgressView().controlSize(.small)
                    Button("Cancel rewrite") { model.cancel() }.buttonStyle(Chip())
                } else {
                    Button {
                        model.rewrite()
                    } label: {
                        if model.selection != nil && model.draftMode == .codex {
                            Image(systemName: "sparkles").accessibilityLabel("Refine")
                        } else {
                            Label("Refine", systemImage: "sparkles")
                        }
                    }.buttonStyle(Chip()).help("Rewrite from transcript using Apple Intelligence")
                    if !model.previous.isEmpty {
                        tool("arrow.uturn.backward", "Swap with previous draft") {
                            let temp = model.previous
                            model.previous = model.output
                            model.output = temp
                        }
                    }
                }
                Spacer()
                if model.selection != nil && !model.showRaw {
                    Button("Replace selection") {
                        if model.selection?.replace(model.output) == true {
                            model.close()
                        } else {
                            model.info = "Selection changed or isn't writable. Use Copy."
                        }
                    }.disabled(model.rewriting || model.output.isEmpty)
                }
                if model.draftMode == .codex && !model.showRaw {
                    Button(model.selection == nil ? "Copy & open Codex" : "Codex ↗") {
                        model.copy(toCodex: true)
                    }
                    .accessibilityLabel("Copy and open Codex")
                    .help("Copy and open Codex · ⇧⌘↩")
                    .keyboardShortcut(.return, modifiers: [.command, .shift]).disabled(model.rewriting)
                }
                tool("square.and.arrow.up", "Share draft with Memory or Chief") {
                    if let receipt = Handoff.compose(
                        origin: "Voice-to-Work", location: "Reviewed draft",
                        text: model.output, project: "Inbox", raw: model.transcript)
                    {
                        model.info = receipt
                    }
                }.disabled(model.rewriting || model.output.isEmpty || model.showRaw)
                if model.selection != nil {
                    tool("tray.and.arrow.down", "Save to Inbox") { _ = model.save() }.disabled(
                        model.rewriting)
                } else {
                    Button("Save") { _ = model.save() }.help("Save to Inbox").disabled(model.rewriting)
                }
                Button("Copy  ⌘↩") { model.copy() }.keyboardShortcut(.return, modifiers: .command)
                    .buttonStyle(Chip(primary: true)).disabled(model.rewriting)
            }
        }
    }

    // MARK: Preferences

    var settings: some View {
        VStack(alignment: .leading, spacing: 13) {
            caption("Spoken language")
            Picker("", selection: $lang) {
                Text("Automatic").tag("auto")
                Text("English · Fast").tag("en")
                Text("हिन्दी").tag("hi")
            }.labelsHidden().pickerStyle(.segmented)
            caption("Personal vocabulary")
            Text("One term per line. Use “heard phrase = replacement” for corrections.").foregroundStyle(
                subdued)
            TextEditor(text: $words).font(.body.monospaced()).scrollContentBackground(.hidden).padding(9)
                .background(.black.opacity(0.18), in: RoundedRectangle(cornerRadius: 12))
            caption("Privacy")
            Text(
                "Audio stays in memory. Only saved drafts and quick notes go to your local Inbox. The context shortcut reads the active app and selected text once."
            ).foregroundStyle(subdued).fixedSize(horizontal: false, vertical: true)
            HStack {
                Button("Accessibility settings") {
                    NSWorkspace.shared.open(
                        URL(
                            string:
                                "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
                        )!)
                }.buttonStyle(Chip())
                Spacer()
                Button("Done") { model.go(.home) }.buttonStyle(Chip(primary: true))
            }
        }
    }

    // MARK: Inbox

    var inbox: some View {
        VStack(alignment: .leading, spacing: 12) {
            caption("Local inbox")
            TextField("Search saved drafts", text: $model.filter).textFieldStyle(.roundedBorder)
            if model.entries.isEmpty {
                ContentUnavailableView(
                    "No saved notes", systemImage: "tray",
                    description: Text("Press ⌃⌥I to capture a thought without leaving your app."))
            } else {
                ScrollView {
                    LazyVStack(spacing: 9) {
                        ForEach(
                            model.entries.filter {
                                model.filter.isEmpty || $0.body.localizedCaseInsensitiveContains(model.filter)
                            }
                        ) { item in
                            HStack {
                                Button {
                                    model.review(item.body, item.mode, asDraft: true)
                                } label: {
                                    VStack(alignment: .leading, spacing: 7) {
                                        HStack {
                                            Text(item.mode.rawValue).foregroundStyle(mint)
                                            Text(item.date, style: .date)
                                            Text(item.date, style: .time)
                                        }.font(.caption)
                                        Text(item.body).lineLimit(2).multilineTextAlignment(.leading)
                                    }.frame(maxWidth: .infinity, alignment: .leading)
                                }
                                tool("trash", "Delete") { model.pendingRemove = item }
                            }.padding(12).background(
                                .white.opacity(0.06), in: RoundedRectangle(cornerRadius: 12))
                        }
                    }
                }
            }
        }.alert(
            "Delete saved draft?",
            isPresented: Binding(
                get: { model.pendingRemove != nil }, set: { if !$0 { model.pendingRemove = nil } }),
            presenting: model.pendingRemove
        ) { item in
            Button("Delete", role: .destructive) { model.remove(item) }
            Button("Cancel", role: .cancel) {}
        }
    }
}
