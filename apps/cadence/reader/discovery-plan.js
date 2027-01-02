// Keep first independent answers separate from predictions, hints and subsequent practice.
window.DiscoveryPlan = (() => {
  function answer(record, question, pick, day) {
    if (!('applied' in record)) {
      record.applied = pick === question.answer
      record.day = day
    }
    record.last = pick
    record.tries = (record.tries || 0) + 1
  }

  function outcome(row, record) {
    if (!row.graded) return 'practice'
    if (record?.helped) return 'unscored'
    if (record?.day == null) return 'unseen'
    if (typeof record.reason?.first !== 'boolean') return 'unscored'
    return record.applied && record.reason.first ? 'pass' : 'miss'
  }

  // Due for a first recall the day after studying it, or for a review later on.
  const due = (record, day) =>
    (record?.studied < day && record.day == null && !record.reason?.completed) || record?.review?.day <= day
  // A miss returns tomorrow. Every pass in a row waits about twice as long as the one before it, in the
  // same steps as the questions of chapter tests and lessons (daysUntilReview in extras.js).
  function schedule(record, passed, day) {
    const level = passed ? (record.review?.level || 0) + 1 : 0
    record.review = { day: day + daysUntilReview(level), level }
  }
  function stats(rows, records, day) {
    const s = { total: 0, pass: 0, miss: 0, unscored: 0, unseen: 0, due: 0, delayed: 0 }
    for (const row of rows) {
      const r = records[row.key]
      if (due(r, day)) s.due++
      const result = outcome(row, r)
      if (result === 'practice') continue
      s.total++
      s[result]++
      if ((result === 'pass' || result === 'miss') && r.day > r.studied) s.delayed++
    }
    return s
  }

  // What is owed, then what is half done, then something new: from the chapter
  // being read onwards, and the earlier chapters after that. Rows are in book order.
  function next(rows, records, day, chapter = 0) {
    const fresh = rows.filter((row) => !records[row.key])
    return rows.find((row) => due(records[row.key], day)) ||
      rows.find((row) => records[row.key] && !records[row.key].reason?.completed && !records[row.key].deferred) ||
      fresh.find((row) => row.ch >= chapter) || fresh[0]
  }
  return { answer, outcome, stats, next, due, schedule }
})()
