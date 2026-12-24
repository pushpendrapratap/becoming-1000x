// The Sources page: approved paths, indexed files, exclusions, and removing any of them.
import SwiftUI

extension MainView {
    func sourceRow(_ s: Source) -> some View {
        HStack {
            Image(systemName: s.pdf ? "doc.richtext" : "doc.text").foregroundStyle(ocean)
            VStack(alignment: .leading) {
                Button(s.note ? String(s.items[0].text.prefix(65)) : s.name) {
                    active = Hit(doc: s, part: s.items[0])
                    present(.read, active)
                }.buttonStyle(.link).lineLimit(1)
                Text(s.project + " · \(s.items.count) passages").foregroundStyle(.secondary)
            }
            Spacer()
            Button(s.path == s.root ? "Forget" : "Exclude") {
                removal = Root(path: s.path, project: s.name)
            }
        }.panel().help(s.note ? "Local capture" : s.path)
    }

    var sources: some View {
        LazyVStack(alignment: .leading, spacing: 10) {
            heading("Library status")
            Text(
                "\(lib.docs.count) indexed · \(lib.reused) unchanged at last scan · \(lib.skipped) skipped or missing · \(lib.partial) capped · \(lib.excluded.count) excluded"
            )
            Text(
                "Refresh with ⌘R or reopen the app. Only supported text and code files, PDF text and individual JSON exports are read."
            ).foregroundStyle(.secondary)
            if !demo { Text("Local storage · " + storeURL.path).font(.caption).textSelection(.enabled) }
            if !lib.roots.isEmpty { heading("Approved paths").padding(.top, 10) }
            ForEach(lib.roots) { r in
                HStack {
                    VStack(alignment: .leading) {
                        Text(r.project).bold()
                        Text(r.path).font(.caption).textSelection(.enabled)
                    }
                    Spacer()
                    Button("Forget") { removal = r }
                }.panel()
            }
            if !lib.excluded.isEmpty {
                DisclosureGroup("Excluded paths") {
                    ForEach(lib.excluded.sorted(), id: \.self) { p in Text(p).font(.caption) }
                    Button("Restore all exclusions") {
                        var n = lib
                        n.excluded = []
                        n.mutedIDs = []
                        scan(n)
                    }
                }
            }
            heading("Files and notes").padding(.top, 10)
            ForEach(lib.docs) { s in sourceRow(s) }
        }
    }
}
