// Restore into a new checkout only. Never let launch-time refresh discard a missing
// or changed file before we have checked the entire move.
import Foundation

func restore(_ backup: URL, into folder: URL, staging: URL, choose: (Root) throws -> String) throws -> Library {
    guard let file = safeStat(backup.path), file.st_mode & S_IFMT == S_IFREG,
        safeStat(folder.path) != nil, safeStat(staging.path) != nil
    else { throw Failure("Choose a local backup and checkout without symbolic links.") }
    // Library.load treats a missing file as first launch. Here it must be an error.
    let saved = try PropertyListDecoder().decode(Library.self, from: Data(contentsOf: backup))
    guard Set(saved.roots.map(\.path)).count == saved.roots.count,
        saved.mutedIDs.allSatisfy({ id in
            saved.roots.contains { root in
                id.hasPrefix(root.path + "\n") && saved.excluded.contains { $0.hasPrefix(root.path + "/") }
            }
        })
    else { throw Failure("Duplicate source or unmatched exclusion in backup.") }
    var next = saved
    next.roots = []
    next.excluded = []
    next.mutedIDs = []  // Device and inode numbers belong to the old disk.
    var files = [String: Int]()
    var paths = Set<String>()
    for (i, doc) in saved.docs.enumerated() {
        guard paths.insert(doc.path).inserted, !doc.items.isEmpty else {
            throw Failure("Duplicate source or empty entry in backup.")
        }
        if !doc.note { files[doc.path] = i }
    }

    var exclusions = saved.excluded
    var budget = Limits.passagesInLibrary
    for root in saved.roots {
        let base = try choose(root)
        guard base.hasPrefix("/"), !base.hasSuffix("/"), !base.contains("//"),
            !base.utf8.contains(0), !next.roots.contains(where: {
                let a = $0.path.lowercased() + "/", b = base.lowercased() + "/"
                return a.hasPrefix(b) || b.hasPrefix(a)
            })
        else { throw Failure("Use separate, absolute source paths with no trailing slash.") }
        try next.add(base, root.project)

        // Enumerate the spellings refresh will actually see, even on case-insensitive disks.
        // Unknown files could be renamed exclusions or displace corrected passages at the cap.
        var pending = [base]
        while let path = pending.popLast() {
            if isBlocked(path) { continue }
            let old = root.path + path.dropFirst(base.count)
            guard let st = safeStat(path), st.st_mode & S_IFMT != S_IFLNK else {
                throw Failure("Unreadable file or link at \(path.debugDescription).")
            }
            if st.st_mode & S_IFMT == S_IFDIR {
                guard !saved.excluded.contains(old) else {
                    throw Failure("Excluded file replaced by a folder at \(path.debugDescription).")
                }
                guard let children = listFolder(path) else { throw Failure("Cannot list \(path.debugDescription).") }
                pending += children
                continue
            }
            if saved.excluded.contains(old) {
                next.mutedIDs.insert("\(base)\n\(st.st_dev)-\(st.st_ino)")
                continue
            }
            guard supportedExtensions.contains(path.ext) || (path == base && path.ext == "json") else {
                continue
            }
            guard let i = files.removeValue(forKey: old), saved.docs[i].root == root.path,
                old.ext == path.ext
            else { throw Failure("Unexpected file at \(path.debugDescription). Check names and exclusions.") }
            let hash = digest(try readSafely(path))
            let doc = saved.docs[i]
            guard doc.digest.hasPrefix(hash + "|modified "), !doc.digest.hasSuffix("|partial"),
                doc.items.count <= budget
            else { throw Failure("Changed or partially indexed file at \(path.debugDescription).") }
            budget -= doc.items.count
            next.docs[i].path = path
            next.docs[i].root = base
            next.docs[i].digest = hash + "|" + modificationStamp(st)
        }
        // Keep the path blocked even when the excluded file wasn't copied.
        for old in saved.excluded where old.hasPrefix(root.path + "/") {
            next.excluded.insert(base + old.dropFirst(root.path.count))
            exclusions.remove(old)
        }
    }
    if let missing = files.keys.first { throw Failure("Missing original \(missing.debugDescription).") }
    guard exclusions.isEmpty, Set(next.docs.map(\.path)).count == next.docs.count else {
        throw Failure("Unmatched exclusion or duplicate destination.")
    }

    // Publish the whole directory in one step, without replacing anything created
    // during validation. Interrupted staging stays private and ignored.
    let stage = staging.appendingPathComponent(".Memory-restore-\(UUID().uuidString).noindex")
    let destination = folder.appendingPathComponent(".Memory.noindex")
    try fm.createDirectory(at: stage, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
    do {
        try next.save(stage.appendingPathComponent("Library.plist"))
        guard renamex_np(stage.path, destination.path, UInt32(RENAME_EXCL)) == 0 else {
            throw Failure("Cannot install. Check permissions and use a fresh checkout.")
        }
    } catch {
        try fm.removeItem(at: stage)
        throw error
    }
    return next
}
