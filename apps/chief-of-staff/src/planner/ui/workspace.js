'use strict'
// The state behind the page, how it is saved, and the shared dialog and message helpers.
//
// Every change to a workspace goes through commit(). It works on a copy, replans, saves to disk and only then
// replaces the state, so a failed save changes nothing.

const clone = (v) => JSON.parse(JSON.stringify(v))

const kindNames = {
  task: 'Commitment',
  decision: 'My decision',
  wait: 'Waiting for',
  idea: 'Idea',
  note: 'Note',
}

// Which workspace is open: 'demo' or 'personal'.
let mode = 'demo'

// The open workspace. rules/scheduler.js lists its fields.
let s

// Up to six earlier states for Undo.
let historyStack = []

// The last explicit change and the slots it moved.
let changes = null

// 'brief', 'plan', 'review' or 'focus'.
let page = 'brief'

// The plan made from s by the last render().
let p

// The stamp that plan was made for.
let now

let toastTimer

// True while Listen is reading aloud.
let speaking = false

// Items being reviewed in Quick capture.
let captureRows

// A file that was read but not yet confirmed.
let pendingImport

const find = (id) => s.items.find((x) => x.id === id)

// The demo has a fixed clock. The personal workspace uses the real one.
const nowAt = (state) => state.now || timeInZone(state.zone)

// Asks the Mac app to do something and returns its answer as text. prompt() is the one browser call that waits
// for the app, see src/Bridge.swift. Answers that start with ! are errors.
function native(op, arg = '') {
  const response = prompt(op, arg)
  if (response == null || response.startsWith('!'))
    throw Error(response?.slice(1) || 'Local operation unavailable')
  return response
}

function openWorkspace(which, select = false) {
  const raw = native(`load-${which}`)
  const data = raw ? JSON.parse(raw) : { state: which === 'demo' ? demoWorkspace(files) : emptyWorkspace() }
  // Plan before advancing the saved selection. Rendering the Personal inbox requires that selection.
  const stamp = nowAt(data.state)
  const schedule = plan(data.state, stamp)
  if (!Array.isArray(data.undo ?? []) || (data.changes && !Array.isArray(data.changes.lines)))
    throw Error('Cannot read workspace history')
  if (select) native('select', which)
  mode = which
  s = data.state
  historyStack = data.undo || []
  changes = data.changes
  page = 'brief'
  modal.close()
  if (speaking) {
    native('speak')
    speaking = false
  }
  render(stamp, schedule)
}

function save(state, undo, change) {
  native(`save-${mode}`, JSON.stringify({ state, undo, changes: change }))
  s = state
  historyStack = undo
  changes = change
  modal.close()
  render()
}

// The only way to change a workspace. `restore` keeps inbox copies so that Undo can put them back.
function commit(title, fn, show = false, restore = null) {
  const state = clone(s)
  fn(state)
  const after = plan(state, nowAt(state))
  const lines = describeMoves(p, after, s, state)
  const change = { title, lines, stamp: nowAt(state) }
  save(state, [...historyStack.slice(-5), { state: s, changes, restore }], change)
  if (show) showChanges()
}

function openDialog(title, body) {
  modal.innerHTML =
    `<div class="between"><h2>${esc(title)}</h2>${button('close', 'Close', 'small', 'close')}</div>` +
    `<div class="fields">${body}</div>` +
    `<div class="accent wrap" id="error" role="alert"></div>`
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
  modal.querySelector('input:not([type=checkbox]),textarea,select')?.focus()
}

function showToast(t) {
  clearTimeout(toastTimer)
  $('#toast').textContent = t
  $('#toast').hidden = false
  toastTimer = setTimeout(() => ($('#toast').hidden = true), 3200)
}

function showError(e) {
  if (modal.open) $('#error').textContent = e.message
  else showToast(e.message)
}

// Runs `fn` when the form is submitted. An error it throws appears in the dialog and nothing is saved.
function openForm(title, body, submit, fn) {
  openDialog(title, `<form>${body}<button class="primary">${esc(submit)}</button></form>`)
  $('dialog form').onsubmit = (e) => {
    e.preventDefault()
    try {
      fn()
    } catch (e) {
      showError(e)
    }
  }
}
