// An old index must pick up coverage automatically without changing saved progress.
;(async () => {
  const tell = (op, value) => window.webkit.messageHandlers.cadence.postMessage({ op, value })
  const waitFor = async (ready, failure) => {
    for (let i = 0; i < 100; i++) {
      if (ready()) return
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    throw Error(failure)
  }
  try {
    await waitFor(() => window.Discovery && window.SourceAudit, 'missing reader scripts')
    await waitFor(() => typeof listeningNote === 'function' && listeningNote(1), 'missing local listening note')
    if (!pageReading(A[1].p).includes('Two workers') || !$('stage').innerText.includes('Two workers'))
      throw Error('missing spoken description')
    if (book.sourceAudit || S.i !== 1 || !S.marks[1] || S.notes[1] !== 'winter') throw Error('wrong fixture')
    Discovery.path()
    document.querySelector('[onclick="SourceAudit.open()"]').click()
    await waitFor(() => $('panel').innerText.includes('3 embedded lines'), 'missing line report')
    if (!$('panel').innerText.includes('1 added recording')) throw Error('missing recording in coverage')
    if (document.querySelectorAll('.sa-row').length !== 2) throw Error('wrong page count')
    document.querySelector('.sa-row summary').click()
    document.querySelector('.sa-row button').click()
    document.querySelector('[onclick="page(pageNo+1,returnPage)"]').click()
    if (pageNo !== 2) throw Error('missing original')
    returnPage()
    if (!document.querySelector('.sa-row').open) throw Error('lost place in report')
    tell('report', 'PASS old edition, saved progress and local line check')
    tell('report', 'TEST COMPLETE')
  } catch (error) {
    tell('report', 'FAIL ' + error)
  }
  tell('done')
})()
