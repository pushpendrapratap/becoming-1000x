// A failed save shows a warning that survives redraws, and Retry recovers it.
// run.sh blocks progress.json with a folder, removes it after "BLOCKED", then launches a second time.
;(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const report = (value) => send('report', { value })
  await wait(400)
  if (S.notes.retryDemo) {
    report(S.i === 3 ? 'PASS position kept after relaunch' : 'FAIL position after relaunch')
    report('TEST COMPLETE')
    return send('done')
  }
  S.notes.retryDemo = true
  jump(3)
  await wait(350)
  controls()
  week()
  await wait(300)
  const warned = saveIssue && dlg.contains($('saveWarning')) && !$('saveWarning').hidden
  report(warned ? 'BLOCKED' : 'FAIL no save warning')
  for (let i = 0; saveIssue && i < 40; i++) {
    await wait(200)
    $('saveWarning').querySelector('button')?.click()
  }
  report(!saveIssue && $('saveWarning').hidden ? 'PASS warning shown, then retry saved' : 'FAIL retry')
  report('TEST COMPLETE')
  send('done')
})()
