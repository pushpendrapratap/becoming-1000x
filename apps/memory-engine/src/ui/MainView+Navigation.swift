// The left column with the projects, the search field and the page shown before a question.
import SwiftUI

extension MainView {
    /// One row of the left column.
    func action(_ title: String, _ icon: String, _ selected: Bool = false, _ go: @escaping () -> Void)
        -> some View
    {
        Button(action: go) {
            HStack(spacing: 10) {
                Image(systemName: icon).frame(width: 18)
                Text(title).font(.system(size: 14, weight: selected ? .semibold : .regular)).lineLimit(1)
                Spacer()
            }.padding(10).background(
                selected ? ocean.opacity(0.12) : .clear, in: RoundedRectangle(cornerRadius: 9)
            ).contentShape(Rectangle())
        }.buttonStyle(.plain).foregroundStyle(selected ? ocean : ink)
    }

    var rail: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 10) {
                Image(systemName: "square.stack.3d.up.fill").font(.title2).foregroundStyle(.white).frame(
                    width: 37, height: 37
                ).background(ocean, in: RoundedRectangle(cornerRadius: 10))
                Text("Memory Engine").font(.system(size: 17, weight: .bold))
            }.padding(.bottom, 17)
            action("New note", "square.and.pencil") { capture() }.keyboardShortcut("n")
            if !demo {
                action(
                    sharedCount > 0 ? "Shared inbox · \(sharedCount)" : "Shared inbox", "tray.and.arrow.down"
                ) { reviewShared() }.keyboardShortcut("i", modifiers: [.command, .shift])
            }
            action("Sources", "tray.full", manage) {
                clear()
                manage = true
            }.keyboardShortcut("l")
            Divider().padding(.vertical, 10)
            heading("Projects").padding(.leading, 10)
            ScrollView {
                VStack(spacing: 3) {
                    ForEach(projects, id: \.self) { p in
                        action(p, p == "Inbox" ? "tray" : "folder", project == p && !manage) { select(p) }
                    }
                    action("All projects", "square.grid.2x2", project.isEmpty && !manage) { select("") }
                }
            }
            Spacer()
            Divider()
            HStack {
                Circle().fill(busy ? .orange : ocean).frame(width: 7, height: 7)
                Text(
                    busy
                        ? "Indexing…"
                        : lib.docs.count == 1 ? "1 source  ·  Local" : "\(lib.docs.count) sources  ·  Local"
                ).font(.callout)
                    .foregroundStyle(.secondary)
                Spacer()
                Button {
                    scan(lib)
                } label: {
                    Image(systemName: "arrow.clockwise")
                }.buttonStyle(.plain).keyboardShortcut("r").help("Refresh selected sources")
            }.padding(8)
            Button(demo ? "Leave demo" : "Try disposable demo") { switchMode(!demo) }.controlSize(.large)
                .frame(maxWidth: .infinity)
        }.padding(18).frame(width: 231).background(Color(red: 0.925, green: 0.948, blue: 0.935))
    }

    var searchBar: some View {
        HStack(spacing: 12) {
            Image(systemName: "magnifyingglass").font(.title2).foregroundStyle(ocean)
            TextField("Ask a question or describe what you remember…", text: $query)
                .font(.system(size: 16)).textFieldStyle(.plain).focused($focused).onSubmit { ask(query) }
            if !query.isEmpty {
                Button {
                    clear()
                    focused = true
                } label: {
                    Image(systemName: "xmark.circle.fill")
                }.buttonStyle(.plain).foregroundStyle(.secondary)
            }
            Button("Ask") { ask(query) }.buttonStyle(.borderedProminent).controlSize(.large).disabled(
                query.trim.isEmpty)
        }.padding(12).background(.white, in: RoundedRectangle(cornerRadius: 15))
            .overlay(RoundedRectangle(cornerRadius: 15).stroke(ocean.opacity(focused ? 0.8 : 0.22)))
    }

    var welcome: some View {
        VStack(alignment: .leading, spacing: 16) {
            if demo {
                heading("Try a question  /  opens its project")
                ForEach(samples, id: \.1) { p, q in
                    Button {
                        ask(q, within: p)
                    } label: {
                        HStack {
                            Text(q).font(.system(size: 15, weight: .medium)).multilineTextAlignment(.leading)
                                .fixedSize(horizontal: false, vertical: true)
                            Spacer()
                            Text(p).foregroundStyle(.secondary)
                            Image(systemName: "arrow.up.right").foregroundStyle(ocean)
                        }.panel()
                    }.buttonStyle(.plain)
                }
            } else if visible.isEmpty {
                VStack(alignment: .leading, spacing: 15) {
                    Image(systemName: "doc.badge.plus").font(.system(size: 34)).foregroundStyle(ocean)
                    Text("Give this project a starting point").font(.title2.bold())
                    Text(
                        "Choose a local document or a project folder. You can also save a thought now and search for it later."
                    ).font(.system(size: 15)).foregroundStyle(.secondary)
                    HStack {
                        Button("Add source…") { add() }.buttonStyle(.borderedProminent)
                        Button("New note") { capture() }
                        if lib.docs.isEmpty { Button("Explore the demo") { switchMode(true) } }
                    }.controlSize(.large)
                }.padding(10).panel()
                Label(
                    "Only sources you choose are indexed. No account or network required.",
                    systemImage: "lock"
                ).foregroundStyle(.secondary)
            } else {
                heading("Recently indexed")
                ForEach(visible.suffix(6).reversed()) { s in sourceRow(s) }
            }
        }
    }
}
