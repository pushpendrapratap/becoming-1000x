// What local practice asks: graders get the whole question, the chapter test stays unseen
// and a second case belongs to what was just studied. All text here is invented.
'use strict'
const assert = require('node:assert/strict')
const { build, sample } = require('../../reader/discovery-source.js')

// One chapter of sentences. A [page, sentence] pair chooses the page.
function pdf(lines, rows) {
  return {
    book: {
      chapters: [{ name: 'Harbour', at: 0 }],
      items: lines.map((line, i) => Array.isArray(line) ? { ch: 0, p: line[0], t: line[1] } : { ch: 0, p: i + 1, t: line }),
    },
    tests: rows ? [rows] : [],
  }
}
const right = q => q.options[q.answer]

const ferry = 'The night ferry waits for the late train before it leaves the quay.'
const pilot = 'The harbour pilot boards every tanker beyond the outer light.'
const bank = [
  [1, 'What does the night ferry wait for?', 'The timetable links it to the train.', 'The late train', 'The high tide', 'A harbour pilot'],
  [2, 'Where does the pilot board a tanker?', 'Boarding happens before the narrow channel.', 'Beyond the outer light', 'At the quay', 'Inside the dry dock'],
]
const tested = build(pdf([ferry, pilot], bank), 0)
// An examiner sees only the prompt and the criteria.
const asked = tested.apply
assert.ok(tested.teach.includes(asked.question), 'the prompt names the question on screen')
for (const option of asked.options) assert.ok(tested.teach.includes(option), option)
assert.ok(tested.criteria[0].includes(right(asked)) && tested.criteria[0].includes('channel'))
assert.ok(asked.options.some(o => o !== right(asked) && tested.criteria[1].includes(o)))
assert.ok(tested.criteria.length <= 4)
const shop = sample()
assert.match(shop.teach, /3 s per card.*12 s/)
const priced = build(pdf(['Decoding takes 10 ms per token.']), 0)
assert.match(priced.teach, /10 ms per token/)
console.log('PASS the grading prompt and criteria carry the question and its answer')

const without = build(pdf([ferry, pilot], bank), 0, { bank: false })
assert.ok(bank.every(row => ![without.predict, without.apply].some(q => q?.question === row[1])))
assert.equal(tested.predict.question.endsWith('?'), true)
console.log('PASS practice before the chapter test leaves its questions unasked')
