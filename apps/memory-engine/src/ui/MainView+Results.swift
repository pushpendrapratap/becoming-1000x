// The answer to a question: heading, search mode menu, copy button and one card per quote.
import AppKit
import SwiftUI

extension MainView {
    /// One quote with its citation. `featured` is the first quote of an answer.
    func card(_ h: Hit, _ featured: Bool) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                heading(h.doc.sharedRun == nil ? h.part.kind : "Experiment verdict")
                Text(h.part.date).foregroundStyle(.secondary)
                if project.isEmpty { Text("·  " + h.doc.project).foregroundStyle(.secondary) }
                Spacer()
                if !demo {
                    Button("Send to Chief") {
                        if let receipt = Handoff.compose(
                            origin: "Personal Memory Engine",
                            location: String((h.part.origin ?? h.label).prefix(300)),
                            text: h.part.correction ?? h.part.text, project: h.doc.project,
                            moment: h.doc.sharedMoment, moments: h.doc.sharedMoments, runID: h.doc.sharedRun,
                            targets: ["chief"])
                        {
                            message = receipt
                        }
                    }.buttonStyle(.link).disabled(busy)
                }
                Button("Correct") {
                    active = h
                    draft = h.part.correction ?? ""
                    present(.correct, h)
                }.buttonStyle(.link).disabled(busy)
            }
            if let c = h.part.correction {
                Text("Your correction · " + c).fontWeight(.semibold).foregroundStyle(ocean)
            }
            if !demo {
                // Buttons back to where a shared passage came from.
                let links = h.doc.sharedMoments ?? h.doc.sharedMoment.map { [$0] } ?? []
                if !links.isEmpty || h.doc.sharedRun != nil {
                    ScrollView(.horizontal) {
                        HStack {
                            if let id = h.doc.sharedRun {
                                Button("Open report · " + id) {
                                    do {
                                        if !NSWorkspace.shared.open(try Handoff.report(id)) {
                                            message = "Unable to open report."
                                        }
                                    } catch { message = error.localizedDescription }
                                }
                            }
                            ForEach(Array(links.enumerated()), id: \.offset) { i, link in
                                let target =
                                    link.contains("/pdf/")
                                    ? "PDF p. " + String(link.split(separator: "/").last ?? "")
                                    : link.contains("/file/")
                                        ? "Code L" + String(link.split(separator: "/").last ?? "")
                                        : "Cadence " + String(i + 1)
                                Button(target) {
                                    if Handoff.validMoment(link), let url = URL(string: link),
                                        NSWorkspace.shared.open(url)
                                    {
                                        return
                                    }
                                    message = "Open Cadence once, then try again."
                                }
                            }
                        }
                    }
                }
            }
            if h.doc.note, let from = h.part.origin {
                Text(verbatim: from).font(.caption).foregroundStyle(.secondary)
            }
            Text(verbatim: h.part.text).font(
                .system(size: featured ? 18 : 15, design: featured ? .serif : .default)
            ).lineSpacing(4).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
            Button {
                active = h
                present(.read, active)
            } label: {
                Label(h.label, systemImage: "arrow.up.right.square").fontWeight(.medium)
            }.buttonStyle(.link)
        }.panel()
    }

    func results(_ a: Answer) -> some View {
        VStack(alignment: .leading, spacing: 13) {
            HStack {
                Text(
                    keywords
                        ? "Keyword matches"
                        : (a.certain && !a.resume && !a.conflict ? "Possible answer" : a.title)
                )
                .font(.title2.bold()).accessibilityAddTraits(.isHeader)
                if !a.resume {
                    Picker(
                        "Search mode",
                        selection: Binding(
                            get: { mode },
                            set: {
                                mode = $0
                                search()
                            }
                        )
                    ) {
                        ForEach(SearchMode.allCases, id: \.self) { item in Text(item.rawValue).tag(item) }
                    }.pickerStyle(.menu).labelsHidden().fixedSize()
                        .accessibilityLabel("Search mode")
                        .help(
                            "Checked adds evidence checks to Semantic 2.0. Choose a mode to compare the same question."
                        )
                }
                Spacer()
                if a.certain {
                    Button(copied ? "Copied" : (a.resume ? "Copy handoff" : "Copy evidence")) {
                        let pb = NSPasteboard.general
                        pb.clearContents()
                        let item = NSPasteboardItem()
                        let context = a.copy(scope ?? "All projects")
                        let prefix =
                            a.resume
                            ? ""
                            : (keywords
                                ? "Keyword matches only. Check the sources.\n"
                                : "Possible answer. Check the cited sources before relying on it.\n")
                        item.setString(prefix + context, forType: .string)
                        // Asks clipboard managers not to keep a history of copied evidence.
                        item.setData(
                            Data(), forType: NSPasteboard.PasteboardType("org.nspasteboard.TransientType"))
                        copied = pb.writeObjects([item])
                    }.keyboardShortcut("c", modifiers: [.command, .shift])
                }
            }
            if let update = a.update {
                Label(update, systemImage: "clock.badge.checkmark").foregroundStyle(ocean).fixedSize(
                    horizontal: false, vertical: true)
            }
            if keywords {
                Text(
                    a.hits.isEmpty
                        ? "No shared terms found."
                        : "Shared words only. Verify the text before relying on a match."
                ).foregroundStyle(.secondary)
            } else if a.resume && scope == nil {
                Text("Select one project for a handoff.")
            } else if !a.certain, let note = evidenceNote {
                Label(note, systemImage: "text.magnifyingglass")
                    .fixedSize(horizontal: false, vertical: true)
                heading("Related passages · leads only").accessibilityAddTraits(.isHeader)
            } else if !a.certain {
                Text("No direct answer found in the top results. Any passages below are leads only.")
            } else {
                Text(
                    "Check the quote and date. A related passage can still answer a different question."
                ).foregroundStyle(.secondary)
                if a.resume && !a.hits.contains(where: { $0.part.kind == "Next" }) {
                    Text("No explicit next step found.")
                }
            }
            ForEach(Array(a.hits.enumerated()), id: \.offset) { i, h in
                if !keywords && !a.resume && a.certain
                    && i == (a.supportedCount ?? 1)
                {
                    heading("Related passages · leads only").accessibilityAddTraits(.isHeader)
                }
                card(h, !keywords && i == 0 && a.certain)
            }
        }
    }
}
