// The shared inbox: messages that Cadence, Voice-to-Work, Chief of Staff and Overnight sent
// here. The user keeps or discards each one. The message format is in shared/Handoff.swift.
import SwiftUI

extension MainView {
    func refreshCount() {
        sharedCount = (try? Handoff.count("memory")) ?? 0
    }

    func reviewShared() {
        guard loaded && !busy && !demo else { return }
        do {
            sharedRows = try Handoff.pending("memory")
            sharedCount = try Handoff.count("memory")
            sharedWarning =
                sharedCount > sharedRows.count
                ? "Some items could not be read. They remain in the Shared inbox folder." : ""
            reviewing = true
        } catch { message = error.localizedDescription }
    }

    /// Saves a kept message in the library before removing it from the inbox, so a failure in
    /// between can cause a retry but never a loss.
    func resolve(_ row: Handoff, keep: Bool) {
        do {
            if keep {
                var next = lib
                try next.keepShared(row)
                try commit(next)
                try Handoff.acknowledge("memory", row.id)
                if asked.isEmpty { select(row.project) } else { search() }
            } else {
                try Handoff.discard("memory", row.id)
            }
            sharedRows.removeAll { $0.id == row.id }
            refreshCount()
        } catch { sharedWarning = error.localizedDescription }
    }

    var sharedList: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Text("Shared inbox").font(.title.bold())
                Spacer()
                Button("Refresh") { reviewShared() }
                Button("Done") { reviewing = false }.keyboardShortcut(.cancelAction)
            }
            Text("Only items you keep become searchable.").foregroundStyle(.secondary)
            if !sharedWarning.isEmpty {
                Label(sharedWarning, systemImage: "exclamationmark.triangle").foregroundStyle(ink)
            }
            if sharedRows.isEmpty {
                Text(
                    "No items to review. Share a passage from Cadence, a voice draft or a decision from Chief."
                )
            }
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    ForEach(sharedRows, id: \.id) { row in
                        VStack(alignment: .leading, spacing: 10) {
                            Text(verbatim: row.origin + " · " + String(row.date.prefix(10))).bold()
                            if let run = row.runID, lib.docs.contains(where: { $0.sharedRun == run }) {
                                Label(
                                    "This run is already in Memory. Keep only if you want another copy.",
                                    systemImage: "doc.on.doc")
                            }
                            if !row.links.isEmpty {
                                Text("Cadence · " + String(row.links.count) + " linked source(s)").font(
                                    .caption)
                            }
                            Text(verbatim: row.location).foregroundStyle(.secondary)
                            Text(verbatim: row.text).textSelection(.enabled).fixedSize(
                                horizontal: false, vertical: true)
                            HStack {
                                Button("Move to Trash", role: .destructive) { resolve(row, keep: false) }
                                Spacer()
                                Button("Keep in " + row.project) { resolve(row, keep: true) }.buttonStyle(
                                    .borderedProminent)
                            }
                        }.panel()
                    }
                }
            }
        }.padding(24).frame(width: 600, height: 510).background(paper).tint(ocean).preferredColorScheme(
            .light)
    }
}
