// What saved progress keeps: drafts of a deferred review, a finished test while it is taken again,
// review dates that move only when a review is due, and everything when the page cannot use it.
//   node tests/js/study-progress.test.js EDITION_FOLDER
const vm = require('node:vm')
const { loadEdition } = require('./load-edition')
const folder = process.argv[2]

// An app from before PageStart.swift leaves the page without `savedState` if the file cannot be parsed.
const NOT_HANDED_OVER = {}
const createContext = vm.createContext
vm.createContext = (globals) => {
  if (globals.savedState === NOT_HANDED_OVER) delete globals.savedState
  return createContext(globals)
}

// Each check gets a fresh page. Saved progress goes through JSON, as it does in the app.
function check(name, code, state) {
  try {
    const { run } = loadEdition(folder, state)
    run(`
      $('response').scrollIntoView = () => {}
      const tomorrow = today() + 1
      const button = (label) => $('panel').innerHTML.match(new RegExp('onclick="([^"]+)">' + label))?.[1]
      const press = (label) => {
        assert.ok(button(label), 'no button ' + label)
        ;(0, eval)(button(label))
      }
      const type = (text) => {
        $('draft').value = text
        storeDraft()
      }
      const verdicts = (...met) =>
        met.map((ok) => ({ met: ok, evidence: ok ? 'said so' : '', reason: 'Because.' }))
      const right = () => {
        answer(0)
        grade(true)
      }
      const same = (a, b, message) => assert.equal(JSON.stringify(a), JSON.stringify(b), message)
    `)
    const saved = run(code)
    console.log('PASS ' + name)
    return saved && JSON.parse(saved)
  } catch (error) {
    console.error('FAIL ' + name + '\n' + error.stack)
    process.exitCode = 1
  }
}

const deferred = check(
  'deferring a review keeps the draft and the stage',
  `
  S.cards['1-3'] = { level: 1, due: today() }
  review()
  assessed(verdicts(true, false, true))
  assert.equal(activeOral().stage, 'probe')
  type('half a thought')
  press('Review tomorrow')
  same([S.cards['1-3'].level, S.cards['1-3'].due], [0, tomorrow])
  same(due(), [])
  assert.match(JSON.stringify(sent.findLast((message) => message.op === 'save')), /half a thought/)

  // A test of the same chapter is a separate attempt and starts clean.
  S.tests[1] = [{ ok: true }, { ok: true }, { ok: true }]
  test(1)
  assert.equal(activeOral().stage, 'initial')
  assert.equal(activeOral().draft, '')
  closePanel()
  S.oral = {}

  S.cards['1-3'].due = today()
  JSON.stringify(S)
`,
)
check(
  'the deferred review returns where it was left',
  `
  review()
  assert.equal(session.review, true)
  assert.equal(activeOral().stage, 'probe')
  assert.equal(activeOral().index, 1)
  assert.match($('panel').innerHTML, />half a thought<\\/textarea>/)
  closePanel()
  review()
  assert.equal(activeOral().draft, 'half a thought')
  assessed(verdicts(true))
  assert.equal(activeOral().stage, 'transfer')
  assessed(verdicts(true))
  finishOral()
  same([S.cards['1-3'].level, S.cards['1-3'].due], [0, tomorrow], 'a coached answer returns tomorrow')
  assert.ok(!S.cards['1-3'].deferred && !S.oral['1-3'])
`,
  deferred,
)
check(
  'a review deferred after two misses can be answered when it returns',
  `
  const locked = /Continue &(amp;)? review tomorrow/
  S.cards['1-3'] = { level: 0, due: today() }
  review()
  assessed(verdicts(true, true, true))
  for (const text of ['first miss', 'second miss']) {
    type(text)
    assessed(verdicts(false))
  }
  assert.match($('panel').innerHTML, locked)
  deferOral()
  S.cards['1-3'].due = today()
  review()
  assert.doesNotMatch($('panel').innerHTML, locked)
  assert.equal(activeOral().draft, 'second miss')
  assessed(verdicts(false))
  assert.doesNotMatch($('panel').innerHTML, locked)
  assessed(verdicts(false))
  assert.match($('panel').innerHTML, locked)

  // Nothing written yet: ask the question again instead of returning to the correction.
  S.cards = { '1-0': { level: 0, due: today() } }
  S.oral = {}
  review()
  answer(1)
  deferOral()
  S.cards['1-0'].due = today()
  review()
  assert.match($('panel').innerHTML, /class="answer"/)
`,
)

const retaken = check(
  'a finished test survives until its retake is finished',
  `
  A.forEach((_, i) => (S.seen[i] = true))
  tests.slice(1).forEach((questions, i) => (S.tests[i + 1] = questions.map(() => ({ ok: true, draft: 'old' }))))
  S.i = A.length - 1
  S.cards['1-1'] = { level: 1, due: today() }
  const before = JSON.stringify(S.tests)
  test(1)
  press('Try again')
  assert.equal(session.index, 0)
  closePanel()
  assert.equal(JSON.stringify(S.tests), before, 'closed without answering')

  test(1)
  press('Try again')
  right()
  answer(1)
  type('retake draft')
  closePanel()
  assert.equal(JSON.stringify(S.tests), before, 'closed midway')
  assert.ok(bookComplete() && atBookEnd())
  assert.equal(score(1), '4 / 4 independently')
  breakdown(1, 3)
  assert.match($('panel').innerHTML, /Unscored draft · old/)

  // The unfinished retake does not hold back a review that is due.
  review()
  assert.equal(currentQuestion().key, '1-1')
  closePanel()
  JSON.stringify(S)
`,
)
check(
  'a retake resumes at the right question and then replaces the old test',
  `
  test(1)
  assert.match($('panel').innerHTML, /4 of 4 independently/)
  press('Resume new attempt · 1 of 4')
  assert.equal(session.index, 1)
  assert.equal(activeOral().draft, 'retake draft')
  deferOral()
  right()
  deferOral()
  same(S.tests[1].map((answer) => answer.ok), [true, false, true, false])
  assert.equal(S.tests[1][1].draft, 'retake draft')
  assert.match($('panel').innerHTML, /2 of 4 independently/)
  assert.ok(button('Try again'))
  assert.ok(!S.retakes[1])
`,
  retaken,
)
check(
  'an unfinished first attempt resumes at the right question',
  `
  test(1)
  right()
  right()
  closePanel()
  assert.equal(score(1), 'Resume · 2 of 4')
  test(1)
  assert.equal(session.index, 2)
  right()
  deferOral()
  assert.equal(S.tests[1].length, 4)
`,
)

check(
  'practice before the due date never moves a review further away',
  `
  const card = () => [S.cards['1-0'].level, S.cards['1-0'].due - today()]
  const again = (answerIt) => {
    S.tests[1] = []
    S.oral = {}
    test(1)
    answerIt()
    closePanel()
  }
  const miss = () => {
    answer(1)
    deferOral()
  }
  const coached = () => {
    answer(1)
    type('corrected')
    assessed(verdicts(true))
    finishOral()
  }
  again(right)
  same(card(), [1, 3], 'the first answer creates the card')
  again(right)
  same(card(), [1, 3], 'an early success changes nothing')
  again(miss)
  same(card(), [0, 1], 'an early miss shortens the wait')
  again(right)
  same(card(), [0, 1], 'a success after a miss still returns tomorrow')

  S.cards['1-0'] = { level: 1, due: today() }
  again(right)
  same(card(), [2, 7], 'a due success advances')
  again(coached)
  same(card(), [0, 1], 'a coached answer returns tomorrow')

  S.cards = { '1-0': { level: 0, due: today() - 2 } }
  review()
  right()
  same(card(), [1, 3], 'an overdue review advances one level')
`,
)

check(
  'an edition that was made again with fewer passages opens at its last one and keeps the rest',
  `
  const saves = sent.filter((message) => message.op === 'save')
  same([S.i, S.at, S.returnTo], [A.length - 1, 0, undefined])
  assert.match($('toast').textContent, /shorter than before/)
  assert.equal(saves.length, 0, 'opening it changes nothing')

  side(1)
  assert.match($('list').innerHTML, /jump\\(0\\)/)
  assert.doesNotMatch($('list').innerHTML, /90000/)
  save()
  const { marks, cards } = JSON.parse(sent.at(-1).value)
  same([Object.keys(marks), Object.keys(cards)], [['0', '90000'], ['1-0', '90-0']])
`,
  {
    i: 90000,
    at: 12,
    returnTo: { i: 90001, at: 3 },
    marks: { 0: true, 90000: true },
    cards: { '1-0': { level: 0, due: 0 }, '90-0': { level: 0, due: 0 } },
  },
)
check(
  'progress that could not be handed over is not replaced by an empty start',
  `
  assert.match($('panel').innerHTML, /progress can’t be read/)
  closePanel()
  S.voice = 'system'
  start()
  pause()
  save()
  assert.ok(!sent.some((message) => message.op === 'save'))
  assert.equal($('saveWarning').hidden, false)
  assert.match($('saveWarning').innerHTML, /Choose what to do/)

  progressReset('progress-unreadable.json') // Start over: the app has put the old file aside
  assert.equal($('saveWarning').hidden, true)
  assert.equal(JSON.parse(sent.findLast((message) => message.op === 'save').value).i, 0)
`,
  NOT_HANDED_OVER,
)
