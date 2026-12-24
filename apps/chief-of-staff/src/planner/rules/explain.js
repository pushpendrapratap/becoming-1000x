'use strict'
// Puts a plan into words: why an item is where it is, and what moved between two plans. Decides nothing.

// One line for "Why this?". Every part comes from a field of the item or its slot.
function rationale(x, p, state) {
  if (!isOpen(x)) return x.status === 'done' ? 'Completed' : 'Dropped or canceled'
  if (p.reasons.has(x.id)) return p.reasons.get(x.id)
  const slot = p.slot(x.id)
  return [
    slot?.active
      ? 'Focus in progress'
      : slot?.protected
        ? 'Protected focus time'
        : x.locked
          ? 'Locked priority'
          : '',
    `${['', 'Low', 'Normal', 'High'][x.priority]} impact`,
    x.goal && state.goal ? `supports “${state.goal}”` : '',
    x.due ? (x.hard ? 'firm deadline ' : 'target ') + x.due.replace('T', ' ') : '',
    p.eff(x) < Infinity && p.eff(x) < p.due(x) ? 'needed for a firm deadline' : '',
    x.deps.length
      ? `after ` + x.deps.map((id) => state.items.find((y) => y.id === id)?.title || id).join(', ')
      : '',
    slot ? `${toTime(slot.s)}–${toTime(slot.e)} fits outside calendar buffers` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

// The Changes list: one line per item whose slot moved between two plans.
function describeMoves(before, after, old, updated) {
  const lines = []
  for (const id of new Set([...before.slots, ...after.slots].map((s) => s.id))) {
    const a = before.slot(id)
    const b = after.slot(id)
    const x = updated.items.find((x) => x.id === id) || old.items.find((x) => x.id === id)
    const show = (s) => (s ? `${toTime(s.s)}–${toTime(s.e)}` : 'Unscheduled')
    if (show(a) !== show(b))
      lines.push(
        `${x.title} • ${show(a)} → ` + (b ? show(b) : after.reasons.get(id) || x.status || 'Unscheduled'),
      )
  }
  return lines
}
