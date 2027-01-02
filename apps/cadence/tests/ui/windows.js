// Two windows at once: a repository in the first and a PDF in the second. Each keeps its own
// progress, an edition is open in one window only, and one window speaks at a time.
//
// This script runs in every page of both windows, so it first works out where it is:
//   welcome page, empty library      first window: import the repository
//   repository, no bookmark yet      first window: open the second one and wait for it
//   welcome page, one book listed    second window: import the PDF
//   PDF                              second window: speak, bookmark, close
//   repository with a bookmark       first window again, reloaded from disk: check what was saved
;(async () => {
  const { wait } = window.sheetTest
  const tell = (op, data = {}) => window.webkit.messageHandlers.cadence.postMessage({ op, ...data })
  const assert = (ok, what) => {
    if (!ok) throw Error(what)
    tell('report', { value: 'PASS ' + what })
  }
  // Ask the app for the library and wait for its answer.
  const library = async () => {
    let answer
    const original = window.shelf
    window.shelf = (books, current) => {
      answer = books
      original(books, current)
    }
    tell('library')
    for (let i = 0; i < 50 && !answer; i++) await wait(100)
    window.shelf = original
    if (!answer) throw Error('no answer to library')
    return answer
  }
  const elsewhere = (entry) => entry.detail.includes('In another window')
  const importing = async (quick) => {
    for (let i = 0; i < 300; i++) {
      await wait(200)
      const status = document.getElementById('status').innerText
      const button = document.getElementById('quick')
      if (quick && status.includes('Building') && !button.disabled) button.click()
      if (status.includes('Couldn’t')) throw Error(status)
    }
    throw Error('import timed out')
  }
  try {
    await wait(300)
    if (typeof book === 'undefined') {
      const books = await library()
      if (!books.length) {
        tell('importFixture', { repository: true })
        return await importing(false)
      }
      assert(
        books.length === 1 && elsewhere(books[0]) && document.getElementById('shelf').innerText.includes(books[0].title),
        'a new window lists the library and says what is open in another window',
      )
      tell('snap', { name: 'windows-new' })
      await wait(350)
      tell('importFixture')
      return await importing(true)
    }

    if (book.code && S.marks[2]) {
      assert(S.i === 2 && Object.keys(S.marks).join() === '2', 'the first window kept its own progress')
      tell('report', { value: 'TEST COMPLETE' })
      return tell('done')
    }

    if (book.code) {
      jump(2)
      mark()
      tell('newWindow')
      // The second window needs a while to import its PDF. It is ready when the library says
      // that a window shows it, which is a moment after the PDF appears in the list.
      let books = []
      for (let i = 0; i < 200 && !books.some(elsewhere); i++) {
        await wait(300)
        books = await library()
      }
      closePanel()
      assert(books.length === 2 && books.some(elsewhere), 'the first window sees what the second one opened')
      // Keep speaking until the app says that the other window does. A short passage can end
      // by itself before that, which must not count.
      let told = false
      const quiet = window.quietForOtherWindow
      window.quietForOtherWindow = () => {
        told = true
        quiet()
      }
      au.muted = true
      start()
      assert(playing, 'the first window speaks')
      for (let i = 0; i < 100 && !told; i++) {
        if (!playing) restart()
        await wait(200)
      }
      await wait(300)
      assert(told && !playing, 'it pauses when the second window starts to speak')
      jump(2)
      // The second window closes when it is done, which frees its edition.
      for (let i = 0; i < 60 && books.some(elsewhere); i++) {
        await wait(300)
        books = await library()
      }
      closePanel()
      assert(books.length === 2 && !books.some(elsewhere), 'closing a window frees its edition')
      // Read progress.json again, as the app does when a book opens.
      return tell('reloadProgress')
    }

    assert(pageCount === 2, 'the second window imported a PDF while the first stayed open')
    tell('menuTarget')
    const books = await library()
    const other = books.findIndex(elsewhere)
    assert(other >= 0 && books.length === 2, 'its library says the repository is in another window')
    tell('snap', { name: 'windows-library' })
    await wait(350)
    switchBook(other)
    await wait(1000)
    // Had the repository opened here, this page and this script would be gone.
    assert(!book.code && !dlg.open, 'choosing it goes to that window and leaves this one alone')
    jump(1)
    mark()
    // Long enough for the first window to notice this one and start speaking.
    await wait(3000)
    au.muted = true
    // The first window may begin its passage again at this very moment, which silences this one. It is quiet for
    // good once it has heard from this one.
    for (let i = 0; i < 3 && !playing; i++) {
      start()
      await wait(800)
    }
    assert(playing, 'the second window speaks')
    pause()
    await wait(500)
    tell('closeWindow')
  } catch (error) {
    tell('report', { value: 'FAIL ' + error })
    tell('done')
  }
})()
