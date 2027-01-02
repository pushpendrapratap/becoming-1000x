// What the window does by itself must not take anything from the learner: a page that is loaded again
// shows the newest progress, and an import that ends during a test waits for it. A note is saved to its
// last letter, also if the window shows another edition or the app quits at once. run.sh looks for both.
//
// This script runs in every page, so it first works out where it is:
//   welcome page               import the PDF
//   PDF without a bookmark     set one and load the page again
//   PDF with the bookmark      import a repository, open a test meanwhile, then open the repository
//   repository                 write a note and quit
;(async () => {
  const { wait, tell, assert, reply } = window.sheetTest
  const writeNote = () => {
    openNote()
    $('noteText').value = 'Remember this to the last letter'
    $('noteText').dispatchEvent(new Event('input', { bubbles: true }))
  }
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
    if (book.code) {
      writeNote()
      tell('report', { value: 'TEST COMPLETE' })
      return tell('done')
    }
    if (!S.marks[1]) {
      // The same view with the progress from when it was made. The next click would save that.
      if (performance.getEntriesByType('navigation')[0]?.type === 'reload') throw Error('a reload brought old progress back')
      closePanel() // the offer of lessons for a new PDF
      jump(1)
      mark()
      location.reload()
      await wait(5000)
      throw Error('the page was not opened again')
    }
    assert(S.i === 1, 'a page that is loaded again shows the newest progress')
    tell('importFixture', { repository: true })
    for (let i = 0; i < 100 && !document.getElementById('importStatus')?.checkVisibility(); i++) await wait(20)
    test(1)
    const question = $('panel').innerHTML
    let banner = null
    for (let i = 0; i < 300 && !banner; i++) {
      await wait(200)
      banner = await reply('bannerRead', 'readBanner')
    }
    assert(banner?.includes('is ready'), 'the window says that the import has ended')
    assert(dlg.open && $('panel').innerHTML === question, 'the test that was opened meanwhile is still there')
    writeNote()
    tell('pressInBanner', { button: 'Open' })
    await wait(5000)
    throw Error('Open did not open the new edition')
  } catch (error) {
    tell('report', { value: 'FAIL ' + error })
    tell('done')
  }
})()
