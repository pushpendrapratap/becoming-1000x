// Remembering: when a question comes back, and that no answer is lost on the way.
//   node tests/js/recall.test.js EDITION_FOLDER
const { loadEdition } = require('./load-edition')
const folder = process.argv[2]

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
}
main()
