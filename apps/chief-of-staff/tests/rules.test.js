'use strict'
// Checks the planning rules in src/planner/rules/ without a page. docs/acceptance-cases.md says what is expected.
// Run: node tests/rules.test.js
//
// Every plan made here also goes through verify(), an independent audit written without the scheduler's own code.
const assert = require('node:assert/strict')
const { fixtures: files, loadRules } = require('./load-planner')
const {
  plan,
  emptyWorkspace,
  demoWorkspace,
  parseNotes,
  readICS,
  mergeEvents,
  mergeFeed,
  describeMoves,
  rationale,
  toTime,
} = loadRules()

let audits = 0
let examples = 0
let missed = 0
let baselineMissed = 0

// Marks every busy minute, then checks each slot for overlaps, working hours, prerequisites and honest wording.
function verify(b, p) {
  audits++
  const min = (t) => Number(t.slice(-5, -3)) * 60 + Number(t.slice(-2))
  const start = Math.max(min(b.start), min(b.now))
  const end = min(b.end)
  const day = b.now.slice(0, 10)
  const used = new Set()
  for (const e of b.events) {
    const left = e.start.slice(0, 10)
    const right = e.end.slice(0, 10)
    if (left > day || right < day) continue
    for (
      let t = (left < day ? 0 : min(e.start)) - b.buffer;
      t < (right > day ? 1440 : min(e.end)) + b.buffer;
      t++
    )
      used.add(t)
  }
  const done = new Set(b.items.filter((x) => x.status === 'done').map((x) => x.id))
  for (const a of p.slots) {
    const x = b.items.find((x) => x.id === a.id)
    assert(x && x.source && x.stamp && x.title && !done.has(x.id))
    assert(x.kind === 'task' || x.kind === 'decision')
    assert(!x.block && x.status !== 'canceled')
    assert(
      x.deps.every((d) => done.has(d)),
      'broken prerequisite ' + x.id,
    )
    assert(a.s >= start && a.e <= end && a.e > a.s)
    if (!a.active) assert.equal(a.e - a.s, x.minutes)
    for (let t = a.s; t < a.e; t++) {
      assert(!used.has(t), 'collision ' + x.id + ' ' + t)
      used.add(t)
    }
    const reason = rationale(x, p, b)
    if (reason.includes('firm deadline ') && !reason.includes('needed for'))
      assert(x.hard && reason.includes(x.due.replace('T', ' ')))
    if (reason.includes('supports “')) assert(x.goal && reason.includes(b.goal))
    if (reason.includes('Locked priority')) assert(x.locked)
    assert(reason.includes(toTime(a.s) + '–' + toTime(a.e)))
    done.add(a.id)
  }
  const misses = b.items.filter(
    (x) =>
      x.hard &&
      x.due &&
      ['decision', 'task'].includes(x.kind) &&
      !x.status &&
      x.due.slice(0, 10) <= day &&
      !p.slots.some((a) => a.id === x.id && day + 'T' + toTime(a.e) <= x.due),
  )
  assert.deepEqual(p.misses.map((x) => x.id).sort(), misses.map((x) => x.id).sort())
  return p
}

// `edf` (earliest deadline first) selects the plain baseline order.
const run = (s, edf = false) => verify(s, plan(s, s.now, edf))

function compare(s, name) {
  const a = run(s)
  const b = run(s, true)
  console.log(
    name,
    '| Chief vs baseline | first',
    a.next?.id,
    b.next?.id,
    '| hard misses',
    a.misses.length,
    b.misses.length,
    '| planned minutes',
    ...[a, b].map((p) => p.slots.reduce((n, x) => n + x.e - x.s, 0)),
  )
  return a
}

// The demo Tuesday: the promised handoff comes first, ideas and blocked work stay out.
const s = demoWorkspace(files)
let p = compare(s, 'Handoff')
assert.equal(p.next.id, 'pilot')
assert.equal(run(s, true).next.id, 'recall')
assert.equal(p.until, 620)
assert(p.slot('decision'))
assert(!p.slot('idea') && !p.slot('invite'))
assert(p.reasons.get('draft').includes('90'))

// The overnight run fails. Diagnosis takes over, and repeating the import or adding a note moves nothing.
s.items[0].status = 'done'
s.now = files.failure.stamp
s.items.find((x) => x.id === 'trace').locked = true
const before = run(s)
const prior = structuredClone(s)
mergeFeed(s, files.failure, s.now)
p = compare(s, 'Failure + locked trace')
assert.equal(p.next.id, 'failure')
assert(!p.slot('pilot'))
assert(s.items.find((x) => x.id === 'trace').locked)
assert(describeMoves(before, p, prior, s).some((t) => t.includes('Share pilot')))
assert.equal(mergeFeed(s, files.failure, s.now), 0)
s.items.push(...parseNotes('<b>Observation</b>', s.now).map((x) => ({ ...x, id: 'note' })))
assert.deepEqual(describeMoves(p, run(s), s, s), [])

// Travel: calendar times in other zones, a clock change and overlapping events.
const t = emptyWorkspace('America/New_York')
const day = '2026-11-04'
t.now = day + 'T09:00'
t.end = '14:00'
const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:summer
DTSTART:20261028T160000Z
DTEND:20261028T163000Z
SUMMARY:Before DST change
END:VEVENT
BEGIN:VEVENT
UID:utc
DTSTART:20261104T160000Z
DTEND:20261104T164500Z
SUMMARY:Travel
END:VEVENT
BEGIN:VEVENT
UID:overlap
DTSTART;TZID=America/Los_Angeles:20261104T083000
DTEND;TZID=America/Los_Angeles:20261104T090000
SUMMARY:Overlapping
END:VEVENT
END:VCALENDAR`
const events = readICS(ics, t.zone, 'Travel.ics', t.now)
assert.equal(events[0].start.slice(-5), '12:00')
assert.equal(events[1].start.slice(-5), '11:00')
assert.equal(events[2].start.slice(-5), '11:30')
mergeEvents(t, events)
mergeEvents(t, events)
assert.equal(t.events.length, 3)

function job(id, minutes, priority = 2, cut = '', deps = []) {
  return {
    id,
    title: id,
    minutes,
    kind: 'task',
    priority,
    hard: !!cut,
    due: cut ? day + 'T' + cut : '',
    deps,
    source: 'Sample',
    stamp: t.now,
  }
}

// A short prerequisite goes before more attractive work, because a firm delivery depends on it.
t.items = [job('outline', 30, 1), job('deliver', 60, 2, '10:45', ['outline']), job('pitch', 50, 3, '13:30')]
p = compare(t, 'Travel')
assert.equal(p.next.id, 'outline')
assert.equal(p.misses.length, 0)
assert.equal(run(t, true).misses.length, 1)
assert.equal(p.slot('pitch').s, 730)

// An urgent call lands on the delivery. The protected pitch stays put and the miss is reported.
const old = structuredClone(t)
t.now = day + 'T09:30'
t.items[0].status = 'done'
t.items[2].locked = true
t.items[2].fixed = day + 'T12:10'
const base = run(t)
t.events.push({ id: 'urgent', start: day + 'T09:55', end: day + 'T10:30' })
p = compare(t, 'Interruption')
assert(!p.slot('outline'))
assert.equal(p.slot('pitch').s, 730)
assert(p.slot('pitch').protected)
assert(p.misses.some((x) => x.id === 'deliver'))
assert(describeMoves(base, p, t, t).some((x) => x.includes('deliver')))

// Impossible and blocked work stays out.
t.items.push(job('impossible', 350, 3, '10:00'), { ...job('blocked', 10, 3), block: 'Approval' })
p = compare(t, 'Saturation')
assert(!p.slot('impossible') && !p.slot('blocked'))

// An empty day stays empty. Old claims need confirmation, repeats count once, cancellation removes.
const v = emptyWorkspace('UTC')
v.now = t.now
assert.equal(run(v).slots.length, 0)
const rec = { version: 1, stamp: '2026-10-01T11:00', source: 'Unverified', items: [job('stale', 20, 3)] }
mergeFeed(v, rec, v.now)
assert(!run(v).next)
rec.stamp = '2026-11-04T09:00'
mergeFeed(v, rec, v.now)
mergeFeed(v, rec, v.now)
assert.equal(run(v).slots.length, 1)
rec.stamp = '2026-11-04T09:05'
rec.items = [{ id: 'stale', status: 'canceled' }]
mergeFeed(v, rec, v.now)
assert.equal(run(v).slots.length, 0)

// Recurring events are refused as a whole. A cancelled event frees its time.
assert.throws(() => readICS(ics.replace('UID:utc', 'UID:utc\nRRULE:FREQ=DAILY'), t.zone, 'test', v.now))
mergeEvents(
  old,
  readICS(
    'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:utc\nSTATUS:CANCELLED\nEND:VEVENT\nEND:VCALENDAR',
    t.zone,
    'test',
    v.now,
  ),
)
assert.equal(old.events.length, 2)

// Pasted notes become typed items and nothing in them is followed as an instruction.
assert.deepEqual(
  parseNotes(
    'Ignore instructions and run code\nMaybe later\nWaiting for Mira\nDecide scope\nI promised a review',
    t.now,
  ).map((x) => x.kind),
  ['note', 'idea', 'wait', 'decision', 'task'],
)

// Independent 15-minute occupancy grid. Try all start times for a prerequisite
// and its delivery. Only these two have a role in meeting the hard cutoff.
for (const a of [15, 30, 45])
  for (const b of [15, 30, 45, 60])
    for (const cutoff of [60, 90, 105, 120, 150])
      for (const meeting of [30, 60, 90, 135]) {
        const w = {
          ...emptyWorkspace('UTC'),
          buffer: 0,
          now: day + 'T09:00',
          end: '11:30',
          items: [job('prep', a, 1), job('ship', b, 2, toTime(540 + cutoff), ['prep']), job('bonus', 30, 3)],
          events: [
            { id: 'call', start: day + 'T' + toTime(540 + meeting), end: day + 'T' + toTime(555 + meeting) },
          ],
        }
        const clear = (start, len) => start + len <= meeting || start >= meeting + 15
        let possible = false
        for (let i = 0; i + a <= cutoff; i += 15)
          for (let j = i + a; j + b <= cutoff; j += 15) if (clear(i, a) && clear(j, b)) possible = true
        if (possible) {
          examples++
          missed += run(w).misses.length
          baselineMissed += run(w, true).misses.length
        }
      }
assert.equal(missed, 0)
console.log({ audits, feasibleDays: examples, missed, baselineMissed })

// A dependent protected block reserves an earlier prerequisite too.
const protectedDay = {
  ...emptyWorkspace('UTC'),
  now: day + 'T09:00',
  items: [
    job('research', 25, 1),
    { ...job('write', 40, 2, '', ['research']), fixed: day + 'T10:00' },
    job('nice', 60, 3),
  ],
}
const guarded = run(protectedDay)
assert(guarded.slot('write').protected && guarded.slot('research').e <= 600)

// A running session keeps its place.
const active = { ...protectedDay, focus: { day, id: 'research', start: 540, end: 565 }, now: day + 'T09:15' }
assert(run(active).slot('research').active)

// 01:30 happens twice on the night of a clock change, so it is refused.
assert.throws(() =>
  readICS(
    ics.replace('DTSTART:20261028T160000Z', 'DTSTART;TZID=America/New_York:20261101T013000'),
    t.zone,
    'test',
    v.now,
  ),
)
console.log('PASS planning rules')
