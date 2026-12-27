// Synthetic passages and a manual frame clock exercise the latency lab without a library.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

class Element extends EventTarget {
  constructor(tag) {
    super()
    this.tag = tag
    this.children = []
    this.textContent = ''
    this.style = {}
  }
  append(...items) { this.children.push(...items) }
  replaceChildren(...items) { this.children = items }
  setAttribute(key, value) { this[key] = value }
  get tree() { return [this, ...this.children.flatMap(child => child.tree)] }
  get text() { return this.tree.map(el => el.textContent).join(' ') }
}
let reduced = true
const frames = new Set()
const context = {
  window: {},
  document: { createElement: tag => new Element(tag) },
  matchMedia: () => ({ matches: reduced }),
  requestAnimationFrame: callback => frames.add(callback) && callback,
  cancelAnimationFrame: callback => frames.delete(callback),
  AbortController,
}
const source = fs.readFileSync(require.resolve('../../reader/discovery-latency.js'), 'utf8')
vm.runInNewContext(source, context)
const { build, mount } = context.window.DiscoveryLatency
const intro = 'We track time to first token to estimate how soon the user sees a response.'
const rate = 'The model then produces 25 tokens per second under a steady load.'
function pdf(...parts) {
  return { book: {
    chapters: [{ name: 'Streaming', at: 0 }],
    items: parts.map((t, i) => ({ p: 10 + i, t, ch: 0 })),
  } }
}

const data = pdf(intro, rate, 'Earlier experiments', intro, rate)
data.book.items[3].p = data.book.items[4].p = 12
const lab = build(data, 0)
assert.deepEqual(structuredClone(lab.ref), { p: 12, i: 3 })
assert.equal(lab.practiceOnly, true)
assert.equal(lab.visual.kind, 'latency')
assert.match(lab.predict.options[lab.predict.answer], /B/)
assert.match(lab.apply.options[lab.apply.answer], /A/)
assert.equal(build(pdf(intro, rate), 0).ref.p, 10)
const page = pdf('See the diagram.')
page.pageText = { 10: 'Time-to-first-token varies with load. Inter-token latency controls the pace of streaming.' }
assert.equal(build(page, 0).ref.i, 0)
assert.ok(build(pdf('TTFT measures the initial delay. We also compare the token generation rate.'), 0))
console.log('PASS latency source matching, passage alignment and illustrative exercise')

for (const text of [
  intro, rate, 'The first token in the parser is a number. It scans 30 tokens per second.',
  'Time to first token and token counts are important for a good user experience.',
  'Time to first token .... 18 Tokens per second .... 21',
  'Glossary\nTTFT means time to first token. TPS means tokens per second.',
  'TTFT (Time to First Token) TPS (Tokens per Second)',
  'Time to first token and tokens per second',
  'TTFT, tokens/s',
]) assert.equal(build(pdf(text), 0), null, text)
for (const name of ['Table of Contents', 'Glossary', 'Index']) {
  const list = pdf(intro, rate)
  list.book.chapters[0].name = name
  assert.equal(build(list, 0), null)
}
const split = pdf(intro, rate)
split.book.chapters.push({ name: 'Appendix', at: 1 })
split.book.items[1].ch = 1
for (const index of [0, 1, 2]) assert.equal(build(split, index), null)
split.book.items[1].ch = 0
split.book.chapters.pop()
split.book.items[1].quiz = true
assert.equal(build(split, 0), null)
data.book.code = true
assert.equal(build(data, 0), null)
console.log('PASS latency lab excludes lists, partial matches, quizzes, other chapters and repositories')

const host = new Element('div')
let saved
let finishes = 0
const show = initial => mount(host, lab.visual, state => { saved = structuredClone(state) }, initial, () => { finishes++ })
const slider = () => host.tree.find(el => el.tag === 'input')
function press(label) {
  const button = host.tree.find(el => el.className === 'dl-replay')
  assert.equal(button.textContent, label)
  button.dispatchEvent(new Event('click'))
}
function setLength(n) {
  slider().value = String(n)
  slider().dispatchEvent(new Event('input'))
  slider().dispatchEvent(new Event('change'))
}
const dispose = show({ tokens: 999 })
assert.equal(saved, undefined)
assert.equal(Number(slider().value), 13)
assert.equal(finishes, 0)
assert.match(host.text, /0 \/ 13/)
assert.doesNotMatch(host.text, /wins|Tie|2.6 s|2.2 s/)
assert.equal(host.tree.filter(el => el.className === 'dl-dot').length, 0)
setLength(9)
assert.equal(finishes, 0)
assert.equal(slider().disabled, true)
assert.equal(saved, undefined)
assert.doesNotMatch(host.text, /wins|Tie/)
press('Run race')
assert.match(host.text, /0.2 s/)
for (let i = 1; i < 18; i++) press('Next token')
assert.equal(finishes, 0)
press('Next token')
assert.equal(finishes, 1)
assert.match(host.text, /B wins by 0.4 s/)
assert.equal(slider().disabled, false)
setLength(13)
assert.equal(finishes, 1)
assert.equal(host.tree.filter(el => el.className === 'dl-dot dl-lit').length, 26)
setLength(1)
assert.match(host.text, /A wins by 0.8 s/)
assert.match(host.text, /0 gaps/)
setLength(9)
assert.match(host.text, /Tie at 1.8 s/)
press('↻ Replay')
assert.equal(frames.size, 0)
assert.match(host.text, /1 \/ 9/)
assert.match(host.text, /0 \/ 9/)
press('Next token')
assert.match(host.text, /2 \/ 9/)
for (let i = 2; i < 13; i++) press('Next token')
assert.equal(finishes, 2)
assert.match(host.text, /Tie at 1.8 s/)
assert.deepEqual(saved, { tokens: 9 })
dispose()
setLength(15)
assert.deepEqual(saved, { tokens: 9 })
console.log('PASS latency tie, first token, changing winner, reduced motion and cleanup')

reduced = false
const stop = show({ ...saved, ran: true })
assert.equal(Number(slider().value), 9)
assert.equal(finishes, 2)
function advance(time) {
  const [next] = frames
  assert.ok(frames.delete(next))
  next(time)
}
press('Run race')
advance(0)
assert.match(host.text, /Streaming/)
advance(200)
assert.match(host.text, /1 \/ 9/)
assert.match(host.text, /0 \/ 9/)
assert.equal(finishes, 2)
advance(1800)
assert.equal(frames.size, 0)
assert.equal(finishes, 3)
assert.match(host.text, /Tie at 1.8 s/)
press('↻ Replay')
setLength(21)
assert.equal(frames.size, 0)
assert.equal(finishes, 3)
assert.match(host.text, /B wins by 1.2 s/)
press('↻ Replay')
press('Finish')
assert.equal(frames.size, 0)
assert.equal(finishes, 4)
press('↻ Replay')
assert.equal(frames.size, 1)
stop()
assert.equal(frames.size, 0)
assert.equal(finishes, 4)
console.log('PASS latency race restoration, first arrival, finish and replay cancellation')
