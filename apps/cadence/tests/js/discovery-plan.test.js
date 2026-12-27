// A prediction or self-check is never evidence of independent transfer.
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const ctx = { window: {} }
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
