// A prediction or self-check is never evidence of independent transfer.
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
// The steps of extras.js, which needs a whole page.
const ctx = { window: {}, daysUntilReview: (level) => [1, 3, 7, 16, 35, 90, 180][Math.min(level, 6)] }
vm.runInNewContext(fs.readFileSync(__dirname + '/../../reader/discovery-plan.js', 'utf8'), ctx)
const plan = ctx.window.DiscoveryPlan
const generated = Array.from({length: 10}, (_, i) => ({key: 'g' + i, graded: true, ch: i+1}))
const rows = [{key: 'c1', ch: 1}, ...generated]
const state = {c1: {reason: {first: true, completed:true}, applied: true}}
const score = () => JSON.parse(JSON.stringify(plan.stats(rows, state, 11)))
assert.deepEqual(score(), {total:10, pass:0, miss:0, unscored:0, unseen:10, due:0, delayed:0})
for (const {key} of generated) {
  state[key] = {applied:true, studied:10, day:11, reason:{first:true,completed:true}}
}
assert.equal(score().pass, 10)
state.g1.reason.first = null
state.g2.applied = false
state.g3.reason.first = false
state.g4.day = 10
state.g5.helped = true
delete state.g6.reason
delete state.g7.day
delete state.g7.applied
delete state.g7.reason
assert.deepEqual(score(), {total:10, pass:4, miss:2, unscored:3, unseen:1, due:1, delayed:5})
assert.equal(plan.next(rows, state, 11).key, 'g7')
assert.equal(plan.next(rows, state, 10).key, 'g6')
assert.equal(plan.next([], {}, 10), undefined)
const postponed = { c1: { studied: 10, deferred: true } }
assert.equal(plan.next([rows[0]], postponed, 10), undefined)
assert.equal(plan.next(rows, postponed, 10).key, 'g0')
assert.equal(plan.next(rows, postponed, 11).key, 'c1')
const a = {answer:1,why:'A reason',repair:'Another representation'}
const record = {}
plan.answer(record, a, 0, 10)
plan.answer(record, a, 1, 11)
assert.equal(record.applied,false)
assert.equal(record.day,10)
assert.equal(record.last,1)
assert.equal(record.tries,2)
assert.equal(plan.outcome({practiceOnly:true}, record),'practice')
console.log('PASS discovery plan · scope, first tries, help, reviews and retries')

// A finished exercise returns: tomorrow after a miss, then further apart after each pass.
const kept = { studied: 10, reason: { completed: true } }
plan.schedule(kept, false, 10)
assert.equal(plan.due(kept, 10), false)
assert.equal(plan.due(kept, 11), true)
assert.equal(plan.next(rows, { g0: kept }, 11).key, 'g0')
plan.schedule(kept, true, 11)
assert.equal(kept.review.day, 14)
plan.schedule(kept, true, 14)
assert.equal(kept.review.day, 21)
plan.schedule(kept, true, 21)
assert.equal(kept.review.day, 37, 'not every week for ever')
plan.schedule(kept, false, 37)
assert.equal(kept.review.day, 38)
assert.equal(plan.due({ studied: 10, reason: { completed: true } }, 99), false, 'old records stay unscheduled')
console.log('PASS discovery plan · missed and passed exercises come back')

// Start with what is being read, once nothing is owed or half done.
const book = [{ key: 'a', ch: 0 }, { key: 'b', ch: 1 }, { key: 'c', ch: 2 }, { key: 'q' }]
assert.equal(plan.next(book, {}, 10, 1).key, 'b')
assert.equal(plan.next(book, { b: { reason: { completed: true } } }, 10, 1).key, 'c', 'then what comes after')
assert.equal(plan.next(book, { b: { reason: { completed: true } }, c: { reason: { completed: true } } }, 10, 1).key, 'a')
assert.equal(plan.next(book, { c: { studied: 9 } }, 10, 0).key, 'c', 'what is due still comes first')
assert.equal(plan.next(book, {}, 10).key, 'a')
console.log('PASS discovery plan · the chapter being read comes first')
