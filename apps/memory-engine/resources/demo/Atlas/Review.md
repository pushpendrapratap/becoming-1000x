# Index rebuild
2026-05-09 Proposal: Try fast parallel indexing with four concurrent writers to reduce rebuild time.
2026-05-13 Decision: Abandoned parallel indexing because concurrent writes dropped tombstones and resurrected deleted records. Keep one writer.
2026-05-15 Trial: Doubling the queue did not prevent lost tombstones during an index rebuild.
