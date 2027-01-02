// The hand-made edition end to end: playback, pauses, all visuals, labs, tests, resume after relaunch.
;(async () => {
  const report = (value) => webkit.messageHandlers.cadence.postMessage({ op: 'report', value })
  const { wait } = window.sheetTest
  // The first narration takes a few seconds, because the voice model has to load.
  const until = async (ready) => {
    for (let i = 0; i < 300 && !ready(); i++) await wait(100)
  }
  const snap = async (name) => {
    await wait(350)
    send('snap', { name })
    await wait(600)
  }
  const assert = (b, s) => {
    if (!b) throw Error(s)
    report('PASS ' + s)
  }
  try {
    await wait(450)
    report(document.body.innerText.slice(-380))
    au.muted = true
    sayText = () => {}
    if (S.notes.testflag) {
      assert(S.i === 1 && S.at > 0 && S.marks[1] && S.tests[1].length === 1, 'resume across launches')
      const t = S.at
      toggle()
      await until(() => S.at > t)
      pause()
      assert(S.at > t, 'resume from saved audio second')
      test(1)
      assert(session.index === 1, 'resuming a chapter test')
      closePanel()
    } else {
      jump(0)
      await snap('home')
      toggle()
      // A whole second: in the first moments the player reports a little more than it has played.
      await until(() => S.i === 1 && S.at > 1)
      pause()
      report([S.i, S.at, S.voice, au.error?.message, au.duration])
      assert(S.i === 1 && S.at > 0 && S.voice === 'heart', 'real playback and automatic advance')
      // For a moment after a pause the player only guesses where it stopped, and worse on a busy Mac.
      await wait(500)
      const rest = au.currentTime
      await wait(500)
      assert(au.paused && au.currentTime === rest && Math.abs(S.at - rest) < 0.25, 'stays paused')
      mark()
      test(1)
      answer(1)
      deferOral()
      closePanel()
      S.notes.testflag = true
      save()
      await wait(300)
      send('done')
      return
    }
    S.oral = {}
    S.seen = {}
    S.marks = {}
    S.tests = {}
    S.cards = {}
    jump(0)
    delete S.returnTo
    draw()
    await snap('welcome')
    const first = stopIds[0]
    jump(first, true)
    await until(() => !au.paused && au.duration > 0)
    au.currentTime = au.duration - 0.2
    await wait(1400)
    report([au.duration, au.currentTime, au.ended, S.voice, playing, loading, S.wait, S.i, first])
    assert(!playing && S.wait && S.i === first, 'pause at diagram')
    await snap('diagram')
    toggle()
    await wait(250)
    assert(S.i === first + 1 && S.seen[first], 'explicit continue')
    pause()
    jump(stopIds.find((i) => A[i].p === 145))
    await snap('math')
    const math = S.i
    for (const i of stopIds) {
      jump(i)
      const images = [...document.querySelectorAll('.gallery img')]
      if (!images.length) throw Error('Missing visual ' + i)
      await Promise.all(images.map((img) => img.decode()))
      if (!images.every((img) => img.naturalWidth > 0)) throw Error('Broken visual ' + i)
    }
    report('PASS all 81 stop images in WebKit')
    for (const [p, target] of [
      [107, '0.48'],
      [145, '80.0%'],
      [187, '40%'],
    ]) {
      jump(stopIds.find((i) => A[i].p === p))
      lab()
      assert($('calculation').textContent.includes(target), 'calculator page ' + p)
      closePanel()
    }
    jump(math)
    lab()
    await snap('lab')
    closePanel()
    page()
    await snap('source')
    closePanel()
    chapter(4)
    await snap('contents')
    closePanel()
    week()
    await snap('week')
    closePanel()
    jump(end(5) - 1)
    test(5)
    await snap('quiz')
    for (let i = 0; i < 3; i++) {
      answer(0)
      grade(true)
    }
    deferOral()
    assert(S.tests[5].length === 4, 'field test saved')
    S.cards['5-3'].due = today()
    review()
    assert(session.review, 'due review')
    deferOral()
    closePanel()
    for (let i = 1; i <= 13; i++) {
      S.tests[i] = []
      test(i)
      for (let n = 0; n < 3; n++) {
        answer(0)
        grade(true)
      }
      assert(activeOral().stage === 'initial' && oralTask().criteria.length === 3, 'oral rubric ' + i)
      assessed(oralTask().criteria.map(() => ({ met: true, evidence: 'test fixture' })))
      assert(activeOral().stage === 'transfer', 'application ' + i)
      assessed([{ met: true, evidence: 'test fixture' }])
      finishOral()
      closePanel()
    }
    assert(S.tests[13].length === 4, 'all tests through final')
    jump(198, true)
    for (let t = 0; t < 35 && loading; t++) await wait(1000)
    await wait(700)
    report([S.i, au.currentTime, S.voice, au.error?.message])
    assert(au.currentTime > 0 && S.voice === 'heart', 'on-demand synthesis in app')
    pause()
    await wait(300)
  } catch (e) {
    report('FAIL ' + e + ' ' + e.stack)
  }
  webkit.messageHandlers.cadence.postMessage({ op: 'done' })
})()
