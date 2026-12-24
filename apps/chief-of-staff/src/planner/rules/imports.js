'use strict'
// Turns outside text into workspace data: pasted notes, .ics calendar files and JSON feeds.
// Everything here is untrusted input. It is checked and stored as data and never executed.
// docs/import-formats.md describes both file formats.

// One item per line of pasted notes. The type is guessed from the first words. Unclear lines stay notes,
// which never take time, and a person reviews every guess before saving.
function parseNotes(text, stamp) {
  return text
    .split(/\n+/)
    .map((line) => line.replace(/^[-*•\s]+/, '').trim())
    .filter(Boolean)
    .map((title) => {
      const kind = /^(waiting|await|blocked on)|owes me/i.test(title)
        ? 'wait'
        : /^(decide|decision|choose)/i.test(title)
          ? 'decision'
          : /^(idea|maybe|could|someday|what if)/i.test(title)
            ? 'idea'
            : /^(todo|task|send|finish|call|write|review|prepare|draft|follow up|i('ll| will| promised)|promise)/i.test(
                  title,
                )
              ? 'task'
              : 'note'
      const match = title.match(/\b(\d{1,3})\s*(min|m\b)/i)
      return {
        title,
        kind,
        minutes: match ? Math.min(720, Math.max(1, +match[1])) : kind === 'decision' ? 10 : 30,
        priority: 2,
        deps: [],
        source: 'Quick capture',
        stamp,
        detail: title,
      }
    })
}

// A deliberately small .ics reader. Anything it cannot represent exactly, such as recurring events, throws,
// and then nothing is imported. Cancelled or free events are returned with remove: true.
function readICS(text, zone, source, stamp) {
  const lines = text
    .replace(/\r?\n[ \t]/g, '')
    .split(/\r?\n/)
    .map((x) => x.trim())
  if (!lines.includes('BEGIN:VCALENDAR') || !lines.includes('END:VCALENDAR'))
    throw Error('Expected a VCALENDAR file.')
  const events = []
  let event
  let alarm = false
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      if (event) throw Error('Nested calendar entries.')
      event = {}
      continue
    }
    if (!event) continue
    if (line === 'BEGIN:VALARM') {
      alarm = true
      continue
    }
    if (line === 'END:VALARM') {
      alarm = false
      continue
    }
    if (alarm) continue
    if (line === 'END:VEVENT') {
      const id = event.UID?.v
      if (!id) throw Error('Missing event UID.')
      if (event.STATUS?.v === 'CANCELLED' || event.TRANSP?.v === 'TRANSPARENT') {
        events.push({ id, remove: true })
        event = null
        continue
      }
      function convert(field) {
        if (!field) throw Error('Missing calendar time. Export explicit start and end times.')
        const m = field.v.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/)
        if (!m || (m[6] && m[6] !== '00')) throw Error('Only whole-minute events are supported.')
        return convertZone(
          `${m[1]}-${m[2]}-${m[3]}T${m[4] || '00'}:${m[5] || '00'}`,
          m[7] ? 'UTC' : field.tz,
          zone,
        )
      }
      const start = convert(event.DTSTART)
      const end = event.DTEND
        ? convert(event.DTEND)
        : event.DTSTART.v.length === 8
          ? `${addDays(start.slice(0, 10))}T00:00`
          : convert(null)
      if (end <= start) throw Error('Invalid event interval.')
      events.push({
        id,
        title: event.SUMMARY?.v.replace(/\\([,;])/g, '$1') || 'Busy',
        start,
        end,
        source,
        stamp,
      })
      event = null
      continue
    }
    const i = line.indexOf(':')
    const key = line.slice(0, i).split(';')[0].toUpperCase()
    if (['RRULE', 'EXRULE', 'RDATE', 'EXDATE', 'RECURRENCE-ID'].includes(key))
      throw Error('Recurring events require an expanded export with separate UIDs. No events imported.')
    if (['UID', 'SUMMARY', 'DTSTART', 'DTEND', 'STATUS', 'TRANSP'].includes(key))
      event[key] = { v: line.slice(i + 1), tz: line.slice(0, i).match(/TZID="?([^";]+)/i)?.[1] }
  }
  if (event || !events.length) throw Error('No complete events found.')
  return events
}

// The event id is the merge key: the latest imported copy wins.
function mergeEvents(s, events) {
  for (const x of events) {
    s.events = s.events.filter((y) => y.id !== x.id)
    if (!x.remove) s.events.push(x)
  }
}

// Merges a version 1 JSON feed and returns how many items changed. Newer stamps win and repeats are ignored.
// New data for an item that was edited, finished or dropped here waits in item.update for a person to accept.
function mergeFeed(s, data, now) {
  if (
    data.version !== 1 ||
    typeof data.source !== 'string' ||
    !data.source.trim() ||
    !Array.isArray(data.items) ||
    data.items.length > 300
  )
    throw Error('Expected a v1 source with up to 300 items.')
  if (s.items.length + data.items.filter((r) => !s.items.some((x) => x.id === r.id)).length > 500)
    throw Error('This workspace supports 500 items.')
  const stamp = checkStamp(data.stamp)
  if (stamp > now) throw Error('Source timestamp is in the future.')
  const key = (v) => typeof v === 'string' && /^[a-z0-9_-]{1,64}$/i.test(v)
  let count = 0
  for (const r of data.items) {
    if (!key(r.id)) throw Error('Invalid record ID.')
    const prev = s.items.find((x) => x.id === r.id)
    if (prev && prev.source !== data.source) throw Error('ID belongs to another source.')
    if (prev && (prev.updateStamp || prev.stamp) >= stamp) continue
    if (r.status === 'canceled') {
      if (prev) {
        prev.status = 'canceled'
        prev.stamp = stamp
        delete prev.update
        delete prev.updateStamp
        count++
      } else
        s.items.push({
          id: r.id,
          source: data.source,
          stamp,
          status: 'canceled',
          kind: 'note',
          priority: 1,
          minutes: 1,
          title: r.id,
          deps: [],
          imported: true,
        })
      continue
    }
    if (
      !['task', 'decision', 'wait', 'idea', 'note'].includes(r.kind) ||
      typeof r.title !== 'string' ||
      !r.title.trim() ||
      r.title.length > 500 ||
      !Number.isInteger(r.minutes ?? 30) ||
      (r.minutes ?? 30) < 1 ||
      (r.minutes ?? 30) > 720 ||
      ![1, 2, 3].includes(r.priority ?? 2) ||
      !Array.isArray(r.deps ?? []) ||
      !(r.deps ?? []).every(key)
    )
      throw Error(`Invalid item ${r.id}`)
    const x = {
      id: r.id,
      title: r.title,
      kind: r.kind,
      priority: r.priority ?? 2,
      minutes: r.minutes ?? 30,
      due: r.due ? checkStamp(r.due) : '',
      hard: r.hard === true,
      goal: r.goal === true,
      block: typeof r.block === 'string' ? r.block : '',
      deps: r.deps ?? [],
      source: data.source,
      stamp,
      imported: true,
      detail: typeof r.detail === 'string' ? r.detail : r.title,
    }
    if (prev) {
      if (prev.edited || prev.status === 'done' || prev.localDrop) {
        prev.update = x
        prev.updateStamp = stamp
      } else Object.assign(prev, x, { status: '', confirmed: false })
    } else s.items.push(x)
    count++
  }
  return count
}
