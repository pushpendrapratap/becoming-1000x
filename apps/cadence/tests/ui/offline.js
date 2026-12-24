// All offline cases of the hand-made edition, clicked through the real interface.
;(async () => {
  const report = (value) => send('report', { value })
  const check = (ok, msg) => {
    if (!ok) throw Error(msg)
  }
  let decisions = 0
  function complete() {
    const o = activeOral()
    for (let n = 0; n < 10 && o.stage !== 'passed'; n++) {
      const step = caseSteps()[o.localStep]
      const buttons = document.querySelectorAll('.choiceCase')
      check(buttons[step.correct].textContent === step.choices[step.correct], 'wrong choices')
      buttons[step.correct].click()
      decisions++
    }
    check(o.stage === 'passed', 'incomplete')
    finishOral()
  }
  try {
    sayText = () => {}
    S.tests = {}
    S.oral = {}
    S.cards = {}
    for (let ch = 1; ch <= 13; ch++) {
      test(ch)
      for (let i = 0; i < 4; i++) {
        if (i < 3) answer(1)
        const o = activeOral()
        o.draft = 'saved spoken draft'
        oralEvent(busyOral('Testing'), 'unscored', 'Model unavailable')
        document.querySelector('.alternative').click()
        check(!!document.querySelector('.choiceCase'), 'case missing')
        leaveCase()
        check($('draft').value === o.draft, 'draft lost')
        showCase()
        complete()
        check(S.tests[ch][i].history[0].unscoredDraft === 'saved spoken draft', 'lost evidence')
      }
      check(S.tests[ch].length === 4 && S.tests[ch][3].ok, 'chapter incomplete')
      closePanel()
      S.cards[ch + '-3'].due = today()
      review()
      check(session.review, 'review unavailable')
      assessed([false, true, false].map((met) => ({ met, evidence: met ? 'prior evidence' : '' })))
      check(activeOral().stage === 'probe', 'missing probe')
      showCase()
      complete()
      check(S.cards[ch + '-3'].lastReview.length === 4, 'review history')
      closePanel()
      report('PASS chapter ' + ch)
      await new Promise((resolve) => setTimeout(resolve, 40))
    }
    report('OFFLINE COMPLETE ' + decisions)
  } catch (e) {
    report('FAIL ' + e + ' ' + e.stack)
  }
  send('done')
})()
