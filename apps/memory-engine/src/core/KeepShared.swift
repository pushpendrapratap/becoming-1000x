// Turns a message from the shared inbox into a searchable note. Reading, showing and
// clearing the inbox is in shared/Handoff.swift and ui/MainView+SharedInbox.swift.
import Foundation

extension Library {
    /// Does nothing if the message is already kept, so a retry after a failure is safe.
    mutating func keepShared(_ row: Handoff) throws {
        try row.validate("memory")
        let key = "handoff-" + row.id
        if docs.contains(where: { $0.path == key }) { return }
        let stamp = String(row.date.prefix(10))
        var part = Passage(row.text, 1, stamp)
        part.origin = row.origin + " · " + row.location
        // The day it was sent, even if the text mentions another date.
        part.date = stamp
        docs.append(
            Source(
                path: key, project: row.project, root: key, digest: "", items: [part],
                note: true, sharedMoment: row.moment, sharedMoments: row.links, sharedRun: row.runID))
    }
}
