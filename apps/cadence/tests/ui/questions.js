// Better questions arrive while the book is open. This Mac replaces the weak ones of a book from an older
// version. With a tutor, that one writes whole tests. It does not answer at first, and is stopped.
;(async () => {
  const tell = (op, value, more) => window.webkit.messageHandlers.cadence.postMessage({ op, value, ...more })
  const waitFor = async (ready, failure) => {
    for (let i = 0; i < 300; i++) {
      if (ready()) return
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    throw Error(failure)
  }
  const press = (place, label) => {
    const button = Array.from($(place).querySelectorAll('button')).find(b => b.innerText.includes(label))
    if (!button) throw Error('no button ' + label)
    button.click()
  }
  const shows = text => dlg.open && $('panel').innerText.includes(text)
  const begin = async label => {
    document.querySelectorAll('nav button')[2].click()
    await waitFor(() => $('list').innerText.includes('Write better questions'), 'no offer of better questions')
    press('list', 'Write better questions')
    press('panel', label)
    await waitFor(() => $('importStatus'), 'no progress of the new questions')
  }
  try {
    // The page of an old edition loads the newer scripts after its own.
    await waitFor(() => window.Discovery && window.SourceAudit && $('list').innerHTML, 'missing reader scripts')
    closePanel()
    const old = tests[1][0][1]
    if (!tutorLabel) {
      test(1)
      if (!shows('What does Figure 2 show?')) throw Error('wrong old question')
      closePanel()
      await begin('Let this Mac write them')
      document.querySelector('[onclick*="quick"]')?.click() // without Apple Intelligence
    } else {
      await begin('Let Claude write them')
      await waitFor(() => $('importStatus').textContent.startsWith('Asking Claude'), 'the tutor was not asked')
      press('panel', 'Stop')
      await waitFor(() => $('toast').textContent.includes('stopped before a test was finished'), 'no word about the stop')
      if (tests[1][0][1] !== old) throw Error('the questions changed')
      tell('report', 'PASS a tutor that is stopped')
      tell('renameFixture', '', { from: 'slow', to: 'quick' })
      await begin('Let Claude write them')
    }
    closePanel()
    test(1) // on the screen while they arrive
    await waitFor(() => tests[1][0][1] !== old, 'no new questions')
    if (shows(old)) throw Error('the old question is still on the screen')
    if (!shows(tests[1][0][1])) throw Error('the new question is not on the screen')
    if (!shows(tutorLabel ? 'Written by Claude' : 'Made on this Mac')) throw Error('it does not say who wrote it')
    closePanel()
    if ($('list').innerText.includes('Write better questions')) throw Error('the offer stays')
    tell('report', 'PASS better questions in the open book' + (tutorLabel ? ', from a tutor' : ''))
    tell('report', 'TEST COMPLETE')
  } catch (error) {
    tell('report', 'FAIL ' + error)
  }
  tell('done')
})()
