// Create a book's chapter lessons with the fake tutor, then resume an older part in the real player.
;(async () => {
  const tell = (op, value) => window.webkit.messageHandlers.cadence.postMessage({ op, value })
  const assert = (ok, message) => {
    if (!ok) throw Error(message)
    tell('report', 'PASS ' + message)
  }
  const until = async (ready, message) => {
    for (let i = 0; i < 200; i++) {
      if (ready()) return
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    throw Error(message)
  }
  try {
    await until(() => window.tutorLabel && lessonReady('c1p1'), 'missing saved lesson or tutor')
    assert(S.lessons.c1p1.step === 1 && !lessonReady('c1p0'), 'saved place predates the chapter lesson')
    send('lessonMake', { ids: ['c1p0'], tutor: 'ChatGPT' })
    await until(() => L.error.includes('Tutor changed'), 'wrong tutor was not rejected')
    assert(!L.job && !lessonReady('c1p0'), 'another window cannot redirect the batch to a different tutor')
    openLessons()
    document.querySelector('[onclick="createEvery()"]').click()
    assert(!L.job && L.view === 'confirm' && L.pending.join() === 'c1p0,c2p1',
      'confirmation includes only the two real chapters')
    document.querySelector('[onclick="createLessons(L.pending)"]').click()
    assert(L.job, 'batch started')
    await until(() => !L.job, 'batch never finished')
    if (L.error) throw Error(L.error)
    L.index = null
    await lessonRefresh()
    assert(Object.keys(L.index.ready).sort().join() === 'c1p0,c1p1,c2p1',
      'reloaded index contains both chapters, the old lesson and no extra deep dives')
    document.querySelector('[onclick="prepareBook()"]').click()
    assert(!L.job && L.pending.join() === 'c1p2', 'one batch fills just the missing deep dives')
    document.querySelector('[onclick="createLessons(L.pending)"]').click()
    closePanel()
    await until(() => !L.job, 'deep dive never finished')
    if (L.error) throw Error(L.error)
    assert(lessonReady('c1p2') && document.querySelector('#lessonCard .ls-dive'), 'dive available beside chapter')
    L.muted = true
    await watchLesson('c1p0', { paused: true })
    assert(L.play?.id === 'c1p0' && $('lsStage').querySelector('.sc-stage'), 'chapter animation drawn')
    lessonScene(1)
    const part = id => document.querySelector('[data-part="' + id + '"]')
    assert(part('c1p0').hasAttribute('aria-current') && part('c1p2').classList.contains('ls-here'),
      'current scene is linked to its verified source')
    part('c1p1').click()
    await until(() => L.play?.id === 'c1p1', 'first deep dive did not open directly')
    assert(L.play.n === 1, 'one click resumes the saved part')
    part('c1p2').click()
    await until(() => L.play?.id === 'c1p2', 'second deep dive did not open directly')
    part('c1p0').click()
    await until(() => L.play?.id === 'c1p0', 'overview did not reopen')
    assert(L.play.scene === 1 && !L.job, 'overview resumes without a tutor request')
    Array.from($('panel').querySelectorAll('button')).find(b => b.innerText.includes('Go deeper')).click()
    document.querySelector(`[onclick="watchLesson('c1p1')"]`).click()
    await until(() => L.play?.id === 'c1p1', 'saved deep dive did not open')
    assert(L.play.n === 1 && S.lessons.c1p0.scene === 1, 'deep dive resumes independently of chapter')
    closePanel()
    tell('report', 'TEST COMPLETE')
  } catch (error) {
    tell('report', 'FAIL ' + error + ' ' + error.stack)
  }
  tell('done')
})()
