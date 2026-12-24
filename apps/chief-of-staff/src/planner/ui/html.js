'use strict'
// Small helpers that return HTML as text, and the page's three fixed elements.
//
// Pages are built as strings. Any text that came from a person or a file must pass through esc() first,
// so that it is shown and never interpreted as markup.

const $ = (sel) => document.querySelector(sel)
const app = $('#app')
const modal = $('#modal')

const esc = (v) =>
  String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

// Every button carries the action name and item id that actions.js reads.
const button = (action, text, cls = '', icon = '', id = '') =>
  `<button type="button" data-act="${action}" data-id="${esc(id)}" class="${cls}">${svgIcon(icon)}` +
  `${esc(text)}</button>`

const duration = (n) => (n >= 60 ? `${Math.floor(n / 60)}h` + (n % 60 ? ` ${n % 60}m` : '') : `${n} min`)
const tag = (v, w = false) => `<span class="tag ${w ? 'warn' : ''}">${esc(v)}</span>`

const dateLabel = (d) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })

const options = (o, v) =>
  Object.entries(o)
    .map(([k, t]) => `<option value="${esc(k)}" ${String(v) === k ? 'selected' : ''}>${esc(t)}</option>`)
    .join('')

const inputField = (label, id, value = '', type = 'text', extra = '') =>
  `<label>${label}<input id="${id}" type="${type}" value="${esc(value)}" ${extra}></label>`

const selectField = (label, id, o, v) => `<label>${label}<select id="${id}">${options(o, v)}</select></label>`
const fieldValue = (id) => $(`#${id}`).value.trim()
