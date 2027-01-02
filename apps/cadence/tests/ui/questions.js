// The weak questions of a book from an older version are replaced while it is open.
;(async () => {
  const tell = (op, value) => window.webkit.messageHandlers.cadence.postMessage({ op, value })
  const waitFor = async (ready, failure) => {
    for (let i = 0; i < 300; i++) {
      if (ready()) return
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    throw Error(failure)
  }
  try {
    await waitFor(() => typeof betterQuestions === 'function' && $('list').innerHTML, 'missing reader scripts')
    closePanel()
    test(1)
    if (!$('panel').innerText.includes('What does Figure 2 show?')) throw Error('wrong old question')
    closePanel()
    document.querySelectorAll('nav button')[2].click()
    await waitFor(() => $('list').innerText.includes('Write better questions'), 'no offer of better questions')
    $('list').querySelector('button').click()
    Array.from($('panel').querySelectorAll('button')).find(b => b.innerText === 'Write new questions').click()
    await waitFor(() => $('importStatus'), 'no progress of the new questions')
    document.querySelector('[onclick*="quick"]')?.click() // without Apple Intelligence
    closePanel()
    test(1) // on the screen while they arrive
    await waitFor(() => book.questionRules, 'no new questions')
    if (!dlg.open || $('panel').innerText.includes('Figure 2')) throw Error('the old question is still on the screen')
    if (!$('panel').innerText.includes(tests[1][0][1])) throw Error('the new question is not on the screen')
    closePanel()
    if ($('list').innerText.includes('Write better questions')) throw Error('the offer stays')
    tell('report', 'PASS better questions in the open book')
    tell('report', 'TEST COMPLETE')
  } catch (error) {
    tell('report', 'FAIL ' + error)
  }
  tell('done')
})()
