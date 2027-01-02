// The practice map and one exercise at a time, on an invented book with a stand-in page.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const sentences = [
  ['The night ferry waits for the late train before it leaves the quay.',
    'The harbour pilot boards every tanker beyond the outer light.'],
  ['When the fog settles over the bay, the ferry sounds its horn twice.',
    'The horn carries across the bay because the fog holds the sound low.'],
]

// An element that remembers what was drawn into it and which buttons were added.
const element = () => ({ innerHTML: '', textContent: '', hidden: false, disabled: false,
  focus() {}, insertAdjacentHTML() {}, replaceChildren() {} })

function reader(saved = {}, options = {}) {
  const chapters = options.chapters || sentences
  const book = { title: 'Harbour', chapters: [], items: [] }
  chapters.forEach((lines, ch) => {
    book.chapters.push({ name: ['Quay', 'Fog', 'Tide', 'Dock'][ch], at: book.items.length })
    for (const t of lines) book.items.push({ p: book.items.length + 1, ch, t })
  })
  const elements = {}
  let answers = []
  const context = {
    book, A: book.items, C: book.chapters, S: { i: 0, ...saved }, L: { index: { ready: {}, plan: [] }, data: {} },
    bridge: false, tests: options.tests || [], day: 100, saves: 0, html: '', title: '', builds: 0,
    $: id => (elements[id] ??= element()),
    dlg: { querySelectorAll: () => answers },
    lessonPanel: (view, title, html) => {
      context.L.view = view
      context.title = title
      context.html = html
      for (const id of Object.keys(elements)) if (id.startsWith('dc')) delete elements[id]
      answers = [...html.matchAll(/class="answer"/g)].map(() => element())
    },
    today: () => context.day,
    save: () => context.saves++,
    cur: () => book.items[context.S.i],
    labPosition: () => context.S.i,
    esc: x => String(x),
    btn: (text, action) => '[' + text + '|' + action + ']',
    lessonIdOK: id => /^[a-z0-9]+$/.test(id),
    lessonReady: id => context.L.index.ready[id],
    lessonParts: () => context.L.index.plan,
    lessonTutor: () => '',
    stopSpeech() {}, send() {}, sayText() {}, toast() {}, page() {},
    examinerPrivacy: () => '',
    DiscoveryVisual: { mount: () => () => {} },
    DiscoveryReason: { mount: (host, activity, record, changed) => {
      context.explain = first => {
        record.reason = { first, completed: true }
        changed()
      }
      return () => {}
    } },
  }
  context.window = context
  vm.createContext(context)
  for (const name of ['discovery-plan', 'discovery-source', 'discovery-latency', 'discovery']) {
    const file = __dirname + '/../../reader/' + name + '.js'
    const code = fs.readFileSync(file, 'utf8')
    vm.runInContext(code, context, { filename: file })
    // Count how often an exercise is built.
    if (name === 'discovery-source')
      vm.runInContext('const original = DiscoverySource.build; DiscoverySource.build = (...args) => (builds++, original(...args))', context)
  }
  context.run = code => vm.runInContext(code, context)
  context.choose = n => answers[n].onclick()
  context.click = id => elements[id].onclick()
  context.answers = () => answers
  context.question = () => context.html.match(/<h2>([\s\S]*?)<\/h2>/)?.[1]
  context.map = () => { context.run('Discovery.path()'); return context.html }
  return context
}
module.exports = { reader, sentences }

if (require.main === module) {
  const bank = [null, [[3, 'When does the ferry sound its horn?', 'Fog hides the ferry, so it warns others.',
    'When fog settles', 'At high tide', 'After dark']]]
  const chapters = [sentences[0], sentences[1]]
  const idle = reader({}, { chapters })
  assert.equal(idle.builds, 0, 'opening a book builds no exercise')
  idle.map()
  const built = idle.builds
  assert.ok(built > 0)
  idle.map()
  assert.equal(idle.builds, built, 'an exercise is built once')
  const open = saved => {
    const page = reader(saved, { chapters, tests: bank })
    page.S.i = 2
    page.run('Discovery.path()')
    const row = [...page.html.matchAll(/Fog[^\]]*\|Discovery\.start\((\d+)\)/g)][0]
    page.run('Discovery.start(' + row[1] + ')')
    return page
  }
  const fresh = open({})
  assert.notEqual(fresh.question(), bank[1][0][1], 'the chapter test is still unseen')
  assert.equal(fresh.S.discovery, undefined)
  const tested = open({ tests: { 1: [{ ok: true }] } })
  assert.equal(tested.question(), bank[1][0][1], 'after the test its questions are fair practice')
  // A record keeps its variant, whichever one it was made from.
  fresh.choose(0)
  const again = open({ ...fresh.S, tests: { 1: [{ ok: true }] } })
  assert.match(again.title, /^Explore/)
  tested.choose(0)
  const kept = open({ discovery: tested.S.discovery })
  assert.match(kept.title, /^Explore/)
  console.log('PASS practice asks chapter-test questions only once the test is done, and resumes either kind')
}
