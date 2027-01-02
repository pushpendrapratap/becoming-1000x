// Answers in tests and reviews: what an examiner says reaches the learner, the solution does not come too
// early, nothing counts for more than it shows, and the keyboard is always where one goes on.
//   node tests/js/answers.test.js EDITION_FOLDER
const { loadEdition } = require('./load-edition')
const folder = process.argv[2]

// Each check gets a fresh page. Saved progress goes through JSON, as it does in the app.
function check(name, code, state) {
  try {
    const { run } = loadEdition(folder, state && structuredClone(state))
    run(`
      $('response').scrollIntoView = () => {}
      const shown = () => $('panel').innerHTML
      const words = () => shown().replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ')
      const button = (label) => shown().match(new RegExp('onclick="([^"]+)">' + label))?.[1]
      const press = (label) => {
        assert.ok(button(label), 'no button ' + label)
        ;(0, eval)(button(label))
      }
      const type = (text) => {
        $('draft').value = text
        storeDraft()
      }
      /** The last question of chapter 1, which is answered in one's own words. */
      const explain = () => {
        S.tests[1] = [{ ok: true }, { ok: true }, { ok: true }]
        test(1)
      }
      const met = { met: true, evidence: 'said so', reason: 'It is there.', decision: 'correct' }
      const missing = (decision, reason = '') => ({ met: false, evidence: '', decision, reason })
      const online = (name) => ({ met: false, evidence: '', source: 'Tutor', reason: 'Gap ' + name, followUp: 'And ' + name + '?' })
      const key = () => esc(oralTask().criteria[0])
      const saves = () => sent.filter((message) => message.op === 'save')
      const same = (a, b, ...message) => assert.equal(JSON.stringify(a), JSON.stringify(b), ...message)
      const card = (key) => S.cards[key] && [S.cards[key].level, S.cards[key].due - today()]
    `)
    run('{' + code + '}')
    console.log('PASS ' + name)
  } catch (error) {
    console.error('FAIL ' + name + '\n' + error.stack)
    process.exitCode = 1
  }
}

// ---- What the examiner says

check(
  'what the examiner on this Mac understood is shown, and the solution only after a second miss',
  `
  explain()
  type('My first thoughts')
  assessed([met, missing('incomplete', 'You would wait for <b>one</b> copy'), missing('wrong', 'It is always safe.')])
  assert.equal(activeOral().index, 1)
  assert.match(shown(), /Cadence understood: You would wait for &lt;b&gt;one&lt;\\/b&gt; copy\\. Something essential is missing\\./)
  assert.match(session.script, /understood: You would wait/)

  type('A better try')
  assessed([missing('wrong', 'One copy is enough.')])
  assert.match(words(), /Not there yet Cadence understood: One copy is enough\\. That conflicts with this idea\\./)
  assert.ok(!shown().includes(key()), 'the solution can be copied')
  assert.ok(!session.script.includes(oralTask().criteria[0]), 'the solution is read aloud')
  assert.equal(activeOral().draft, 'A better try')

  type('One more try')
  assessed([missing('incomplete', 'Two copies.')])
  assert.match(shown(), /continueReview/)
  assert.match(words(), /understood: Two copies\\. Something essential is missing\\. Key idea/)
  assert.ok(shown().includes(key()))
  press('Edit answer')
  assert.match(shown(), /id="draft"/)
  assert.ok(shown().includes(key()), 'what has been shown once stays in sight')

  // Without a summary there are still words for what happened.
  same(
    [missing('contradicted'), missing('wrong'), missing('missing'), missing('incomplete', 'Missing.'), { met: false },
     missing('missing', 'Explain what you would do.')].map(localNote),
    ['Your answer conflicts with this idea.', 'Your answer conflicts with this idea.', 'Your answer does not cover this idea yet.',
     'Your answer does not cover this idea yet.', 'Your answer does not cover this idea yet.', 'Explain what you would do.'],
  )
`,
)
check(
  'an online examiner asks its own question about each missing idea',
  `
  explain()
  type('Everything at once')
  assessed([online('one'), online('two'), met])
  assert.match(words(), /Tutor feedback Gap one And one\\?/)
  type('About one')
  checkAnswer()
  assert.match(sent.findLast((message) => message.op === 'assess').question, /Follow-up: And one\\?$/)
  cancelOral()
  assessed([{ ...met, source: 'Tutor' }])

  assert.equal(activeOral().index, 1)
  assert.match(words(), /Tutor feedback Gap two And two\\?/)
  type('About two')
  checkAnswer()
  assert.match(sent.findLast((message) => message.op === 'assess').question, /Follow-up: And two\\?$/)
  cancelOral()
  assessed([{ ...met, source: 'Tutor' }])
  assert.equal(activeOral().stage, 'transfer')
  assert.doesNotMatch(words(), /Tutor feedback/)

  // The list of answers shows what was asked and what was said, and about which idea.
  ;[1, 2, 3].forEach((n) => (rubrics[1][n - 1][0] = 'Idea ' + n))
  type('The new case')
  assessed([{ ...met, source: 'Tutor', reason: 'Well <applied>.' }])
  finishOral()
  breakdown(1, 3)
  assert.match(words(), /Asked again · And one\\? About one/)
  assert.match(words(), /Asked again · And two\\? About two/)
  assert.match(words(), /○ Idea 1 · Gap one And one\\? ○ Idea 2 · Gap two And two\\? ✓ Idea 3 · It is there\\./)
  assert.match(shown(), /✓ Well &lt;applied&gt;\\./, 'a question about one idea needs no name for it')
  same(S.tests[1][3].history.map((turn) => turn.asked), [null, 'And one?', 'And two?', null].map((text) => text ?? undefined))
`,
)
check(
  'an online examiner that asks nothing leaves the question of the test',
  `
  explain()
  type('Everything at once')
  assessed([{ ...online('one'), followUp: '' }, met, met])
  assert.match(words(), /Tutor feedback Gap one/)
  assert.doesNotMatch(shown(), /<strong><\\/strong>/)
  assert.equal(session.script, 'Gap one ' + oralTask().prompt, 'Hear question has a question')
`,
)
check(
  'the explanation of a wrong choice is not above the question that it answers',
  `
  const [, , why] = tests[1][0]
  repairs[1][0][1] = why
  test(1)
  answer(1)
  assert.equal(activeOral().stage, 'repair')
  const open = () => shown().replace(/<details.*?<\\/details>/gs, '')
  assert.ok(!open().includes(esc(why)), 'the answer is in sight')
  assert.match(shown(), /<details><summary>Show the explanation<\\/summary>/)
  assert.ok(shown().includes(esc(why)))
  assert.ok(!session.script.includes(why), 'the answer is read aloud')

  // Where the question asks for something else, the explanation is what one needs for it.
  repairs[1][0][1] = 'A reason of its own.'
  oralScreen()
  assert.ok(open().includes(esc(why)))
  assert.ok(session.script.startsWith(why))
`,
)
check(
  'an error of the last grading is not shown as a new one',
  `
  document.querySelector = () => ({ lastChild: {} }) // the buttons of the screen
  explain()
  type('My answer')
  oralEvent(busyOral('Testing'), 'unscored', 'The examiner timed out.')
  assert.equal($('oralStatus').textContent, 'The examiner timed out.')
  closePanel()
  $('oralStatus').textContent = ''
  test(1)
  assert.equal(activeOral().draft, 'My answer')
  assert.equal($('oralStatus').textContent, '')
  assert.ok(!('examError' in activeOral()))
`,
)

// ---- What is kept

check(
  'an explanation that was put off in a test goes on the next day',
  `
  explain()
  type('Half a thought')
  assessed([met, missing('incomplete', 'Half.'), met])
  type('The other half')
  press('Review tomorrow')
  same(card('1-3'), [0, 1])
  assert.equal(S.tests[1][3].draft, 'The other half', 'the result keeps it as well')
  S.cards['1-3'].due = today()
  review()
  same([activeOral().stage, activeOral().index, activeOral().draft], ['probe', 1, 'The other half'])
  closePanel()

  // With nothing written there is nothing to go on with.
  S.oral = {}
  S.cards = {}
  explain()
  deferOral()
  assert.ok(!S.cards['1-3'].deferred)
`,
)
check(
  'typing is saved a moment later, and not with every letter',
  `
  explain()
  const before = saves().length, timers = []
  setTimeout = (run, ms) => timers.push({ run, ms })
  for (const text of ['O', 'On', 'One']) type(text)
  assert.equal(saves().length, before, 'a letter rewrites the whole file')
  assert.ok(timers.some(({ ms }) => ms <= 1500), 'nothing is going to save it')
  timers.at(-1).run()
  assert.equal(JSON.parse(saves().at(-1).value).oral['1-3'].draft, 'One')
`,
)

// ---- What an answer counts for

check(
  'an offline case does not count as an explanation, and comes back after at least three days',
  `
  const solve = () => {
    showCase()
    for (let n = 0; n < 12 && activeOral().stage !== 'passed'; n++) chooseCase(caseSteps()[activeOral().localStep].correct)
    finishOral()
  }
  explain()
  activeOral().asked = 'Left over from a check that failed'
  type('Not graded')
  solve()
  assert.equal(S.tests[1][3].offline, true)
  assert.ok(S.tests[1][3].history.every((turn) => !turn.asked))
  assert.match(words(), /3 of 4 independently 1 by offline case · 0 corrected with help · 0 unresolved/)
  assert.equal(score(1), '3 / 4 independently', 'the list of tests says the same')
  same(card('1-3'), [0, 3])
  breakdown(1, 3)
  assert.match(words(), /Unscored draft Not graded 3 of 3 ideas shown/)
  for (const [level, days] of [[0, 3], [3, 16]]) {
    S.cards['1-3'] = { level, due: today() }
    review()
    solve()
    same(card('1-3'), [level, days])
  }
  // One that needed help is the same as any other that needed help.
  S.cards['1-3'] = { level: 3, due: today() }
  review()
  showCase()
  chooseCase(1 - caseSteps()[0].correct)
  solve()
  same(card('1-3'), [0, 1])
`,
)
check(
  'an offline case does not ask the questions of the test once more',
  `
  const bank = caseBank[1]
  for (let k = 0; k < 3; k++) bank[k + 3] = [...bank[k]]
  explain()
  showCase()
  const steps = caseSteps()
  assert.equal(steps.length, 3, 'one reason for each idea')
  steps.forEach((step, k) => {
    assert.ok(!step.choices.includes(bank[k][0]), 'the same choice again')
    same([...step.choices].sort(), [bank[k][2], bank[k][3]].sort())
  })
  assert.ok(shown().includes(esc(rubrics[1][0][2] + ' ' + bank[0][0])), 'the decision is in sight')
  for (const { correct } of steps) chooseCase(correct)
  const [turn] = activeOral().history
  assert.equal(turn.prompt, [0, 1, 2].map((k) => rubrics[1][k][2]).join(' '))
  same(turn.findings.map(({ evidence, reason }) => [evidence, reason]), [0, 1, 2].map((k) => [bank[k][2], bank[k][2]]))
  assert.equal(caseSteps().length, 2, 'the new case is new')

  // An attempt that was saved when there were still six steps.
  S.oral['1-3'] = { stage: 'initial', choice: null, covered: {}, history: [], draft: '', localStep: 5, caseOrder: [0, 1, 0, 1, 0, 1] }
  test(1)
  assert.equal(activeOral().localStep, 0)
  assert.match(words(), /Offline case · 1 \\/ 3/)
  // The first idea was done then. Going on with the third step would give credit for an idea that was never asked about.
  Object.assign(activeOral(), { localStep: 2, caseLength: undefined })
  test(1)
  assert.match(words(), /Offline case · 1 \\/ 3/)
  // One of this version goes on where it was left.
  chooseCase(caseSteps()[0].correct)
  closePanel()
  test(1)
  assert.match(words(), /Offline case · 2 \\/ 3/)

  // A case of its own is asked in full.
  bank[3] = ['Do this', 'Do that', 'It works.', 'It does not.']
  assert.equal(caseSteps().length, 4)
  assert.ok(caseSteps()[0].choices.includes('Do this'))
  assert.equal(caseSteps()[1].about, 'Do this')
`,
)

// ---- Reviews

check(
  'a review starts with what is nearly forgotten, and offers another round while there is more',
  `
  const day = today()
  // A day late is a lot for a daily question. Ninety days are a lot for one that returns every two weeks.
  S.cards = { '1-0': { level: 6, due: day - 2 }, '1-1': { level: 0, due: day }, '1-2': { level: 3, due: day - 90 } }
  review()
  same(session.keys, ['1-2', '1-0', '1-1'])
  for (let n = 0; n < 3; n++) {
    answer(0)
    nextQuestion()
  }
  assert.ok(!button('Another round'))
  S.cards['1-0'].due = day
  session = { keys: ['1-1'], index: 0, review: true, correct: 1 }
  nextQuestion()
  press('Another round')
  same(session.keys, ['1-0'])
`,
)

// ---- Keyboard and VoiceOver

check(
  'the keyboard is at the question, and after the answer at the button that goes on',
  `
  let at = ''
  const element = (name) => ({ style: {}, focus() { at = name }, setAttribute(key, value) { this[key] = value } })
  const question = element('question'), next = element('next')
  $('panel').querySelector = (selector) =>
    selector === '.question' && shown().includes('class="question"') ? question : selector === '.solid' ? next : null
  $('response').querySelector = (selector) => (selector === '.solid' && $('response').innerHTML.includes('"solid"') ? next : null)
  test(1)
  assert.equal(at, 'question')
  assert.equal(question.tabIndex, -1, 'only the page puts it there, and not the Tab key')
  assert.match(shown(), /<div id="response"[^>]* role="status"/)
  answer(0)
  assert.equal(at, 'next')
  nextQuestion()
  assert.equal(at, 'question')

  // The result of an explanation is read together with the button.
  explain()
  assessed([met, met, met])
  at = ''
  assessed([met])
  assert.equal(at, 'next')
  assert.match(shown(), new RegExp('id="' + next['aria-describedby'] + '"'))
`,
)
check(
  'the seconds of a recording are not read into the microphone',
  `
  explain()
  const line = $('oralStatus'), added = []
  line.append = (child) => added.push(child)
  document.createElement = () => ({ setAttribute(key, value) { this[key] = value } })
  const mic = { classList: { add() {} } }
  document.querySelector = () => mic
  recordAnswer()
  oralEvent(sent.at(-1).token, 'recording')
  assert.equal(line.textContent, 'Recording. Stop to transcribe. ')
  assert.equal(added.length, 1)
  assert.equal(added[0]['aria-hidden'], 'true')
  assert.match(added[0].textContent, /0:00 of 2:00/)
`,
)
check(
  'a recording without its words is kept until the question is left, and can be transcribed again',
  `
  let beside = null // what is beside the microphone
  const mic = { classList: { add() {} }, before(button) { beside = button } }
  document.querySelector = (selector) => (selector === '.mic' ? mic : {})
  document.createElement = () => ({ setAttribute() {}, remove() { beside = null } })
  $('oralStatus').append = () => {}
  const told = () =>
    sent.filter(({ op }) => /^(record|transcribeAgain|cancelOral)$/.test(op)).map(({ op, keep }) => op + (keep ? ' keep' : ''))
  const record = (reply, ...outcome) => {
    sent.length = 0
    recordAnswer(reply)
    const { token } = sent.at(-1)
    oralEvent(token, 'recording')
    oralEvent(token, 'transcribing')
    oralEvent(token, ...outcome)
  }
  const slow = 'It took too long.', kept = 'Your recording is kept until you leave this question.'

  explain()
  record(undefined, 'error', slow, true)
  same(told(), ['record', 'cancelOral keep'])
  assert.equal($('oralStatus').textContent, slow + ' ' + kept)
  assert.equal(beside?.textContent, 'Transcribe again')

  // Looking at the source replaces the screen, and is not leaving.
  beside = null
  oralScreen(true)
  same(told(), ['record', 'cancelOral keep'])
  assert.ok(shown().includes(kept))
  assert.equal(beside?.textContent, 'Transcribe again')

  beside.onclick()
  same(told(), ['record', 'cancelOral keep', 'transcribeAgain'])
  assert.equal(beside, null)
  oralEvent(sent.at(-1).token, 'transcribing')
  oralEvent(sent.at(-1).token, 'text', 'my own words')
  assert.equal(activeOral().draft, 'my own words')
  assert.equal(beside, null)

  // The app deletes it when nobody wants it any more, and hears so only once.
  const caseInstead = () => assessed([met, met, met], { offline: true })
  for (const leave of [closePanel, deferOral, caseInstead, () => test(1)]) {
    explain()
    record(undefined, 'error', slow, true)
    sent.length = 0
    leave()
    same(told(), ['cancelOral'], String(leave))
    assert.equal(beside, null)
    closePanel()
    same(told(), ['cancelOral'], String(leave))
  }

  // A new recording takes the place of the old one, and so does an answer that is typed.
  explain()
  record(undefined, 'error', slow, true)
  record(undefined, 'error', 'The microphone is off.')
  same(told(), ['record', 'cancelOral'])
  assert.equal($('oralStatus').textContent, 'The microphone is off.')
  assert.equal(beside, null)

  // An exercise has a screen of its own. It cancels what it has asked for when it is left.
  const heard = [], reply = (...event) => heard.push(event)
  record(reply, 'error', slow, true)
  same(heard, [['error', slow + ' ' + kept]])
  assert.equal(beside?.textContent, 'Transcribe again')
  assert.equal(oralReply, reply)
  beside.onclick()
  oralEvent(sent.at(-1).token, 'text', 'an idea')
  same(heard.at(-1), ['text', 'an idea'])
  assert.equal(oralReply, null)
`,
)
