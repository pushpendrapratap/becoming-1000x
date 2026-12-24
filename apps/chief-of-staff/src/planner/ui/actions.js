'use strict'
// What every button and shortcut does, and the start of the app. This file must load last.
//
// A button carries data-act (the action name) and data-id (the item it is about). One click listener passes both
// to action(), so this switch is the complete list of what the app can do.

function action(act, id) {
  const x = find(id)
  const change = (title, fn, show = false) =>
    commit(
      `${title} · ${x.title}`,
      (a) => {
        fn(a.items.find((y) => y.id === id))
        if (a.focus?.id === id && ['done', 'drop', 'snooze'].includes(act)) a.focus = null
      },
      show,
    )
  if (/^source[0-7]$/.test(act) && mode === 'personal') {
    native('returnMoment', sourceLinks(x)[Number(act.slice(-1))])
    return
  }
  switch (act) {
    case 'close':
      modal.close()
      break
    case 'brief':
    case 'plan':
    case 'review':
    case 'focus':
      modal.close()
      page = act
      render()
      window.scrollTo(0, 0)
      break
    case 'workspace':
      openDialog(
        'Workspaces',
        `<div class="callout">` +
          `Demo uses a synthetic Tuesday and a fixed clock. Personal starts empty and uses the current time.</div>` +
          button('demo', 'Synthetic demo', mode === 'demo' ? 'primary' : 'secondary') +
          button('personal', 'Personal workspace', mode === 'personal' ? 'primary' : 'secondary') +
          `<hr>` +
          button('settings', 'Settings & data removal', 'secondary', 'settings') +
          `<small>Saved locally in .chief-data beside this app. The last workspace reopens on launch.</small>`,
      )
      break
    case 'demo':
    case 'personal':
      native('speak')
      speaking = false
      openWorkspace(act)
      native('select', act)
      break
    case 'settings':
      openSettings()
      break
    case 'clear':
      openDialog(
        `Reset ${mode}?`,
        `<p>This permanently deletes the local ${mode}` +
          ` workspace and undo history. Original files are unaffected.</p>` +
          button('confirmClear', `Delete local ${mode} data`, 'primary'),
      )
      break
    case 'confirmClear':
      captureDrafts.delete(mode)
      native('speak')
      speaking = false
      native(`clear-${mode}`)
      openWorkspace(mode)
      break
    case 'clearEvents':
      commit('Cleared local calendar blocks', (a) => (a.events = []), true)
      break
    case 'capture':
      openCapture()
      break
    case 'backCapture':
      openCapture(true)
      break
    case 'discardCapture':
      openDialog(
        'Discard this capture?',
        button('capture', 'Keep editing', 'primary') +
          button('confirmDiscardCapture', 'Discard draft', 'accent'),
      )
      break
    case 'confirmDiscardCapture':
      captureDrafts.delete(mode)
      modal.close()
      render()
      break
    case 'eventAdd':
      openBusyTime()
      break
    case 'event': {
      const e = s.events.find((y) => y.id === id)
      openDialog(
        'Calendar block',
        `<h3 class="wrap">${esc(e.title)}</h3>` +
          `<p>` +
          esc(`${e.start} – ${e.end}`) +
          `</p>` +
          `<small>` +
          esc(`${e.source} · loaded ${e.stamp}`) +
          `</small>` +
          `<p>Reserved with ${s.buffer} minutes on each side.</p>` +
          button('removeEvent', 'Remove local block', 'secondary', '', id),
      )
      break
    }
    case 'removeEvent':
      commit('Removed busy time', (a) => (a.events = a.events.filter((y) => y.id !== id)), true)
      break
    case 'inspect':
      openDetails(x)
      break
    case 'edit':
      openEditor(x)
      break
    case 'lock':
      change(x.locked ? 'Released priority' : 'Locked priority', (y) => (y.locked = !y.locked), true)
      break
    case 'snooze':
      change('Snoozed', (y) => {
        y.snooze = addDays(p.day)
        y.fixed = ''
      })
      break
    case 'release':
      change('Released block', (y) => (y.fixed = ''), true)
      break
    case 'protect': {
      if (!fieldValue('fixed')) throw Error('Choose a start time.')
      const fixed = `${p.day}T${fieldValue('fixed')}`
      commit(
        `Protected ${x.title}`,
        (a) => {
          a.items.find((y) => y.id === id).fixed = fixed
          const check = plan(a, now)
          if (
            !check.slot(id)?.protected ||
            check.slot(id).active ||
            check.conflicts.length > p.conflicts.length
          )
            throw Error('That time is unavailable. Check calendar, focus and prerequisites.')
        },
        true,
      )
      break
    }
    case 'accept':
      change(
        'Accepted update',
        (y) => {
          Object.assign(y, y.update, { edited: false, confirmed: false })
          delete y.update
          delete y.updateStamp
        },
        true,
      )
      break
    case 'done':
      commit(`Completed ${x.title}`, (a) => {
        Object.assign(
          a.items.find((y) => y.id === id),
          { status: 'done', finished: now },
        )
        if (a.focus?.id === id) {
          if (mode === 'demo') a.now = `${p.day}T${toTime(a.focus.end)}`
          a.focus = null
        }
      })
      break
    case 'drop':
      change('Dropped', (y) => {
        y.status = 'canceled'
        y.localDrop = true
      })
      break
    case 'reopen':
      change('Reopened', (y) => {
        y.status = ''
        y.localDrop = false
        y.snooze = ''
        y.fixed = ''
      })
      break
    case 'start': {
      if (s.focus) {
        action('focus')
        break
      }
      const fresh = nowAt(s)
      const test = plan(s, fresh)
      if (test.next?.id !== id || test.slots[0].s !== toMinutes(fresh.slice(11))) {
        render()
        showToast('Availability changed. Check the updated brief.')
        break
      }
      page = 'focus'
      commit(
        'Started focus',
        (a) => (a.focus = { day: test.day, id, start: test.start, end: test.slots[0].e }),
      )
      break
    }
    case 'stop':
      commit('Stopped focus', (a) => (a.focus = null), true)
      break
    case 'finish':
      commit('Reviewed day · open commitments retained', (a) => {
        a.closed = p.day
        a.focus = null
      })
      showToast('Review saved. Open items roll forward.')
      break
    case 'tomorrow': {
      const t = plan(s, `${addDays(p.day)}T${s.start}`)
      openDialog(
        dateLabel(t.day),
        `<p class="sub">Assuming nothing else is completed today.</p>` +
          t.slots
            .map(
              (a) => `<div class="callout">${toTime(a.s)} – ${toTime(a.e)} · ${esc(find(a.id).title)}</div>`,
            )
            .join('') +
          `<p>${t.misses.length} unresolved firm deadlines</p>`,
      )
      break
    }
    case 'failure':
      commit(
        'Run 42 failed. Diagnosis is now required before sharing test results.',
        (a) => {
          a.now = a.now > files.failure.stamp ? a.now : files.failure.stamp
          mergeFeed(a, files.failure, a.now)
          if (a.focus && a.focus.end <= toMinutes(a.now.slice(11))) a.focus = null
        },
        true,
      )
      break
    case 'personalInbox':
      openDialog(
        'Open your personal inbox?',
        `<p>Switch to Personal to review local shares. Your demo stays separate.</p>` +
          button('switchInbox', 'Switch to Personal', 'primary'),
      )
      break
    case 'switchInbox':
      action('personal')
      openSharedInbox()
      break
    case 'shared':
      openSharedInbox()
      break
    case 'combine':
      openCombine()
      break
    case 'launch':
      native('openExperiments')
      modal.close()
      break
    case 'report':
      native('openReport', x.runID)
      break
    case 'keepIdea':
    case 'keepTask':
    case 'dismissShared':
    case 'clearReceipt':
    case 'attach':
      takeShared(act, id)
      break
    case 'remember':
      passOn(x, 'memory')
      break
    case 'experiment':
      passOn(x, 'overnight')
      break
    case 'returnMoment':
      native('returnMoment', x.sharedMoment)
      break
    case 'import':
      openImport()
      break
    case 'applyImport':
      commit(`Imported ${pendingImport.name}`, (a) => Object.assign(a, pendingImport.a), true)
      pendingImport = null
      break
    case 'issues':
      openDialog(
        'Check the plan',
        s.items
          .filter((y) => p.misses.includes(y) || p.conflicts.includes(y.id) || y.update)
          .map((y) => itemRow(y))
          .join('') +
          (p.limited ? '<p>Deadline search reached its limit. Check the sequence manually.</p>' : ''),
      )
      break
    case 'changes':
      showChanges()
      break
    case 'undo': {
      const prev = historyStack.at(-1)
      if (prev) {
        if (prev.restore && mode === 'personal')
          for (const row of [prev.restore].flat()) native('restoreInbox', JSON.stringify(row))
        save(prev.state, historyStack.slice(0, -1), prev.changes)
        showToast('Last change undone')
      }
      break
    }
    case 'draft':
      openDraft(x)
      break
    case 'copy':
      native('copy', $('#draft').value)
      modal.close()
      showToast('Copied to clipboard')
      break
    case 'listen': {
      const { risk, decision, defer } = attentionItems()
      const message = [
        dateLabel(p.day),
        p.next ? `First, ${p.next.title}. ${rationale(p.next, p, s)}` : 'No ready work fits.',
        `${duration(p.until - p.start)} available before the next stop.`,
        decision.length ? `Decide: ${decision[0].title}` : '',
        risk.length ? `Check: ${risk.map((y) => y.title).join(', ')}` : '',
        defer ? `Defer: ${defer.title}` : '',
      ].join(' ')
      const result = native('speak', speaking ? '' : message)
      if (result !== 'OK') throw Error(result)
      speaking = !speaking
      render()
      break
    }
    case 'keys':
      openDialog(
        'Keyboard shortcuts',
        '<p>B · Brief &nbsp; P · Plan &nbsp; R · Review</p><p>F · Start or resume focus &nbsp; C · Capture</p><p>I · Import &nbsp; S · Settings &nbsp; U · Undo</p><p>Escape · Close panel &nbsp; Tab · Next control</p>',
      )
      break
  }
}

// Closing Quick capture keeps its draft, so the header button changes to say so.
modal.onclose = () => {
  const b = app.querySelector('[data-act=capture]')
  if (b) b.innerHTML = svgIcon('plus') + (captureDrafts.has(mode) ? 'Resume capture' : 'Capture')
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-act]')
  if (b)
    try {
      action(b.dataset.act, b.dataset.id)
    } catch (e) {
      showError(e)
    }
})

document.addEventListener('keydown', (e) => {
  if (modal.open || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
  const a = {
    b: 'brief',
    p: 'plan',
    r: 'review',
    c: 'capture',
    f: s.focus ? 'focus' : 'start',
    u: 'undo',
    s: 'settings',
    i: 'import',
    '?': 'keys',
  }[e.key.toLowerCase()]
  if (a) {
    e.preventDefault()
    try {
      if (a !== 'start' || p.next) action(a, p.next?.id)
    } catch (e) {
      showError(e)
    }
  }
})

// Every five seconds: follow the real clock, the inbox count and the end of speech.
setInterval(() => {
  if (!modal.open && mode === 'personal' && now !== nowAt(s)) render()
  const inbox = document.querySelector('[data-act=shared]')
  if (inbox && mode === 'personal') inbox.textContent = inboxTitle()
  if (speaking && native('speaking') === 'no') {
    speaking = false
    render()
  }
}, 5000)

// Start.
try {
  openWorkspace(native('workspace'))
} catch (e) {
  app.textContent = `Could not open local data. ${e.message}`
}
