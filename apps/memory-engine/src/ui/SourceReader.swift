// Shows the original document around a quoted line, or the quoted PDF page. Reads the file
// again and refuses to show it if it changed since it was indexed.
import PDFKit
import SwiftUI

struct SourceReader: View {
    let hit: Hit
    @Environment(\.dismiss) var dismiss
    @LocalState var text = ""
    @LocalState var error = ""
    @LocalState var page: NSImage?
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                heading(hit.doc.project + "  /  Original")
                Spacer()
                Button("Done") { dismiss() }.keyboardShortcut(.cancelAction)
            }
            Text(hit.label).font(.title2.bold())
            if !error.isEmpty {
                Text(error).foregroundStyle(.red)
            } else if let page {
                ScrollView { Image(nsImage: page).resizable().scaledToFit() }
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 5) {
                        let lines = text.lines
                        let start = max(1, hit.part.loc - 12)
                        ForEach(start..<max(start, min(lines.count + 1, hit.part.loc + 14)), id: \.self) {
                            i in
                            HStack(alignment: .top) {
                                Text("\(i)").foregroundStyle(.secondary).frame(
                                    width: 42, alignment: .trailing)
                                Text(verbatim: lines[i - 1]).textSelection(.enabled).frame(
                                    maxWidth: .infinity, alignment: .leading)
                            }.font(.system(.body, design: .monospaced)).padding(6)
                                .background(i == hit.part.loc ? ocean.opacity(0.14) : .clear)
                        }
                    }
                }
            }
            if !hit.doc.note {
                Text(hit.doc.path).font(.caption).foregroundStyle(.secondary).textSelection(.enabled)
                if hit.doc.path.ext == "patch" {
                    Text(String(text.prefix(45))).font(.caption.monospaced()).textSelection(.enabled)
                }
                Button("Reveal in Finder") {
                    NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: hit.doc.path)])
                }
            }
        }.padding(24).frame(width: 690, height: 565).background(paper)
            .onAppear {
                let s = hit.doc
                if s.note {
                    text = hit.part.text
                    return
                }
                guard let data = try? readSafely(s.path), s.digest.hasPrefix(digest(data) + "|") else {
                    error = "Source changed or unavailable. Close and refresh with ⌘R."
                    return
                }
                if s.pdf {
                    guard let p = PDFDocument(data: data)?.page(at: hit.part.loc - 1) else {
                        error = "Page unavailable"
                        return
                    }
                    page = p.thumbnail(of: NSSize(width: 1440, height: 2000), for: .mediaBox)
                } else {
                    text = String(decoding: data, as: UTF8.self)
                }
            }
    }
}
