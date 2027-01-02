// macOS can end the process that runs the page, mostly for want of memory. The window then opens the page
// again by itself, with the newest progress, and says what happened.
//
// This script runs in every page, so it first works out where it is:
//   welcome page               import the PDF
//   PDF without a bookmark     set one, and have the page's process killed
//   PDF with the bookmark      the end
;(async () => {
  const { wait, tell, assert } = window.sheetTest
  try {
    await wait(300)
    if (typeof book === 'undefined') {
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
    if (!S.marks[1]) {
      if ($('toast').textContent.includes('opened again')) throw Error('the progress is lost')
      closePanel() // the offer of lessons for a new PDF
      jump(1)
      mark()
      await wait(500)
      tell('killPage')
      await wait(5000)
      throw Error('the page is still running')
    }
    assert(S.i === 1, 'a page whose process was killed comes back with the newest progress')
    for (let i = 0; i < 50 && !$('toast').textContent; i++) await wait(100)
    assert($('toast').textContent.includes('Your saved progress is safe'), 'and says what happened')
    tell('report', { value: 'TEST COMPLETE' })
    tell('done')
  } catch (error) {
    tell('report', { value: 'FAIL ' + error })
    tell('done')
  }
})()
