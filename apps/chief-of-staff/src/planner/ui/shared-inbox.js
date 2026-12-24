'use strict'
// Items sent here by the other apps, and items sent on to Memory or Overnight. docs/handoff.md at the top of
// the repository describes the message format.
//
// Shared items are immutable snapshots. The planner owns edits, status and dates. An item is saved in the
// workspace first and only then cleared from the inbox, so a failed save never loses it.

// The inbox as last read from disk.
let received = []

// Links back to Cadence. Inbox messages use moments, saved items use sharedMoments, and older ones a single link.
const sourceLinks = (r) => r.moments || r.sharedMoments || [r.moment || r.sharedMoment].filter(Boolean)

// The item that already contains this message, if any. This is what stops a second copy on a retry.
const findReceived = (id) => s.items.find((x) => x.id === id || x.sourceIDs?.includes(id))

// The first line that says something. Voice drafts often start with a bare heading such as "Goal".
const titleFrom = (r) => {
  const lines = r.text
    .split(/\r?\n/)
    .map((v) => v.trim())
    .filter(Boolean)
  const skip = /^(goal|approach|verification|draft|note|summary|next steps?)[:.]?$/i
  return (lines.find((v) => !skip.test(v)) || lines[0] || r.project).slice(0, 240)
}

const linkLabel = (url, i) =>
  url.includes('/pdf/')
    ? `PDF · p. ${url.split('/').at(-1)}`
    : url.includes('/file/')
      ? `Code · L${url.split('/').at(-1)}`
      : `Cadence ${i + 1}`

function contextLinks(x) {
  const links = sourceLinks(x)
  return (
    links.map((u, i) => button(`source${i}`, linkLabel(u, i), 'secondary small', 'arrow', x.id)).join('') +
    (x.runID ? button('report', `Report · ${x.runID}`, 'secondary small', 'arrow', x.id) : '')
  )
}

function inboxCount() {
  try {
    return mode === 'personal' ? Number(native('inboxCount')) || 0 : 0
  } catch {
    return 0
  }
}

function inboxTitle() {
  const n = inboxCount()
  return `Shared inbox` + (n ? ` · ${n}` : '')
}

// Lists waiting messages. A result can be attached only to the idea it came from, with the same source links.
function openSharedInbox() {
  if (mode !== 'personal') return
  received = JSON.parse(native('inbox'))
  const available = received.filter((r) => !findReceived(r.id) && !r.runID)
  const cards = received
    .map((r) => {
      const seen = findReceived(r.id)
      const parent = r.runID && r.origin === 'Overnight Engineering' && r.parent && find(r.parent)
      const linkable =
        parent &&
        JSON.stringify([...sourceLinks(parent)].sort()) === JSON.stringify([...sourceLinks(r)].sort())
      return (
        `<section class="box inner fields"><div class="between"><div class="eyebrow wrap">` +
        `${esc(r.origin)} · ${esc(r.project)}</div>` +
        (available.length >= 2 && available.includes(r)
          ? `<label class="flex"><input type="checkbox" name="part" value="${esc(r.id)}">Combine</label>`
          : '') +
        `</div>` +
        `<small class="wrap">${esc(r.location)} · ` +
        esc(
          new Date(r.date).toLocaleString([], {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
          }),
        ) +
        `</small>` +
        (r.runID
          ? `<p class="wrap evidence">${esc(r.text)}</p>`
          : `<details><summary class="wrap">${esc(titleFrom(r))}</summary>` +
            `<p class="wrap evidence">${esc(r.text)}</p></details>`) +
        (linkable && !seen
          ? `<div class="callout wrap">Original idea · ${esc(parent.title)}` +
            (parent.sharedProject !== r.project
              ? `<br>Returned as ${esc(r.project)} · original project ${esc(parent.sharedProject || 'Inbox')}`
              : '') +
            `</div>`
          : '') +
        `<div class="actions">` +
        (seen
          ? button('clearReceipt', 'Already received · clear copy', 'secondary', '', r.id)
          : (linkable ? button('attach', 'Attach to idea', 'primary', '', r.id) : '') +
            button('keepIdea', 'Keep as idea', linkable ? 'secondary' : 'primary', '', r.id) +
            button('keepTask', 'Plan 30 min', 'secondary', '', r.id)) +
        `${button('dismissShared', 'Move to Trash', 'small', '', r.id)}</div></section>`
      )
    })
    .join('')
  const together =
    available.length >= 2 &&
    available.length <= 8 &&
    available.length === received.length &&
    new Set(available.map((r) => r.project)).size === 1
  const group =
    available.length >= 2
      ? `<div class="between combine"><span id="chosen" role="status">Select related sources</span>` +
        `${button('combine', 'Review together', 'primary')}</div>`
      : ''
  openDialog(
    'Shared inbox',
    (inboxCount() > received.length ? '<p>Some unreadable items remain on disk.</p>' : '') +
      group +
      (cards ||
        '<p>Nothing waiting. Share a passage, a voice draft, an experiment result or evidence from Memory.</p>'),
  )
  if (group) {
    const update = () => {
      const n = modal.querySelectorAll('[name=part]:checked').length
      const all = together && n === 0
      $('#chosen').textContent = all
        ? `Same project · ${available.length} sources`
        : n
          ? `${n} selected · choose 2–8`
          : 'Select related sources'
      const review = modal.querySelector('[data-act=combine]')
      review.textContent = all ? `Review all ${available.length} together` : 'Review together'
      review.disabled = !all && (n < 2 || n > 8)
    }
    modal.querySelectorAll('[name=part]').forEach((b) => (b.onchange = update))
    update()
  }
}

// Removes inbox copies after their items were saved.
function clearReceived(rows) {
  let failed = 0
  for (const r of rows)
    try {
      native('ackInbox', r.id)
    } catch {
      failed++
    }
  render()
  if (failed) throw Error('Saved. Reopen Shared inbox to clear the remaining received copies.')
}

// Merges two to eight related messages into one idea.
function openCombine() {
  const ids = new Set([...modal.querySelectorAll('[name=part]:checked')].map((b) => b.value))
  if (
    !ids.size &&
    received.length <= 8 &&
    new Set(received.map((r) => r.project)).size === 1 &&
    received.every((r) => !findReceived(r.id) && !r.runID)
  )
    received.forEach((r) => ids.add(r.id))
  const rows = received.filter((r) => ids.has(r.id) && !findReceived(r.id) && !r.runID)
  const links = [...new Set(rows.flatMap(sourceLinks))]
  if (rows.length < 2 || rows.length > 8 || links.length > 8)
    throw Error('Choose 2–8 new items with up to eight source links.')
  const lead = rows.find((r) => r.origin === 'Voice-to-Work') || rows[0]
  const projects = [...new Set(rows.map((r) => r.project))]
  const detail = (included) => included.map((r) => `${r.origin} · ${r.location}\n${r.text}`).join('\n\n')
  openForm(
    'One project idea',
    inputField(
      'Project',
      'jointProject',
      projects.length === 1 ? projects[0] : '',
      'text',
      'required maxlength="320"',
    ) +
      (projects.length > 1
        ? `<div class="callout wrap">Different labels · ${esc(projects.join(' / '))}` +
          `. Choose a shared project above.</div>`
        : '') +
      `<label>Experiment goal<textarea id="jointTitle" rows="3" required maxlength="240">` +
      `${esc(titleFrom(lead))}</textarea></label>` +
      `<small id="jointCount" role="status"></small>` +
      rows
        .map(
          (r) =>
            `<div class="box inner between"><details class="grow"><summary class="wrap">` +
            esc(`${r.origin} · ${r.location}`) +
            `</summary>` +
            `<p class="wrap evidence">${esc(r.text)}</p></details>` +
            `<label class="flex"><input type="checkbox" name="include" value="${esc(r.id)}" checked>Include</label></div>`,
        )
        .join('') +
      button('shared', 'Back to inbox', 'small'),
    'Keep as one idea',
    () => {
      const title = fieldValue('jointTitle').replace(/\s+/g, ' ')
      const project = fieldValue('jointProject')
      if (!title || !project || s.items.length >= 500)
        throw Error('Check the title, project and remaining planner space.')
      const activeIDs = new Set([...modal.querySelectorAll('[name=include]:checked')].map((b) => b.value))
      const included = rows.filter((r) => activeIDs.has(r.id))
      if (included.length < 2) throw Error('Include at least two items, or keep one in the inbox.')
      if (!activeIDs.has(lead.id) && title === titleFrom(lead))
        throw Error('Edit the goal first. It comes from an excluded item.')
      const selectedLinks = [...new Set(included.flatMap(sourceLinks))]
      const id = activeIDs.has(lead.id) ? lead.id : included[0].id
      const item = {
        id,
        title,
        kind: 'idea',
        minutes: 30,
        priority: 2,
        deps: [],
        stamp: nowAt(s),
        source: `${project} · ${included.length} sources`,
        detail: detail(included),
        sharedProject: project,
        sharedMoment: selectedLinks[0],
        sharedMoments: selectedLinks,
        sourceIDs: included.map((r) => r.id),
      }
      commit(`Combined ${included.length} sources`, (a) => a.items.push(item), false, included)
      clearReceived(included)
      page = 'plan'
      render()
      openDetails(find(id))
    },
  )
  const boxes = [...modal.querySelectorAll('[name=include]')]
  function updateCount() {
    const active = rows.filter((_, i) => boxes[i].checked)
    $('#jointCount').textContent =
      `${active.length} sources · ${new Set(active.flatMap(sourceLinks)).size} return links · Unscheduled. Source text stays in Chief.`
  }
  boxes.forEach((b) => (b.onchange = updateCount))
  updateCount()
  if (projects.length === 1) $('#jointTitle').focus()
}

// Keeps, plans, attaches, clears or discards one message.
function takeShared(act, id) {
  if (mode !== 'personal') return
  const r = received.find((row) => row.id === id)
  if (!r) return
  if (act === 'dismissShared') {
    native('discardInbox', id)
    openSharedInbox()
    return
  }
  if (findReceived(id)) {
    clearReceived([r])
    openSharedInbox()
    return
  }
  if (act === 'clearReceipt') return
  if (act === 'attach') {
    const parent = find(r.parent)
    if (
      !parent ||
      r.origin !== 'Overnight Engineering' ||
      !r.runID ||
      JSON.stringify([...sourceLinks(parent)].sort()) !== JSON.stringify([...sourceLinks(r)].sort())
    )
      throw Error('Check the project before saving this result.')
    commit(
      `Attached verdict · ${r.runID}`,
      (a) => {
        const y = a.items.find((x) => x.id === r.parent)
        y.sourceIDs = [...new Set([...(y.sourceIDs || [y.id]), id])]
        y.verdict = r.text
        y.runID = r.runID
        y.detail = `${y.detail || ''}\n\n${r.location}\n${r.text}`
      },
      false,
      r,
    )
    clearReceived([r])
    openDetails(find(r.parent))
    return
  }
  const task = act === 'keepTask'
  const item = {
    id,
    kind: task ? 'task' : 'idea',
    title: titleFrom(r),
    minutes: 30,
    priority: 2,
    deps: [],
    stamp: nowAt(s),
    source: `${r.origin} · ${r.project}`,
    detail: `${r.text}\n\n${r.location} · ${r.date}`,
    sharedMoment: r.moment,
    sharedMoments: sourceLinks(r),
    sharedProject: r.project,
    runID: r.runID,
  }
  if (s.items.length >= 500) throw Error('Workspace is full. Your copy is still in the inbox.')
  commit(`Received from ${r.origin}`, (a) => a.items.push(item), task, r)
  clearReceived([r])
  if (task) {
    const slot = p.slot(id)
    showToast(slot ? `Scheduled ${toTime(slot.s)}–${toTime(slot.e)}` : 'Added to plan. No free slot today.')
  } else {
    page = 'plan'
    render()
    openDetails(find(id))
  }
}

// Opens the native Share dialog with this item. Nothing is sent unless the person confirms there.
function passOn(x, target) {
  if (mode !== 'personal') return
  const text =
    target === 'overnight'
      ? x.title
      : x.verdict ||
        (x.sourceIDs
          ? x.title
          : !x.detail || x.detail === x.title
            ? x.title
            : x.detail.startsWith(x.title)
              ? x.detail
              : `${x.title}\n${x.detail}`)
  const request = {
    target,
    project: x.sharedProject || 'Inbox',
    location: `Chief · ${kindNames[x.kind]} · ${x.status || 'open'}`,
    text,
    moment: sourceLinks(x)[0] || '',
    moments: JSON.stringify(sourceLinks(x)),
  }
  if (/^[a-f0-9-]{36}$/.test(x.id)) request.parent = x.id
  if (x.runID && target === 'memory') request.runID = x.runID
  const result = native('passOn', JSON.stringify(request))
  if (!result) return
  if (target === 'overnight' && result !== 'Experiment review opened')
    openDialog(
      'Experiment drafted',
      `<b class="wrap">${esc(x.title)}</b><p>` +
        `Choose the local project and its test contract in Review Experiments. Only typing RUN starts a benchmark.</p>` +
        `<small>Return the verdict to Chief to attach it here, or to Memory for review.</small>` +
        button('launch', 'Open Review Experiments', 'primary', 'arrow') +
        button('close', 'Later', 'secondary'),
    )
  else {
    modal.close()
    showToast(result)
  }
}
