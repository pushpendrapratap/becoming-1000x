// A spoken answer: Whisper transcription, then grading by Apple Intelligence. Takes a few minutes.
;(async () => {
  const report = (value) => webkit.messageHandlers.cadence.postMessage({ op: 'report', value })
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const snap = async (name) => {
    await wait(280)
    send('snap', { name })
    await wait(550)
  }
  const assert = (b, s) => {
    if (!b) throw Error(s)
    report('PASS ' + s)
  }
  const settle = async () => {
    for (let n = 0; n < 310 && oralBusy; n++) await wait(200)
    if (oralBusy || document.querySelector('.error')) throw Error($('oralStatus')?.textContent)
  }
  const submit = async (text) => {
    $('draft').value = text
    storeDraft()
    checkAnswer()
    await settle()
    report(JSON.stringify(activeOral().history.at(-1)))
  }
  try {
    await wait(250)
    sayText = () => {}
    Object.assign(S, { cards: {}, oral: {}, tests: {} })
    test(1)
    answer(2)
    assert(activeOral().stage === 'repair', 'targeted follow-up after wrong choice')
    await snap('repair')
    await submit('I would read real customer traces and responses to find recurring failure patterns.')
    assert(activeOral().stage === 'passed', 'corrected false choice')
    finishOral()
    for (let n = 1; n < 3; n++) {
      answer(0)
      grade(true)
    }
    assert(activeOral().stage === 'initial', 'spoken question')
    await snap('record')
    send('transcribeFixture', { token: busyOral('testing') })
    await settle()
    const transcript = $('draft').value
    report(transcript)
    assert(transcript.includes('booking'), 'Whisper transcription')
    closePanel()
    test(1)
    assert($('draft').value === transcript, 'resume transcript')
    await submit(transcript)
    await snap('follow')
    assert(activeOral().stage === 'transfer', 'complete answer leads to unseen application')
    await submit(
      'Compare international booking date error rates before and after the fix on the same international test cases.',
    )
    assert(activeOral().stage === 'passed', 'application passed')
    await snap('evidence')
    finishOral()
    assert(
      S.tests[1].length === 4 && S.cards['1-0'].due === today() + 1 && S.cards['1-3'].due === today() + 3,
      'spaced review schedule',
    )
    closePanel()
    test(5)
    for (let n = 0; n < 3; n++) {
      answer(0)
      grade(true)
    }
    await submit(
      'I would use human labels on an independent representative sample of production traces to check the judge.',
    )
    assert(
      activeOral().stage === 'probe' && activeOral().index === 1,
      'partial answer targets both error directions',
    )
    await snap('probe')
    await submit('I would only check false passes. False failures do not matter.')
    assert(
      activeOral().stage === 'probe' && activeOral().index === 1,
      'contradictory answer does not advance',
    )
    await submit(
      'I would check false passes and false failures. I would measure sensitivity and specificity.',
    )
    assert(activeOral().index === 2, 'follow-up covers only the gap')
    deferOral()
    assert(!S.tests[5][3].ok, 'deferral is unresolved')
    report('ORAL TESTS COMPLETE')
  } catch (e) {
    report('FAIL ' + e + ' ' + e.stack)
  }
  webkit.messageHandlers.cadence.postMessage({ op: 'done' })
})()
