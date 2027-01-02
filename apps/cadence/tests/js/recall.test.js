// Remembering: when a question comes back, that it is asked, and that no answer is lost on the way.
//   node tests/js/recall.test.js EDITION_FOLDER
const { loadEdition } = require('./load-edition')
const folder = process.argv[2]

// Lessons for these checks, in place of those of the edition. course({c1p1: 2}) makes a lesson with two
// questions, at scenes 1 and 3. `shelf` holds the files and `reads` says which of them were asked for.
const COURSE = `
  const shelf = {}, reads = [], day = today()
  const quiz = (id, n) => ({
    kind: 'quiz', title: 'Title ' + id + n, question: 'Question ' + id + n + '?',
    options: ['wrong ' + n, 'right ' + n, 'worse ' + n], answer: 1, why: 'Because of ' + id + n + '.', steps: [{}, {}],
  })
  const lessonFile = (id, count) => ({
    id, title: 'Lesson ' + id, summary: 'The idea of ' + id + '.',
    scenes: Array.from({ length: 2 * count + 1 }, (_, k) => (k % 2 ? quiz(id, (k + 1) / 2) : { kind: 'points', title: 'Scene ' + k })),
  })
  function course(lessons) {
    const plan = [], ready = {}
    for (const [id, count] of Object.entries(lessons)) {
      shelf[id] = lessonFile(id, count)
      plan.push({ id, ch: Number(id[1]), part: 1, parts: 1, title: 'Part ' + id, from: 0, to: 1, words: 9 })
      ready[id] = { title: 'Lesson ' + id, minutes: 5, scenes: 2 * count + 1, steps: 9, checked: [1, 1] }
    }
    lessonIndex({ version: 1, plan, ready })
  }
  lessonScript = async (id) => {
    reads.push(id)
    if (!shelf[id]) return 'missing'
    lessonData(id, shelf[id])
    return 'loaded'
  }
  const met = (id, picks, done = true) => (S.lessons[id] = { scene: 0, step: 0, done, picks })
  const keys = (id) => { L.data[id] ??= shelf[id]; return Recall.questions(id).map((q) => q.key) }
  const state = (id) => keys(id).map((key) => S.recall[key] && [S.recall[key].level, S.recall[key].due - today(), S.recall[key].miss])
  // What is on the page: the panel, and the parts of it that are filled in later.
  const page = () => $('panel').innerHTML + ['rcChoices', 'rcResult', 'rcActions']
    .filter((id) => $('panel').innerHTML.includes('id="' + id + '"')).map((id) => $(id).innerHTML).join(' ')
  const words = () => page().replace(/<[^>]+>/g, ' ').replace(/×|\\s+/g, ' ').replace(/ +/g, ' ')
  const asked = () => $('panel').innerHTML.match(/Question (\\w+)\\?/)?.[1]
  const buttons = (selector) => [...page().matchAll(/<button class="([^"]*)" onclick="([^"]*)"( disabled)?/g)]
    .filter(([, names]) => selector.split(', ').some((name) => names.split(' ').includes(name.slice(1))))
    .map(([, , act, disabled]) => ({ disabled: !!disabled, focus() {}, click: () => (0, eval)(act) }))
  $('panel').querySelectorAll = buttons
  $('panel').querySelector = (selector) => buttons(selector)[0] ?? null
  const type = (key) => Recall.key({ key, target: null, preventDefault() {} })
  const savedCount = () => sent.filter((message) => message.op === 'save').length
  /** Answer the question on the screen and go on. */
  const reply = (right) => {
    Recall.reveal()
    Recall.pick(right ? 1 : 0)
    const said = words()
    Recall.next()
    return said
  }
`

// Each check gets a fresh page. Saved progress goes through JSON, as it does in the app.
async function check(name, code, state) {
  try {
    const { run } = loadEdition(folder, state && structuredClone(state))
    run(`
      $('response').scrollIntoView = () => {}
      const button = (label) => $('panel').innerHTML.match(new RegExp('onclick="([^"]+)">' + label))?.[1]
      const press = (label) => {
        assert.ok(button(label), 'no button ' + label)
        ;(0, eval)(button(label))
      }
      const verdicts = (...met) =>
        met.map((ok) => ({ met: ok, evidence: ok ? 'said so' : '', reason: 'Because.' }))
      const same = (a, b, ...message) => assert.equal(JSON.stringify(a), JSON.stringify(b), ...message)
      const card = (key) => S.cards[key] && [S.cards[key].level, S.cards[key].due - today()]
      const saved = () => JSON.stringify(sent.findLast((message) => message.op === 'save')?.value ?? '')
    `)
    const result = await run('(async () => {' + code + '})()')
    console.log('PASS ' + name)
    return result && JSON.parse(result)
  } catch (error) {
    console.error('FAIL ' + name + '\n' + error.stack)
    process.exitCode = 1
  }
}

async function main() {
  // ---- The chapter tests

  await check(
    'each success on the due day waits longer than the one before',
    `
    const waits = []
    S.cards['1-0'] = { level: 0, due: today() }
    for (let n = 0; n < 8; n++) {
      review()
      answer(0)
      grade(true)
      waits.push(S.cards['1-0'].due - today())
      S.cards['1-0'].due = today()
    }
    same(waits, [3, 7, 16, 35, 90, 180, 180, 180])
    // A card that was answered weekly for months keeps its place on the longer ladder.
    S.cards['1-0'] = { level: 3, due: today() }
    review()
    answer(0)
    grade(true)
    same(card('1-0'), [4, 35])
  `,
  )

  await check(
    'a right answer counts when it is given, not when Next is pressed',
    `
    test(1)
    answer(0)
    closePanel()
    same([S.tests[1].length, S.tests[1][0].ok], [1, true])
    same(card('1-0'), [1, 3])
    assert.match(saved(), /1-0/)
    assert.equal(score(1), 'Resume · 1 of 4')

    // Next moves on and counts nothing twice, also after a look at the source.
    test(1)
    assert.equal(session.index, 1)
    answer(0)
    const next = $('response').innerHTML.match(/onclick="([^"]+)">Next/)[1]
    assert.equal(session.index, 1, 'the source and Explain still belong to this question')
    ;(0, eval)(next)
    same([session.index, S.tests[1].length], [2, 2])
    answer(0)
    grade(true)
    same([session.index, S.tests[1].length], [3, 3])
    closePanel()

    S.cards = { '1-0': { level: 1, due: today() } }
    review()
    answer(0)
    closePanel()
    same(card('1-0'), [2, 7])
    same(due(), [])
  `,
  )

  const missed = await check(
    'a wrong choice is scheduled even when its follow-up is closed',
    `
    test(1)
    answer(1)
    closePanel()
    same(card('1-0'), [0, 1])
    same(S.tests[1] ?? [], [], 'the test still waits for this question')
    assert.match(saved(), /1-0/)

    // In a retake a card with a long interval starts again too.
    S.tests[2] = tests[2].map(() => ({ ok: true }))
    S.cards['2-0'] = { level: 4, due: today() + 30, lastReview: ['kept'] }
    retake(2)
    answer(1)
    closePanel()
    same(card('2-0'), [0, 1])
    same(S.cards['2-0'].lastReview, ['kept'])

    // In a review the question stays due, because it was not worked through.
    S.cards['2-1'] = { level: 2, due: today() - 5 }
    review()
    answer(1)
    closePanel()
    same(card('2-1'), [0, 0])

    S.cards = { '1-0': { level: 0, due: today() } }
    delete S.oral['2-0']
    delete S.oral['2-1']
    return JSON.stringify(S)
  `,
  )
  await check(
    'a question left open in a first test can be finished in a review, and the test goes on after it',
    `
    review()
    assert.equal(currentQuestion().key, '1-0')
    assert.equal(activeOral().stage, 'repair')
    assessed(verdicts(true))
    finishOral()
    same(card('1-0'), [0, 1], 'corrected with help, so it returns tomorrow')
    same(S.tests[1].map((entry) => [entry.ok, entry.coached]), [[true, true]])
    assert.ok(!S.oral['1-0'])
    test(1)
    assert.equal(session.index, 1)
    closePanel()

    // Finishing a review that began as a review adds nothing to a finished test.
    S.tests[1] = tests[1].map(() => ({ ok: true }))
    S.cards = { '1-0': { level: 0, due: today() } }
    review()
    answer(1)
    assessed(verdicts(true))
    finishOral()
    assert.equal(S.tests[1].length, 4)
  `,
    missed,
  )
  await check(
    'a question put off in a review can still be finished in its first test',
    `
    review()
    $('draft').value = 'not sure yet'
    storeDraft()
    deferOral()
    same(S.tests[1] ?? [], [])
    S.cards['1-0'].due = today()
    review()
    closePanel()
    test(1)
    assert.equal(activeOral().draft, 'not sure yet')
    assessed(verdicts(true))
    finishOral()
    same([S.tests[1].length, session.index], [1, 1])
  `,
    missed,
  )

  await check(
    'taking a test again asks the question, although a review of it is half finished',
    `
    S.tests[1] = tests[1].map(() => ({ ok: true }))
    S.cards['1-0'] = { level: 2, due: today() }
    review()
    answer(1)
    $('draft').value = 'half a thought'
    storeDraft()
    closePanel()
    retake(1)
    assert.match($('panel').innerHTML, /class="answer"/)
    assert.ok(!S.oral['1-0'])
    closePanel()
    // The review is not lost: it goes on where it was left.
    review()
    assert.equal(activeOral().stage, 'repair')
    assert.equal(activeOral().draft, 'half a thought')
  `,
  )

  // ---- The questions of lessons

  await check(
    'answers given before Recall existed become cards, the missed ones first and ten a day',
    COURSE + `
    course({ c1p1: 2, c2p1: 2, c3p1: 2, c4p1: 1 })
    met('c1p1', { 1: 1, 3: 0 })
    met('c2p1', { 1: 2 })          // the second question was passed by
    met('c3p1', { 1: 1 }, false)   // left in the middle
    const before = savedCount()
    await Recall.catchUp()
    same(state('c1p1'), [[1, 3, 0], [0, 1, 1]])
    same(state('c2p1'), [[0, 1, 1], [0, 1, 0]])
    same(state('c3p1'), [[1, 3, 0], undefined])
    same(reads, ['c1p1', 'c2p1', 'c3p1'], 'a lesson that was never opened is not read')
    assert.equal(savedCount(), before, 'opening an edition writes nothing')
    // The files were needed once.
    delete L.data.c1p1
    await Recall.catchUp()
    same(reads.length, 3)
    // Going on with the lesson adds the rest.
    S.lessons.c3p1.picks[3] = 0
    await Recall.catchUp()
    same(state('c3p1'), [[1, 3, 0], [0, 1, 1]])
    same(reads.slice(3), [])
    const again = JSON.stringify(S.recall)
    await Recall.catchUp()
    same(JSON.stringify(S.recall), again)

    // 24 lessons at once: 24 missed, 24 right.
    S.recall = {}
    S.lessons = {}
    const many = Object.fromEntries(Array.from({ length: 24 }, (_, k) => ['c' + (k + 1) + 'p1', 2]))
    course(many)
    for (const id of Object.keys(many)) met(id, { 1: 0, 3: 1 })
    await Recall.catchUp()
    const days = {}
    for (const card of Object.values(S.recall)) (days[card.due - today()] ??= []).push(card.miss)
    same(Object.entries(days).map(([after, cards]) => [after, cards.length]), [['1', 10], ['2', 10], ['3', 10], ['4', 10], ['5', 8]])
    same([1, 2].map((after) => days[after].every((miss) => miss === 1)), [true, true])
    assert.equal(Object.values(S.recall).filter((card) => card.miss && card.due > today() + 3).length, 0)
  `,
  )

  await check(
    'a right answer waits longer each time, early practice changes nothing and a miss starts again',
    `
    const waits = []
    let card = { level: 1, due: 100, miss: 0 }
    for (let n = 0; n < 7; n++) {
      const day = card.due + (n % 2) // a day late is as good as in time
      card = Recall.answered(card, true, day)
      waits.push(card.due - day)
    }
    same(waits, [7, 16, 35, 90, 180, 180, 180])
    same(Recall.answered({ level: 2, due: 110, miss: 1 }, true, 104), { level: 2, due: 110, miss: 1, last: 104 })
    same(Recall.answered({ level: 4, due: 110, miss: 1 }, false, 104), { level: 0, due: 105, miss: 2, last: 104 })
    same(Recall.answered({ level: 0, due: 90 }, false, 104), { level: 0, due: 105, miss: 1, last: 104 })
  `,
  )

  await check(
    'the most overdue question comes first, measured in its own interval, and chapters alternate',
    COURSE + `
    course({ c1p1: 3, c2p1: 2, c3p1: 1 })
    for (const id of ['c1p1', 'c2p1', 'c3p1']) met(id, {})
    const [a, b, c] = keys('c1p1'), [d, e] = keys('c2p1'), [f] = keys('c3p1')
    S.recall = {
      [a]: { level: 5, due: day - 9 },  // 9 of 90 days late
      [b]: { level: 0, due: day - 2 },  // two days late, and it was missed
      [c]: { level: 1, due: day },
      [d]: { level: 1, due: day - 3 },
      [e]: { level: 2, due: day + 1 },  // not yet
      [f]: { level: 1, due: day - 1 },
      broken: 7, 'c1p1:none': { level: 'x', due: day }, 'c9p1:gone': { level: 0, due: day - 50 },
    }
    same(Recall.due().map((item) => item.key), [b, d, f, a, c])
    const order = Recall.mix(Recall.due())
    same(order.map((item) => item.place), [1, 2, 1, 3, 1])
    same(Recall.mix([]), [])
    assert.ok('broken' in S.recall && 'c9p1:gone' in S.recall, 'what is not understood stays in the file')
  `,
  )

  await check(
    'a round asks eight questions, shows the answer at once and asks the missed ones again at the end',
    COURSE + `
    course({ c1p1: 4, c2p1: 4, c3p1: 2 })
    for (const id of ['c1p1', 'c2p1', 'c3p1']) {
      met(id, {})
      for (const key of keys(id)) S.recall[key] = { level: 1, due: day - 1, miss: 0 }
    }
    await Recall.open()
    assert.match(words(), /Recall · 1 of 8/)
    // First think: the choices have their place but cannot be read or pressed.
    assert.match($('rcChoices').className, /rc-covered/)
    assert.ok(buttons('.answer').length === 3 && buttons('.answer').every((choice) => choice.disabled))
    assert.match($('rcChoices').innerHTML, /<div aria-hidden="true"><button class="answer"/)
    Recall.pick(1)
    same($('rcResult').innerHTML, '')
    const first = asked(), firstKey = Recall.due().find((item) => item.key.startsWith(first.slice(0, 4))).key
    Recall.reveal()
    assert.equal($('rcChoices').className, '')
    assert.ok(buttons('.answer').every((choice) => !choice.disabled))
    const count = savedCount()
    Recall.pick(1)
    assert.equal(savedCount(), count + 1, 'an answer is saved when it is given')
    assert.match(words(), /right \\d ✓/)
    assert.match(words(), /Correct\\. Because of .*It comes back in 7 days\\./)
    Recall.pick(0)
    assert.equal(savedCount(), count + 1, 'one answer for each question')
    Recall.next()

    const second = asked()
    assert.notEqual(second.slice(0, 2), first.slice(0, 2), 'another chapter')
    const miss = reply(false)
    assert.match(miss, /right \\d ✓/)
    assert.match(miss, /wrong \\d ✕/)
    assert.match(miss, /Not quite\\. Because.*Once more at the end, and again tomorrow/)
    Recall.reveal()
    Recall.pick(-1)
    const third = asked()
    assert.match(words(), /Here it is\\. Because/)
    Recall.next()
    for (let n = 4; n <= 8; n++) {
      assert.match(words(), new RegExp('Recall · ' + n + ' of 8'))
      reply(true)
    }
    // Both come back once, in the order in which they were missed. This changes nothing about tomorrow.
    assert.match(words(), /Recall · Once more/)
    assert.equal(asked(), second)
    assert.match(reply(true), /Correct\\. Because.*It comes back tomorrow\\./)
    assert.equal(asked(), third)
    reply(false)
    assert.match(words(), /Done for now Solid for now( ✓ Title \\w+ in 7 days){6} Back tomorrow( ↻ Title \\w+){2} Another/)
    assert.doesNotMatch(words(), /\\d of \\d|%|score|due|overdue/i)
    const after = Object.values(S.recall).map((card) => [card.level, card.due - today(), card.miss]).sort().join(' ')
    assert.equal(after, '0,1,1 0,1,1 1,-1,0 1,-1,0 2,7,0 2,7,0 2,7,0 2,7,0 2,7,0 2,7,0')
    // The rest is offered without saying how much it is.
    assert.match(words(), /Another round · 1 min/)
    await Recall.open()
    assert.match(words(), /Recall · 1 of 2/)
  `,
  )

  await check(
    'a round can be played with the keys alone',
    COURSE + `
    course({ c1p1: 1, c2p1: 2 })
    for (const id of ['c1p1', 'c2p1']) {
      met(id, {})
      for (const key of keys(id)) S.recall[key] = { level: 0, due: day, miss: 1 }
    }
    assert.equal(type(' '), false, 'not while another panel is open')
    await Recall.open()
    type('2')
    type('4')
    assert.match(words(), /Show the choices/, 'there is nothing to choose yet')
    assert.equal(type(' '), true)
    const correct = () => $('rcChoices').innerHTML.match(/<b>(\\d)<\\/b><span>right/)[1]
    assert.equal(type(correct()), true)
    assert.match(words(), /Correct\\./)
    assert.equal(type('Enter'), true)
    assert.match(words(), /Recall · 2 of 3/)
    type(' ')
    assert.equal(type('4'), true)
    assert.match(words(), /Here it is\\./)
    type('4')
    assert.match(words(), /Here it is\\./, 'after an answer the number does nothing')
    // A focused button is pressed by the browser, and a key that is held down does nothing twice.
    assert.equal(Recall.key({ key: ' ', target: { closest: () => ({}) } }), false)
    assert.equal(Recall.key({ key: ' ', repeat: true, target: null, preventDefault() {} }), false)
    type(' ')
    assert.match(words(), /Recall · 3 of 3/)
    const spoken = () => sent.findLast((message) => message.op === 'speak')?.t
    type('r')
    assert.match(spoken(), /^Question \\w+\\?$/)
    type(' ')
    type('R')
    assert.match(spoken(), /^Question \\w+\\? 1\\. \\w+ \\d\\. 2\\. .* 3\\. /)
  `,
  )

  await check(
    'a question that is not worth asking can be left out, and brought back at once',
    COURSE + `
    course({ c1p1: 2 })
    met('c1p1', {})
    for (const key of keys('c1p1')) S.recall[key] = { level: 1, due: day, miss: 0 }
    S.cards['1-0'] = { level: 2, due: day }
    await Recall.open()
    while (Recall.due().length) {
      Recall.reveal()
      Recall.pick(-1)
      assert.match(words(), /tomorrow\\. Don’t ask again/)
      Recall.drop()
      assert.match(words(), /It won’t be asked again\\. Undo/)
      Recall.next()
    }
    // Nothing comes back at the end of this round, tomorrow, or in an older Cadence.
    assert.match(words(), /^ Recall Done for now (Another round · . min )?(Close|Done|What)/)
    same([Recall.due(day + 9000).length, due(), Recall.cards().length], [0, [], 0])
    assert.equal(Object.keys(S.recall).length, 2)

    S.recall = { [keys('c1p1')[0]]: { level: 2, due: day, miss: 0 } }
    await Recall.open()
    Recall.reveal()
    Recall.pick(1)
    const kept = JSON.stringify(S.recall)
    Recall.drop()
    Recall.drop()
    assert.equal(JSON.stringify(S.recall), kept)
    assert.match(words(), /It comes back in 16 days\\. Don’t ask again/)
  `,
  )

  await check(
    'a question that is missed alone is not asked twice in a row',
    COURSE + `
    course({ c1p1: 1 })
    met('c1p1', {})
    S.recall[keys('c1p1')[0]] = { level: 3, due: day, miss: 0 }
    await Recall.open()
    assert.match(reply(false), /Not quite.*It comes back tomorrow\\./)
    assert.match(words(), /Done for now Back tomorrow ↻ Title c1p11 /)
  `,
  )

  await check(
    'a question that is gone is not asked, and a lesson that cannot be read is said',
    COURSE + `
    course({ c1p1: 1, c2p1: 1, c3p1: 1 })
    for (const id of ['c1p1', 'c2p1', 'c3p1']) {
      met(id, {})
      S.recall[keys(id)[0]] = { level: 0, due: day - 1, miss: 1 }
    }
    const before = JSON.stringify(S.recall)
    L.data = {}
    shelf.c1p1.scenes[1].question = 'Written again?'
    delete shelf.c2p1
    await Recall.open()
    assert.equal(asked(), 'c3p11')
    reply(true)
    assert.match(words(), /Solid for now ✓ Title c3p11 in 3 days The questions of one lesson are waiting: its file could not be read/)
    same(JSON.parse(before)[Recall.questions('c2p1')[0]?.key], undefined)
    assert.equal(Object.keys(S.recall).length, 3, 'no card was thrown away')
    same(Object.values(S.recall).filter((card) => card.due === today() - 1).length, 2)
    // Alone it is no reason to say that everything is done.
    await Recall.open()
    assert.match(words(), /Recall has to wait The questions of one lesson/)
    Recall.button()
    assert.equal($('due').innerHTML, 'Recall')

    // The player is reading a file for somebody who waits for it. Recall must not take it away.
    shelf.c2p1 = lessonFile('c2p1', 1)
    L.reading.set('c2p1', {})
    reads.length = 0
    await Recall.open()
    same(reads, [])
    assert.doesNotMatch(words(), /could not be read/)
    L.reading.clear()
    await Recall.open()
    assert.equal(asked(), 'c2p11')
  `,
  )

  await check(
    'only the newest choice opens: a question that is still being read does not cover another panel',
    COURSE + `
    course({ c1p1: 1 })
    met('c1p1', {})
    S.recall[keys('c1p1')[0]] = { level: 0, due: day, miss: 1 }
    L.data = {}
    const opening = Recall.open()
    settings()
    await opening
    assert.match(words(), /Playback/)
  `,
  )

  await check(
    'text of a lesson cannot bring markup into the page',
    COURSE + `
    course({ c1p1: 1 })
    const scene = shelf.c1p1.scenes[1]
    Object.assign(scene, { question: '<img src=x>?', options: ['<b>a</b>', '"x" onclick="bad()"', '<i>c</i>'], why: '<script>', title: '<u>t</u>' })
    L.index.ready.c1p1.title = '<em>lesson</em>'
    met('c1p1', {})
    L.data.c1p1 = shelf.c1p1
    S.recall[Recall.questions('c1p1')[0].key] = { level: 0, due: day, miss: 1 }
    await Recall.open()
    Recall.reveal()
    Recall.pick(0)
    let html = page()
    Recall.next()
    html += page()
    assert.doesNotMatch(html, /<(img|script|u|em)\\b|<b>a|<i>c|"x"/)
  `,
  )

  // ---- Chapter tests and longer answers in the same round

  await check(
    'questions of chapter tests are asked in the same way, and keep the shape of their cards',
    COURSE + `
    course({ c2p1: 1 })
    met('c2p1', {})
    S.recall[keys('c2p1')[0]] = { level: 0, due: day, miss: 1 }
    S.cards['1-0'] = { level: 2, due: day - 1, lastReview: ['kept'] }
    S.cards['1-1'] = { level: 3, due: day - 7 }
    S.cards['77-0'] = { level: 0, due: day }   // a test that this edition does not have
    const writers = book.generated
    for (const [by, says] of [[undefined, 'Chapter test'], [[true], 'Made on this Mac'], [['Claude'], 'Written by Claude']]) {
      book.generated = by
      await Recall.open()
      assert.match(words(), new RegExp('Recall · 1 of 3 Chapter 1 · ' + says))
    }
    book.generated = writers
    const answerTest = (k) => { Recall.reveal(); Recall.pick(k) }
    answerTest(0)
    assert.match(page(), new RegExp(esc(tests[1][1][2]).slice(0, 12).replace(/[.*+?^$()[\\]{}|\\\\]/g, '.')))
    assert.match(page(), /onclick="Recall.see\\(\\)">(PDF|Source) · /)
    same(S.cards['1-1'], { level: 4, due: day + 35 })
    Recall.next()
    assert.equal(asked(), 'c2p11')
    reply(true)
    answerTest(2)
    same(S.cards['1-0'], { level: 0, due: day + 1, lastReview: ['kept'] })
    assert.match(words(), /Not quite\\..*It comes back tomorrow\\./)
    same(due(), ['77-0'])
  `,
  )

  await check(
    'an answer in your own words comes after the short questions, and returns to the same list',
    COURSE + `
    course({ c2p1: 1 })
    S.cards['1-3'] = { level: 1, due: day }
    S.cards['1-1'] = { level: 1, due: day }
    S.oral['1-1'] = { review: true, choice: 1, stage: 'repair', covered: {}, history: [], draft: 'half a thought', missed: true }
    Recall.button()
    assert.equal($('due').innerHTML, 'Recall · 3 min')
    await Recall.open()
    assert.match(words(), /One thing to recall/)
    Recall.explain(Recall.waiting().words)
    assert.equal(session.review, true)
    assert.equal(activeOral().stage, currentQuestion().id === 3 ? 'initial' : 'repair')
    deferOral()
    assert.match(words(), /Done for now Back tomorrow ↻ /)
    Recall.explain(Recall.waiting().words)
    const o = activeOral()
    o.stage = 'passed'
    o.history = [{ stage: 'transfer', pass: true, answer: 'So.', findings: verdicts(true) }]
    o.missed = false
    const { key } = currentQuestion()
    finishOral()
    assert.match(words(), /Done for now Solid for now ✓ .* in 7 days Back tomorrow/)
    same(card(key), [2, 7])
    assert.equal(Recall.waiting().words, undefined)
    // Without a tutor the cases of Cadence ask instead. The card keeps its step, but this was no miss.
    S.cards = { '1-3': { level: 0, due: day } }
    Recall.explain('1-3')
    recordResult(true, { offline: true })
    nextQuestion()
    same(card('1-3'), [0, 3])
    assert.match(words(), /Solid for now ✓ .* in 7 days ✓ .* in 3 days Back tomorrow ↻ [^↻]*$/)
    // The review that was there before still ends with its own words.
    S.cards = { '1-0': { level: 0, due: day } }
    review()
    answer(0)
    nextQuestion()
    assert.match(words(), /1 of 1 resolved/)
  `,
  )

  await check(
    'an exercise of the tutor is offered when it is ready to be tried from memory',
    COURSE + `
    course({ c1p1: 1, c2p1: 1 })
    const id = 'a'.repeat(24)
    Object.assign(L.index.ready.c2p1, { discovery: true, discoveryId: id })
    S.discovery = { version: 1, records: { ['g' + id]: { prediction: 0, studied: day - 1, deferred: true }, ['g' + 'b'.repeat(24)]: { studied: day - 9 } } }
    same(Recall.waiting(), { count: 0, practice: 'c2p1' })
    await Recall.open()
    assert.match(words(), /One thing to recall Close Try “Lesson c2p1” from memory/)
    assert.match(page(), /onclick="Discovery.tutor\\('c2p1'\\)"/)
    S.discovery.version = 2 // written by a newer Cadence: left alone
    same(Recall.waiting(), { count: 0 })
  `,
  )

  await check(
    'with nothing due Recall says when it comes back, and a chapter can be practised early',
    COURSE + `
    course({ c1p1: 1, c2p1: 2 })
    await Recall.open()
    assert.match(words(), /Nothing to recall today Questions from the lessons you watch/)
    met('c2p1', { 1: 1 }, false)
    await Recall.open(2)
    assert.match(words(), /Recall · 1 of 1/)
    assert.match(reply(true), /It comes back in 3 days\\./)
    same(state('c2p1')[0], [1, 3, 0])
    assert.match(words(), /Solid for now ✓ Title c2p11 in 3 days/)
    await Recall.open()
    assert.match(words(), /Nothing to recall today The next question comes back in 3 days\\./)
    // So can what is answered in your own words, one after the other.
    Object.assign(S.cards, { '2-3': { level: 1, due: day + 5 }, '1-3': { level: 1, due: day + 5 } })
    await Recall.open(2)
    reply(true)
    assert.match(words(), /Done for now .* Explain one in your own words/)
    press('Explain one in your own words')
    assert.equal(currentQuestion().key, '2-3')
    recordResult(true)
    nextQuestion()
    same(card('2-3'), [1, 5], 'before its day a success changes nothing')
    assert.match(words(), /in 5 days/)
    assert.doesNotMatch(words(), /Explain one/)
    delete S.recall['c2p1:1']
    await Recall.open(1)
    assert.match(words(), /One thing to recall .*Explain one in your own words/)
    S.cards = {}
    Recall.button()
    assert.equal($('due').innerHTML, '')
    same(Recall.memories().get(2), { count: 1, remembered: false, due: day + 3 })
    S.recall[keys('c2p1')[0]].level = 3
    assert.equal(Recall.memories().get(2).remembered, true)
    assert.equal(Recall.memories().has(5), false)
  `,
  )

  // ---- The end of a lesson

  await check(
    'the end of a lesson asks the missed questions again and then for one sentence',
    COURSE + `
    course({ c1p1: 3 })
    L.data.c1p1 = shelf.c1p1
    met('c1p1', { 1: 0, 3: 1, 5: 2 })
    const element = { querySelector: () => null }
    const shown = () => element.innerHTML.replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ')
    Recall.atLessonEnd(element, 'c1p1')
    same(state('c1p1'), [[0, 1, 1], [1, 3, 0], [0, 1, 1]])
    assert.match(saved(), /c1p1:/)
    assert.match(shown(), /Once more Question c1p11\\?/)
    const before = JSON.stringify(S.recall)
    Recall.retry(1)
    assert.match(shown(), /right 1 ✓.* Correct\\. Because of c1p11\\. Next question/)
    Recall.retry(0)
    assert.match(shown(), /Correct/)
    Recall.goOn()
    assert.match(shown(), /Question c1p13\\?/)
    Recall.retry(0)
    assert.match(shown(), /Not quite\\. Because of c1p13\\. Go on/)
    Recall.goOn()
    assert.equal(JSON.stringify(S.recall), before, 'minutes later, an answer says nothing about tomorrow')
    assert.match(shown(), /^ Explain it in one sentence $/)

    let task, changed
    window.DiscoveryReason = { mount: (place, activity, record, then) => { task = [activity, record]; changed = then; return () => (task = 'left') } }
    await Recall.sentence('c1p1')
    same(task[0], { teach: 'Tell the main idea of “Lesson c1p1” in one sentence.', criteria: ['The idea of c1p1.'] })
    assert.equal(task[1], S.lessons.c1p1, 'the sentence is kept with the lesson')
    Recall.leave()
    assert.equal(task, 'left', 'a recording does not go on behind another panel')
    S.lessons.c1p1.reason = { completed: true }

    // Watched again a week later: what was settled is not asked, and a new miss starts again.
    const [a, b, c] = keys('c1p1')
    S.recall[a] = { level: 2, due: day + 5, miss: 1 }
    S.recall[b] = { level: 3, due: day - 1, miss: 0 }
    S.recall[c] = { level: 2, due: day + 5, miss: 1 }
    Recall.atLessonEnd(element, 'c1p1')
    assert.equal(shown(), '')
    Recall.atLessonEnd(element, 'c1p1', { 1: 1, 3: 1, 5: 0 })
    same(state('c1p1'), [[2, 5, 1], [4, 35, 0], [0, 1, 2]])
    assert.match(shown(), /Question c1p13/)
  `,
  )

  await check(
    'walkthroughs and questions of your own are recalled under their own names',
    COURSE + `
    course({ w1: 1, w2: 1, q3: 1 })
    for (const id of ['w1', 'w2', 'q3']) {
      delete L.index.ready[id].ch
      met(id, { 1: 0 })
      S.recall[keys(id)[0]] = { level: 0, due: day, miss: 1 }
    }
    L.index.plan = []
    await Recall.open()
    assert.match(words(), /Recall · 1 of 3 Lesson w1 Question w11\\?/)
    same(Recall.due().map((item) => item.place), ['w1', 'w2', 'q3'])
  `,
  )

  await check(
    '“See it again” opens the scene of the question and comes back to the answer',
    COURSE + `
    course({ c1p1: 2, c2p1: 1 })
    met('c1p1', {})
    S.recall[keys('c1p1')[1]] = { level: 0, due: day, miss: 1 }
    lessonShow = undefined
    await Recall.open()
    Recall.reveal()
    Recall.pick(0)
    assert.doesNotMatch(words(), /See it again/, 'an older player cannot do it')
    closePanel()
    await Recall.open(1)
    let back
    lessonShow = (...given) => { same(given.slice(0, 2), ['c1p1', 3]); back = given[2]; settings() }
    while (asked() !== 'c1p12') reply(true)
    Recall.reveal()
    Recall.pick(0)
    assert.match(words(), /See it again/)
    Recall.see()
    assert.match(words(), /Playback/)
    back()
    assert.match(words(), /Question c1p12\\?.*Not quite\\./)
  `,
  )
}
main()
