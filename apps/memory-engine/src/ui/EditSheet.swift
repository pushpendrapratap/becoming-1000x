// The sheet for adding a source, writing a quick note, correcting a passage or, with the help
// of SourceReader.swift, reading the original.
import SwiftUI

struct EditSheet: View {
    let mode: SheetKind
    let selected: Hit?
    let path: String
    @Binding var target: String
    @Binding var draft: String
    @Binding var failure: String
    /// "Discard your edits?" is showing.
    @LocalState private var confirm = false
    var changed: Bool {
        mode == .write ? !draft.isEmpty : mode == .correct && draft != (selected?.part.correction ?? "")
    }
    let submit: (String, String) -> Void
    @FocusState var writing: Bool
    @Environment(\.dismiss) var dismiss
    var body: some View {
        if mode == .read, let h = selected {
            SourceReader(hit: h)
        } else {
            VStack(alignment: .leading, spacing: 16) {
                Text(
                    mode == .source ? "Add source" : mode == .correct ? "Correct this passage" : "Quick note"
                ).font(.title.bold())
                if mode != .correct {
                    TextField("Project", text: $target).textFieldStyle(.roundedBorder)
                }
                if mode == .source {
                    Text(verbatim: path).textSelection(.enabled)
                    Text(
                        "For folders, supported files in subfolders and future additions are included. Select only local material free of secrets. Common credential names, hidden files and links are skipped. Embedded secrets can still be indexed."
                    ).foregroundStyle(.secondary)
                } else {
                    if mode == .correct {
                        Text("Saved alongside the quote until the file changes or is removed. Clear to undo.")
                            .foregroundStyle(.secondary)
                    }
                    TextEditor(text: $draft).font(.body).focused($writing).padding(8).frame(height: 145)
                        .background(.white, in: RoundedRectangle(cornerRadius: 10))
                        .onAppear { writing = true }
                }
                if !failure.isEmpty {
                    Label(failure, systemImage: "exclamationmark.triangle").foregroundStyle(.red)
                        .textSelection(.enabled)
                }
                HStack {
                    Button("Cancel") { if changed { confirm = true } else { dismiss() } }.keyboardShortcut(
                        .cancelAction)
                    Spacer()
                    Button(!failure.isEmpty ? "Try again" : mode == .source ? "Index source" : "Save  ⌘↩") {
                        submit(target, draft)
                    }
                    .buttonStyle(
                        .borderedProminent
                    ).keyboardShortcut(.return, modifiers: mode == .source ? [] : .command)
                    .disabled(
                        (mode != .correct && target.trim.isEmpty) || (mode == .write && draft.trim.isEmpty))
                }
            }.padding(24).frame(width: 485).background(paper)
                .interactiveDismissDisabled(changed)
                .alert("Discard your edits?", isPresented: $confirm) {
                    Button("Keep editing", role: .cancel) {}
                    Button("Discard", role: .destructive) { dismiss() }
                }
        }
    }
}
