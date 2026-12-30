// The library: which paths are approved, what is indexed, and how it is saved. Reading and
// refusing single files is in Files.swift, searching is in Search.swift.
import Foundation

struct Library: Codable {
    /// Files and folders the user approved.
    var roots = [Root]()
    /// Everything indexed: files found under the roots, quick notes and kept inbox messages.
    var docs = [Source]()
    /// Paths the user excluded, and the same files as "root\ndevice-inode", so that an excluded
    /// file stays out after it is renamed.
    var excluded = Set<String>()
    var mutedIDs = Set<String>()
    /// Counts from the last refresh, shown under Sources: files that could not be read, files
    /// that had not changed, and files cut off by a limit.
    var skipped = 0
    var reused = 0
    var partial = 0

    var projects: [String] { Set(roots.map(\.project) + docs.map(\.project)).sorted() }

    /// Approves a file or folder. Nothing is read until the next refresh.
    mutating func add(_ path: String, _ project: String) throws {
        guard !project.trim.isEmpty, project.trim.lines.count == 1, !isBlocked(path),
            path.split(separator: "/").count >= 3,
            path != NSHomeDirectory(), let st = safeStat(path),
            st.st_mode & S_IFMT == S_IFDIR || supportedExtensions.contains(path.ext) || path.ext == "json"
        else {
            throw Failure(
                "Choose a local project folder or a supported, non-sensitive file. Links and hidden paths are skipped."
            )
        }
        if roots.contains(where: {
            path == $0.path || path.hasPrefix($0.path + "/") || $0.path.hasPrefix(path + "/")
        }) {
            throw Failure("This selection overlaps an existing source.")
        }
        roots.append(Root(path: path, project: project.trim))
    }

    /// Saves a quick note. It exists only in the library, not as a file.
    mutating func capture(_ text: String, _ project: String) {
        let id = UUID().uuidString
        docs.append(
            Source(
                path: id, project: project, root: id, digest: "", items: [Passage(text.trim, 1, day())],
                note: true))
    }

    /// Removes an approved path, or a note, with everything indexed from it. The original files
    /// are not touched.
    mutating func forget(_ root: String) {
        roots.removeAll { $0.path == root }
        docs.removeAll { $0.root == root }
        excluded = excluded.filter { !$0.hasPrefix(root + "/") }
        mutedIDs = mutedIDs.filter { !$0.hasPrefix(root + "\n") }
    }

    /// Removes one file of an approved folder and keeps it out of later refreshes.
    mutating func exclude(_ s: Source) {
        if s.path == s.root {
            forget(s.root)
            return
        }
        excluded.insert(s.path)
        if let st = safeStat(s.path) { mutedIDs.insert("\(s.root)\n\(st.st_dev)-\(st.st_ino)") }
        docs.removeAll { $0.path == s.path }
    }

    /// Reads all approved paths again. Unchanged files keep their passages and corrections, a
    /// changed file is indexed from scratch, and a missing one disappears. Notes always stay.
    /// `embed: false` skips the vectors, for tests that only need words.
    mutating func refresh(embed: Bool = true) {
        let old = Dictionary(uniqueKeysWithValues: docs.map { ($0.path, $0) })
        docs = docs.filter(\.note)
        skipped = 0
        reused = 0
        partial = 0
        var budget = Limits.passagesInLibrary
        for r in roots {
            var pending = [r.path]
            while let p = pending.popLast() {
                if excluded.contains(p) || isBlocked(p) { continue }
                guard let st = safeStat(p) else {
                    skipped += 1
                    continue
                }
                if mutedIDs.contains("\(r.path)\n\(st.st_dev)-\(st.st_ino)") { continue }
                if st.st_mode & S_IFMT == S_IFDIR {
                    guard let children = listFolder(p) else {
                        skipped += 1
                        continue
                    }
                    // `pending` is taken from the end, so descending order visits A before Z.
                    pending += children.sorted(by: >)
                    continue
                }
                guard supportedExtensions.contains(p.ext) || (p == r.path && p.ext == "json") else {
                    continue
                }
                guard budget > 0, let data = try? readSafely(p) else {
                    skipped += 1
                    continue
                }
                let stamp = modificationStamp(st)
                let hash = digest(data) + "|" + stamp
                var doc = Source(path: p, project: r.project, root: r.path, digest: hash, items: [])
                if let cached = old[p], cached.digest == hash {
                    doc = cached
                    reused += 1
                } else {
                    guard let items = indexedPassages(p, data, stamp, embed) else {
                        skipped += 1
                        continue
                    }
                    doc.items = items
                    // A previously capped file can now fit more lines. Keep the corrections
                    // on its unchanged prefix without caching a truncated file as complete.
                    if let cached = old[p], cached.digest == hash + "|partial" {
                        for i in cached.items.indices.prefix(min(items.count, budget)) {
                            let prior = cached.items[i]
                            if prior.loc == items[i].loc && prior.text == items[i].text {
                                doc.items[i].correction = prior.correction
                            }
                        }
                    }
                }
                if doc.items.count >= Limits.passagesPerFile || doc.items.count > budget { partial += 1 }
                if doc.items.count > budget {
                    // A changed digest makes the next refresh read the whole file again.
                    doc.digest += "|partial"
                    doc.items = Array(doc.items.prefix(budget))
                }
                budget -= doc.items.count
                docs.append(doc)
            }
        }
        #if LOCAL_MODELS
            // Notes, and files last indexed before version 2.0, have no BGE vector yet.
            if embed {
                for i in docs.indices {
                    for j in docs[i].items.indices where docs[i].items[j].bgeSmallV1 == nil {
                        docs[i].items[j].prepareEmbedding()
                    }
                }
            }
        #endif
    }

    func save(_ url: URL) throws {
        let e = PropertyListEncoder()
        e.outputFormat = .binary
        try e.encode(self).write(to: url, options: .atomic)
    }

    /// Only one app can safely edit its in-memory copy. Share the lock location with restore.sh.
    /// Otherwise a first save from an already open window could replace the restore.
    static func holdAppLock(_ folder: URL) throws -> FileHandle {
        let fd = open(folder.path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW_ANY | O_CLOEXEC)
        guard fd >= 0 else { throw Failure("Cannot open the app folder.") }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        guard flock(fd, LOCK_EX | LOCK_NB) == 0 else {
            throw Failure("Cannot lock the app folder. Reopen when the other app, restore, test or build has finished.")
        }
        return handle
    }

    /// An empty library if nothing was saved yet.
    static func load(_ url: URL) throws -> Library {
        let fd = open(url.path, O_RDONLY | O_NOFOLLOW_ANY | O_NONBLOCK | O_CLOEXEC)
        guard fd >= 0 else {
            if errno == ENOENT { return Library() }
            throw Failure("Cannot open the saved library. Check its location and permissions.")
        }
        let file = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        var st = stat()
        guard fstat(fd, &st) == 0, st.st_mode & S_IFMT == S_IFREG, let data = try file.readToEnd()
        else { throw Failure("Cannot read the saved library.") }
        return try PropertyListDecoder().decode(Self.self, from: data)
    }
}
