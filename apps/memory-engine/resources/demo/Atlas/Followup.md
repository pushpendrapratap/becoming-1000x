2026-06-12 Fixed: Parallel indexing now serializes tombstone writes. The replay test preserves every deletion. Read workers still run in parallel.
2026-06-13 Next: Replay the 80k deletion trace on battery before enabling concurrent readers by default.
2026-06-13 Lesson: Measure peak memory on cold starts before trusting warm benchmarks.
