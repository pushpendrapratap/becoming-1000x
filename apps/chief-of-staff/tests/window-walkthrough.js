// Clicks through the real page inside the test window. WindowTest.swift wraps this file in a function,
// defines `phase`, and expects a returned text that starts with PASS.

const check = (condition, message) => {
  if (!condition) throw Error(message + ' | ' + document.body.innerText.slice(-400))
}
const click = (act, id = '') => {
  const root = modal.open ? modal : app
  const el = root.querySelector('[data-act="' + act + '"]' + (id ? '[data-id="' + id + '"]' : ''))
  check(el, 'missing ' + act + ' ' + id)
  el.click()
  if (modal.open) check(!$('#error').textContent, $('#error').textContent)
}
const submit = () => {
  $('dialog form').requestSubmit()
  if (modal.open) check(!$('#error').textContent, $('#error').textContent)
}
if (phase === 'first') {
  check(mode === 'demo' && p.next.id === 'pilot', 'initial brief')
  const before = performance.now()
  click('start')
  const elapsed = performance.now() - before
  check(page === 'focus' && s.focus.id === 'pilot', 'one click to focus')
  click('done')
  check(find('pilot').status === 'done' && s.now.endsWith('09:40'), 'complete')
  click('plan')
  click('inspect', 'trace')
  click('lock', 'trace')
  click('close')
  click('brief')
  const previous = JSON.stringify(p.slots)
  click('failure')
  check(
    modal.innerText.includes('Share pilot test results') && p.next.id === 'failure' && find('trace').locked,
    'failure diff',
  )
  click('undo')
  check(!find('failure') && JSON.stringify(p.slots) === previous, 'exact undo')
  click('failure')
  click('close')
  click('start')
  click('draft', 'failure')
  check($('#draft').value.includes('Diagnose'), 'prompt')
  $('#format').value = 'reply'
  $('#format').onchange()
  check($('#draft').value.includes('Hi,'), 'reply')
  click('close')
  click('done')
  click('review')
  click('done', 'assets')
  check(p.slot('invite'), 'dependency cleared')
  click('snooze', 'draft')
  click('drop', 'idea')
  click('finish')
  check(s.closed === p.day && find('draft').snooze === '2026-12-23', 'review saved')
  click('workspace')
  click('personal')
  check(!s.items.length && !s.events.length && !s.goal, 'personal empty')
  click('capture')
  $('#goal').value = 'Synthetic goal'
  $('#notes').value = 'Send recap 20m\nWaiting for Nia\n<img src=x onerror=alert(1)>'
  submit()
  submit()
  check(s.items.length === 3 && s.items[1].kind === 'wait' && s.items[0].minutes === 20, 'capture')
  click('plan')
  check(!document.querySelector('img') && app.innerText.includes('<img'), 'inert markup')
  click('inspect', s.items[0].id)
  click('edit')
  $('#title').value = 'Corrected recap'
  submit()
  click('close')
  check(s.items[0].title === 'Corrected recap', 'correction')
  return (
    'PASS morning → focus (1 click, ' +
    elapsed.toFixed(1) +
    ' ms synchronous handler) → failure → undo → review → capture → correction'
  )
}
if (phase === 'restart') {
  check(
    mode === 'personal' && s.items.length === 3 && s.items[0].title === 'Corrected recap',
    'restart personal',
  )
  click('settings')
  click('clear')
  click('confirmClear')
  check(!s.items.length && !historyStack.length && !native('load-personal'), 'deletion')
  click('workspace')
  click('demo')
  check(
    find('trace').locked &&
      find('draft').snooze === '2026-12-23' &&
      s.closed &&
      find('failure').status === 'done' &&
      find('idea').status === 'canceled',
    'demo persisted',
  )
  click('review')
  return 'PASS process restart → persisted personal edit → erase → demo lock, snooze, completion and review retained'
}
click('settings')
click('clear')
click('confirmClear')
click('inspect', 'pilot')
click('protect')
click('close')
check(p.slot('pilot').protected, 'protected')
click('eventAdd')
$('#title').value = 'Emergency call'
$('#start').value = '09:15'
$('#end').value = '09:45'
submit()
check(p.conflicts.includes('pilot') && p.misses.some((x) => x.id === 'pilot'), 'conflict surfaced')
click('undo')
check(p.slot('pilot').protected, 'protection restored')
click('undo')
return (
  'PASS protected block → interruption warning → undo. Attention panel ends at ' +
  Math.round($('.stack').getBoundingClientRect().bottom) +
  ' versus viewport ' +
  innerHeight
)
