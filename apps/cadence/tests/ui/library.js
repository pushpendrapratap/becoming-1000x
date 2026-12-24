// Import a PDF from the welcome page, study it, then reopen it with progress intact.
;(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const tell = (op, data = {}) => window.webkit.messageHandlers.cadence.postMessage({ op, ...data })
  const assert = (ok, what) => {
    if (!ok) throw Error(what)
    tell('report', { value: 'PASS ' + what })
  }
  try {
    await wait(300)
    if (typeof book === 'undefined') {
      assert(document.body.innerText.includes('Import PDF'), 'welcome page while the library is empty')
      tell('importFixture')
      for (let i = 0; i < 200; i++) {
        await wait(200)
        const status = document.getElementById('status').innerText
        const quick = document.getElementById('quick')
        if (status.includes('Building') && !quick.disabled) quick.click()
        if (status.includes('Couldn’t')) throw Error(status)
      }
      throw Error('import timed out')
    }
    if (S.marks[1]) {
      assert(S.i === 1, 'progress restored after reopening')
      openLibrary()
      await wait(300)
      assert($('panel').innerText.includes(book.title), 'library lists the book')
      tell('report', { value: 'TEST COMPLETE' })
      return tell('done')
    }
    assert(pageCount === 2 && C.length === 3 && tests.length === 4, 'chapters and tests')
    assert(document.querySelector('.cover img').naturalWidth, 'cover image')
    page(99)
    await wait(350)
    assert(pageNo === 2 && document.querySelector('.pdfpage img').naturalWidth, 'page viewer')
    closePanel()
    jump(A.findIndex((passage) => passage.equation))
    lab()
    assert($('calculation').innerText.includes('19'), 'arithmetic lab')
    closePanel()
    test(1)
    answer(1)
    showCase()
    assert($('panel').textContent.includes('Offline case'), 'offline case')
    closePanel()
    jump(1)
    mark()
    au.muted = true
    start()
    for (let i = 0; i < 250 && !au.currentTime; i++) await wait(180)
    assert(au.currentTime > 0, 'neural voice audio plays')
    pause()
    jump(1)
    await wait(300)
    openLibrary()
    await wait(300)
    switchBook(0)
  } catch (error) {
    tell('report', { value: 'FAIL ' + error })
    tell('done')
  }
})()
