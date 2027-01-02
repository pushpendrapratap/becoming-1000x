// Everything inside the dialog: page viewer, contents, search, notes, listening plan, settings,
// multiple-choice tests, spaced review and the math labs. Spoken answers continue in oral.js.
// `wide` is true for the wide dialog, or 'theater' for the lesson player, which fills the window.
function panel(title, html, wide = false, readOnly = false, lessonView) {
  window.lessonClosed?.(lessonView) // lesson.js: a lesson that this panel replaces must stop speaking
  // Browsing coverage should not write new defaults into an older progress file.
  if (readOnly && !playing && !loading) quiet()
  else pause()
  const pressed = focusedAction()
  dlg.classList.toggle('wide', wide === true)
  dlg.classList.toggle('theater', wide === 'theater')
  dlg.setAttribute('aria-label', title)
  $('panel').innerHTML =
    '<div class="row"><div class="label">' +
    esc(title) +
    '</div><button class="close" aria-label="Close" onclick="closePanel()">×</button></div>' +
    html
  if (!dlg.open) dlg.showModal()
  else {
    // The content with the focus is gone. Go on at the same button, or at the beginning of what is new.
    const same = pressed && Array.from($('panel').querySelectorAll(STEADY)).find((b) => actOf(b) === pressed)
    if (same && !same.disabled) same.focus({ preventScroll: true })
    else focusText($('panel').querySelector?.('.label'))
  }
  if (saveIssue) showSaveIssue()
  dlg.scrollTop = 0
  if (timeIsUp) endSitting()
}
// What may be in the next panel again and then do the same, such as “next page” or a speed. An answer may
// not: in the next question, the same place is a different answer.
const STEADY = 'button:not(.answer),select'
const actOf = (control) => control.getAttribute('onclick') || control.getAttribute('onchange')
function focusedAction() {
  const focus = document.activeElement
  return $('panel').contains?.(focus) && focus.matches(STEADY) ? actOf(focus) : null
}
/** Put the keyboard, and with it VoiceOver, at the beginning of a text. It is no button, so it gets no ring. */
function focusText(element) {
  if (!element) return
  element.tabIndex = -1
  element.style.outline = 'none'
  element.focus({ preventScroll: true })
}
function closePanel() {
  window.lessonClosed?.()
  cancelOral()
  quiet()
  dlg.close()
  if (saveIssue) showSaveIssue()
  draw()
  if (timeIsUp) endSitting()
}
dlg.oncancel = (e) => {
  e.preventDefault()
  closePanel()
}
const btn = (s, act, cls = 'ghost') => '<button class="' + cls + '" onclick="' + act + '">' + s + '</button>'
const line = (s, detail, act) =>
  btn('<span>' + esc(s) + '</span><span>' + esc(detail) + '</span>', act, 'line')
/** ‹ and ›. The arrow keys press them, so they work wherever these buttons are, and nowhere else. */
function turnButtons(what, act, first = false, last = false) {
  const turn = (n, sign, word, key, off) =>
    '<button class="ghost ' + (n < 0 ? 'turnBack' : 'turnOn') + '" aria-label="' + word + what + '" title="' + word + what +
    '  ' + key + '" onclick="' + act(n) + '"' + (off ? ' disabled' : '') + '>' + sign + '</button>'
  return { back: turn(-1, '‹', 'Previous ', '←', first), on: turn(1, '›', 'Next ', '→', last) }
}
const enlargeButton = '<button class="ghost" id="enlarge" aria-pressed="false" onclick="enlarge()">Zoom in</button>'
/** Enlarge the page or the figure: with its button, or with a click on the picture. */
function enlarge() {
  const large = $('panel').querySelector('.pdfpage,.gallery').classList.toggle('zoom')
  $('enlarge').setAttribute('aria-pressed', String(large))
  $('enlarge').textContent = large ? 'Zoom out' : 'Zoom in'
}
let pageNo = 1,
  returnPage = null
function readExample() {
  const text = listeningNote(S.i)?.excerpt || cur().excerpt
  panel('Source excerpt · PDF ' + cur().p,
    '<div class="actions">' + btn('Read again', 'readExample()') + btn('Stop', 'stopSpeech()') +
    '</div><p style="white-space:pre-wrap;overflow-wrap:anywhere">' + esc(text) + '</p>', true, true)
  sayText(text)
}
function pageReading(p) {
  const descriptions = []
  for (const slot of alternatives.values()) {
    const track = recordings[slot]
    if (track.p === p && track.image) descriptions.push(track.t)
  }
  return descriptions.length ? descriptions.join(' ') : pageText[p]
}
function page(p = cur().p, back = null) {
  if (book.code) return codeSource(p, back)
  pageNo = clamp(Number(p) || 1, 1, pageCount)
  returnPage = back
  const turn = turnButtons('page', (n) => 'page(pageNo' + (n < 0 ? '-' : '+') + '1,returnPage)')
  panel(
    'Original PDF · ' + pageNo + ' of ' + pageCount,
    '<div class="row" style="margin:2px 0 10px"><div class="row">' +
      turn.back +
      '<input type="number" aria-label="Page" min="1" max="' +
      pageCount +
      '"  value="' +
      pageNo +
      '" onchange="page(this.value,returnPage)">' +
      turn.on +
      '</div><div class="row">' +
      (back ? btn('‹ Back', 'returnPage()') : '') +
      enlargeButton +
      (pageReading(pageNo) ? btn(icon('sound', 16) + ' Read page', 'sayText(pageReading(pageNo))') : '') +
      btn('Stop', 'stopSpeech()') +
      (bridge ? btn('Share', 'shareMoment()') : '') +
      (bridge
        ? btn('Open PDF ↗', "send('pdf')")
        : '<a href="' + pdfFile + '"  target="_blank">Open PDF</a>') +
      '</div></div><div class="pdfpage" onclick="enlarge()"><img alt="Page ' +
      pageNo +
      '" src="pages/' +
      pageNo +
      '.webp"></div>',
    true,
    true,
  )
}
/** `today` is true when this page was opened from Today (today.js), which then has a way back. */
function chapter(ch, today = false) {
  if (book.code) return codeChapter(ch)
  const c = C[ch],
    count = stopIds.filter((i) => A[i].ch === ch).length
  let body =
    '<h2>' +
    esc(c.name) +
    '</h2><p class="summary">PDF ' +
    c.page +
    '–' +
    A[end(ch) - 1].p +
    ' · ' +
    mins((sec[end(ch)] - sec[c.at]) / S.rate) +
    ' audio · ' +
    count +
    ' visual stops</p>' +
    (window.Today?.rows(ch) ?? '') +
    '<div class="actions">' +
    (today ? btn('‹ Today', 'Today.open()') : '') +
    btn('Play from start', 'jump(' + c.at + ',true)') +
    btn('Visuals', 'looks(' + ch + ')') +
    '</div>'
  let missed = A.findIndex((x, i) => x.ch === ch && !S.seen[i])
  if (missed > c.at || (missed === c.at && S.i > missed))
    body += line('First unheard passage', 'p. ' + A[missed].p, 'jump(' + missed + ')')
  body += '<h3>Sections</h3>'
  let prev = ''
  for (let i = c.at; i < end(ch); i++) {
    const x = A[i]
    if (!x.quiz && x.sec !== prev) {
      body += line(x.sec, 'p. ' + x.p, 'jump(' + i + ')')
      prev = x.sec
    }
  }
  panel(ch ? 'Chapter ' + ch : 'Opening', body)
}
function looks(ch = -1) {
  if (book.code) return codeStops(ch)
  if (!stopIds.length)
    return panel(
      'Visual library',
      '<h2>No visual stops</h2><p>This book is read from beginning to end without one. You can still look at every page.</p><div class="actions">' +
        btn('Close', 'closePanel()') + btn('Open page ' + cur().p, 'page()', 'solid') + '</div>',
    )
  region(S.i) // has the outlines of all figures read by the time one is chosen
  let ids = stopIds.filter((i) => ch === -1 || A[i].ch === ch)
  const first = ids.find((i) => i > S.i)
  panel(
    'Visual library',
    '<h2>' +
      (ch === -1 ? 'All visual stops' : esc(C[ch].name)) +
      '</h2><p class="summary">Preview any diagram, calculation or example without losing your place.</p>' +
      (ids.length ? '' : line('Browse all visuals', stopIds.length + ' stops', 'looks()')) +
      ids
        .map(
          (i) =>
            '<button id="look' +
            i +
            '" class="line" onclick="preview(' +
            i +
            ')"><span>' +
            (S.seen[i] ? '✓ ' : '') +
            esc(A[i].title) +
            '</span><span>' +
            (first === i ? 'Up next · ' : '') +
            'p. ' +
            A[i].p +
            '</span></button>',
        )
        .join(''),
  )
  if (first !== undefined) $('look' + first).scrollIntoView({ block: 'nearest' })
}
let previewed = -1
function preview(i) {
  previewed = i
  const q = A[i],
    crops = q.crops || [],
    at = stopIds.indexOf(i),
    part = crops.length === 1 && region(i), // only the figure, as on the main screen
    turn = turnButtons('visual', (n) => 'nextPreview(' + n + ')', at < 1, at === stopIds.length - 1)
  panel(
    'Visual preview · p. ' + q.p,
    '<h2>' +
      esc(q.title) +
      '</h2><p class="explain">' +
      esc(q.focus) +
      '</p><div class="actions">' +
      btn('‹ All visuals', 'looks()') +
      '<span>' + turn.back + ' ' + turn.on + '</span>' +
      enlargeButton +
      btn('Full page', 'page(' + q.p + ',()=>preview(' + i + '))') +
      btn('Play from here', 'jump(' + i + ',true)', 'solid') +
      '</div><div class="gallery' + (part ? '' : ' multi') + '" style="max-height:56vh;margin-top:20px" onclick="enlarge()">' +
      (q.fig ? '<img src="figures/' + q.fig + '.png" alt="Figure">' : '') +
      (part
        ? cutOut('pages/' + q.p + '.webp', part, q.title)
        : crops.map(([n]) => '<img src="pages/' + n + '.webp" alt="Page ' + n + '">').join('')) +
      '</div>',
    true,
  )
}
function nextPreview(n) {
  preview(stopIds[stopIds.indexOf(previewed) + n])
}

// ---- Search, for books. A repository has one of its own, for files: explore() in codebase.js.

const MOST_FOUND = 30
let sought = '' // the last search, so that its next result is one key away
/** Every place with all of these words: {rank, act, title, text, p, ch}, and `lit`, which marks them.
    Headings and figures come first, then what is read aloud. Last come pages that have the words only in
    code, in a table or in a picture, which nobody reads aloud. */
function findPlaces(wanted) {
  // People type a straight apostrophe, and books are printed with a curved one.
  const words = wanted.split(/\s+/).map((word) => word.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&').replace(/['’]/g, "['’]"))
  const each = words.map((word) => RegExp(word, 'i')),
    any = RegExp('(' + words.join('|') + ')', 'i'),
    together = RegExp(words.join('\\s+'), 'i')
  const has = (text) => !!text && each.every((word) => word.test(text))
  const places = [],
    pages = new Set()
  let section
  A.forEach((q, i) => {
    if (q.quiz) return
    const begins = q.sec !== section
    section = q.sec
    const title = has(q.title) ? q.title : begins && has(q.sec) ? q.sec : ''
    if (!title && !has(q.t)) return
    pages.add(q.p)
    places.push({ rank: title ? 0 : together.test(q.t) ? 1 : 2, act: 'jump(' + i + ')', title: title || q.sec, text: q.t, p: q.p, ch: q.ch })
  })
  for (let p = 1; p <= pageCount; p++)
    if (!pages.has(p) && has(pageText[p]))
      places.push({ rank: 3, act: 'page(' + p + ',search)', title: 'On the page', text: pageText[p], p, ch: C.findLastIndex((c) => c.page <= p) })
  const lit = (text) => text.split(any).map((part, k) => (k % 2 ? '<mark>' + esc(part) + '</mark>' : esc(part))).join('')
  /** The words around the first place where they stand together, or else around the first of them. */
  const around = (text) => {
    const at = Math.max(0, text.search(together.test(text) ? together : any)),
      from = at > 70 ? text.indexOf(' ', at - 60) + 1 : 0,
      piece = text.slice(from, from + 170)
    return (from ? '… ' : '') + lit(from + 170 < text.length ? piece.replace(/\s+\S*$/, '') : piece) + (from + 170 < text.length ? ' …' : '')
  }
  return { places: places.sort((a, b) => a.rank - b.rank), lit, around }
}
function search() {
  if (book.code) return explore()
  panel(
    'Search',
    '<div onkeydown="walkFound(event)"><input id="sought" type="search" aria-label="Search the book" placeholder="Words from anywhere in the book" value="' +
      esc(sought) +
      '" oninput="showFound()"><p class="summary" id="foundCount" role="status"></p><div id="found"></div></div>',
  )
  showFound()
  $('sought').focus?.()
  $('sought').select?.()
}
function showFound() {
  sought = $('sought').value ?? sought
  // Words that stand together come first anyway, so quotation marks around a phrase add nothing.
  const wanted = sought.replace(/["“”]/g, ' ').trim(),
    enough = wanted.length > 1,
    { places, lit, around } = enough ? findPlaces(wanted) : { places: [] }
  $('foundCount').textContent = !enough
    ? 'Headings, everything that is read aloud, and the code and tables on the pages.'
    : !places.length
      ? 'Nothing found. Try one word, or only its beginning.'
      : places.length > MOST_FOUND
        ? places.length + ' places. The first ' + MOST_FOUND + ' are here, and one more word narrows it down.'
        : places.length + (places.length === 1 ? ' place' : ' places')
  $('found').innerHTML = places
    .slice(0, MOST_FOUND)
    .map(({ act, title, text, p, ch }) =>
      btn('<span><b>' + lit(title) + '</b><small>' + around(text) + '</small></span><span>' + (ch > 0 ? 'Chapter ' + ch + ' · ' : '') + 'p. ' + p + '</span>',
        act, 'line place'),
    )
    .join('')
}
/** Return opens the first place. The arrow keys walk through them. */
function walkFound(e) {
  const list = Array.from($('found').querySelectorAll('button')),
    at = list.indexOf(document.activeElement)
  if (e.key === 'Enter' && at < 0 && !e.isComposing) list[0]?.click()
  else if (e.key === 'ArrowDown') list[at + 1]?.focus()
  else if (e.key === 'ArrowUp' && at >= 0) (list[at - 1] ?? $('sought')).focus()
  else return
  e.preventDefault()
}

// ---- Notes: S.notes[<passage>] is what you wrote about it.

let noted = 0 // the passage of the note that is open
function openNote(i = S.i) {
  noted = i
  const others = Object.keys(S.notes).filter((k) => A[k] && Number(k) !== i) // older files may hold other things
  panel(
    'Note · ' + sourceLabel(A[i].p),
    '<p class="noteAbout">' + esc(A[i].title || A[i].t) + '</p>' +
      '<textarea id="noteText" aria-label="Your note" placeholder="What do you want to remember about this? Your own words work best." oninput="keepNote()">' +
      esc(S.notes[i]) + '</textarea>' +
      '<div class="actions">' +
      (i === S.i ? '<span class="summary">Saved as you write</span>' : btn('Go to this passage', 'jump(' + i + ')')) +
      btn('Done', 'closePanel()', 'solid') + '</div>' +
      (others.length
        ? '<h3>Your other notes</h3>' + others.map((k) => line(String(S.notes[k]).slice(0, 160), sourceLabel(A[k].p), 'openNote(' + k + ')')).join('')
        : ''),
  )
  const field = $('noteText')
  field.focus?.()
  field.setSelectionRange?.(field.value.length, field.value.length) // go on writing at the end
}
function keepNote() {
  const text = $('noteText').value
  if (text.trim()) S.notes[noted] = text
  else delete S.notes[noted]
  saveSoon(1500)
}
/** Filled when this passage has a note, like the bookmark beside it. */
function drawNoteButton() {
  $('noteBtn').innerHTML = icon('note', 21, !!S.notes[S.i])
  $('noteBtn').setAttribute('aria-label', S.notes[S.i] ? 'Read your note' : 'Write a note')
}
// Editions keep their own index.html, so the buttons for the first two are put into it here.
Object.assign(glyphs, {
  search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M15.3 15.3 20.5 20.5',
  note: 'M5 3.5h14V15l-5.5 5.5H5ZM19 15h-5.5v5.5M8.5 8h7M8.5 12h4',
  spark: 'M12 3l2.3 6.7L21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3Z',
})
$('save').insertAdjacentHTML('beforebegin', '<button id="noteBtn" onclick="openNote()" title="Note  N"></button>')
if (!book.code)
  $('pdf').insertAdjacentHTML('afterend',
    '<button id="searchBtn" onclick="search()" aria-label="Search the book" title="Search  /">' + icon('search', 17) + '</button>')
/** A long sitting reads better in hours: "3 h 10 min". Short ones stay in minutes, as everywhere else. */
function sittingTime(seconds) {
  const minutes = Math.ceil(seconds / 60)
  return minutes > 90 ? Math.floor(minutes / 60) + ' h ' + (minutes % 60) + ' min' : mins(seconds)
}
function week(boundary = false) {
  if (book.code) return codePlan(boundary)
  let remaining = 0,
    unfinished = 0,
    first = -1
  let lines = days
    .slice(0, -1)
    .map((v, j) => {
      const e = days[j + 1],
        portion = A.slice(v, e),
        vis = portion.filter((x) => x.focus).length,
        quiz = portion.filter((x) => x.quiz).length
      const per = progress(v, e),
        t = mins((sec[e] - sec[v]) / S.rate)
      let missed = -1
      for (let k = v; k < e; k++)
        if (!S.seen[k]) {
          if (missed < 0) missed = k
          if (first < 0) first = k
          remaining += (A[k].w * 60) / 145 / S.rate + (A[k].focus ? 60 : A[k].quiz ? 300 : 0)
        }
      if (missed >= 0) unfinished++
      return (
        '<button class="line route" onclick="jump(' +
        (missed < 0 ? v : missed) +
        ')"><span class="badge">' +
        (j + 1) +
        '</span><span>pp. ' +
        A[v].p +
        '–' +
        A[e - 1].p +
        ' &nbsp; · &nbsp; ' +
        t +
        ' audio<br><small style="font-weight:400">' +
        vis +
        ' visuals · ' +
        quiz +
        ' test' +
        (quiz === 1 ? '' : 's') +
        '</small></span><span>' +
        per +
        '% heard ' +
        (j === dayOf(S.i) ? ' •' : '') +
        '</span></button>'
      )
    })
    .join('')
  // Behind the plan, start again from today with one sitting a day. Dividing by the planned days that
  // are left would put the whole book into the last one, and keep it there for ever.
  const planned = dayCount - Math.max(0, today() - (S.start ?? today())),
    late = unfinished > planned,
    left = Math.max(1, planned, unfinished)
  const complete = bookComplete()
  const summary = complete
    ? 'You finished the plan, all chapter tests and the final review. Select a day to revisit it.'
    : first < 0
      ? 'All passages complete. Open Tests to finish the remaining questions.'
      : (late
          ? left + (left === 1 ? ' sitting left, about ' : ' sittings left, about ') +
            sittingTime(remaining / left) + (left === 1 ? ', ' : ' each, ')
          : sittingTime(remaining / left) + ' per day over ' + left + (left === 1 ? ' day' : ' days') +
            ' remaining, ') +
        'allowing one minute per visual and five per chapter test. Add time for reviews and the final case. Select a ' +
        (late ? 'sitting' : 'day') +
        ' to go to its first unheard passage.'
  panel(
    'Listening plan',
    '<h2>' +
      (complete ? 'Book complete' : boundary ? 'Time for a breather' : 'Your listening plan') +
      '</h2><p class="summary">' +
      summary +
      '</p>' +
      lines +
      '<div class="actions">' +
      (window.Today ? btn('‹ Today', 'Today.open()') : '') +
      (first >= 0 ? btn('First gap · p. ' + A[first].p, 'jump(' + first + ')') : '') +
      (complete || atBookEnd()
        ? btn('Done', 'closePanel()', 'solid')
        : btn('Continue listening', 'closePanel();toggle()', 'solid')) +
      '</div>',
  )
}
function settings() {
  let voices = [
    ...(bridge ? [{ name: 'Heart · neural, offline', id: 'heart' }] : []),
    { name: 'System voice', id: 'system' },
    ...(window.localVoices || []),
  ]
  panel(
    'Playback',
    '<h2>Make it yours</h2><h3>Narrator</h3><select aria-label="Narrator" onchange="sessionVoice=\'\';S.voice=this.value;S.at=0;loaded=-1;save();settings()">' +
      voices
        .map(
          (v) =>
            '<option value="' +
            esc(v.id) +
            '" ' +
            (v.id === S.voice ? 'selected' : '') +
            '>' +
            esc(v.name) +
            (v.lang ? ' · ' + v.lang : '') +
            '</option>',
        )
        .join('') +
      '</select><p class="summary" style="margin:12px 0">' +
      (sessionVoice
        ? (heartLate ? 'A Mac voice reads until Heart is ready. ' : 'Mac voice is active for this session. ') +
          btn('Retry Heart', "sessionVoice='';settings()")
        : S.voice === 'heart'
          ? 'The first play of a new passage may take a few seconds. Audio is generated and saved on this Mac.'
          : 'The system voice restarts the current passage when resumed.') +
      '</p><h3>Speed</h3><div class="choices">' +
      [0.8, 1, 1.1, 1.25, 1.4, 1.6, 1.8, 2]
        .map((v) => btn(v + '×', 'S.rate=' + v + ';save();settings()', 'ghost ' + (S.rate === v ? 'on' : '')))
        .join('') +
      '</div><p class="summary">About ' +
      mins(sec.at(-1) / dayCount / S.rate) +
      ' of audio per day at this speed.</p><div class="actions">' +
      btn('Focus timer', 'timerMenu()') +
      btn('Resume', 'closePanel();toggle()', 'solid') +
      '</div>',
  )
}
let resumeAfter = false // the timer was opened while the course was playing
function timerMenu() {
  resumeAfter = playing
  panel(
    'Focus timer',
    '<h2>One sitting</h2><p class="summary">Pause at your current position when the timer runs out. Time spent looking at visuals counts too.</p><div class="choices">' +
      [10, 20, 30, 45, 60, 0].map((v) => btn(v ? v + ' min' : 'Off', 'setTimer(' + v + ')')).join('') +
      '<h3>Tip</h3><p>After a break, press R to hear the current passage again.</p>',
  )
}
function setTimer(v) {
  clearTimeout(timeout)
  alarm = v ? Date.now() + v * 60000 : 0
  timeIsUp = false
  if (v)
    timeout = setTimeout(() => {
      alarm = 0
      endSitting()
      stats()
    }, v * 60000)
  closePanel()
  if (v) toast('Timer set for ' + v + ' minutes')
  if (resumeAfter) start()
  resumeAfter = false
}
/** The sitting is over, also in a lesson or another panel: whatever speaks stops where it is. An answer that
    is being recorded or checked is not cut off. panel() and closePanel() come back here after it. */
let timeIsUp = false
function endSitting() {
  timeIsUp = oralBusy
  if (timeIsUp) return
  quietForOtherWindow()
  toast('Focus time complete. Your place is saved.')
}
setInterval(() => {
  if (alarm) stats()
}, 15000)
function help() {
  if (book.code) return codeHelp()
  panel(
    'Cadence',
    '<h2>Eyes up on cue</h2><p>When you hear a page number, the book will wait. Inspect the visual and press Space. For multi-page examples, scroll inside the image.</p><h3>Keyboard</h3><p>Space &nbsp; Play, pause or continue<br>← / → &nbsp; Previous or next passage, page or visual<br>R &nbsp; Replay this passage or cue<br>B &nbsp; Save or remove a bookmark<br>N &nbsp; Write a note about this passage<br>P &nbsp; Show the PDF page<br>/ &nbsp; Search the book<br>Esc &nbsp; Close a panel<br>⌘+ / ⌘− &nbsp; Larger or smaller</p><h3>Remembering</h3><p>Today shows your next step and what you have seen, tried, explained and remembered. Recall asks your questions again shortly before you would forget them.</p><h3>In a lesson</h3><p>Space &nbsp; Play and pause, or go on<br>← / → &nbsp; The sentence before and after<br>↑ / ↓ &nbsp; The scene before and after<br>1 2 3 &nbsp; Choose an answer<br>M &nbsp; Voice on or off<br>C &nbsp; Text below the picture on or off<br>T &nbsp; The whole text, with a search<br>F &nbsp; Cinema: only the picture and its text<br>Return &nbsp; At the end, start what comes next<br>? &nbsp; These keys<br>Esc &nbsp; Leave the cinema, then the lesson</p><h3>What counts</h3><p class="summary">Use PDF to inspect all ' +
      pageCount +
      ' pages. Visual pauses highlight material to inspect. Only finished audio and confirmed stops count toward coverage. Tests and notes save on this Mac. Coached or deferred answers return tomorrow. The examiner checks your explanation and a new case. Use Record answer or type, then check the transcript before submitting.</p><div class="actions">' +
      btn('Visual library', 'looks()') +
      btn('Listening plan', 'week()') +
      btn('Got it', 'closePanel()', 'solid') +
      '</div>',
  )
}
// Days until a question comes back, by the number of times in a row it was answered from memory on its
// day. Each success waits about twice as long as the last, because a question that returns every week
// for ever costs time and shows nothing about next year. Recall (recall.js) uses the same steps.
const REVIEW_DAYS = [1, 3, 7, 16, 35, 90, 180]
function daysUntilReview(level) {
  return REVIEW_DAYS[clamp(Math.floor(level) || 0, 0, REVIEW_DAYS.length - 1)]
}
/** How close a question is to being forgotten. One that should have come back yesterday is nearly lost if it
    returns every day, and hardly at all if it returns twice a year, so days count in its own interval. */
function lateness(card, day = today()) {
  return (day - card.due) / daysUntilReview(card.level)
}
// ---- Better questions for an imported book

/** The tutor that wrote a test, or "" for one that was made on this Mac. */
const testTutor = (ch) => (typeof book.generated?.[ch - 1] === 'string' ? book.generated[ch - 1] : '')
const testMaker = (ch) => (testTutor(ch) ? 'Written by ' + testTutor(ch) : 'Made on this Mac')
const LEAST_TEXT = 60 // characters. A chapter with less is a title, perhaps with a picture, and has nothing to quote
/** The numbers of the tests that can get better questions: those without any answer, explanation or review
    card that no tutor has written. rewrite_tests.py leaves the others alone, too. This Mac can only do better
    than an earlier version of Cadence, or where Apple Intelligence gave no answer during the import. A tutor
    always can. */
function openTests() {
  if (!window.canRewriteQuestions || !book.generated || (book.questionRules && !lessonTutor())) return []
  const answered = Object.entries({ ...S.tests, ...S.retakes }).filter(([, answers]) => answers?.length).map(([ch]) => ch),
    discussed = Object.keys({ ...S.oral, ...S.cards }).map((key) => key.split('-')[0]),
    begun = new Set([...answered, ...discussed]),
    text = { [finalTest]: LEAST_TEXT }
  for (const { ch, t, focus, quiz } of A) if (!focus && !quiz) text[ch] = (text[ch] || 0) + t.length
  return [...tests.keys()].slice(1).filter((ch) => !begun.has(String(ch)) && !testTutor(ch) && text[ch] >= LEAST_TEXT)
}
/** Above the list of tests, while there is something to gain. */
function offerQuestions() {
  const count = openTests().length
  return count
    ? '<button onclick="betterQuestions()"><span class="num">' + icon('spark', 15) + '</span><span>Write better questions<small>For ' +
        (count === 1 ? 'the test' : 'the ' + count + ' tests') + ' you haven’t begun</small></span></button>'
    : ''
}
/** from is the test that was just opened, to which Not now returns. */
function betterQuestions(from) {
  const count = openTests().length,
    tutor = lessonTutor(),
    here = !book.questionRules, // this Mac can write better ones than those the book has
    offer = (title, what, button) => '<div class="offer"><h3>' + title + '</h3><p>' + what + '</p>' + button + '</div>'
  panel(
    'Tests',
    '<h2 id="betterQuestions">Better questions for this book</h2><p>' +
      (!here
        ? 'The questions of this book were made on this Mac, each from one sentence. Many only ask for a detail.'
        : book.questionRules === 0
          ? 'Apple Intelligence did not answer about every chapter while this book was imported. Those questions were made from the words of the book, and many only ask for a detail.'
          : 'An earlier version of Cadence wrote the questions of this book. Many only ask for a word.') +
      ' ' + (count === 1 ? 'One test has' : count + ' tests have') +
      ' no answer yet and can get better ones. Those you have begun stay as they are.</p>' +
      (tutor
        ? offer(
            esc(tutor) + ' reads the chapters',
            'It writes whole tests: why something happens, what follows from it, and a new case to decide. That takes about a minute for each test.</p><p class="summary">The text of the chapters is sent to ' +
              esc(tutor) + '. ' + LESSON_COST,
            btn('Let ' + esc(tutor) + ' write them', "rewriteQuestions('" + esc(tutor) + "')", 'solid'),
          )
        : '') +
      (here
        ? offer(
            'This Mac replaces the weak questions',
            'The new ones are simpler than those of ' + (tutor ? esc(tutor) : 'a tutor') +
              '. That takes a few minutes, and nothing leaves this Mac.',
            btn('Let this Mac write them', 'rewriteQuestions()', tutor ? 'ghost' : 'solid'),
          )
        : '') +
      '<div class="actions">' +
      (tutor ? '' : btn('Choose a tutor', "send('tutorSettings')")) +
      btn('Not now', from ? 'test(' + from + ')' : 'closePanel()') +
      '</div>',
  )
}
/** tutor is the one that the panel named. The setting can change in another window after that. */
function rewriteQuestions(tutor) {
  const field = tutor && lessonFieldChosen()
  send('rewriteQuestions', { ...(tutor && { tutor }), ...(field && { field: field[0] }) })
}
/** The app has new questions for this book. They take the place of the old ones in this page, which would
    otherwise save answers to questions that are gone. said is what the program reported, and about is the
    meta.json of the book. */
function newQuestions(banks, said, about) {
  const replace = (here, rows) => here.splice(0, here.length, ...rows)
  replace(tests, banks.tests)
  replace(rubrics, banks.rubrics)
  replace(repairs, banks.repairs)
  replace(caseBank, banks.caseBank)
  Object.assign(book, { generated: about.generated, questionRules: about.questionRules })
  if (dlg.open && $('importStatus')) closePanel()
  // An old question may be on the screen. Nobody has answered it, or it would have stayed. Recall and the
  // exercises have questions as well, but only a test has a place for its response.
  else if (dlg.open && $('panel').querySelector('#response') && session && !session.review && !session.answered) question()
  draw()
  toast(said)
}
function questionsFailed(reason) {
  if (!dlg.open || !$('importStatus')) return toast('No new questions. ' + reason)
  panel('Tests', '<h2>The questions stay as they are</h2><p>' + esc(reason) + '</p>')
}

let session = null
// Answers of a test being taken again. The finished attempt in S.tests stays until all of these exist.
S.retakes ??= {}
function test(ch) {
  const answers = S.tests[ch] || []
  if (answers.length === 4) return result(ch)
  session = { ch, keys: tests[ch].map((_, i) => ch + '-' + i), index: answers.length }
  question()
}
function retake(ch) {
  const answers = (S.retakes[ch] ??= [])
  session = { ch, keys: tests[ch].map((_, i) => ch + '-' + i), index: answers.length, retake: true }
  question()
}
function review() {
  const late = (key) => lateness(S.cards[key])
  const keys = due().sort((a, b) => late(b) - late(a)).slice(0, 8) // those of a low level first, as before
  if (!keys.length) return toast('You’re caught up')
  session = { keys, index: 0, review: true, correct: 0 }
  question()
}
function currentQuestion() {
  const key = session.keys[session.index],
    [ch, id] = key.split('-').map(Number)
  const [p, q, why, ...options] = tests[ch][id]
  return { key, ch, id, p, q, why, options }
}
function question() {
  const { ch, id, p, q, why, options, key } = currentQuestion()
  // A review put off earlier continues where it was left.
  if (session.review && !S.oral[key] && S.cards[key]?.deferred) {
    S.oral[key] = S.cards[key].deferred
    delete S.cards[key].deferred
  }
  // A new attempt at the test asks the question itself. A review that was left half finished waits
  // with its card, as one that was put off does.
  if (session.retake && S.oral[key]?.review) {
    const left = S.oral[key]
    S.cards[key] = { level: 0, due: today(), ...S.cards[key], deferred: { ...left, priorTurns: left.history.length } }
    delete S.oral[key]
  }
  if (S.oral[key]?.stage === 'passed') return oralDone()
  if (!options.length || S.oral[key]) return startOral()
  const seq = options.map((v, k) => k)
  for (let i = seq.length - 1; i > 0; i--) {
    let j = Math.floor(Math.random() * (i + 1))
    ;[seq[i], seq[j]] = [seq[j], seq[i]]
  }
  session.order = seq
  session.answered = false
  session.script = q + seq.map((k, j) => ' ' + (j + 1) + '. ' + options[k] + '.').join('')
  // Before the first answer is the last chance for better ones.
  const canChange = !session.review && openTests().includes(ch),
    change = ' · <button class="inText" onclick="betterQuestions(' + ch + ')">Get better questions</button>'
  const body =
    (book.generated
      ? '<p class="summary">' + esc(testMaker(ch)) + ' · Check against PDF ' + p + (canChange ? change : '') + '</p>'
      : '') +
    '<div class="question">' +
    esc(q) +
    '</div>' +
    seq
      .map((k, i) => btn('<b>' + (i + 1) + '</b> ' + esc(options[k]), 'answer(' + k + ')', 'answer'))
      .join('') +
    '<div id="response" class="actions" role="status">' +
    btn(icon('sound', 16) + ' Hear question', 'sayText(session.script)') +
    '<span class="summary">Choose a response or press 1–3</span></div>'
  panel(
    (session.review ? 'Review' : ch === finalTest ? finalTitle : 'Chapter ' + ch + ' · Field test') +
      '  /  ' +
      (session.index + 1) +
      ' of ' +
      session.keys.length,
    body,
  )
  focusText($('panel').querySelector?.('.question'))
}
function answer(k) {
  if (session.answered || !session.order.includes(k)) return
  session.answered = true
  stopSpeech()
  const { key, p, why } = currentQuestion()
  if (k !== 0) {
    // A miss counts as soon as it is made. Closing the follow-up must not hide it from the reviews.
    // In a review the question stays due until it has been worked through.
    S.cards[key] = { ...S.cards[key], level: 0, due: today() + (session.review ? 0 : 1) }
    return startOral(k) // saves
  }
  recordResult(true)
  document.querySelectorAll('.answer').forEach((b, j) => {
    b.disabled = true
    b.style.opacity = 1
    b.classList.add(session.order[j] === 0 ? 'correct' : 'neutral')
  })
  const response = $('response')
  response.className = ''
  response.innerHTML =
    '<div class="feedback"><b>Correct</b><br>' +
    esc(why) +
    '</div><div class="actions">' +
    btn(sourceLabel(p), 'evidence()') +
    btn(icon('sound', 17) + ' Explain', 'sayText(currentQuestion().why)') +
    btn('Next →', 'nextQuestion()', 'solid') +
    '</div>'
  response.scrollIntoView({ block: 'nearest' })
  focusNext(response) // Return goes on. The pressed answer is switched off now, and cannot keep the focus
}
function evidence() {
  const { p } = currentQuestion(),
    old = $('panel').innerHTML
  page(p, () => {
    $('panel').innerHTML = old
    dlg.classList.remove('wide')
    stopSpeech()
    $('response').scrollIntoView({ block: 'nearest' })
    focusNext($('response'))
  })
}
/** Keep the result of the current question: its card, and its place in the test. `begun` is true when
    a review finishes an attempt that started in a test, which still waits for it. */
function recordResult(ok, detail = {}, begun = false) {
  // A right choice is recorded at once, so that closing the panel cannot lose it. Next comes later.
  if (session.recorded === session.index) return
  session.recorded = session.index
  const { key, ch, id } = currentQuestion(),
    independent = ok && !detail.coached,
    card = (S.cards[key] ??= { level: 0, due: today() })
  // Answering again before the due date shows little about memory, so a success then changes nothing.
  // A miss or a coached answer always returns tomorrow.
  if (!independent || card.due <= today()) {
    // Choosing in an offline case shows less than explaining. The card keeps its step, and comes back
    // after three days or more, because without an examiner there is no other way to answer it.
    if (independent && detail.offline) card.due = today() + Math.max(REVIEW_DAYS[1], daysUntilReview(card.level))
    else {
      card.level = independent ? card.level + 1 : 0
      card.due = today() + daysUntilReview(card.level)
    }
    if (independent) delete card.deferred
  }
  if (!session.review || begun) {
    const again = session.retake || (session.review && S.retakes[ch]?.length === id)
    const answers = again ? S.retakes[ch] : (S.tests[ch] ??= [])
    if (answers.length === id) answers.push({ ok, ...detail })
    if (again && answers.length === tests[ch].length) {
      S.tests[ch] = answers
      delete S.retakes[ch]
    }
  }
  if (session.review) {
    session.correct += Number(ok)
    if (detail.history) card.lastReview = detail.history
  }
  save()
}
function nextQuestion() {
  session.index++
  if (session.index < session.keys.length) return question()
  if (session.after) return session.after() // recall.js lends single questions to this review
  if (!session.review) return result(session.ch)
  panel(
    'Spaced review',
    '<h2>' +
      session.correct +
      ' of ' +
      session.index +
      ' resolved</h2><p>Skipped and coached answers return tomorrow. Independent successes move further apart.</p><div class="actions">' +
      (due().length ? btn('Another round', 'review()') : '') +
      btn(book.code ? 'Return to tour' : 'Return to book', 'closePanel()', 'solid') +
      '</div>',
  )
}
function grade(ok, detail, begun) {
  recordResult(ok, detail, begun)
  nextQuestion()
}
function result(ch) {
  const r = S.tests[ch],
    independent = r.filter((x) => x.ok && !x.coached && !x.offline).length,
    offline = r.filter((x) => x.ok && !x.coached && x.offline).length,
    coached = r.filter((x) => x.coached).length,
    again = S.retakes[ch]?.length
  const here = ch < finalTest && cur().quiz && cur().ch === ch
  if (here && ch === lastChapter) {
    S.seen[S.i] = true
    S.wait = true
    save()
  }
  panel(
    ch === finalTest ? finalTitle : 'Chapter ' + ch + ' · Results',
    '<h2>' +
      independent +
      ' of 4 independently</h2><p class="summary">' +
      (offline ? offline + ' by offline case · ' : '') +
      coached +
      ' corrected with help · ' +
      (4 - independent - offline - coached) +
      ' unresolved. Coached and unresolved items return tomorrow. Tap a question for evidence.</p>' +
      tests[ch]
        .map(([p, q], i) =>
          line(
            (r[i].ok ? (r[i].coached ? '↗ ' : '✓ ') : '↻ ') + q,
            sourceLabel(p),
            'breakdown(' + ch + ',' + i + ')',
          ),
        )
        .join('') +
      '<div class="actions">' +
      btn(again ? 'Resume new attempt · ' + again + ' of 4' : 'Try again', 'retake(' + ch + ')') +
      (here && atBookEnd()
        ? btn('Done', 'closePanel()', 'solid')
        : here
          ? btn(
              ch === lastChapter ? 'Final challenge' : 'Continue to chapter ' + (ch + 1),
              'completeChapter()',
              'solid',
            )
          : btn(
              ch === finalTest ? 'View progress' : book.code ? 'Return to tour' : 'Return to book',
              ch === finalTest ? 'week()' : 'closePanel()',
              'solid',
            )) +
      '</div>',
  )
}
/** What an examiner said about one idea, with the question it asked next. */
function verdictOf(finding, idea) {
  const { met, source, reason, followUp } = finding,
    text = met || source ? reason : localNote(finding)
  return text || followUp
    ? (met ? '✓ ' : '○ ') + (idea ? esc(idea) + ' · ' : '') + esc(text) + (followUp && !met ? ' <b>' + esc(followUp) + '</b>' : '')
    : ''
}
function breakdown(ch, i) {
  const r = S.tests[ch][i],
    [p, q, why, ...opts] = tests[ch][i]
  let detail = '<div class="question">' + esc(q) + '</div><p>' + esc(why) + '</p>'
  if (opts[r.choice]) detail += '<div class="coach retry">First choice · ' + esc(opts[r.choice]) + '</div>'
  for (const turn of r.history || [])
    detail +=
      '<div class="coach"><b>' +
      esc(turn.prompt) +
      '</b>' +
      (turn.asked ? '<p><b>Asked again</b> · ' + esc(turn.asked) + '</p>' : '') +
      '<p>' +
      esc(turn.answer) +
      '</p>' +
      (turn.unscoredDraft
        ? '<details><summary>Unscored draft</summary>' + esc(turn.unscoredDraft) + '</details>'
        : '') +
      '<p>' +
      turn.findings.filter((x) => x.met).length +
      ' of ' +
      turn.findings.length +
      (turn.findings.length === 1 ? ' idea' : ' ideas') +
      ' shown</p>' +
      // An offline case has just been read: its findings are the choices themselves.
      // An explanation of several ideas says which one a finding is about, such as “Page 22”.
      (turn.offline ? '' : turn.findings.map((x, k) => verdictOf(x, turn.findings.length > 1 && rubrics[ch]?.[k]?.[0]))
        .filter(Boolean).map((text) => '<p>' + text + '</p>').join('')) +
      '</div>'
  if (r.draft) detail += '<p>Unscored draft · ' + esc(r.draft) + '</p>'
  panel(
    'Your answers',
    detail +
      '<div class="actions">' +
      btn('Back to results', 'result(' + ch + ')') +
      btn(sourceLabel(p), 'page(' + p + ',()=>breakdown(' + ch + ',' + i + '))') +
      '</div>',
  )
}
function completeChapter() {
  closePanel()
  if (cur().ch === lastChapter) openTest()
  else advance()
}
document.addEventListener('keydown', (e) => {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key // Caps Lock changes no shortcut
  if (e.metaKey && !e.altKey && !e.ctrlKey && key === 'f' && !dlg.open) {
    e.preventDefault()
    return search()
  }
  if (e.altKey || e.metaKey || e.ctrlKey || e.target.matches('input:not([type=range]),textarea,select'))
    return
  if (dlg.open) {
    if (window.lessonKey?.(e)) return // lesson.js: the keys of the lesson player
    if (window.Recall?.key(e) || window.Today?.key(e)) return // recall.js and today.js
    if (key === 'ArrowLeft') return $('panel').querySelector('.turnBack')?.click()
    if (key === 'ArrowRight') return $('panel').querySelector('.turnOn')?.click()
    // Press the button itself: tests, offline cases and file practice each handle their own answers.
    const choice = /^[123]$/.test(e.key) && !e.repeat && dlg.querySelectorAll('.answer')[e.key - 1]
    if (choice && !choice.disabled && choice.offsetParent !== null) choice.click()
    return
  }
  // Space presses what the keyboard has gone to, as everywhere else. A click gives the focus to a summary as
  // well. Whoever has opened the spoken explanation like this wants to listen, and not to fold it again.
  if (e.key === ' ' && e.target.closest?.('button,a,summary:focus-visible')) return
  const fn = {
    ' ': toggle,
    ArrowLeft: () => step(-1),
    ArrowRight: () => step(1),
    r: restart,
    p: () => page(),
    b: mark,
    n: () => openNote(),
    '/': search,
    '?': help,
  }[key]
  if (fn) {
    e.preventDefault()
    if (!e.repeat) fn()
  }
})
$('previous').innerHTML = icon('back', 23, true)
$('next').innerHTML = icon('next', 23, true)
$('replay').innerHTML = icon('redo', 21)
$('settings').innerHTML = icon('tune', 17) + ' Audio settings'
const labs = {
  kappa: {
    pages: [105, 106, 107, 108],
    title: 'How much agreement is real?',
    question: 'Keep observed agreement at 85%. What happens as chance agreement rises?',
    labels: ['Observed agreement', 'Expected by chance'],
    defaults: [85, 71],
    solve: ([o, e]) => [
      'Cohen’s kappa',
      e === 100 ? 'Undefined' : ((o - e) / (100 - e)).toFixed(2),
      e === 100
        ? 'No room remains above chance.'
        : o < e
          ? 'Agreement is worse than chance.'
          : o === e
            ? 'Observed agreement is exactly what chance predicts.'
            : 'The raters close ' +
              Math.round((100 * (o - e)) / (100 - e)) +
              '% of the gap between chance and perfect agreement.',
    ],
  },
  judge: {
    pages: [142, 144, 145, 146, 148, 152, 154, 155],
    title: 'Can you trust the judge?',
    question:
      'Keep the observed pass rate fixed. Lower specificity and predict the direction of the correction.',
    labels: ['Observed pass rate', 'Sensitivity · TPR', 'Specificity · TNR'],
    defaults: [74, 90, 90],
    solve: ([p, r, s]) => {
      const d = r + s - 100,
        x = (p + s - 100) / d
      return [
        'Corrected pass rate',
        d < 5 ? 'Unreliable' : (clamp(x, 0, 1) * 100).toFixed(1) + '%',
        d < 5
          ? 'The denominator is too small or negative. Revalidate the judge before using this estimate.'
          : x < 0 || x > 1
            ? 'Clipped to the feasible range. Check the inputs and whether the error rates still apply.'
            : 'Assuming stable error rates, the correction moves the raw estimate by ' +
              (100 * x - p).toFixed(1) +
              ' percentage points. A point estimate still needs uncertainty bounds.',
      ]
    },
  },
  retrieval: {
    pages: [187, 188, 194],
    title: 'The price of a larger k',
    question: 'Keep the relevant hits fixed and increase k. Which metric changes?',
    labels: ['Returned · k', 'Relevant in collection', 'Relevant hits'],
    defaults: [5, 4, 2],
    solve: ([k, r, h]) => [
      'Precision   /   Recall',
      Math.round((100 * h) / k) + '%   /   ' + Math.round((100 * h) / r) + '%',
      h + ' relevant out of ' + k + ' retrieved. You found ' + h + ' of the ' + r + ' available.',
    ],
  },
}
function labName() {
  if (book.title) return cur().equation ? 'arithmetic' : null
  return Object.keys(labs).find((k) => labs[k].pages.includes(cur().p))
}
function lab() {
  if (cur().equation) {
    const [x, op, y] = cur().equation
    labs.arithmetic = {
      title: x + ' ' + esc(op) + ' ' + y,
      question: 'Predict the effect of doubling the first number, then move the slider.',
      labels: ['First number', 'Second number'],
      defaults: [x, y],
      solve: ([a, b]) => [
        'Result',
        Number({ '+': a + b, '−': a - b, '×': a * b, '÷': a / b }[op].toFixed(5)),
        a + ' ' + esc(op) + ' ' + b + ' · Original values from page ' + cur().p,
      ],
    }
  }
  const l = labs[labName()]
  panel(
    'Experiment · PDF ' + cur().p,
    '<h2>' +
      l.title +
      '</h2><p>' +
      l.question +
      '</p>' +
      l.labels
        .map(
          (s, j) =>
            '<label class="slider">' +
            esc(s) +
            '<input type="range" id="slider' +
            j +
            '" min="' +
            (l === labs.arithmetic || (l === labs.retrieval && j < 2) ? 1 : 0) +
            '" max="' +
            (l === labs.arithmetic ? l.defaults[j] * 3 : l === labs.retrieval ? 20 : 100) +
            '" value="' +
            l.defaults[j] +
            '" oninput="calculate()"><b id="value' +
            j +
            '"></b></label>',
        )
        .join('') +
      '<div class="feedback" id="calculation" role="status"></div><div class="actions">' +
      btn('Reset values', 'lab()') +
      btn('Back to visual', 'closePanel()', 'solid') +
      '</div>',
  )
  calculate()
}
function calculate() {
  const l = labs[labName()],
    v = l.labels.map((_, j) => +$('slider' + j).value)
  if (l === labs.retrieval) {
    $('slider2').max = Math.min(v[0], v[1])
    v[2] = +$('slider2').value
  }
  v.forEach(
    (n, j) => ($('value' + j).textContent = n + (l === labs.retrieval || l === labs.arithmetic ? '' : '%')),
  )
  const [name, result, note] = l.solve(v)
  $('calculation').innerHTML = '<div class="label">' + name + '</div><h2>' + result + '</h2>' + note
}

draw()
drawNoteButton()
