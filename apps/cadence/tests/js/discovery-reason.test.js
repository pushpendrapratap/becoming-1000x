// Exercise teach-back through the real oral event router with a fake page and no native services.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function element(tag) {
  return {
    tag, children: [], className: '',
    classList: { add() {} },
    setAttribute() {},
    append(...nodes) { this.children.push(...nodes) },
    replaceChildren(...nodes) { this.children = nodes },
    click() { if (!this.disabled) this.onclick() },
  }
}
const host = element('div')
const nodes = (el) => [el, ...el.children.flatMap(nodes)]
const all = (selectors) => nodes(host).filter((e) => selectors.split(',').some((s) =>
  s[0] === '.' ? e.className.split(' ').includes(s.slice(1)) : '#' + e.id === s))
const get = (s) => all(s)[0]
const text = () => nodes(host).map((e) => e.textContent).join(' ')
const sent = []
const progress = { tests: {}, cards: {}, oral: { existing: { draft: 'untouched' } } }
const before = JSON.stringify(progress)
const page = vm.createContext({
  book: { code: true }, S: progress, bridge: true, dlg: { open: true },
  examinerLabel: 'On this Mac', stopSpeech() {}, time: () => '0:00',
  send: (op, data) => sent.push({ op, ...data }),
  document: { createElement: element, querySelector: get, querySelectorAll: all },
  $: (id) => get('#' + id),
  clearInterval() {}, clearTimeout() {}, setInterval() {},
  setTimeout(fn, ms) { page.timeout = { fn, ms } },
})
page.window = page
for (const file of ['oral.js', 'discovery-reason.js']) {
  const source = path.join(__dirname, '../../reader', file)
  vm.runInContext(fs.readFileSync(source, 'utf8'), page, { filename: source })
}
const activity = { teach: 'Why <this>?', criteria: ['one idea', 'second idea'] }
let saved
function mount(record) {
  return page.DiscoveryReason.mount(host, activity, record, () => { saved = structuredClone(record) })
}
function type(value) {
  get('#draft').value = value
  get('#draft').oninput()
}
function submit() {
  get('.check').click()
  assert.equal(sent.at(-1).op, 'assess')
  return sent.at(-1).token
}
const pass = [{ met: true }, { met: true }]
const record = {}
let close = mount(record)
assert.match(text(), /Why <this>\?/)
assert.match(text(), /Local grading only/)
page.updateExaminer('Online')
assert.match(text(), /repository excerpts/)
get('#examinerSettings').click()
assert.equal(sent.at(-1).op, 'examSettings')
type('   ')
get('.alternative').click()
get('.check').click()
assert.doesNotMatch(text(), /second idea/)
type('First draft')
assert.equal(saved.reason.draft, 'First draft')
assert.deepEqual(sent.map((m) => m.op), ['examSettings'])

get('.mic').click()
const { token } = sent.at(-1)
assert.equal(sent.at(-1).op, 'record')
page.oralEvent(token, 'recording')
get('.mic').click()
assert.deepEqual(sent.at(-1), { op: 'finishAnswer', token })
page.oralEvent(token, 'transcribing')
page.oralEvent(token, 'text', 'some words')
assert.equal(saved.reason.draft, 'First draft some words')
assert.ok(!sent.some((m) => m.op === 'assess'))
type(' Edited ')
const first = submit()
assert.deepEqual(sent.at(-1), {
  op: 'assess', token: first, answer: 'Edited', question: activity.teach, criteria: activity.criteria,
})
assert.ok(get('#draft').disabled && get('.alternative').disabled)
page.oralEvent(token, 'text', 'late')
page.oralEvent(first, 'online', 'Online')
assert.equal(page.timeout.ms, 95000)
page.oralEvent(first, 'graded', [{ met: true }, { met: false, reason: 'Reversed', followUp: 'Why again?' }])
assert.equal(saved.reason.first, false)
assert.equal(saved.reason.completed, true)
assert.match(text(), /Reversed/)
assert.match(text(), /Why again/)
assert.equal(get('#draft').value, ' Edited ')
type('Fixed')
page.oralEvent(submit(), 'graded', pass)
assert.equal(saved.reason.first, false)
assert.equal(saved.reason.attempts, 2)
assert.equal(saved.reason.answer, 'Fixed')
close()

const retry = {}
close = mount(retry)
type('Keep this')
page.oralEvent(submit(), 'graded', [{ met: true }])
page.oralEvent(submit(), 'graded', [{ met: true }, { met: 'false' }])
page.oralEvent(submit(), 'unscored', 'Unavailable')
assert.match(text(), /Unavailable/)
assert.equal(retry.reason.first, undefined)
assert.equal(retry.reason.completed, undefined)
const cancelled = submit()
close()
assert.equal(sent.at(-1).op, 'cancelOral')
close = mount(retry)
assert.equal(get('#draft').value, 'Keep this')
const active = submit()
page.oralEvent(cancelled, 'graded', pass)
assert.equal(retry.reason.first, undefined)
page.timeout.fn()
page.oralEvent(active, 'graded', pass)
assert.equal(retry.reason.completed, undefined)
get('.alternative').click()
assert.equal(saved.reason.first, null)
assert.equal(saved.reason.selfChecked, true)
assert.equal(saved.reason.completed, true)
assert.match(text(), /second idea/)
type('Practice')
page.oralEvent(submit(), 'graded', pass)
assert.equal(saved.reason.first, null)
close()

const success = {}
close = mount(success)
type('Reasoned answer')
get('.mic').click()
page.oralEvent(sent.at(-1).token, 'error', 'Microphone denied')
assert.equal(get('#draft').value, 'Reasoned answer')
assert.match(text(), /Microphone denied/)
page.oralEvent(submit(), 'graded', pass)
get('.alternative').click()
assert.equal(saved.reason.first, true)
assert.equal(saved.reason.selfChecked, true)
get('.mic').click()
const oldRecording = sent.at(-1).token
close()
assert.equal(sent.at(-1).op, 'cancelOral')

// A test immediately after leaving Discovery must get its own result through the same router.
let graded
page.activeOral = () => ({ draft: 'test answer', history: [] })
page.oralTask = () => ({ prompt: 'Ordinary test', criteria: ['reason'] })
page.assessed = (findings) => { graded = findings }
page.checkAnswer()
assert.equal(sent.at(-1).question, 'Ordinary test')
const testToken = sent.at(-1).token
page.oralEvent(oldRecording, 'text', 'obsolete')
page.oralEvent(testToken, 'graded', [pass[0]])
assert.deepEqual(graded, [pass[0]])
assert.equal(success.reason.draft, 'Reasoned answer')

page.bridge = undefined
const offline = {}
const count = sent.length
close = mount(offline)
type('Own words')
get('.alternative').click()
assert.equal(saved.reason.first, null)
assert.equal(sent.length, count)
assert.equal(JSON.stringify(progress), before)
close()
console.log('PASS Discovery teach-back, transcript, privacy, first attempts, retries and cancellation')
