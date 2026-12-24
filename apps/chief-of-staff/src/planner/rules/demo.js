'use strict'
// The synthetic Tuesday that the Demo workspace starts from. Its files are in resources/demo-day/.

const demoTime = '2026-12-22T09:00'

function demoWorkspace(files) {
  const s = emptyWorkspace('Asia/Kolkata')
  Object.assign(s, { now: demoTime, goal: 'Deliver a reliable pilot to Mira today' })
  for (const name of ['voice', 'cadence', 'code', 'memory', 'overnight']) mergeFeed(s, files[name], demoTime)
  mergeEvents(s, readICS(files.calendar, s.zone, 'Pilot.ics', demoTime))
  return s
}
