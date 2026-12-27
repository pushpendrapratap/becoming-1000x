// A progress.json that cannot be read is never overwritten, and starting over keeps it.
// The native test hook checks the file before reset. The shell checks the backup after reset.
;(async () => {
  // Without this, a failed step would keep the window open until the time limit.
  window.addEventListener('unhandledrejection', (event) => {
    send('report', { value: 'FAIL ' + event.reason })
    send('done')
  })
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const report = (value) => send('report', { value })
  const check = (ok, what) => report((ok ? 'PASS ' : 'FAIL ') + what)
  await wait(400)
  if (!window.progressUnreadable) {
    check(S.i === 3 && S.notes.fresh, 'new progress kept after relaunch')
    report('TEST COMPLETE')
    return send('done')
  }
  check(dlg.open && $('panel').innerText.includes('can’t be read'), 'explained when the book opens')
  closePanel()
  S.notes.fresh = true
  jump(3)
  openLibrary()
  await wait(400)
  check(saveIssue && !$('saveWarning').hidden, 'warning that nothing is being saved')
  closePanel()
  const untouched = await new Promise(resolve => {
    window.damageChecked = resolve
    send('checkDamaged')
  })
  check(untouched, 'damaged file untouched')
  if (!untouched) return send('done')
  $('saveWarning').querySelector('button').click()
  const button = [...$('panel').querySelectorAll('button')].find((b) => b.textContent === 'Start over')
  button.click()
  for (let i = 0; window.progressUnreadable && i < 40; i++) await wait(100)
  await wait(300)
  check(!window.progressUnreadable && !saveIssue && !dlg.open, 'started over')
  report('TEST COMPLETE')
  send('done')
})()
