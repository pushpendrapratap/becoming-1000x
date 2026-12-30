'use strict'
// Draws the four pages: Brief, Plan, Review and the focus session. Reads the state and never changes it,
// apart from render(), which refreshes the clock and the plan.

const dueLabel = (x) =>
  x.due
    ? (x.hard ? 'Due ' : 'Target ') + (x.due.startsWith(p.day) ? x.due.slice(11) : x.due.replace('T', ' '))
    : ''

function dayPlan() {
  let all = [...p.slots, ...p.events].sort((a, b) => a.s - b.s)
  const used = p.slots.reduce((n, x) => n + x.e - x.s, 0)
  let busy = 0
  let free = 0
  for (let t = p.start; t < p.end; t++) {
    if (p.events.some((x) => x.s <= t && x.e > t)) busy++
    if (!p.events.some((x) => x.s - s.buffer <= t && x.e + s.buffer > t)) free++
  }
  const total = Math.max(1, p.end - p.start)
  return (
    `<aside class="box schedule"><div class="between section"><h2>Day plan</h2>` +
    button('settings', `${s.start} – ${s.end}`, 'small muted', 'settings') +
    `</div>` +
    `<div class="summary"><div class="between"><span><i class="dot"></i>${duration(used)} work</span>` +
    `<span><i class="dot meet"></i>${duration(busy)} busy</span><span>${duration(free - used)} free</span></div>` +
    `<div class="meter"><i style="width:${(used * 100) / total}%"></i><b style="width:${(busy * 100) / total}%"></b></div>` +
    `${s.buffer} min buffers · ${esc(s.zone)}</div>` +
    `<div class="timeline">` +
    all
      .map((x) => {
        const event = !!x.start
        const y = event ? x : find(x.id)
        return (
          `<button class="slot ${event ? 'event' : x === p.slots[0] ? 'now' : ''}" data-act="${event ? 'event' : 'inspect'}" data-id="${esc(x.id)}">` +
          `<time>${toTime(x.s)}</time><div><b class="truncate">${esc(y.title)}</b><small>` +
          (event
            ? 'Calendar'
            : x.active
              ? 'In focus'
              : x.protected
                ? 'Protected'
                : y.locked
                  ? 'Locked'
                  : kindNames[y.kind]) +
          ` · ${duration(x.e - x.s)}</small></div></button>`
        )
      })
      .join('') +
    (!all.length ? '<div class="empty">No planned blocks.</div>' : '') +
    `</div>` +
    `<div class="between section">${button('import', 'Import file', 'small', 'import')}` +
    `${button('eventAdd', 'Add busy time', 'small', 'plus')}</div></aside>`
  )
}

function headline() {
  const x = p.next
  const slot = p.slots[0]
  if (!x)
    return (
      `<section class="hero">${landscape()}<div class="eyebrow">${svgIcon('sun')}Daily brief</div>` +
      `<h2>` +
      (!s.items.length
        ? 'What matters today?'
        : p.start >= p.end
          ? 'Time to wrap up'
          : 'No ready work fits') +
      `</h2>` +
      `<p>` +
      (!s.items.length
        ? 'Add one goal and paste your notes. Review the proposed commitments before saving.'
        : 'Check blockers, durations and outstanding promises before moving on.') +
      `</p>` +
      `<div class="actions">` +
      button(
        !s.items.length ? 'capture' : 'review',
        !s.items.length ? 'Set goal & capture' : 'Review open items',
        'primary',
        'arrow',
      ) +
      `${button('import', 'Import .ics or JSON', '', 'import')}</div></section>`
    )
  const remaining = p.until - p.start
  const nextEvent = p.events.find((e) => e.e + s.buffer > p.start)
  const reason = x.locked
    ? 'You locked this priority.'
    : !x.edited && x.detail && x.detail.length < 240 && x.detail !== x.title
      ? x.detail.split(/(?<=\.) /)[0]
      : x.goal && s.goal
        ? `Supports ${s.goal}.`
        : x.hard && x.due
          ? `Firm deadline · ${dueLabel(x)}`
          : `${['', 'Low', 'Normal', 'High'][x.priority]} impact · ${x.due ? dueLabel(x) : 'fits the next opening.'}`
  const can = slot.s === toMinutes(now.slice(11))
  const timing = remaining
    ? `${duration(remaining)} usable until ${toTime(p.until)}` +
      (nextEvent && nextEvent.s - s.buffer === p.until
        ? ` · ${nextEvent.title} at ${toTime(nextEvent.s)}`
        : ' · workday ends')
    : `Next opening at ${toTime(slot.s)}`
  return (
    `<section class="hero">${landscape()}<div class="eyebrow">${svgIcon('sun')}` +
    `${slot.active ? 'In focus' : can ? 'Do first' : 'Up next'} · ${duration(slot.e - slot.s)}</div>` +
    `<h2 class="wrap">${esc(x.title)}</h2>` +
    `<p class="wrap">${esc(reason)}</p>` +
    `<p style="margin-top:5px;font-weight:550">${esc(timing)}</p>` +
    `<div class="actions">` +
    button(
      s.focus ? 'focus' : can ? 'start' : 'inspect',
      s.focus ? 'View session' : can ? 'Start focus' : `Prepare for ${toTime(slot.s)}`,
      'primary',
      'play',
      x.id,
    ) +
    `${button('inspect', 'Why this?', '', 'info', x.id)}${button('draft', 'Draft', '', '', x.id)}</div></section>`
  )
}

function attentionRow(label, icon, x, extra) {
  return x
    ? `<button class="line" data-act="${label === 'Follow up' ? 'draft' : 'inspect'}" data-id="${esc(x.id)}">` +
        `<span class="${label === 'At risk' ? 'accent' : 'muted'}">${svgIcon(icon)}${label}</span>` +
        `<b class="grow truncate">${esc(x.title)}</b><small class="truncate" style="max-width:34%">` +
        `${esc(extra)}</small>${svgIcon('right')}</button>`
    : ''
}

// What the brief and Listen mention: deadlines at risk and waits, open decisions, and one thing to defer.
function attentionItems() {
  const risk = [
    ...new Set([
      ...p.misses,
      ...p.open.filter((x) => x.kind === 'wait' || (takesTime(x) && x.hard && x.due && p.reasons.has(x.id))),
    ]),
  ]
  const decision = p.open.filter((x) => x.kind === 'decision')
  const later = p.later.filter((x) => !risk.includes(x) && !decision.includes(x))
  const defer = later.find((x) => takesTime(x) && !x.block && !x.deps.length) || later[0] || p.alternatives[0]
  return { risk, decision, defer }
}

function briefPage() {
  const { risk, decision, defer } = attentionItems()
  const follow = risk.filter((x) => x.kind === 'wait' && !p.misses.some((m) => m.id === x.id))
  const urgent = risk.filter((x) => !follow.includes(x))
  const lines =
    attentionRow('Decide', 'choice', decision[0], decision[0] ? dueLabel(decision[0]) : '') +
    attentionRow('At risk', 'clock', urgent[0], urgent[0] ? dueLabel(urgent[0]) : '') +
    attentionRow(
      'Follow up',
      'arrow',
      follow[0],
      follow[0] ? [dueLabel(follow[0]), 'Draft reply'].filter(Boolean).join(' · ') : '',
    ) +
    attentionRow(
      'Defer',
      'later',
      defer,
      defer ? (p.slot(defer.id) ? 'After first block' : p.reasons.get(defer.id)) : '',
    )
  return (
    headline() +
    (lines
      ? `<section class="box"><div class="between section"><h2>Needs attention</h2>` +
        `${button('review', 'Review all', 'small accent')}</div>${lines}</section>`
      : '')
  )
}

// One row in Plan or Review. The small text says why the item is, or is not, scheduled.
function itemRow(x, review = false) {
  const sl = p.slot(x.id)
  const why = p.conflicts.includes(x.id)
    ? 'Check focus time'
    : x.update
      ? 'New evidence · check edits'
      : !isOpen(x)
        ? x.status
        : x.snooze && x.snooze > p.day
          ? `Carried to ${x.snooze}`
          : review
            ? x.kind === 'idea'
              ? 'Consider dropping'
              : x.kind === 'wait'
                ? 'Follow up'
                : p.misses.includes(x)
                  ? 'Renegotiate deadline'
                  : p.reasons.get(x.id) || 'Carry forward'
            : p.reasons.get(x.id) || `${toTime(sl.s)}–${toTime(sl.e)}`
  return (
    `<div class="item">` +
    `<button class="grow" style="text-align:left;justify-content:start;padding:0;white-space:normal" data-act="inspect" data-id="${esc(x.id)}">` +
    `<div class="grow"><b class="truncate">${esc(x.title)}</b><small>` +
    esc(
      [kindNames[x.kind], x.sharedProject, x.runID ? 'Verdict ready' : '', dueLabel(x), why]
        .filter(Boolean)
        .join(' · '),
    ) +
    `</small></div></button>${x.locked ? svgIcon('lock') : ''}` +
    (isOpen(x)
      ? `<div class="actions">` +
        (review
          ? button('snooze', 'Carry', 'small', '', x.id) + button('drop', 'Drop', 'small accent', '', x.id)
          : button('inspect', 'Details', 'small', '', x.id)) +
        `${button('done', 'Done', 'secondary small', 'check', x.id)}</div>`
      : button('reopen', 'Reopen', 'small', '', x.id)) +
    `</div>`
  )
}

function itemsPage(review) {
  const done = s.items.filter((x) => x.status === 'done' && x.finished?.startsWith(p.day))
  const open = p.open
    .filter((x) => !review || x.kind !== 'note')
    .sort(
      (a, b) =>
        Number(p.misses.includes(b)) - Number(p.misses.includes(a)) ||
        Number(b.kind === 'wait') - Number(a.kind === 'wait') ||
        (p.slot(a.id)?.s ?? 2000) - (p.slot(b.id)?.s ?? 2000),
    )
  const tomorrow = plan(s, `${addDays(p.day)}T${s.start}`)
  return (
    `<section class="box"><div class="between section"><h2>` +
    `${review ? 'Open commitments & ideas' : 'All items'}</h2>` +
    tag(`${open.length} open`) +
    `</div>` +
    (open.map((x) => itemRow(x, review)).join('') || '<div class="empty">Nothing to reconcile.</div>') +
    `</section>` +
    (review
      ? `<section class="box"><div class="inner fields"><h2>Tomorrow’s first action</h2>` +
        `<div class="callout">` +
        esc(
          tomorrow.next
            ? `${toTime(tomorrow.slots[0].s)} · ${tomorrow.next.title}`
            : 'No ready work fits tomorrow.',
        ) +
        `</div>` +
        `<p class="sub">` +
        `Open items roll forward automatically. Carry frees today’s slot. Deadlines stay unchanged. Check tomorrow’s calendar before relying on this preview.` +
        `</p>` +
        `<div class="actions">` +
        button('finish', s.closed === p.day ? 'Day reviewed ✓' : 'Finish review', 'primary', 'check') +
        `${button('tomorrow', 'Preview tomorrow', 'secondary')}</div></div></section>`
      : '') +
    `<section class="box"><div class="section"><h2>Done today · ${done.length}</h2></div>` +
    done.map((x) => itemRow(x)).join('') +
    (!review
      ? `<details class="inner"><summary>Past & dropped</summary>` +
        s.items
          .filter((x) => !isOpen(x) && !done.includes(x))
          .map((x) => itemRow(x))
          .join('') +
        `</details>`
      : '') +
    `</section>`
  )
}

// Recomputes the plan and redraws the whole page. Focus and the open section are put back afterwards, because
// replacing innerHTML loses them.
function render(stamp = nowAt(s), schedule = plan(s, stamp)) {
  const focused = document.activeElement
  const inside = focused && app.contains(focused)
  const elements = () => Array.from(app.querySelectorAll?.('button,summary') || [])
  const same = (b) =>
    b.tagName === focused.tagName &&
    b.dataset.act === focused.dataset.act &&
    b.dataset.id === focused.dataset.id
  const index = inside ? elements().filter(same).indexOf(focused) : -1
  const expanded = app.querySelector('details')?.open
  now = stamp
  p = schedule
  const demoMode = mode === 'demo'
  const hour = Number(now.slice(11, 13))
  if (page === 'focus' && !s.focus) page = 'brief'
  const head =
    page === 'brief'
      ? `Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}.`
      : page === 'plan'
        ? 'Your work'
        : page === 'review'
          ? 'Close the day'
          : 'Focus session'
  const issues = [
    p.misses.length ? `${p.misses.length} firm deadline(s) at risk` : '',
    p.conflicts.length ? 'Check focus time or expired session' : '',
    p.limited ? 'Large workload · verify deadlines' : '',
    s.items.some((x) => x.update) ? 'Review conflicting updates' : '',
  ].filter(Boolean)
  app.innerHTML =
    `<header><div><div class="brand">${logo}Chief of Staff</div>` +
    `<nav>` +
    [
      ['brief', 'Brief', 'sun'],
      ['plan', 'Plan', 'plan'],
      ['review', 'Review', 'review'],
    ]
      .map(([a, t, i]) => button(a, t, a === page ? 'current' : '', i))
      .join('') +
    `</nav>` +
    `<div class="flex">` +
    (demoMode
      ? button('personalInbox', 'Personal inbox', 'secondary')
      : button('shared', inboxTitle(), 'secondary')) +
    button('workspace', demoMode ? 'Demo ⌄' : 'Personal ⌄', demoMode ? 'workspace' : 'secondary') +
    button('capture', captureDrafts.has(mode) ? 'Resume capture' : 'Capture', 'primary', 'plus') +
    `</div></div></header>` +
    `<main><div class="between lead"><div><h1 tabindex="-1">${head}</h1>` +
    `<div class="sub">${dateLabel(p.day)} · ${now.slice(11)}` +
    `${demoMode ? ' · Synthetic day' : ' · Local workspace'}</div></div>` +
    `<div class="actions">` +
    (demoMode && !find('failure') ? button('failure', 'Simulate failed run', 'secondary accent') : '') +
    (changes
      ? button('changes', `Changes` + (changes.lines.length ? ` (${changes.lines.length})` : ''), 'secondary')
      : '') +
    `${historyStack.length ? button('undo', 'Undo', '', 'undo') : ''}` +
    (s.focus && page !== 'focus' ? button('focus', 'Session', 'secondary', 'clock') : '') +
    button('listen', speaking ? 'Stop' : 'Listen', 'secondary', 'sound') +
    `</div></div>` +
    (issues.length
      ? `<div class="banner between">${esc(issues.join(' · '))}` +
        `${button('issues', 'Inspect', 'small', 'right')}</div>`
      : '') +
    (page === 'focus'
      ? focusPage()
      : `<div class="grid"><div class="stack">` +
        `${page === 'brief' ? briefPage() : itemsPage(page === 'review')}</div>${dayPlan()}</div>`) +
    `<div class="foot between"><span class="truncate">` +
    esc(s.goal ? `Goal · ${s.goal}` : 'No goal set') +
    `</span><div class="flex">${!s.events.length ? 'No calendar loaded' : ''}` +
    `${button('settings', 'Settings', 'small', 'settings')}${button('keys', 'Shortcuts', 'small')}</div></div></main>`
  if (expanded && app.querySelector('details')) app.querySelector('details').open = true
  if (inside) (elements().filter(same)[index] || app.querySelector('h1'))?.focus({ preventScroll: true })
}

function focusPage() {
  const x = find(s.focus.id)
  const f = s.focus
  return (
    `<section class="box focus"><div class="eyebrow">${svgIcon('clock')}Focus · ${toTime(f.start)}–` +
    `${toTime(f.end)}</div>` +
    `<h1 class="wrap">${esc(x.title)}</h1>` +
    `<p class="wrap">${esc(x.detail)}</p>` +
    `<div class="timer">` +
    (p.conflicts.includes(x.id)
      ? 'Time conflict'
      : p.slot(x.id)?.active
        ? `${duration(f.end - p.start)} left`
        : 'Time to check in') +
    `</div>` +
    `<p class="sub">Time never marks work complete. Stop to replan unfinished work.</p>` +
    `<div class="actions">${button('done', 'Mark done', 'primary', 'check', x.id)}` +
    button('draft', 'Prompt or reply', 'secondary', '', x.id) +
    `${button('stop', 'Stop session', 'secondary')}</div></section>`
  )
}
