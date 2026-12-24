// Rejected answers stay editable, and two misses always leave a way forward. Uses Apple Intelligence.
;(async () => {
  const report = (value) => webkit.messageHandlers.cadence.postMessage({ op: 'report', value })
  const wait = (t) => new Promise((resolve) => setTimeout(resolve, t))
  let errors = 0
  const check = (ok, name) => {
    if (!ok) errors++
    report((ok ? 'PASS ' : 'FAIL ') + name)
  }
  const type = (t) => {
    $('draft').value = t
    $('draft').dispatchEvent(new Event('input', { bubbles: true }))
  }
  const settle = async () => {
    for (let n = 0; oralBusy && n < 300; n++) await wait(200)
    if (oralBusy) throw Error('Timed out')
  }
  const wrong = [{ decision: 'incomplete', met: false, reason: 'You need another condition.', evidence: '' }]
  try {
    sayText = () => {}
    const old = S.oral['1-1']
    const history = old?.history || []
    if (history.length === 2) {
      test(1)
      check(
        activeOral().draft === history.at(-1).answer && S.tests[1].length === 1,
        'restore rejected reply for regrading without skipping ahead',
      )
      closePanel()
    }
    S.tests = { 1: [{ ok: true }] }
    S.cards = {}
    S.oral = {}
    test(1)
    answer(1)
    check(document.querySelector('.check').disabled, 'empty input cannot be submitted')
    type('Only say brief.')
    check(!document.querySelector('.check').disabled, 'typed answer enables Check answer')
    assessed(wrong)
    check(
      $('draft')?.value === 'Only say brief.' && !document.querySelector('.check').disabled,
      'rejected answer remains editable and enabled',
    )
    type('Make it very brief.')
    assessed(wrong)
    check(
      !!document.querySelector('.continueReview'),
      'two unsuccessful attempts offer a way forward without another retry',
    )
    closePanel()
    test(1)
    check(!!document.querySelector('.continueReview'), 'retry limit survives closing and reopening the quiz')
    if (document.querySelector('.continueReview')) {
      document.querySelector('.continueReview').click()
      check(
        session.index === 2 && !S.tests[1][1].ok && S.cards['1-1'].due === today() + 1,
        'unresolved answer moves on with next-day review',
      )
    }
    closePanel()
    for (const a of [
      'Tell the model to keep the response under sixty words.',
      ...history.map((h) => h.answer),
    ]) {
      S.oral = {}
      S.tests = { 1: [{ ok: true }] }
      test(1)
      answer(1)
      type(a)
      document.querySelector('.check').click()
      await settle()
      check(activeOral().stage === 'passed', 'explicit upper bound accepted')
      if (activeOral().stage === 'passed') {
        finishOral()
        check(
          session.index === 2 && S.tests[1][1].coached,
          'corrected answer advances once with coaching recorded',
        )
      }
      closePanel()
    }
    report('RETRY TESTS · ' + errors + ' failed')
  } catch (e) {
    report('FAIL ' + e + ' ' + e.stack)
  }
  send('done')
})()
