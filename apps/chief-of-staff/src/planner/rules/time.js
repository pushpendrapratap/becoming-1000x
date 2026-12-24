'use strict'
// Dates and times. Pure functions: no page, no storage.
//
// A "stamp" is a wall-clock time in the workspace's time zone, written YYYY-MM-DDTHH:mm. Stamps sort correctly
// as plain text, so the code compares them with < and >. Inside one day the scheduler counts minutes since
// midnight (540 is 09:00).

const twoDigits = (n) => String(n).padStart(2, '0')

// 540 -> '09:00'
const toTime = (m) => `${twoDigits(Math.floor(m / 60))}:${twoDigits(m % 60)}`

// '09:00' -> 540
const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const addDays = (d, n = 1) => new Date(Date.parse(`${d}T12:00Z`) + n * 86400000).toISOString().slice(0, 10)

// The wall-clock stamp in a time zone. An unknown zone name throws, which Settings relies on.
const timeInZone = (zone, time = new Date()) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(time)
      .map((x) => [x.type, x.value]),
  )
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}

const validDate = (d) => /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && addDays(d, 0) === d
const validTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)

// Returns the stamp unchanged, or throws if it is not a real date and time.
function checkStamp(t) {
  if (
    typeof t !== 'string' ||
    t.length !== 16 ||
    !validDate(t.slice(0, 10)) ||
    t[10] !== 'T' ||
    !validTime(t.slice(11))
  )
    throw Error('Expected a valid date and time, YYYY-MM-DDTHH:mm.')
  return t
}

// Converts a stamp between time zones. A clock change can skip an hour or repeat one. Such a time has no
// single answer, so it is refused instead of guessed.
function convertZone(t, from, to) {
  checkStamp(t)
  if (!from) return t
  const guess = Date.parse(`${t}Z`)
  let utc = guess
  for (let i = 0; i < 4; i++) utc += guess - Date.parse(`${timeInZone(from, utc)}Z`)
  if (
    timeInZone(from, utc) !== t ||
    timeInZone(from, utc - 3600000) === t ||
    timeInZone(from, utc + 3600000) === t
  )
    throw Error(`Ambiguous or missing time in ${from}. Export using UTC.`)
  return timeInZone(to, utc)
}
