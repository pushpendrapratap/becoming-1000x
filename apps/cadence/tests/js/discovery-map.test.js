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
    book, A: book.items, C: book.chapters, S: { i: 0, ...saved }, L: { index: { ready: {}, plan: [] }, data: {}, navigation: 0 },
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
    daysUntilReview: (level) => [1, 3, 7, 16, 35, 90, 180][Math.min(level, 6)], // extras.js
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
    DiscoveryVisual: { mount: (host, visual, change, state, seen) => {
      context.openLastStep = seen
      return () => {}
    } },
    DiscoveryReason: { mount: (host, activity, record, changed) => {
      record.reason ??= { draft: '' }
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

if (require.main === module) {
  // Today offers the exercise of one chapter by itself.
  const page = reader({}, { chapters: [['Short.'], sentences[1]] })
  assert.equal(page.run('Discovery.local(0)'), null, 'this chapter makes none')
  const { key } = page.run('Discovery.local(1)')
  assert.equal(page.S.discovery, undefined, 'asking for it changes nothing')
  page.run('Discovery.local(1).open()')
  assert.match(page.title, /^Predict · Fog/)
  page.choose(0)
  assert.ok('prediction' in page.S.discovery.records[key], 'its key leads to what was done')
  console.log('PASS Today opens the exercise of a chapter without the map')
}

if (require.main === module) {
  const chapters = [sentences[0], sentences[1]]
  // Every chapter has a heading, rows follow the book and the suggestion is the chapter being read.
  const page = reader({}, { chapters })
  page.L.index = { plan: [{ id: 'c1p0', ch: 1, from: 2 }, { id: 'c0p0', ch: 0, from: 0 }],
    ready: { c1p0: { title: 'Tutor fog', discovery: true, discoveryId: 'b'.repeat(24) },
      q1: { title: 'My question', discovery: true, discoveryId: 'c'.repeat(24) },
      c0p0: { title: 'Tutor quay', discovery: true, discoveryId: 'a'.repeat(24) } } }
  page.S.i = 3
  const map = page.map().split('dc-list')[1]
  const order = ['Quay</h3>', 'Tutor quay', 'Fog · You’re here</h3>', 'Tutor fog', 'Your questions</h3>', 'My question'].map(text => map.indexOf(text))
  assert.deepEqual(order, order.slice().sort((a, b) => a - b), map)
  assert.ok(order.every(at => at >= 0))
  assert.match(page.question(), /Tutor fog/)
  assert.doesNotMatch(reader({}, { chapters }).map(), /<h3/, 'one exercise a chapter needs no headings')
  console.log('PASS the map follows the book and starts with the chapter being read')

  // A miss comes back the next day and can be answered again without changing the first answer.
  const day1 = reader({}, { chapters })
  const start = p => { p.S.i = 2; p.map(); p.run('Discovery.start()') }
  start(day1)
  const record = () => Object.values(day1.S.discovery.records)[0]
  const exercise = () => day1.run('DiscoverySource.build({book,tests:[]},1,{bank:false})')
  const right = exercise().predict.answer, second = exercise().apply
  day1.choose((right + 1) % 3)
  assert.match(day1.html, /dcReveal/)
  day1.click('dcNext')
  assert.match(day1.title, /^New case/)
  day1.choose((second.answer + 1) % 3)
  day1.explain(true)
  assert.deepEqual({ ...record().review }, { day: 101, level: 0 })
  day1.click('dcNext')
  day1.day = 101
  assert.match(day1.map(), /Recall now/)
  day1.run('Discovery.start()')
  assert.match(day1.title, /^From memory/)
  assert.equal(day1.answers().length, 3)
  day1.choose(second.answer)
  assert.match(day1.title, /^Review/)
  assert.match(day1.html, /Your choice fits/)
  assert.equal(record().applied, false, 'the first answer stays')
  assert.deepEqual({ ...record().review }, { day: 104, level: 1 })
  assert.doesNotMatch(day1.html, /dcRetry/)
  console.log('PASS a missed exercise is asked again the next day')

  // A missed result can be tried again at once. A repeat miss returns tomorrow.
  const again = reader({ discovery: JSON.parse(JSON.stringify(day1.S.discovery)) }, { chapters })
  const old = Object.values(again.S.discovery.records)[0]
  delete old.review
  again.day = 110
  again.S.i = 2
  again.map()
  const row = again.html.match(/Fog[^\]]*\|Discovery\.start\((\d+)\)/)[1]
  again.run('Discovery.start(' + row + ')')
  assert.match(again.title, /^Review/, 'an older record that is not due shows its review')
  again.click('dcRetry')
  again.choose((second.answer + 1) % 3)
  assert.deepEqual({ ...old.review }, { day: 111, level: 0 })
  console.log('PASS a missed result can be tried again')

  // A record made when the exercise asked something else stays, and today's question is its recall.
  const older = extra => ({ prediction: 2, studied: 90, deferred: false, applied: true, day: 90, last: 2,
    tries: 1, reason: { draft: 'My own words', answer: 'My own words', first: true, completed: true }, ...extra })
  const opened = (record, day = 100) => {
    const page = reader({ discovery: { version: 1, records: { 'c1-7': record } } }, { chapters })
    page.day = day
    page.S.i = 2
    const map = page.map()
    const row = map.match(/Fog<\/span><small>([^<]*) ›<\/small>\|Discovery\.start\((\d+)\)/)
    return { page, record, state: row[1], open: () => page.run('Discovery.start(' + row[2] + ')') }
  }
  const done = opened(older())
  assert.equal(done.state, 'Practised', 'a finished exercise does not turn into a new one')
  assert.deepEqual({ ...done.record.review }, { day: 103, level: 1 }, 'and comes back')
  assert.ok(done.page.saves > 0, 'the review day is saved')
  done.open()
  assert.match(done.page.html, /My own words/)
  assert.equal(done.page.answers().length, 0, 'the old choice means nothing in the new question')
  done.page.click('dcRecall')
  assert.match(done.page.title, /^From memory/)
  done.page.choose((second.answer + 1) % 3)
  assert.match(done.page.html, /My own words/)
  assert.ok(done.page.html.includes(second.why), "today's question is answered")
  assert.deepEqual({ ...done.record.review }, { day: 101, level: 0 }, 'a miss comes back tomorrow')
  assert.equal(done.record.applied, true, 'the first answer stays')
  assert.deepEqual(Object.keys(done.page.S.discovery.records), ['c1-7'])

  const owed = opened(older({ review: { day: 100, level: 1 } }))
  assert.equal(owed.state, 'Recall now')
  owed.open()
  assert.match(owed.page.title, /^From memory/)
  owed.page.choose(second.answer)
  assert.match(owed.page.html, /Your choice fits[\s\S]*My own words/)
  assert.deepEqual({ ...owed.record.review }, { day: 107, level: 2 })

  const missed = opened(older({ applied: false }))
  assert.deepEqual({ ...missed.record.review }, { day: 101, level: 0 })

  // "Test me tomorrow" is a promise too.
  const promise = { prediction: 2, studied: 99, deferred: true }
  assert.equal(opened({ ...promise, studied: 100 }).state, 'Ready tomorrow')
  const kept = opened({ ...promise })
  assert.equal(kept.state, 'Recall now')
  kept.open()
  assert.match(kept.page.title, /^From memory/)
  kept.page.choose(second.answer)
  assert.match(kept.page.title, /^Explain/)
  kept.page.explain(true)
  assert.equal(kept.record.reason.completed, true)
  assert.ok(kept.record.review)

  // A prediction alone left nothing to keep: the exercise starts afresh.
  assert.equal(opened({ prediction: 0 }).state, 'Explore')

  // A finished record whose exercise did not change gets its review day as well.
  const plain = JSON.parse(JSON.stringify(day1.S.discovery))
  delete Object.values(plain.records)[0].review
  const same = reader({ discovery: plain }, { chapters })
  same.day = 200
  same.map()
  assert.deepEqual({ ...Object.values(plain.records)[0].review }, { day: 201, level: 0 })
  console.log('PASS an exercise done before its questions changed is kept and comes back')

  // With no second case, the day after asks the first question again.
  const single = [sentences[0], ['Porters stack the wet crates beside the harbour crane.']]
  const later = reader({}, { chapters: single })
  start(later)
  later.choose(0)
  later.click('dcLater')
  later.day = 101
  later.run('Discovery.start()')
  assert.match(later.title, /^From memory/)
  const asked = Object.values(later.S.discovery.records)[0]
  const first = asked.prediction
  later.choose(1)
  assert.equal(asked.prediction, first)
  assert.equal(asked.recalled, 1)
  assert.match(later.title, /^Explain/)
  console.log('PASS a postponed exercise with one case recalls that case')

  // Explore asks for the reason before showing it, and does not say one passage twice.
  const think = reader({}, { chapters })
  start(think)
  think.choose(0)
  assert.equal(think.$('dcReveal').hidden, true)
  assert.match(think.html, /Say why to yourself/)
  think.openLastStep()
  assert.equal(think.$('dcReveal').hidden, false)
  const shown = think.html.slice(think.html.indexOf('dcReveal'))
  const why = think.run('DiscoverySource.build({book,tests:[]},1,{bank:false}).predict.why')
  assert.equal(shown.split(why).length, 2, 'the passage appears once')
  console.log('PASS explore makes the learner say why first')
}

// A saved activity keeps its stored answer, and only the order on screen is mixed.
if (require.main === module) (async () => {
  const options = ['Right', 'Wrong', 'Also wrong']
  const question = text => ({ question: text, options: [...options], answer: 0, why: 'Because.', repair: 'Look again.' })
  const saved = { scene: 0, title: 'Saved', prerequisite: 'None', visual: { kind: 'sequence' }, explain: 'So.',
    teach: 'Why?', criteria: ['A'], predict: question('First?'), apply: question('Second?') }
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'].map(x => x.repeat(24))
  const shownOrder = html => [...html.matchAll(/<\/b>([^<]+)<\/button>/g)].map(m => m[1])
  async function openSaved(digest, progress) {
    const page = reader(progress)
    page.L.index = { plan: [], ready: { q1: { title: 'Saved', discovery: true, discoveryId: digest, discoveryGraded: true } } }
    page.L.data.q1 = { discovery: saved, discoveryId: digest, scenes: [{ ref: { checked: true, p: 1 } }] }
    await page.run("Discovery.tutor('q1')")
    return page
  }
  const places = new Set()
  for (const digest of ids) {
    const page = await openSaved(digest, {})
    const order = shownOrder(page.html)
    assert.deepEqual(order.slice().sort(), options.slice().sort())
    assert.deepEqual(shownOrder((await openSaved(digest, {})).html), order, 'the same order every time')
    places.add(order.indexOf('Right'))
    page.choose(order.indexOf('Right'))
    const record = page.S.discovery.records['g' + digest]
    assert.equal(record.prediction, 0, 'the stored index, not the place on screen')
    assert.match(page.html, /Your prediction was right/)
    page.click('dcNext')
    page.choose(shownOrder(page.html).indexOf('Right'))
    assert.equal(record.applied, true)
    assert.equal(record.last, 0)
  }
  assert.ok(places.size > 1, 'the right answer is not always in one place')
  assert.deepEqual(saved.predict.options, options, 'saved data is not reordered')
  console.log('PASS saved activities show their choices in a fixed mixed order')
})()
