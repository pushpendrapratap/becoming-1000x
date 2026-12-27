// Reads the files a user approved, and refuses what should not be indexed: hidden files,
// folders that hold credentials or generated code, links, cloud placeholders, oversized
// files and text with obvious secrets. Library.swift decides which paths to visit.
import CryptoKit
import Foundation
import PDFKit

enum Limits {
    static let fileBytes = 32 * 1024 * 1024
    static let pdfPages = 1000
    static let passageLength = 650
    static let passagesPerFile = 6000
    static let passagesInLibrary = 30000
}

/// File types that are indexed inside an approved folder. JSON exports are not listed: each
/// one has to be approved by itself (see Library.refresh).
let supportedExtensions = Set(
    "txt md markdown rst org swift py js jsx ts tsx go c h cpp hpp m mm rs rb java kt sh sql css html tex patch diff pdf"
        .split(separator: " ").map(String.init))

/// True if any folder or file name in the path is off limits. This applies to the whole path:
/// notes below a folder called "build", "dev" or "library" cannot be indexed.
func isBlocked(_ path: String) -> Bool {
    // The app bundle itself is blocked (".app"), except for the demo notes inside it.
    let demoPrefix = Bundle.main.bundleURL.path + "/Contents/Resources/Demo/"
    let checked = path.hasPrefix(demoPrefix) ? String(path.dropFirst(demoPrefix.count)) : path
    return checked.split(separator: "/").contains { part in
        let n = part.lowercased()
        return n.hasPrefix(".")
            || [
                "library", "node_modules", "vendor", "build", "dist", "target", "deriveddata",
                "__pycache__", "private_keys", "keychains", "id_rsa", "id_ed25519", "cloudstorage",
                "mobile documents", "proc", "dev",
            ].contains(n)
            || n.matches(
                #"(secret|credential|password|passwd|api[-_]?key|access[-_]?key|private[-_]?key|token[s]?\.|\.app$|\.bundle$|\.photoslibrary$)"#
            )
    }
}

/// File facts, or nil if the path is missing, passes through a symbolic link, or is a cloud
/// placeholder whose content would have to be downloaded.
func safeStat(_ path: String) -> stat? {
    var st = stat()
    guard fstatat(AT_FDCWD, path, &st, AT_SYMLINK_NOFOLLOW_ANY) == 0,
        (st.st_flags & UInt32(SF_DATALESS)) == 0
    else { return nil }
    return st
}

/// The content of a regular file of up to 32 MB. A file with several hard links is refused,
/// because it may also be a file somewhere else.
func readSafely(_ p: String) throws -> Data {
    guard !isBlocked(p), let st = safeStat(p), st.st_mode & S_IFMT == S_IFREG, st.st_nlink == 1,
        st.st_size <= Limits.fileBytes
    else { throw Failure("Unsupported or unsafe file") }
    let fd = open(p, O_RDONLY | O_NOFOLLOW_ANY | O_NONBLOCK)
    guard fd >= 0 else { throw Failure("Cannot open file") }
    let f = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    defer { try? f.close() }
    // Check again after opening: the file could have been swapped since the first look.
    var now = stat()
    guard fstat(fd, &now) == 0, now.st_ino == st.st_ino, now.st_dev == st.st_dev, now.st_nlink == 1,
        let data = try f.read(upToCount: Limits.fileBytes + 1), data.count == st.st_size
    else { throw Failure("File changed or empty") }
    return data
}

/// Full paths of the visible entries of a folder, or nil if it cannot be opened. Uses the C
/// functions because FileManager would follow a symbolic link in the path.
func listFolder(_ path: String) -> [String]? {
    let fd = open(path, O_DIRECTORY | O_RDONLY | O_NOFOLLOW_ANY)
    guard fd >= 0 else { return nil }
    guard let dir = fdopendir(fd) else {
        close(fd)
        return nil
    }
    defer { closedir(dir) }
    var paths = [String]()
    while let entry = readdir(dir) {
        let name = withUnsafePointer(to: &entry.pointee.d_name) {
            String(cString: UnsafeRawPointer($0).assumingMemoryBound(to: CChar.self))
        }
        if !name.hasPrefix(".") && !name.contains("/") { paths.append(path + "/" + name) }
    }
    return paths
}

func digest(_ data: Data) -> String { Data(SHA256.hash(data: data)).base64EncodedString() }

// Refresh and offline restore must agree on the date in the cache key.
func modificationStamp(_ st: stat) -> String {
    "modified " + day(Date(timeIntervalSince1970: Double(st.st_mtimespec.tv_sec)))
}

/// Restore checks unlisted files with the same acceptance rules as refresh.
/// A supported extension alone does not mean the file has indexable passages.
func indexedPassages(_ p: String, _ data: Data, _ stamp: String, _ embed: Bool) -> [Passage]? {
    if p.ext != "json" { return try? extract(p, data, stamp, embed) }
    guard let entry = try? JSONDecoder().decode(Record.self, from: data),
        !entry.text.trim.isEmpty, entry.text.count <= 8000,
        entry.date.matches(#"^\d{4}-\d\d-\d\d$"#), entry.origin.count <= 80,
        entry.origin.lines.count == 1
    else { return nil }
    var item = Passage(entry.text, 1, entry.date, embed)
    item.origin = entry.origin
    return [item]
}

/// Splits a file into passages: one per line, or per page of a PDF, cut every 650 characters.
/// `stamp` is the date for passages that do not mention one.
func extract(_ p: String, _ data: Data, _ stamp: String, _ embed: Bool) throws -> [Passage] {
    var out = [Passage]()
    func split(_ s: String, _ n: Int, _ date: String) {
        var tail = s[...]
        while !tail.isEmpty && out.count < Limits.passagesPerFile {
            let part = tail.prefix(Limits.passageLength)
            if !String(part).trim.isEmpty { out.append(Passage(String(part), n, date, embed)) }
            tail = tail.dropFirst(part.count)
        }
    }
    if p.ext == "pdf" {
        guard let pdf = PDFDocument(data: data), !pdf.isLocked else { throw Failure("Unreadable PDF") }
        for i in 0..<min(Limits.pdfPages, pdf.pageCount) {
            if let t = pdf.page(at: i)?.string { split(t, i + 1, stamp) }
        }
    } else if let s = String(data: data, encoding: .utf8), !s.contains("\0"),
        !s.matches(
            #"BEGIN .*PRIVATE KEY|(?i)(api[_-]?key|password|access_token|client_secret)\s*[:=]\s*['"]?\S{5,}"#
        )
    {
        // A git patch says when the change was made. That beats the date of the exported file.
        var fallback = stamp
        if p.ext == "patch", let d = s.lines.prefix(6).first(where: { $0.hasPrefix("Date: ") }) {
            let f = DateFormatter()
            f.locale = Locale(identifier: "en_US_POSIX")
            f.dateFormat = "EEE, d MMM yyyy HH:mm:ss Z"
            if let dt = f.date(from: String(d.dropFirst(6))) { fallback = day(dt) }
        }
        for (i, l) in s.lines.enumerated() where out.count < Limits.passagesPerFile {
            split(l, i + 1, fallback)
        }
    }
    guard !out.isEmpty else { throw Failure("No safe readable text") }
    return out
}
