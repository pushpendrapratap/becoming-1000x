'use strict'
// Builds the day plan. Pure functions: the same workspace and clock always give the same plan.
//
// Workspace (saved as JSON, see emptyWorkspace):
//   zone, start, end      time zone and working hours
//   buffer                free minutes kept before and after each calendar event
//   goal                  the one outcome for the day
//   items, events         see below
//   focus                 the running session { day, id, start, end } or null
//   closed                the last day whose review was finished
//   now                   demo only: the fixed clock. The personal workspace uses the real time.
// Item:
//   id, title, detail, source, stamp     what it is and where it came from
//   kind                  task | decision | wait | idea | note. Only task and decision take time.
//   minutes, priority     estimate, and impact from 1 (low) to 3 (high)
//   due, hard             a stamp or '', and whether missing it breaks a promise
//   goal                  supports the goal
//   deps, block           ids that must be done first, and a free-text blocker
//   status                '' or undefined while open, then 'done' or 'canceled'
//   locked, fixed, snooze priority lock, protected start stamp, hidden until this date
//   edited, confirmed, imported, update, updateStamp, localDrop     bookkeeping for imported items
//   sharedProject, sharedMoments, sourceIDs, verdict, runID         set for items from the Shared inbox
// Event: { id, title, start, end, source, stamp } with start and end as stamps.
// Slot:  { id, s, e } plus protected and active. s and e are the start and end minute of the day.
// Plan (returned by plan): slots in time order, next (the first slot's item), until (end of the free window from now),
//   misses (firm deadlines without a timely slot), conflicts (ids whose exact time is not possible),
//   reasons (id -> why it is not scheduled), later and alternatives (what else could be done), limited (search cut short).

const emptyWorkspace = (zone = Intl.DateTimeFormat().resolvedOptions().timeZone) => ({
  zone,
  start: '09:00',
  end: '17:00',
  buffer: 10,
  goal: '',
  items: [],
  events: [],
  imports: [],
  focus: null,
  closed: '',
})

const isOpen = (x) => !['done', 'canceled'].includes(x.status)
const takesTime = (x) => ['task', 'decision'].includes(x.kind)

// An imported claim older than a week needs a person to confirm it before it can take time.
const isStale = (x, day) => x.imported && !x.confirmed && x.stamp.slice(0, 10) < addDays(day, -7)

// The minute of `day` by which an item is due: -1 if overdue, Infinity if not due that day.
const dueMinute = (x, day) =>
  !x.due
    ? Infinity
    : x.due.slice(0, 10) < day
      ? -1
      : x.due.slice(0, 10) > day
        ? Infinity
        : toMinutes(x.due.slice(11))

const overlaps = (a, b) => a.s < b.e && b.s < a.e

// Calendar events that touch `day`, cut to that day, with start and end minutes added as s and e.
function busyBlocks(state, day) {
  return state.events
    .filter((x) => x.start < `${addDays(day)}T00:00` && x.end > `${day}T00:00`)
    .map((x) => ({
      ...x,
      s: x.start.slice(0, 10) < day ? 0 : toMinutes(x.start.slice(11)),
      e: x.end.slice(0, 10) > day ? 1440 : toMinutes(x.end.slice(11)),
    }))
    .sort((a, b) => a.s - b.s)
}

// Plans one day. Returns the slots plus everything the pages need to explain them.
// With `baseline` it uses a plain earliest-due-first order instead. Only the tests use that, for comparison.
//
// Order of work: find what is blocked, spread firm deadlines back to prerequisites, reserve the running focus
// session and protected blocks, then fill the remaining time with the best item that keeps deadlines safe.
function plan(state, now, baseline = false) {
  const day = now.slice(0, 10)
  const start = Math.max(toMinutes(state.start), toMinutes(now.slice(11)))
  const end = toMinutes(state.end)
  const events = busyBlocks(state, day)
  const busy = events.map((x) => ({ s: x.s - state.buffer, e: x.e + state.buffer }))
  const items = state.items
  const index = new Map(items.map((x) => [x.id, x]))
  const get = (id) => index.get(id)
  const open = items.filter(isOpen)
  const reasons = new Map()
  const slots = []
  const conflicts = []
  const due = (x) => dueMinute(x, day)
  const hard = (x) => x.hard && due(x) !== Infinity

  // 1. Find what cannot be planned, and say why. `seen` is the chain of items being followed.
  const blockedCache = new Map()
  function blocked(x, seen = []) {
    if (blockedCache.has(x.id)) return blockedCache.get(x.id)
    const reason = blockReason(x, seen)
    blockedCache.set(x.id, reason)
    return reason
  }
  function blockReason(x, seen = []) {
    if (seen.length > 100) return 'Check very long prerequisite chain'
    if (seen.includes(x.id)) return 'Circular dependency'
    if (isStale(x, day)) return 'Confirm update older than 7 days'
    if (x.snooze && x.snooze > day) return `Snoozed to ${x.snooze}`
    if (x.kind === 'wait') return 'Waiting on someone else'
    if (!takesTime(x)) return x.kind === 'idea' ? 'Idea, no commitment' : 'Reference only'
    if (x.block) return `Blocked by ${x.block}`
    for (const id of x.deps) {
      const dep = get(id)
      if (!dep || dep.status === 'canceled')
        return `Check missing or canceled prerequisite ${dep?.title || id}`
      if (dep.status !== 'done' && blocked(dep, [...seen, x.id])) return `Waiting for ${dep.title}`
    }
  }
  for (const x of open) {
    const r = blocked(x)
    if (r) {
      reasons.set(x.id, r)
      if (x.fixed?.startsWith(day)) conflicts.push(x.id)
    }
  }

  // Items still to be placed. Every step below moves some of them into `slots`.
  let pending = open.filter((x) => !reasons.has(x.id))

  // 2. Spread firm deadlines backwards: a prerequisite must end early enough for the work that needs it.
  // eff(x) is that latest useful end. due(x) is only the item's own deadline.
  const effective = new Map()
  function propagate(x, t) {
    if ((effective.get(x.id) ?? Infinity) <= t) return
    effective.set(x.id, t)
    for (const id of x.deps) {
      const p = pending.find((a) => a.id === id)
      if (p) propagate(p, t - x.minutes)
    }
  }
  for (const x of pending) if (hard(x)) propagate(x, due(x))
  const eff = (x) => effective.get(x.id) ?? Infinity

  // The order of preference. A priority lock outweighs everything, then impact, then the goal and deadlines.
  const rank = (x) =>
    (x.locked ? 10000 : 0) +
    x.priority * 100 +
    (x.goal && state.goal ? 45 : 0) +
    (hard(x) ? 30 : due(x) < Infinity ? 10 : 0) +
    (x.kind === 'decision' ? 5 : 0)
  const order = (a, b) =>
    baseline
      ? due(a) - due(b) || a.id.localeCompare(b.id)
      : rank(b) - rank(a) || eff(a) - eff(b) || due(a) - due(b) || a.id.localeCompare(b.id)
  const ready = (x, assigned) =>
    x.deps.every((id) => get(id)?.status === 'done' || assigned.some((s) => s.id === id))
  const earliest = (x, assigned) =>
    Math.max(start, ...assigned.filter((s) => x.deps.includes(s.id)).map((s) => s.e))

  // 3. Reserve exact times, or report a conflict if the time is taken or a prerequisite is not done by then.
  function protect(x, s, e, active = false) {
    const slot = { s, e, id: x.id, protected: true, active }
    if (
      s < start ||
      e > end ||
      e <= s ||
      !ready(x, slots) ||
      s < earliest(x, slots) ||
      [...busy, ...slots].some((b) => overlaps(b, slot))
    ) {
      conflicts.push(x.id)
      return
    }
    slots.push(slot)
    pending = pending.filter((y) => y !== x)
  }
  const f = state.focus
  if (f && f.day === day && f.end > start) {
    const x = pending.find((y) => y.id === f.id)
    if (x) protect(x, start, f.end, true)
  }
  for (const x of pending
    .slice()
    .sort((a, b) => Number(!!a.deps.length) - Number(!!b.deps.length) || order(a, b)))
    if (x.fixed?.slice(0, 10) === day) {
      const s = toMinutes(x.fixed.slice(11))
      const n = slots.length
      // Reserve each unmet predecessor before protecting the dependent block.
      function reserve(y) {
        if (y.status === 'done') return true
        if (slots.some((a) => a.id === y.id)) return slots.find((a) => a.id === y.id).e <= s
        if (y.fixed?.startsWith(day) || !y.deps.every((id) => reserve(get(id)))) return false
        const b = fit(y, slots)
        if (!b || b.e > s) return false
        slots.push(b)
        return true
      }
      if (x.deps.every((id) => reserve(get(id)))) protect(x, s, s + x.minutes)
      else conflicts.push(x.id)
      if (conflicts.includes(x.id)) slots.splice(n)
      else pending = pending.filter((y) => !slots.some((a) => a.id === y.id))
    }

  // The earliest uninterrupted opening for x, given the busy time and the slots already assigned.
  function fit(x, assigned) {
    let s = earliest(x, assigned)
    for (const b of [...busy, ...assigned].sort((a, b) => a.s - b.s)) {
      if (s + x.minutes <= b.s) break
      if (s < b.e) s = b.e
    }
    return s + x.minutes <= end ? { id: x.id, s, e: s + x.minutes } : null
  }

  // Can all of `rest` still meet its deadlines? Tries the possible orders of firm work and its prerequisites.
  // Placing each item at its earliest opening is enough, because tasks are whole and never split.
  // The search stops at 13 items or 8,000 calls and then sets `limited`, which the page shows as a warning.
  let budget = 8000
  let limited = false
  function feasible(rest, assigned) {
    if (!rest.length) return true
    if (--budget < 0 || rest.length > 13) {
      limited = true
      return false
    }
    for (const x of rest)
      if (ready(x, assigned)) {
        const a = fit(x, assigned)
        if (!a || a.e > eff(x)) return false
      }
    for (const x of rest)
      if (ready(x, assigned)) {
        const a = fit(x, assigned)
        if (
          feasible(
            rest.filter((y) => y !== x),
            [...assigned, a],
          )
        )
          return true
      }
    return false
  }

  // 4. Fill the rest of the day. Take the most preferred item that still leaves room for every firm deadline.
  // If nothing does, take the most urgent one.
  while (pending.length) {
    const choices = pending
      .filter((x) => ready(x, slots))
      .sort(order)
      .map((x) => ({ x, a: fit(x, slots) }))
      .filter((c) => c.a)
    if (!choices.length) break
    let chosen = choices[0]
    if (!baseline) {
      const hardSet = pending
        .filter((x) => eff(x) < Infinity && eff(x) >= start + x.minutes)
        .sort((a, b) => eff(a) - eff(b))
      if (hardSet.length) {
        chosen =
          choices.find(
            ({ x, a }) =>
              a.e <= eff(x) &&
              feasible(
                hardSet.filter((y) => y !== x),
                [...slots, a],
              ),
          ) || choices.slice().sort((a, b) => eff(a.x) - eff(b.x))[0]
      }
    }
    slots.push(chosen.a)
    pending = pending.filter((x) => x !== chosen.x)
  }

  // 5. Explain what did not fit, and collect the results.
  for (const x of pending)
    reasons.set(
      x.id,
      ready(x, slots) ? `No uninterrupted ${x.minutes} min left` : 'Prerequisite does not fit',
    )
  slots.sort((a, b) => a.s - b.s)
  const slot = (id) => slots.find((s) => s.id === id)
  if (f && !slot(f.id)?.active && !conflicts.includes(f.id)) conflicts.push(f.id)
  const misses = open.filter((x) => hard(x) && takesTime(x) && (!slot(x.id) || slot(x.id).e > due(x)))

  // The free window from now ends at the next event's buffer, or at the end of the workday.
  const until = Math.max(
    start,
    Math.min(end, ...events.filter((x) => x.e + state.buffer > start).map((x) => x.s - state.buffer)),
  )
  const next = slots[0] && get(slots[0].id)
  const later = open.filter((x) => !slot(x.id) && x.kind !== 'note' && x.kind !== 'wait')
  const alternatives = slots
    .slice(1)
    .map((s) => get(s.id))
    .concat(later.filter(takesTime))
  return {
    day,
    start,
    end,
    events,
    slots,
    misses,
    reasons,
    conflicts,
    limited,
    next,
    until,
    later,
    alternatives,
    open,
    slot,
    due,
    eff,
  }
}
