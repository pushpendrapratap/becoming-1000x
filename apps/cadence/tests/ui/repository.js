// Import a repository from the welcome page, study it, then reopen it with progress intact.
;(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const sendTest = (op, data = {}) => window.webkit.messageHandlers.cadence.postMessage({ op, ...data })
  const report = (value) => sendTest('report', { value })
  const assert = (ok, msg) => {
    if (!ok) throw Error(msg)
    report('PASS ' + msg)
  }
  try {
    await wait(350)
    if (typeof book === 'undefined') {
      assert(document.body.innerText.includes('Open repository'), 'repository action')
      sendTest('importFixture', { repository: true })
      for (let i = 0; i < 300; i++) {
        await wait(200)
        const status = document.getElementById('status').innerText
        if (status.includes('Couldn’t')) throw Error(status)
      }
      throw Error('timeout')
    }
    if (S.marks[2]) {
      assert(
        S.i === 2 && S.predictions[2] === 0 && Object.keys(S.drills).length === 1,
        'resume edition, prediction, drill and bookmark',
      )
      report('TEST COMPLETE')
      sendTest('done')
      return
    }
    assert($('stage').innerText.includes('Explore') && tests.length === C.length + 1, 'render course')
    sendTest('snap', { name: 'repo-home' })
    await wait(350)
    jump(2)
    predict(0)
    assert($('stage').innerText.includes('Correct.'), 'prediction')
    sendTest('snap', { name: 'repo-stop' })
    await wait(350)
    page()
    // The file is read from disk, which takes longer while other tests run beside this one.
    for (let i = 0; i < 20 && !$('sourceView')?.querySelector('.anchor'); i++) await wait(250)
    assert($('sourceView').querySelector('.anchor'), 'lazy source')
    sendTest('snap', { name: 'repo-file' })
    await wait(350)
    explore()
    $('find').value = book.curated ? 'Scheduler' : 'normalize'
    filterFiles()
    assert(matches.length > 0, 'symbol search')
    await practice(matches[0][0])
    scoreFile(0)
    assert(Object.keys(S.drills).length === 1, 'file recall')
    closePanel()
    if (book.curated) {
      jump(A.findIndex((x) => x.lab))
      cacheLab()
      assert($('cacheResult').innerText.startsWith('16 reused'), 'vLLM cache lab')
      $('length').value = 32
      cacheUpdate()
      assert($('cacheResult').innerText.startsWith('16 reused'), 'whole block alignment')
      closePanel()
    }
    test(1)
    answer(0)
    evidence()
    await wait(300)
    assert($('sourceView').querySelector('.anchor'), 'test evidence')
    fileBack()
    assert($('response').innerText.includes('Correct'), 'back to test')
    grade(true)
    answer(1)
    showCase()
    assert($('panel').textContent.includes('Offline case'), 'offline repair')
    closePanel()
    jump(2)
    mark()
    au.muted = true
    start()
    for (let i = 0; i < 140 && !au.currentTime; i++) await wait(150)
    assert(au.currentTime > 0, 'local neural audio')
    pause()
    jump(2)
    await wait(300)
    openLibrary()
    await wait(300)
    switchBook(0)
  } catch (e) {
    report('FAIL ' + e + ' ' + e.stack)
    sendTest('done')
  }
})()
