'use strict'
// The player: saved state, listening plan, main screen, audio playback and navigation.
// Loaded first. Every other script uses the names defined here.
//
//   book   the edition's data (book.js)          C  book.chapters
//   S      everything saved in progress.json     A  book.items, the passages in listening order
//   $      document.getElementById               au the audio element, dlg the dialog
//   send   send a message to the native app      bridge  undefined when opened in a normal browser
//
// `book.title` is missing only in the hand-made Evals edition. `book.code` is true for repositories.
// The shape of S, the edition files and every message are described in docs/architecture.md.
const $ = (id) => document.getElementById(id),
  au = $('audio'),
  dlg = $('modal')
const bridge = window.webkit?.messageHandlers?.cadence,
  send = (op, data = {}) => bridge?.postMessage({ op, ...data })
const esc = (t) =>
  String(t ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
// An edition is a folder of files, and a copy to another Mac can stop half way. What cannot be read is
// never taken for empty. Returns the first file of `wanted` whose data is missing.
function brokenFile(wanted) {
  return Object.keys(wanted).find((file) => {
    try {
      return !wanted[file]()
    } catch {
      return true
    }
  })
}
const broken = brokenFile({
  'book.js': () => book.items[0] && book.chapters[0],
  'pages.js': () => (book.code ? files : pageText),
  'tests.js': () => tests,
})
if (broken) {
  // Nothing on this page works without it. library.js, the last script, explains that. Stopping here also
  // means that nothing is saved over the progress.
  document.addEventListener('DOMContentLoaded', () => explainBroken(broken))
  throw Error('This edition is incomplete: ' + broken)
}
const { chapters: C, items: A } = book
const glyphs = {
  book: 'M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15',
  eye: 'M2 12Q12 -3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  save: 'M6 3h12v18l-6-4-6 4Z',
  back: 'M5 5v14M19 5 8 12l11 7Z',
  next: 'M19 5v14M5 5l11 7-11 7Z',
  play: 'M6 3l15 9-15 9Z',
  pause: 'M5 4h4v16H5ZM15 4h4v16h-4Z',
  clock: 'M21 13a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 8v5l3 2M10 1h4',
  redo: 'M3 10a9 9 0 1 1 2 9M3 4v6h6',
  sound: 'M3 9h4l5-4v14l-5-4H3ZM16 9q3 3 0 6M19 5q7 7 0 14',
  tune: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 0-4 0 2 2 0 1 0 4 0M17 17a2 2 0 1 0-4 0 2 2 0 1 0 4 0',
  wave: 'M3 9v6M8 5v14M13 2v20M18 6v12M23 10v4',
  check: 'M4 13l5 5L20 6',
  down: 'M6 9l6 6 6-6',
}
function icon(k, n = 19, fill = false) {
  return (
    '<svg width="' +
    n +
    '" height="' +
    n +
    '" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="' +
    (fill ? 'currentColor' : 'none') +
    '" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    glyphs[k] +
    '"/></svg>'
  )
}
const pad = (x) => String(x).padStart(2, '0'),
  clamp = (n, a, b) => Math.max(a, Math.min(n, b))
const today = () => {
  const d = new Date()
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000)
}
// The app hands over the saved progress before this page runs. If even that failed, an empty start would
// replace everything that was learned so far. So nothing is saved until the learner decides.
const progressLost = !!bridge && !('savedState' in window)
if (progressLost) window.progressUnreadable = true
let S = {
  i: 0,
  at: 0,
  rate: book.title ? 1.6 : 1,
  voice: bridge ? 'heart' : 'system',
  seen: {},
  marks: {},
  tests: {},
  cards: {},
  notes: {},
  start: null,
  wait: false,
  ...(bridge
    ? window.savedState
    : JSON.parse(localStorage.getItem(book.title ? location.pathname : 'cadence1') || 'null')),
}
// An edition that was made again can have fewer passages than before. Open it at one that exists.
const placeLost = !A[S.i]
if (placeLost) Object.assign(S, { i: clamp(Math.trunc(S.i) || 0, 0, A.length - 1), at: 0 })
if (S.returnTo && !A[S.returnTo.i]) delete S.returnTo
// The importer made all questions again, because one of their files was lost (set_questions_aside in
// pipeline/edition.py). An answer has only the number of its question, which is now that of another one. So the
// old answers are kept apart and no longer count.
const madeAgain = book.newQuestions?.date,
  hasNewQuestions = !!madeAgain && S.newQuestions !== madeAgain
if (hasNewQuestions) {
  const { tests, retakes, oral, cards } = S
  S.oldAnswers = { ...S.oldAnswers, [madeAgain]: { tests, retakes, oral, cards } }
  Object.assign(S, { newQuestions: madeAgain, tests: {}, retakes: {}, oral: {}, cards: {} })
}
let saveIssue = false,
  saveTimer,
  saveDue = 0 // when saveSoon will save, or 0 when everything is saved
const cur = () => A[S.i],
  end = (c) => C[c + 1]?.at ?? A.length,
  save = () => {
    clearTimeout(saveTimer)
    saveDue = 0
    if (progressLost && window.progressUnreadable) return saveFailed()
    const value = JSON.stringify(S)
    if (bridge) send('save', { value, retry: saveIssue })
    else
      try {
        localStorage.setItem(book.title ? location.pathname : 'cadence1', value)
        if (saveIssue) saveRecovered()
      } catch {
        saveFailed()
      }
  }
// For what changes all the time, such as the place while the voice reads, or text while it is typed.
function saveSoon(ms = 15000) {
  const due = Date.now() + ms
  if (saveDue && saveDue <= due) return
  clearTimeout(saveTimer)
  saveDue = due
  saveTimer = setTimeout(save, ms)
}
const saveNow = () => saveDue && save()
document.addEventListener('visibilitychange', () => document.hidden && saveNow())
window.addEventListener?.('pagehide', saveNow)
let playing = false, // the learner wants to hear the course, also while it loads or takes a breath
  loading = false, // it waits for a recording
  tab = 0,
  gen = 0, // changes whenever something stops or starts to speak, so that a late answer is ignored
  spokenCallback = null,
  loaded = -1, // the passage whose recording plays or is paused, -1 when a Mac voice reads it
  alarm = 0,
  timeout,
  watchdog,
  offerTimer,
  breath,
  toastId,
  dragging = false,
  previous = -1
// The narrator of this session: '' is the one in S.voice, 'system' a Mac voice in its place.
let sessionVoice = '',
  heartLate = false // that Mac voice only stands in, until the next recording of Heart is ready
const voiceNow = () => sessionVoice || S.voice
const heartWanted = () => S.voice === 'heart' && (!sessionVoice || heartLate)
const cached = new Map(), // recordings that exist, with their kind: 'm4a', or 'wav' from before
  failures = new Map(), // how often Heart failed with a recording. After the second time a Mac voice reads it
  sec = [0]
A.forEach((a, i) => sec.push(sec[i] + (a.w * 60) / 145))
const stopIds = A.map((x, i) => (x.focus ? i : -1)).filter((i) => i >= 0)
const lastChapter = C.length - 1,
  finalTest = C.length,
  finalTitle = book.title ? 'Final review' : 'Final release review'
const pageCount = book.pages || 387,
  pdfFile = 'source.pdf'
// Listening notes live beside the edition. Only playback uses alternate slots.
// Bookmarks, lesson quotes, tests and shared links always refer to the original A.
const recordings = A.slice(), alternatives = new Map()
let activeRecording = -1
function installListening(data) {
  if (data?.count !== A.length || !Array.isArray(data.tracks) || alternatives.size)
    throw Error('Wrong listening edition')
  const seen = new Set()
  for (const track of data.tracks) {
    const q = A[track.i]
    if (!Number.isInteger(track.i) || !q || q.quiz || seen.has(track.i) ||
        q.id !== track.source || q.p !== track.p || !/^[a-f0-9]{18}$/.test(track.id) ||
        typeof track.t !== 'string' || !track.t.trim() ||
        (track.excerpt !== undefined && typeof track.excerpt !== 'string'))
      throw Error('Invalid listening track')
    seen.add(track.i)
  }
  for (const track of data.tracks) {
    alternatives.set(track.i, recordings.length)
    recordings.push(track)
  }
  if (!playing && !dlg.open) draw()
}
function recordingFor(i) {
  const slot = alternatives.get(i)
  // An offset recorded before the repair still belongs to the old WAV.
  if (slot === undefined || (i === S.i && S.at > 0 && S.recording !== recordings[slot].id)) return i
  return slot
}
function listeningNote(i) {
  return recordings[alternatives.get(i)]
}
function plan() {
  if (book.code) {
    const count = Math.min(7, Math.ceil((C.length - 1) / 5))
    return [
      0,
      ...Array.from(
        { length: count - 1 },
        (_, j) => C[1 + Math.floor(((j + 1) * (C.length - 1)) / count)].at,
      ),
      A.length,
    ]
  }
  const bounds = [0],
    count = Math.min(7, Math.ceil(sec.at(-1) / 3600), A.length)
  for (let j = 1; j < count; j++) {
    const i = sec.findIndex((v) => v >= (j * sec.at(-1)) / count)
    if (i > bounds.at(-1) && i < A.length) bounds.push(i)
  }
  return [...bounds, A.length]
}
const days = book.title
  ? plan()
  : [0, ...[62, 105, 149, 188, 231, 277].map((p) => A.findIndex((x) => x.p >= p)), A.length]
const dayCount = days.length - 1
const dayOf = (i) => days.findIndex((v) => v > i) - 1,
  mins = (t) => Math.ceil(t / 60) + ' min',
  time = (t) => Math.floor(t / 60) + ':' + pad(Math.floor(t % 60))
const weight = (i, j) => A.slice(i, j).reduce((w, x, h) => w + (S.seen[i + h] ? x.w : 0), 0)
const progress = (i, j) =>
  Math.min(100, Math.floor((100 * weight(i, j) * 60) / 145 / (sec[j] - sec[i]) + 0.000001))
const due = () =>
  Object.keys(S.cards)
    .filter((k) => S.cards[k].due <= today())
    .sort((a, b) => S.cards[a].level - S.cards[b].level)
// A message. It moves into an open dialog, which covers the rest of the page and silences it for VoiceOver.
function placeToast() {
  const place = dlg.open ? dlg : document.body
  if ($('toast').parentNode !== place) place.append?.($('toast'))
}
function toast(t) {
  clearTimeout(toastId)
  placeToast()
  $('toast').textContent = t
  // Long enough to notice it and to read it.
  toastId = setTimeout(() => ($('toast').textContent = ''), clamp(1500 + 65 * t.length, 3000, 12000))
}
$('toast').setAttribute('role', 'status') // here, because imported editions keep their older HTML
// One that is still shown follows the dialog as it opens and closes.
if (window.MutationObserver)
  new MutationObserver(placeToast).observe(dlg, { attributes: true, attributeFilter: ['open'] })
if (placeLost) toast('This edition is shorter than before. Your place has moved to its last passage.')
// Existing imported editions load these scripts with older HTML.
$('hint').insertAdjacentHTML?.(
  'beforebegin',
  '<div id="saveWarning" role="alert" hidden></div><div id="voiceOffer" hidden></div>',
)
function showSaveIssue(repeated = false) {
  const banner = $('saveWarning')
  if (dlg.open) dlg.prepend?.(banner)
  else $('hint').before?.(banner)
  banner.hidden = false
  const text = repeated ? 'Still unsaved.' : 'Progress isn’t saved.'
  if (!banner.querySelector('span'))
    banner.innerHTML = window.progressUnreadable
      ? '<span></span> Your earlier progress can’t be read. <button onclick="showUnreadable()">Choose what to do</button>'
      : '<span></span> Check folder access or disk space. <button onclick="save()">Retry save</button>'
  const label = banner.querySelector('span')
  if (label) label.textContent = text
}
function saveFailed() {
  showSaveIssue(saveIssue)
  saveIssue = true
}
function saveRecovered() {
  if (!saveIssue) return
  saveIssue = false
  $('saveWarning').hidden = true
  toast('Progress saved')
}
/**
 * Where on its page the figure of passage i is, or undefined for the whole page. pdf_figures.py finds it.
 * The file is asked for late, because an older book gets one only while it is open.
 */
let regionsAsked = false
function region(i) {
  if (typeof regions !== 'undefined') return regions[i]
  if (regionsAsked || !book.title) return
  regionsAsked = true
  const script = document.createElement('script')
  script.src = 'regions.js'
  script.onload = () => cur().focus && draw()
  script.onerror = () => (regionsAsked = false) // the next stop asks again
  document.head.append(script)
}
/** That part of a page, as large as it fits. */
function cutOut(page, [left, top, right, bottom, form], name) {
  const tall = 1000,
    wide = tall * form,
    w = (right - left) * wide,
    h = (bottom - top) * tall
  // The outer picture fits the room, and the inner one cuts off what lies beside the figure.
  return (
    `<svg role="img" aria-label="${esc(name)}" viewBox="0 0 ${w} ${h}">` +
    `<svg width="${w}" height="${h}" viewBox="${left * wide} ${top * tall} ${w} ${h}">` +
    `<image href="${page}" width="${wide}" height="${tall}"/></svg></svg>`
  )
}
function toggleZoom() {
  const enlarged = document.querySelector('.gallery').classList.toggle('zoom')
  $('zoom').setAttribute('aria-pressed', String(enlarged))
  $('zoom').textContent = enlarged ? 'Zoom out' : 'Zoom in'
}
function art() {
  let hills = ''
  for (let i = 0; i < 32; i++) {
    const y = 295 - i * 3
    hills +=
      '<path d="M-10 ' +
      y +
      ' C200 ' +
      (310 - i * 3) +
      ' 370 ' +
      (212 + i * 2) +
      ' 560 ' +
      (229 + i * 0.7) +
      ' S795 ' +
      (324 - i * 6) +
      ' 930 ' +
      (256 - i * 6) +
      ' T1100 ' +
      (215 - i * 7) +
      '" opacity="' +
      (0.26 + i * 0.005) +
      '"/>'
  }
  // Colours by name, from theme.css, so that the picture is dark at night.
  return (
    '<svg class="art" viewBox="0 0 1000 290" preserveAspectRatio="none"><defs><linearGradient id="sky" x2="1" y2=".25"><stop style="stop-color:var(--sky)"/><stop offset="1" style="stop-color:var(--horizon)"/></linearGradient><linearGradient id="sun" x2="0" y2="1"><stop style="stop-color:var(--sun)"/><stop offset="1" style="stop-color:var(--sun-low)"/></linearGradient></defs><rect width="1000" height="290" fill="url(#sky)"/><circle cx="861" cy="100" r="53" fill="url(#sun)"/><path d="M0 245 Q270 203 480 247 T810 170 T1020 68 V300H0" style="fill:var(--far-hills)" opacity=".28"/><g style="stroke:var(--hills)" fill="none" stroke-width="1.1">' +
    hills +
    '</g></svg>'
  )
}
const landscape = art()
function side(t = tab) {
  tab = t
  document.querySelectorAll('nav button').forEach((b, i) => b.classList.toggle('on', i === tab))
  let list = ''
  if (!tab)
    list = C.map((c, i) => {
      let per = progress(c.at, end(i)),
        active = cur().ch === i
      return (
        '<button class="' +
        (active ? 'active' : '') +
        '" onclick="chapter(' +
        i +
        ')"><span class="num">' +
        (active ? icon('wave', 17) : per === 100 ? '✓' : i ? pad(i) : '–') +
        '</span><span>' +
        esc(c.name) +
        (active || per
          ? '<small>' + per + '% heard · ' + mins((sec[end(i)] - sec[c.at]) / S.rate) + '</small>'
          : '') +
        '</span></button>'
      )
    }).join('')
  if (tab === 1)
    list =
      Object.keys({ ...S.marks, ...S.notes })
        .filter((i) => A[i]) // one from before the edition was made again may have no passage
        .map((i) => {
          const note = S.notes[i] ? String(S.notes[i]) : ''
          return (
            '<button onclick="' +
            (note ? 'openNote' : 'jump') +
            '(' +
            i +
            ')"><span><small>' +
            sourceLabel(A[i].p) +
            (note ? ' · Note' : '') +
            '</small>' +
            esc(note ? note.slice(0, 66) : A[i].title || A[i].t.slice(0, 66)) +
            (note && note.length <= 66 ? '' : '…') +
            '</span></button>'
          )
        })
        .join('') || '<div class="empty">Press B to save a passage or diagram here, or N to write a note about it.</div>'
  if (tab === 2)
    list = offerQuestions() + tests
      .slice(1)
      .map(
        (_, i) =>
          '<button onclick="test(' +
          (i + 1) +
          ')"><span class="num">' +
          (i === lastChapter ? '★' : pad(i + 1)) +
          '</span><span>' +
          (i === lastChapter ? finalTitle : esc(C[i + 1].name)) +
          '<small>' +
          score(i + 1) +
          '</small></span></button>',
      )
      .join('')
  const focus = document.activeElement
  const prior = $('list').contains?.(focus) && focus.getAttribute('onclick')
  $('list').innerHTML = list
  if (prior)
    Array.from($('list').querySelectorAll('button'))
      .find((b) => b.getAttribute('onclick') === prior)
      ?.focus({ preventScroll: true })
  if (tab === 0 && $('list').querySelector('.active') && previous !== cur().ch)
    $('list').querySelector('.active').scrollIntoView({ block: 'nearest' })
  previous = cur().ch
}
function score(ch) {
  const r = S.tests[ch] || []
  return r.length === 4
    ? r.filter((x) => x.ok && !x.coached && !x.offline).length + ' / 4 independently'
    : r.length
      ? 'Resume · ' + r.length + ' of 4'
      : '4 challenges'
}
function sourceLabel(p) {
  return book.code ? 'Source · L' + book.refs[p].line : 'PDF · ' + p
}
function stats() {
  const pct = progress(0, A.length),
    i = dayOf(S.i),
    n = due().length
  $('totals').innerHTML =
    '<div class="row"><span>' +
    pct +
    '% heard</span><span>' +
    C.slice(1).filter((c, j) => S.tests[j + 1]?.length === 4).length +
    ' / ' +
    lastChapter +
    ' tested</span></div><span class="meter"><i style="width:' +
    pct +
    '%"></i></span>'
  $('week').innerHTML =
    '<b>Day ' +
    (i + 1) +
    ' of ' +
    dayCount +
    '</b><span class="strip">' +
    days
      .slice(0, -1)
      .map(
        (v, j) =>
          '<i class="' + (progress(v, days[j + 1]) === 100 ? 'done' : i === j ? 'today' : '') + '"></i>',
      )
      .join('') +
    '</span>' +
    icon('down', 14)
  $('due').innerHTML = n ? n + ' due for review' : ''
  $('pdf').innerHTML = icon('book', 17) + ' ' + sourceLabel(cur().p)
  $('returnBtn').hidden = !S.returnTo
  if (S.returnTo) $('returnBtn').innerHTML = '↶ &nbsp; ' + (book.code ? 'Return' : 'p. ' + A[S.returnTo.i].p)
  $('speed').textContent = S.rate + '×'
  $('timer').innerHTML =
    icon('clock', 20) + (alarm ? Math.max(0, Math.ceil((alarm - Date.now()) / 60000)) + 'm' : '')
  $('save').innerHTML = icon('save', 21, !!S.marks[S.i])
  window.lessonStats?.() // lesson.js: the card that offers an animated lesson of this part
}
function bookComplete() {
  return tests.slice(1).every((qs, i) => S.tests[i + 1]?.length === qs.length) && A.every((_, i) => S.seen[i])
}
function atFinalReview() {
  return S.i === A.length - 1 && S.tests[lastChapter]?.length === tests[lastChapter].length
}
function atBookEnd() {
  return atFinalReview() && S.tests[finalTest]?.length === tests[finalTest].length
}
function draw() {
  const q = cur(),
    note = listeningNote(S.i),
    c = C[q.ch],
    stops = stopIds.filter((i) => A[i].ch === q.ch)
  const tag = q.ch ? 'Chapter ' + pad(q.ch) : 'Opening',
    next = stopIds.find((i) => i > S.i)
  $('stage').scrollTop = 0
  if (book.code) return drawCode(q, c, tag)
  if (q.focus || q.scan || note?.image) {
    let imgs = q.fig ? '<img alt="' + esc(q.title) + '" src="figures/' + q.fig + '.png">' : ''
    if (!q.focus) imgs = '<img alt="Original figure" src="pages/' + q.p + '.webp">'
    const crops = q.crops || [],
      part = crops.length === 1 && region(S.i)
    if (part) imgs += cutOut('pages/' + q.p + '.webp', part, q.title)
    else for (let j = 0; j < crops.length; j++)
      imgs +=
        '<img id="crop' +
        j +
        '" alt="PDF excerpt from page ' +
        q.crops[j][0] +
        '" src="' +
        (book.title ? 'pages/' + q.crops[j][0] : 'excerpts/' + q.crops[j][0] + '-' + q.crops[j][1]) +
        '.webp">'
    $('stage').innerHTML =
      '<div class="stop"><div class="row"><div><div class="label">' +
      (q.focus ? 'Visual pause' : note ? 'Figure description' : 'Scan · OCR') + ' · PDF ' +
      q.p +
      '</div><h2>' +
      esc(q.title || q.sec) +
      '</h2></div><div class="row stop-actions">' +
      (note ? btn('Hear explanation', 'restart()') : '') +
      (note?.excerpt || q.excerpt ? btn('Read example', 'readExample()') : '') +
      (labName() ? btn('Try the math', 'lab()', 'solid') : '') +
      '<button class="ghost" id="zoom" aria-pressed="false" onclick="toggleZoom()">Zoom in</button><button class="ghost" onclick="page()">Full page ↗</button></div></div><p>' +
      esc(q.focus || note?.t || q.t) + '</p>' +
      (q.focus && note ? '<details><summary>Spoken explanation</summary>' + esc(note.t) + '</details>' : '') +
      '<div class="gallery ' +
      (crops.length > 1 || (q.fig && crops.length) ? 'multi' : '') +
      '" onclick="toggleZoom()">' +
      imgs +
      '</div></div>'
  } else {
    const finished = atBookEnd(),
      final = atFinalReview()
    const title = finished
      ? bookComplete()
        ? 'Book complete'
        : 'Final review complete'
      : final
        ? finalTitle
        : q.quiz
          ? 'Field test'
          : c.name
    const opening = S.i === 0
    $('stage').innerHTML =
      '<div class="hero">' +
      landscape +
      '<div class="cover"><img alt="Book cover" src="figures/1.png"></div><div class="meta"><div class="label">' +
      tag +
      '</div><h1 class="' +
      (title.length > 23 ? 'long' : '') +
      '">' +
      esc(title) +
      '</h1><p>' +
      mins((sec[end(q.ch)] - sec[c.at]) / S.rate) +
      ' audio' +
      (stops.length
        ? ' &nbsp; · &nbsp; ' + stops.length + ' visual stop' + (stops.length === 1 ? '' : 's')
        : '') +
      '</p></div></div><div class="reading"><div class="label">' +
      (finished
        ? 'Your progress'
        : final
          ? 'Final challenge'
          : q.quiz
            ? 'Recall from memory'
            : opening
              ? 'Listen for this'
              : esc(q.sec)) +
      '</div><p class="' +
      (q.t.length > 135 ? 'small' : '') +
      '">' +
      esc(
        finished
          ? bookComplete()
            ? 'All chapters and the final review are complete.'
            : 'View progress to find unfinished passages or tests.'
          : final
            ? score(finalTest)
            : opening && book.title
              ? q.t
              : opening
                ? 'How do you know whether an AI application actually works?'
                : q.quiz
                  ? c.name
                  : note?.t || q.t,
      ) +
      '</p>' +
      (opening
        ? '<div class="context">Listen hands-free. I’ll tell you when to look and wait for you to continue.</div>'
        : '') +
      '</div>'
  }
  $('trackName').textContent = tag + '  ·  PDF ' + q.p
  $('nextLook').innerHTML =
    icon('eye', 16) + (next !== undefined ? 'Next visual · p. ' + A[next].p : 'All visuals')
  $('nextLook').hidden = !stopIds.length
  $('seek').min = c.at
  $('seek').max = end(q.ch) - 1
  stats()
  side()
  controls()
  tick()
}
function controls() {
  const q = cur(),
    wait = S.wait && !playing
  let label = playing
    ? 'Pause'
    : atBookEnd()
      ? 'Progress'
      : atFinalReview()
        ? 'Final review'
        : q.quiz
          ? 'Take test'
          : wait && q.focus
            ? 'Continue'
            : S.i === 0 && !S.at && !S.seen[0]
              ? 'Start listening'
              : 'Play'
  $('play').innerHTML =
    icon(playing ? 'pause' : 'play', 25, true) + (label === 'Play' || playing ? '' : label)
  $('play').setAttribute('aria-label', label)
  $('hint').textContent = atBookEnd()
    ? 'Space to view progress   ·   Select a chapter to revisit it'
    : q.quiz
      ? 'Space to open the test   ·   Choose Hear question for audio'
      : loading
        ? 'Preparing local narration…'
        : q.focus && !playing
          ? book.code
            ? 'P for source   ·   R to hear the cue   ·   Space to continue'
            : 'Click to zoom   ·   R to hear the cue   ·   Space to continue'
          : playing
            ? 'Space to pause   ·   ←  →  passages   ·   B to save'
            : S.i || S.at
              ? 'Space to resume   ·   R to replay'
              : 'Space to play   ·   B to bookmark'
}
function tick() {
  const q = cur(),
    c = C[q.ch]
  let fraction = atBookEnd()
    ? 1
    : loaded === S.i && isFinite(au.duration) && au.duration
      ? au.currentTime / au.duration
      : 0
  const pos = sec[S.i] - sec[c.at] + fraction * (sec[S.i + 1] - sec[S.i]),
    total = sec[end(q.ch)] - sec[c.at]
  if (!dragging) {
    $('seek').value = S.i
    $('seek').style.setProperty('--pos', (100 * pos) / total + '%')
  }
  $('elapsed').textContent = '≈ ' + time(pos / S.rate)
  $('left').textContent = atBookEnd()
    ? book.code
      ? 'End of tour'
      : 'End of book'
    : mins((total - pos) / S.rate) + ' left in ' + (q.ch ? 'chapter' : book.code ? 'orientation' : 'preface')
}
// ---- Reading aloud
//
// Heart, the neural voice, plays recordings. The app makes them a few passages ahead: warm() asks, ready()
// answers. A Mac voice speaks at once through sayText(). It reads a passage only if the learner chose it,
// or if Heart cannot: one passage (failures), or all of them for a while (sessionVoice).

// Ask for the recordings of this passage and the next ones, also beyond a stop, where you take your time.
function warm(from = S.i) {
  if (!bridge || !heartWanted()) return
  const ids = []
  for (let i = from; i < Math.min(A.length, from + 6); i++) {
    if (A[i].quiz) break // a test opens there, and nothing is read
    const slot = i === S.i ? activeRecording : recordingFor(i)
    if (!cached.has(slot) && heartCan(slot)) ids.push(slot)
  }
  send('warm', { ids, keys: ids.map((i) => recordings[i].id) })
}
const heartCan = (slot) => (failures.get(slot) || 0) < 2
// Whether Heart reads this one. While a Mac voice stands in for it, what exists already is still played.
const heartReads = (slot) =>
  !!bridge && heartCan(slot) && (voiceNow() === 'heart' || (heartWanted() && cached.has(slot)))
// The app: this recording exists. An older app does not name the kind.
function ready(i, kind = 'wav') {
  cached.set(i, kind)
  heartWorks()
  if (playing && loading && activeRecording === i) stream()
}
// A recording has arrived, so nobody has to stand in any more. Lessons have recordings of their own.
function heartWorks() {
  if (!heartLate) return
  heartLate = false
  sessionVoice = ''
}
// The app: Heart cannot read this one. The others are not affected.
function unspeakable(i) {
  failures.set(i, 2)
  if (playing && loading && activeRecording === i) start()
}
// Heart does not work, or not in time. `chosen` is true when the learner does not want to wait for it.
// Otherwise a Mac voice stands in until the next recording is ready. Should Heart fail again before
// that, asking once more for every passage would only waste time.
function fallback(chosen = false) {
  if (!heartWanted()) return
  heartLate = !chosen && !sessionVoice
  sessionVoice = 'system'
  toast(
    chosen
      ? 'Using Mac voice for this session. Your narrator preference is unchanged.'
      : heartLate
        ? 'Heart isn’t ready. A Mac voice reads until it is.'
        : 'Heart isn’t working. A Mac voice reads now. To try again, open Audio settings and choose Retry Heart.',
  )
  if (playing && loading) start()
  window.lessonVoiceChanged?.() // lesson.js: a lesson may be waiting for the same voice
}
function stopSpeech() {
  spokenCallback = null
  send('stop')
  if (!bridge) window.speechSynthesis?.cancel()
}
// The Mac voice for text that has no recording. Beside Heart it is the best one installed.
function macVoice() {
  if (S.voice !== 'heart') return S.voice
  const good = (window.localVoices || []).filter((v) => v.lang === 'en-US' && /premium|enhanced/.test(v.id))
  return (good.find((v) => v.id.includes('premium')) || good[0])?.id || ''
}
function sayText(t, cb) {
  stopSpeech()
  let token = ++gen
  spokenCallback = cb
  if (bridge) send('speak', { t, token, voice: macVoice(), rate: S.rate })
  else if (window.speechSynthesis) {
    let u = new SpeechSynthesisUtterance(t)
    u.lang = 'en-US'
    u.rate = S.rate
    u.onend = () => spoken(token)
    u.onerror = (e) => {
      // Stopping it on purpose arrives here too.
      if (gen === token && !['interrupted', 'canceled'].includes(e?.error)) {
        pause()
        toast('Speech unavailable. Open Cadence.app.')
      }
    }
    speechSynthesis.speak(u)
  }
}
function spoken(token) {
  if (token === gen) {
    const f = spokenCallback
    spokenCallback = null
    f?.()
  }
}
function quiet() {
  ++gen
  playing = loading = false
  clearTimeout(watchdog)
  clearTimeout(offerTimer)
  clearTimeout(breath)
  $('voiceOffer').hidden = true
  au.onended = au.onerror = null
  au.pause()
  stopSpeech()
}
function pause() {
  // A media key. While the course plays no lesson is open.
  if (!playing && window.lessonMedia?.('pause')) return
  const place = playing && !loading && loaded === S.i
  quiet()
  if (place && au.currentTime > 0) S.at = au.currentTime
  save()
  controls()
  send('playing', { active: false, title: cur().sec })
}
// The app calls this when another Cadence window starts to speak. Two voices at once help nobody.
function quietForOtherWindow() {
  if (playing) pause()
  // A lesson that waits for an answer is silent already, and Space there would move it on.
  const lesson = typeof L === 'undefined' ? null : L.play
  if (lesson?.playing && !lesson.wait) lessonToggle()
  else if (lesson?.exact) lessonHush() // its exact details, which are read while the lesson is paused
  // A page or a question that is being read aloud is none of these.
  stopSpeech()
}
function openTest() {
  S.wait = true
  S.at = 0
  loaded = -1
  // A test taken early from the sidebar leaves this stop unheard, and the course unfinished.
  const { quiz, ch } = cur()
  if (quiz && S.tests[ch]?.length === tests[ch].length) {
    S.seen[S.i] = true
    save()
  }
  if (atBookEnd()) return week()
  if (quiz && !atFinalReview()) warm(S.i + 1) // the next chapter, while this one is tested
  test(atFinalReview() ? finalTest : cur().ch)
}
function start() {
  if (cur().quiz) return openTest()
  quiet()
  activeRecording = recordingFor(S.i)
  const { id, t } = recordings[activeRecording]
  const heart = heartReads(activeRecording)
  if (activeRecording !== S.i && heart) S.recording = id
  else delete S.recording
  S.start ??= today()
  playing = true
  S.wait = false
  saveSoon()
  send('playing', { active: true, title: cur().sec })
  send('speaking') // pauses the other windows
  if (heart) {
    loading = true
    if (cached.has(activeRecording)) stream()
    else waitForRecording()
  } else {
    S.at = 0
    loaded = -1
    // Nothing but signs, such as “}”. Heart cannot read that, and a Mac voice would only say their names.
    if (!/[\p{L}\p{N}]/u.test(t)) return finish()
    if (voiceNow() === 'heart' && bridge) toast('Heart can’t read this passage, so a Mac voice does.')
    sayText(t, finish)
  }
  warm()
  controls()
}
function waitForRecording() {
  offerTimer = setTimeout(() => {
    $('voiceOffer').hidden = false
    $('voiceOffer').innerHTML =
      'Still preparing Heart. <button onclick="fallback(true)">Use Mac voice now</button>'
    // The voice worker ends when it has had nothing to do for a while. A request that reached it just then
    // is lost. Asking twice does no harm.
    offerTimer = setTimeout(warm, 9000)
  }, 3000)
  watchdog = setTimeout(fallback, 40000)
}
// Put a recording into the audio element. One that is there already goes on at once after a pause.
function load(slot) {
  const file = 'audio/' + recordings[slot].id + '.' + cached.get(slot)
  if (au.error || au.getAttribute?.('src') !== file) au.src = file
  au.playbackRate = au.defaultPlaybackRate = S.rate // a new file begins with the default one
}
function stream() {
  clearTimeout(watchdog)
  clearTimeout(offerTimer)
  $('voiceOffer').hidden = true
  const g = ++gen,
    slot = activeRecording
  loading = false
  loaded = S.i
  au.onended = () => {
    if (gen === g) finish()
  }
  const fail = (error) => {
    // Something outside the page paused it while it started, which is no fault of the file. See au.onpause.
    if (gen !== g || error?.name === 'AbortError') return
    // The file is damaged, or a smaller one has replaced it. Ask the app once more, which looks again.
    cached.delete(slot)
    failures.set(slot, (failures.get(slot) || 0) + 1)
    start()
  }
  au.onerror = fail
  load(slot)
  if (au.currentTime !== S.at) au.currentTime = S.at
  au.play()
    .then(() => {
      if (g === gen) au.playbackRate = S.rate
    })
    .catch(fail)
  controls()
}
function finish() {
  const q = cur()
  quiet()
  S.at = 0
  loaded = -1
  if (q.quiz) return openTest()
  if (q.focus) {
    S.wait = true
    pause()
    return
  }
  advance(true)
}
// Recordings have no silence of their own. Without a breath the next section would begin sooner than the
// next sentence does. In milliseconds at normal speed.
function breathAfter(q, next) {
  if (next.quiz) return 0
  if (next.ch !== q.ch || next.sec !== q.sec) return 800
  // A long sentence can be split over two passages.
  const split = !/[.!?:;…]["'”’)\]]*\s*$/.test(q.t) && /^[a-z]/.test(next.t)
  return split ? 0 : 300
}
// Go on with the next passage: because you want to, or because this one has been read to its end.
function advance(read = false) {
  const q = cur(),
    d = dayOf(S.i)
  S.seen[S.i] = true
  if (S.i === A.length - 1) {
    S.wait = true
    save()
    draw()
    return openTest()
  }
  S.i++
  S.at = 0
  S.wait = false
  loaded = -1
  save()
  draw()
  if (dayOf(S.i) !== d) {
    pause()
    week(true)
    sayText(
      'You reached the end of day ' +
        (d + 1) +
        '. Take a break. What did you learn and how could you apply it?',
    )
    return
  }
  const ms = read ? breathAfter(q, cur()) : 0
  if (!ms) return start()
  // Still playing for the listener, so that Space pauses here too. The next file loads meanwhile.
  playing = true
  const slot = recordingFor(S.i)
  if (cached.has(slot) && heartReads(slot)) load(slot)
  controls()
  breath = setTimeout(start, ms / S.rate)
}
// Media keys and headphone buttons, through the app. An open lesson takes them first (lesson.js).
function remotePlay() {
  if (window.lessonMedia?.('play') || playing || dlg.open) return
  toggle()
}
function toggle() {
  if (window.lessonMedia?.('toggle') || dlg.open) return
  if (playing) return pause()
  if (S.wait && cur().focus) return advance()
  start()
}
function restart() {
  if (!dlg.open) {
    S.at = 0
    start()
  }
}
function jump(i, go = false) {
  if (dlg.open) closePanel()
  if (Math.abs(i - S.i) > 1) S.returnTo = { i: S.i, at: S.at, wait: S.wait, recording: S.recording }
  quiet()
  loaded = -1
  S.i = clamp(Number(i), 0, A.length - 1)
  S.at = 0
  S.wait = !!(cur().focus || cur().quiz) && !go
  save()
  draw()
  if (go) start()
  else send('playing', { active: false, title: cur().sec })
}
function step(n) {
  if (!dlg.open) jump(S.i + n, playing)
  else if (typeof L !== 'undefined' && L.play && L.view === 'player') lessonStep(n) // a headphone button
}
function mark() {
  if (S.marks[S.i]) {
    delete S.marks[S.i]
    toast('Bookmark removed')
  } else {
    S.marks[S.i] = true
    toast('Saved to bookmarks')
  }
  save()
  stats()
  side()
}
au.ontimeupdate = () => {
  if (!playing || loaded !== S.i) return
  S.at = au.currentTime
  if (au.playbackRate !== S.rate) au.playbackRate = S.rate // changed while it plays
  saveSoon()
  tick()
}
// Sleep, a headset that is taken off and the Mac's own media controls pause or start the recording without
// asking the page. Then do here what its buttons would have done. One press of a key can reach both the
// app and this element, so let things settle first.
au.onpause = au.onplay = () =>
  setTimeout(() => {
    if (playing && !loading && loaded === S.i && au.paused && !au.ended) pause()
    else if (!playing && !au.paused) {
      au.pause()
      remotePlay()
    }
  }, 250)
$('seek').oninput = (e) => {
  dragging = true
  let i = +e.target.value
  $('elapsed').textContent = sourceLabel(A[i].p) + ' · ' + A[i].sec
  e.target.style.setProperty('--pos', (100 * (i - e.target.min)) / (e.target.max - e.target.min) + '%')
}
$('seek').onchange = (e) => {
  dragging = false
  jump(+e.target.value, playing)
}

function returnToPlace() {
  const target = S.returnTo
  if (!target) return
  quiet()
  loaded = -1
  delete S.recording
  Object.assign(S, target)
  delete S.returnTo
  save()
  draw()
}
