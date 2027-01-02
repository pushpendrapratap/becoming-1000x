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
const pilot = 'The harbour pilot boards the night ferry beyond the outer light.'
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

// A second case comes from what was explored: the same page or the same ideas.
const queue = 'When the dispatch queue fills, new parcels wait at the sorting gate.'
const unrelated = 'The editor is grateful because her family kept the kettle warm.'
const near = 'A second sorting gate helps because parcels leave the dispatch queue sooner.'
assert.equal(build(pdf([[1, queue], [9, unrelated]]), 0).apply, null)
const second = build(pdf([[1, queue], [9, unrelated], [12, near]]), 0)
assert.match(second.apply.why, /Page 12/)

// In a repository the second stop is in the same file, and a readme gap is a last resort.
const stop = (p, focus, solution) => ({ p, ch: 0, focus, solution, options: [solution, 'other_name', 'third_name'] })
const said = p => ({ p, ch: 0, t: 'Stop ' + p + ' explained.' })
const ref = (file, text) => ({ file, start: 1, line: 1, excerpt: [text] })
function repo(paths, stops) {
  return {
    files: paths.map(path => ({ path })),
    book: {
      code: true, chapters: [{ at: 0, name: 'Docks' }],
      items: stops.flatMap(([focus, solution], i) => [stop(i + 1, 'Which name fills this gap?\n' + focus, solution), said(i + 1)]),
      refs: [null, ...stops.map(([focus, solution, file]) => ref(file, focus.replace('____', solution)))],
    },
  }
}
const elsewhere = build(repo(['README.md', 'dock.py', 'crane.py'], [
  ['Run ____ first', 'setup', 0],
  ['def ____(ship):', 'moor', 1],
  ['def ____(load):', 'lift', 2],
]), 0)
assert.match(elsewhere.predict.question, /\(ship\)/, 'code before a readme')
assert.equal(elsewhere.apply, null, 'another file is another subject')
const same = build(repo(['dock.py', 'crane.py'], [
  ['def ____(ship):', 'moor', 0],
  ['def ____(load):', 'lift', 1],
  ['def ____(rope):', 'untie', 0],
]), 0)
assert.match(same.apply.question, /\(rope\)/)
const readme = build(repo(['README.md'], [['Run ____ first', 'setup', 0]]), 0)
assert.match(readme.predict.question, /first/)
console.log('PASS a second case shares a page, ideas or a file with the first')

// A sentence that cannot be split into a real question is only ever recalled, or left out.
const split = line => build(pdf([line, 'Porters stack the crates beside the crane every morning.']), 0)
for (const line of [
  'Crews check the moorings as something to do when arriving at an unfamiliar quay.',
  'The harbour master adds a second tug if needed [8].',
  'The logbook lists every vessel the crew should know when to call a tug.',
  'Porters sort the crates at night when it is registered as fragile cargo.',
  'But the tide always wins when the skipper ignores the chart.',
  'Two of the causes were a worn rope and a very late tug.',
  'Skippers who study the chart carefully and reduce speed near the bar.',
  'Figure 8.2 shows the winch that crews use when the anchor drags badly.',
  'Write to permissions@example.com when you want to copy the harbour map.',
  'When the crane stops (for example after a fault, the crew waits.',
]) {
  const made = split(line)
  const questions = [made?.predict, made?.apply].filter(Boolean).map(q => q.question).join(' ')
  assert.doesNotMatch(questions, /What follows|author finish|Why does the author|qualification|relate to/, line)
}
assert.match(split('When the swell rises above two metres, pilots stay ashore until it drops.').predict.question, /relate to/)
console.log('PASS fragments, captions and front matter never become claim questions')

// Chapter-test rows that answer themselves, or that no passage supports, are passed over.
const row = (question, why, ...options) => [1, question, why, ...options]
const circular = row('What lets repeated sailing happen daily?', 'The timetable repeats.', 'Repeated sailing', 'A fixed berth', 'Extra crew')
const front = row('How do I feel in the acknowledgments about my editor?', 'Gratitude.', 'Grateful', 'Annoyed', 'Indifferent')
const plain = row('What does the night ferry wait for?', 'The timetable links it to the late train.', 'The late train', 'The high tide', 'A pilot')
const filtered = build(pdf([ferry, pilot], [circular, front, plain]), 0)
assert.equal(filtered.predict.question, plain[1])
const unsupported = row('Which colour marks a northern buoy?', 'Convention.', 'Black above yellow', 'Red', 'Green')
const weak = build(pdf([ferry], [unsupported]), 0)
assert.doesNotMatch(weak.predict.repair + weak.visual.steps[0].detail, /night ferry/)
assert.doesNotMatch(build(pdf([ferry], [unsupported, plain]), 0).predict.question, /buoy/)
console.log('PASS weak, circular and front-matter test rows are not practised')

// The second question never offers the answer that was just revealed.
const links = build(pdf([
  [1, 'When the swell rises above two metres, pilots stay ashore near the harbour bar.'],
  [1, 'When the fog reaches the harbour bar, every ferry slows to a crawl.'],
  [1, 'When the tide falls below the harbour bar, barges wait in the outer roads.'],
  [1, 'When the wind backs north over the harbour bar, cranes stop lifting steel.'],
]), 0)
assert.ok(links.apply && !links.apply.options.includes(right(links.predict)))
console.log('PASS the second case brings its own choices')

// A lab needs a sentence about what it models.
for (const line of [
  'We read the batch of harbour messages and one request had been left out.',
  'The ferry crews normally run the winch with a batch size of one request.',
]) assert.equal(build(pdf([line]), 0).visual.kind, 'sequence', line)
console.log('PASS a batch of messages is not a batching experiment')

const listing = row('What does listing 4.1 show?', 'It sends one message to the night ferry.', 'Sending', 'Waiting', 'Mooring')
assert.doesNotMatch(build(pdf([ferry, pilot], [listing, plain]), 0).predict.question, /listing/)
const headed = build(pdf(['3.1 Planning a harbour crossing', 'How to load the ferry using ramps and cranes',
  'The night ferry carries parcels over the wide grey estuary.']), 0)
assert.match(headed.predict.question, /estuary|ferry|parcels|carries/)
assert.doesNotMatch(headed.predict.question, /ramps|3\.1/)
console.log('PASS listings and headings are not questions')

// The title stands above both cases, so it may answer neither of them.
const harbour = () => pdf([[1, queue], [9, unrelated], [12, near]])
for (const part of ['predict', 'apply']) {
  const named = harbour()
  const answer = right(build(harbour(), 0)[part])
  named.book.chapters[0].name = answer
  const made = build(named, 0)
  assert.equal(right(made[part]), answer, 'the name changed no question')
  assert.equal(made.title, 'Chapter 0', part)
}
console.log('PASS no title shows the answer of either case')
