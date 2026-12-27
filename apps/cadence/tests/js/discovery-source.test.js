// Synthetic imported editions exercise offline activities without opening the reader or a library.
'use strict'
const assert = require('node:assert/strict')
const { build, sample } = require('../../reader/discovery-source.js')

function pdf(...lines) {
  return {
    book: {
      chapters: [{ name: 'Introduction', at: 0 }, { name: 'Decoding', at: 1 }],
      items: [
        { p: 1, ch: 0, t: 'Systems. Listen for the main idea and how you could use it.' },
        ...lines.map((t, i) => ({ ch: 1, p: i + 2, t })),
        { p: lines.length + 1, ch: 1, t: 'Time for a field test.', quiz: true },
      ],
    },
  }
}

function answer(test) {
  assert.equal(new Set(test.options).size, 3)
  assert.ok(test.why && test.repair)
  return test.options[test.answer]
}

const rate = pdf('A new key takes 16 bytes per token in this example.')
assert.equal(build(rate, 0), null)
const lab = build(rate, 1)
assert.equal(lab.practiceOnly, true)
assert.equal(lab.visual.kind, 'lab')
assert.match(lab.visual.condition, /constant/i)
assert.equal(lab.visual.expr, '16*x')
assert.match(lab.predict.question, /4 tokens/)
assert.equal(answer(lab.predict), '64 bytes')
assert.match(lab.apply.question, /80 bytes/)
assert.equal(answer(lab.apply), '5 tokens')
assert.deepEqual(build(rate, 1), lab)
console.log('PASS explicit unit cost, forward prediction and inverse practice')

const result = 'Median latency fell from 16.5 ms to 12 ms under load.'
const research = pdf('Abstract', 'We compare two schedules.', 'Results', result)
const paper = build(research, 1)
assert.deepEqual(paper.ref, { p: 5, i: 4 })
assert.equal(paper.visual.kind, 'compare')
assert.deepEqual(paper.visual.values, [16.5, 12])
assert.equal(paper.visual.unit, 'ms')
assert.ok(paper.predict.why.includes(result))
assert.ok(!paper.predict.question.includes('12 ms'))
assert.ok(!paper.predict.question.includes('fell'))
assert.ok(!paper.goal.includes('12 ms'))
assert.equal(answer(paper.predict), 'Lower')
for (const text of [
  'The delay changed from 20 ms to 1 s.',
  'Times range from 4 ms to 700 ms.',
  'Costs did not fall from 90 ms to 5 ms.',
  'The delay rose from 20 ms to 30 ms/token.',
  'The test needs 0.16 bytes per token.',
  'The test needs 1,016 bytes per token.',
  'The test needs 16 bytes per token per layer.',
]) assert.equal(build(pdf(text), 1).visual.kind, 'sequence', text)
console.log('PASS paper compares only explicit, unambiguous observations')

const claim = 'A queue grows because arrivals outpace service.'
const chapter = pdf('Introduction', claim, 'When traffic subsides, workers drain the queue.')
const narrative = build(chapter, 1)
assert.equal(narrative.visual.kind, 'sequence')
assert.ok(narrative.visual.steps.some(s => s.detail.includes('arrivals outpace service')))
assert.ok(narrative.predict.why.includes(claim))
assert.ok(!narrative.predict.question.includes('because'))
assert.ok(narrative.apply && narrative.apply.question !== narrative.predict.question)
assert.deepEqual(narrative.ref, { p: 3, i: 2 })
assert.equal(build(pdf('Blue.'), 1), null)
assert.equal(build(pdf(), 1), null)
assert.equal(build(pdf(), 2), null)
assert.ok(build({ book: { chapters: [{ at: 0, name: 'Preface' }], items: [{ p: 2, ch: 0, t: claim }] } }, 0))
const split = pdf('A stitch in time saves nine.', 'Each allocation costs 40 bytes per token.')
split.book.chapters.push({ at: 2, name: 'Next' })
split.book.items[2].ch = 2
assert.equal(build(split, 1).visual.kind, 'sequence')
console.log('PASS source clauses, prefaces, chapter boundaries and short editions')

const curated = pdf('The control team tests only the baseline.', 'The test team checks a variant.')
const first = [2, 'Which team tests the baseline?', 'Only the control team does.', 'Control', 'Variant', 'Both']
curated.tests = [null, [first, first, [3, 'Who checks a variant?', 'The second team.', 'Test', 'Neither', 'Both']]]
const activity = build(curated, 1)
assert.equal(answer(activity.predict), 'Control')
assert.equal(answer(activity.apply), 'Test')
assert.equal(first[3], 'Control')
assert.equal(activity.ref.i, 1)
console.log('PASS distinct bank questions, aligned with their passages')

const branch = 'if count < 1:'
const body = 'return []'
const line = 'Which statement comes first inside this branch of chunks?  util.py · L8\n' + branch
const prompt = { p: 1, ch: 1, focus: line, solution: body, options: [body, 'return None', 'return False'], branch: true }
const repo = {
  files: [{ path: 'util.py' }],
  book: {
    code: true,
    chapters: [{ at: 0, name: 'Orientation' }, { at: 1, name: 'Functions' }],
    items: [{ p: 1, ch: 0, t: 'Welcome.' }, prompt, { p: 1, ch: 1, t: 'An empty list comes back.' }],
    refs: [null, { file: 0, start: 7, line: 8, excerpt: ['def chunks(count):', '    ' + branch, '        ' + body, '    return run(count)'] }],
  },
}
assert.equal(build(repo, 0), null)
const trace = build(repo, 1)
assert.equal(trace.visual.kind, 'trace')
assert.ok(trace.visual.steps.some(s => s.label.includes('8') && s.detail.includes(branch)))
assert.ok(trace.visual.steps.some(s => s.label.includes('9') && s.detail.includes(body)))
assert.ok(!trace.predict.question.includes(body))
assert.equal(answer(trace.predict), body)
assert.deepEqual(trace.ref, { i: 1, p: 1 })
assert.equal(trace.apply, null)
const positions = new Set(Array.from({ length: 12 }, (_, n) => {
  prompt.options[0] = prompt.solution = 'return ' + n
  return build(repo, 1).predict.answer
}))
assert.equal(positions.size, 3)
console.log('PASS repository trace uses numbered snapshot lines, answers vary reproducibly')

const synthetic = pdf(
  'I left home because I wanted to study computers.',
  'Title | 33 When workers stall, the machine is cold.',
  'When the batch size doubles, the memory requirement',
  'increases because each sequence holds a separate cache.',
  'When queues fill up, clients wait for available capacity.',
  'When the cache is empty, the server recomputes each prefix.',
)
const resultCase = build(synthetic, 1)
assert.match(resultCase.predict.question, /batch size/)
assert.match(answer(resultCase.predict), /increases/)
assert.equal(resultCase.ref.p, 4)
assert.ok(!resultCase.predict.question.includes('increases'))
assert.ok(resultCase.apply)
const delay = build(pdf('Reusing cache entries reduces the latency of repeated prompts.'), 1)
assert.match(answer(delay.predict), /reduces/)
assert.ok(!delay.predict.question.includes('reduces'))
assert.equal(build(pdf('One example of geometry is a right triangle.'), 1).visual.kind, 'sequence')
assert.equal(build(pdf('A right triangle satisfies the Pythagorean theorem.'), 1).visual.kind, 'tiles')
const blank = pdf('Shared reservations can strain available bandwidth.')
blank.tests = [null, [[2, 'Complete the passage. Shared reservations can strain available ____.', blank.book.items[1].t, 'bandwidth', 'traffic', 'analysis']]]
assert.equal(build(blank, 1).visual.steps[0].detail, 'bandwidth')
console.log('PASS technical claims over anecdotes, joined context, geometric trigger and faithful blanks')

assert.deepEqual(resultCase.predict.options.slice().sort(), [
  'the memory requirement decreases', 'the memory requirement increases', 'the memory requirement stays constant',
])
assert.deepEqual(resultCase.visual.steps.map(s => s.detail), [
  'When the batch size doubles', 'the memory requirement increases', 'each sequence holds a separate cache',
])
assert.ok(delay.predict.options.includes('increases the latency of repeated prompts'))
assert.ok(!delay.predict.options.some(o => o.includes('passage')))
const paperResults = build(pdf(
  'The main result concerns the control group.',
  'We observed a 10% drop in yield in the presence of water.',
  'We measured a 45% gain in the absence of heat.',
  'We found no change at room temperature.',
), 1)
assert.ok(answer(paperResults.predict).includes('10% drop'))
console.log('PASS predict a directional change, then reveal the stated mechanism or experimental result')

const Scenes = require('../../reader/scenes.js')
const examples = [
  ['The model weights occupy most of the GPU memory during decoding.', 3, 6, '6 GB', '5 billion weights'],
  ['Memory bandwidth limits how quickly the GPU can read the data.', 4, 20, '20 ms', '30 ms'],
  ['A larger batch size improves throughput but can increase latency.', 4, 4, '4 ms', '6 requests'],
]
for (const [line, x, expected, correct, second] of examples) {
  const lesson = build(pdf('Some preliminary remarks.', line), 1)
  assert.equal(lesson.visual.kind, 'lab')
  assert.equal(Scenes.evaluate(lesson.visual.expr, { x }), expected)
  assert.match(lesson.visual.condition, /example|illustration|imagine/i)
  assert.ok(lesson.explain.includes(line))
  assert.equal(answer(lesson.predict), correct)
  assert.equal(answer(lesson.apply), second)
  assert.deepEqual(lesson.ref, { p: 3, i: 2 })
}
for (const line of ['The batch of cookies cooled on a rack.', 'The parameter defines a shape.', 'Radio bandwidth depends on this transmitter.'])
  assert.equal(build(pdf(line), 1).visual.kind, 'sequence')
const tiny = build(pdf('Ordinary workers are busy when service demand grows.'), 1)
assert.ok(!tiny.goal.toLowerCase().includes(answer(tiny.predict).toLowerCase()))
const broken = build(pdf('Our initial report measured', 'a small loss. Memory bandwidth limits how quickly the GPU can read the data.'), 1)
assert.equal(broken.ref.p, 3)
console.log('PASS illustrated model size, bandwidth and batching labs use the reader formula parser and exact anchors')

const survey = pdf(
  'A larger batch size improves throughput but can increase latency.',
  'When the queue is empty, workers wait for another request.',
  'Increasing batch size raises throughput at the expense of latency.',
)
survey.book.chapters.push({ at: 3, name: 'Batching' })
survey.book.items[3].ch = 2
assert.equal(build(survey, 1).visual.kind, 'sequence')
assert.equal(build(survey, 2).visual.kind, 'lab')
assert.deepEqual(build(survey, 2), build(survey, 2))
console.log('PASS an illustrative lab appears once at its strongest chapter, independent of opening order')

const legacy = structuredClone(repo)
const [welcome, question, explanation] = legacy.book.items
legacy.book.items = [welcome, question]
assert.equal(build(legacy, 1), null)
legacy.book.items.push({ ch: 1, p: 1, quiz: true, t: 'Time for the field test.' })
assert.equal(build(legacy, 1), null)
legacy.book.items[2] = explanation
const refs = legacy.book.refs
delete legacy.book.refs
assert.equal(build(legacy, 1), null)
legacy.book.refs = refs
assert.equal(build({ book: legacy.book }, 1), null)
legacy.book.items.splice(1, 0, { ...question, p: 1234 }, { ...explanation, p: 1234 })
assert.deepEqual(build(legacy, 1).ref, { i: 3, p: 1 })
console.log('PASS incomplete legacy stops skip missing source or feedback and preserve usable stops')

const clues = pdf('Allocations place reservations near available memory.',
  'Allocations and reservations guide concurrency and distribution.')
const review = build(clues, 1)
for (const q of [review.predict, review.apply]) {
  for (const word of q.options) assert.ok(!q.question.toLowerCase().includes(word.toLowerCase()), word)
  const nearby = clues.book.items.filter(i => i.ch === 1 && i.t !== q.why && !i.quiz).map(i => i.t).join(' ').toLowerCase()
  for (const word of q.options.filter(w => w !== answer(q))) assert.ok(nearby.includes(word.toLowerCase()))
}
const sparse = build(pdf('The scheduler schedules work for each scheduler.'), 1)
for (const word of sparse.predict.options)
  assert.ok(!sparse.predict.question.toLowerCase().includes(word.toLowerCase()), word)
assert.ok(sparse.predict.why.includes(answer(sparse.predict)))
console.log('PASS recall alternatives come from outside the prompt and short passages conceal all options')

const outcomes = (lesson, x) => lesson.visual.exprs.map(expr => Scenes.evaluate(expr, { x }))
const feedback = (lesson, option) => lesson.predict.feedback[lesson.predict.options.indexOf(option)]
const shop = sample()
assert.equal(shop.ref, undefined)
assert.equal(shop.practiceOnly, true)
assert.equal(shop.visual.kind, 'duel')
assert.equal(answer(shop.predict), 'Stamp')
assert.deepEqual(outcomes(shop, shop.visual.value), [15, 17])
assert.deepEqual(outcomes(shop, 6), [18, 18])
assert.deepEqual(outcomes(shop, 7), [21, 19])
assert.match(feedback(shop, 'Press'), /setup/i)
assert.match(feedback(shop, 'Tie'), /six/i)
assert.match(feedback(shop, 'Stamp'), /find/i)
assert.deepEqual(outcomes(shop, 3), [9, 15])
assert.deepEqual(outcomes(shop, 9), [27, 21])
assert.equal(answer(shop.apply), 'Stamp blue, press red')
assert.match(shop.apply.why, /30 s/)
assert.ok(shop.criteria.length > 1 && shop.teach)
console.log('PASS offline sample, break-even and choosing per design')

const setup = 'Batching requests reduces repeated setup overhead.'
const duel = build(pdf(setup), 1)
assert.equal(duel.visual.kind, 'duel')
assert.deepEqual(duel.ref, { p: 2, i: 1 })
assert.ok(duel.explain.includes(setup))
assert.deepEqual(outcomes(duel, 1), [10, 6])
assert.deepEqual(outcomes(duel, 2), [6, 6])
assert.deepEqual(outcomes(duel, 4), [4, 6])
assert.match(feedback(duel, '10 ms'), /setup/i)
assert.match(feedback(duel, '16 ms'), /total/i)
assert.equal(answer(duel.predict), '4 ms')
assert.equal(answer(duel.apply), '6 requests')
for (const lesson of [duel, shop]) {
  for (const field of ['problem', 'alternative', 'tradeoff', 'use'])
    assert.ok(lesson.decision[field].length > 0 && lesson.decision[field].length <= 180)
  assert.equal(new Set(lesson.predict.feedback).size, 3)
}
console.log('PASS grounded batching duel, distinct guidance for each prediction')

const fork = trace.visual.fork
assert.match(fork.change, /L8.*false/)
assert.deepEqual(fork.steps.slice(0, -1), trace.visual.steps.slice(0, -1).map(s => s.detail))
assert.match(fork.steps.at(-1), /skip.*L9/i)
assert.ok(!fork.steps.join(' ').includes('run(count)'))
const unbranched = structuredClone(repo)
unbranched.book.items[1].branch = false
assert.equal(build(unbranched, 1).visual.fork, undefined)
console.log('PASS false branch skips only the known statement and leaves later code undecided')

for (const text of [
  'Prevalence may have increased from 5% to 8%.',
  'Prevalence could have dropped from 8% to 5%.',
  'We hypothesized that accuracy increased from 5% to 8%.',
  'Expected accuracy increased from 5% to 8%.',
  'The cache takes 512 bytes per token in each layer.',
  'The cache takes 512 bytes per token, per attention head.',
  'The cache takes up to 16 bytes per token.',
  'The cache takes at least 16 bytes per token.',
  'The cache takes 4 to 16 bytes per token.',
  'The cache might take 16 bytes per token.',
  'The cache takes less than 16 bytes per token.',
]) assert.equal(build(pdf(text), 1)?.visual.kind, 'sequence', text)
console.log('PASS hedges, predictions, bounds and extra dimensions stay attached to the wording')

for (const text of [
  'Decoding takes 10 ± 2 ms per token.',
  'The cache takes 4 – 16 bytes per token.',
  'The cache takes 2 × 512 bytes per token.',
  'Each layer takes 512 bytes per token.',
  'Per-layer storage is 512 bytes per token.',
  'The cache takes 512 bytes per token',
  'The cache takes 2 times 16 bytes per token.',
  'The cache takes 2 x 16 bytes per token.',
]) assert.equal(build(pdf(text), 1)?.visual.kind, 'sequence', text)
assert.equal(build(pdf('The cache takes 512 bytes per token', 'in each layer.'), 1).visual.kind, 'sequence')
const known = build(pdf('Decoding takes 10 ms per token.'), 1)
assert.equal(known.visual.expr, '10*x')
assert.equal(answer(known.predict), '40 ms')
assert.match(known.predict.question, /Decoding/)
console.log('PASS only whole, single-rate statements enter the budget lab, with subject preserved')
