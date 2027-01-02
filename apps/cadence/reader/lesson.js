// Animated lessons: the list of lessons, asking the app to write one, and the player that shows a
// lesson scene by scene while a voice explains each step. Drawing a single scene is the job of
// scenes.js. Everything here is around it: what exists, where you are, what is spoken, which key
// does what. docs/architecture.md, section "Lessons", describes the files and the messages.
//
//   L                 this file's state. Nothing in it is saved
//   S.lessons[id]     your place in a lesson. Saved with the rest of S:
//                       scene, step   where you are, back at the start once it is done
//                       picks         your first answer to each question scene, which stays
//                       again         the answers of this time, when it is watched once more
//                       text          a mark of what the lesson says, see lessonText
//                       back          for an answer: the lesson it was asked from
//   L.index           lessons/index.js: `plan` is what could be written, `ready` what has been
//   L.play            the open player, or null
//
// What a walkthrough of a whole repository adds is in walkthrough.js, which a book does not load.
//
// A lesson is text written by a language model. It reaches the page only through esc(), textContent
// or Scenes.draw, never as HTML.
S.lessons ??= {}
const LESSON_INDEX = 1 // the version of lessons/index.js this file understands
const LESSON_BATCH = 400 // TutorMessages.request limits the number of ids per job
const LESSON_QUESTION = 600 // the longest question that TutorMessages.request accepts
// How the helper is signed in is not known here, so both ways to pay are named.
const LESSON_COST = 'This uses your plan, or is billed separately if you signed in with an API key.'
const LESSON_RATES = [0.8, 1, 1.1, 1.25, 1.4, 1.6, 1.8, 2]
const L = {
  index: null,
  chapters: [], // book chapter lessons, derived even for editions with the original part-only index
  data: {}, // lessons read so far, by id
  broken: {}, // lessons whose file could not be read, by id. They count as missing
  requests: 0,
  reading: new Map(), // the script allowed to fill each lesson's cache entry
  navigation: 0, // only the latest selection may open a player or exercise after a file read
  planAsked: false,
  planFailed: false, // asking again by itself would only fail again
  // What the app is writing: {ids, done, open, question, lab, walk, line, started, waiting, own, heard, cancelled, back}.
  // `back` is the lesson that the progress panel took the place of.
  // `own` is false for a job this page did not start: it was begun before the edition was opened again.
  job: null,
  view: '', // which panel of this file is open: shelf, progress, ask, tutor, confirm, player, part, coverage
  play: null,
  // These stay from lesson to lesson until the edition is closed.
  muted: false,
  cinema: false,
  transcript: false,
  exact: false, // whether the exact details of a scene are unfolded, see walkthrough.js
  error: '', // why the last writing job stopped, shown in the list until the next one starts
  errorSeen: false, // the reader has been shown it
  unfolded: {}, // chapters opened or closed by hand in the list
  pending: [], // ids waiting for "Create N lessons?" to be confirmed
  divePanel: null, // chapter and verified part when the full list replaces the player
  askAt: null, // what the question form is about: {ch, i, about, back, tutor, lab}
  draft: null, // the question that was sent, {question, askAt}, until its answer has arrived
  queuedWalk: null, // a walkthrough that waits for the plan, which says how much of it fits
  cardKey: '',
  clock: 0,
  idle: 0, // the timer that hides the controls in the cinema
  mouse: '', // where the mouse was last
  busy: Promise.resolve(), // messages from the app are handled one after another, see lessonsChanged
}
const lessonIdOK = (id) => /^[a-z0-9]{1,24}$/.test(id)
const lessonParts = () => L.index?.plan || []
const lessonReady = (id) => (L.broken[id] ? undefined : L.index?.ready?.[id])
const lessonTutor = () => window.tutorLabel || ''
const lessonWriting = (id) =>
  !!L.job && (L.job.ids.includes(id) || (L.job.walk && id[0] === 'w')) && !L.job.done.includes(id)
const lessonMinutes = (info) => Math.max(1, Math.round((info.minutes || 0) / S.rate)) + ' min'
/** The answers that count now: those of this time, if the lesson is being watched once more. */
const lessonPicks = (mine) => mine.again || mine.picks

// ---- Reading the files in lessons/

/** Load lessons/<name>.js, which calls lessonIndex or lessonData. A replaced read is distinct from a missing file. */
function lessonScript(name) {
  return new Promise((resolve) => {
    if (!document.createElement) return resolve('missing') // the page of the Node tests
    const script = document.createElement('script')
    // A file that was rewritten must be read again, so the address changes with every request.
    script.src = 'lessons/' + name + '.js?' + Date.now() + '-' + ++L.requests
    if (name !== 'index') L.reading.set(name, script)
    const done = (found) => {
      script.remove()
      if (name !== 'index') {
        if (L.reading.get(name) !== script) return resolve('replaced')
        L.reading.delete(name)
      }
      resolve(found ? 'loaded' : 'missing')
    }
    script.onload = () => done(true)
    script.onerror = () => done(false)
    document.head.appendChild(script)
  })
}
function lessonIndex(data) {
  L.index = data?.version === LESSON_INDEX ? data : null
  L.planFailed = false
  L.broken = {} // the pipeline leaves a damaged file out of every index it makes
  L.chapters = book.code ? [] : bookChapters()
}
function lessonData(id, lesson) {
  // A replacement walkthrough can reuse this id while an old script is in flight.
  if (document.currentScript && document.currentScript !== L.reading.get(id)) return
  L.data[id] = lesson
}
/** Read the index again. A missing one is normal: the plan is made the first time it is needed. */
async function lessonRefresh() {
  const found = await lessonScript('index')
  window.walkForget?.()
  // Where a figure is on its page stands in a file, which has to be read before a lesson shows the first.
  if (found === 'loaded' && !book.code && Object.keys(L.index?.ready || {}).length) region(0)
  lessonRedraw()
  lessonNeedPlan()
}
// The plan needs no tutor, but making it creates a folder in the edition. Wait until lessons are wanted.
// An index from before walkthroughs does not say how much of a repository one can read.
// Nor does one from before the fields say how the book is taught.
function lessonNeedPlan() {
  const complete =
    lessonParts().length && (!book.code || L.index.walk?.reach) && (!window.canChooseField || L.index.field)
  if (bridge && lessonTutor() && !complete && !L.planAsked && !L.planFailed) {
    L.planAsked = true
    send('lessonPlan')
  }
}
/** What a failed plan means. A list that is there already stays as it is. */
const lessonPlanProblem = () =>
  'Cadence couldn’t ' + (lessonParts().length ? 'bring the list of lessons up to date.' : 'prepare the list of lessons.')
function lessonPlanFailed() {
  L.planAsked = false
  L.planFailed = true
  L.queuedWalk = null
  if (L.view === 'shelf') return openLessons() // the list says it, and offers to try again
  if (L.view !== 'prepare') return toast(lessonPlanProblem())
  lessonPanel('failed', 'Animated lessons',
    '<h2>' + lessonPlanProblem() + '</h2><p>Your PDF is available. No lesson text was sent.</p>' +
    '<div class="actions">' + btn('Read without lessons', 'closePanel()') +
    btn('Try again', "prepareBook('import')", 'solid') + '</div>')
}
/** Ask once more, also for a list that lacks nothing: lessonUnreadable wants a new one of those too. */
function lessonPlanAgain() {
  L.planFailed = false
  L.planAsked = true
  send('lessonPlan')
  openLessons()
}
function lessonRedraw() {
  if (L.view === 'shelf') openLessons()
  if (L.view === 'prepare') prepareBook('import')
  if (L.view === 'dives') showDives()
  if (L.view === 'player') lessonPartsBar()
  if (L.view === 'path') lessonInPlace(() => window.Discovery?.path())
  lessonStats()
}
/** Draw a panel again while it is being read: it stays scrolled and unfolded as it was, and keeps the focus. */
function lessonInPlace(draw) {
  const top = dlg.scrollTop,
    open = Array.from(dlg.querySelectorAll('details'), (fold) => fold.open),
    action = dlg.contains?.(document.activeElement) && document.activeElement.getAttribute('onclick')
  draw()
  Array.from(dlg.querySelectorAll('details')).forEach((fold, i) => (fold.open = !!open[i]))
  if (action) Array.from(dlg.querySelectorAll('button')).find((b) => b.getAttribute('onclick') === action)?.focus()
  dlg.scrollTop = top
}

// ---- Which lesson belongs to a passage

// Numbered parts stay at their original paths. Part zero is free in every older edition.
// A single part already covers its chapter, so it needs neither a copy nor a second request.
function bookChapters() {
  const groups = new Map()
  for (const part of lessonParts()) {
    if (!groups.has(part.ch)) groups.set(part.ch, [])
    groups.get(part.ch).push(part)
  }
  const chapters = []
  for (const [ch, parts] of groups) {
    const first = parts[0], last = parts.at(-1)
    // PDF imports without a preface start with a generated listening cue.
    if (ch === 0 && generatedOpening(A[first.from]) && last.to === 1) continue
    chapters.push({
      ch, title: C[ch]?.name || first.title,
      id: parts.length > 1 ? 'c' + ch + 'p0' : first.id,
      from: first.from, to: last.to,
      dives: parts.length > 1 ? parts : [],
    })
  }
  return chapters
}

/** The planned lesson that covers passage i. Test passages lie between parts and belong to the one before. */
function lessonPartAt(i) {
  const parts = lessonParts()
  const exact = parts.find((part) => part.from <= i && i < part.to)
  if (exact) return exact
  const inChapter = parts.filter((part) => part.ch === A[i]?.ch)
  return inChapter.findLast((part) => part.from <= i) || inChapter[0] || null
}
function lessonHonesty(info) {
  const [found, cited] = info.checked || [0, 0],
    [withScene, sections] = info.covered || []
  let text = book.code
    ? found + ' of ' + cited + ' code references found'
    : found + ' of ' + cited + ' scenes found in the book'
  if (!cited) text = 'This lesson cites no source'
  else if (found < cited) text += ' · ' + (cited - found) + ' not found, check those against the source'
  if (sections) text += ' · covers ' + withScene + ' of ' + sections + ' sections'
  return '<small class="' + (found < cited || !cited ? 'ls-warn' : '') + '">' + esc(text) + '</small>'
}

// ---- The button in the header and the card in the main screen

if ($('pdf').insertAdjacentHTML)
  $('pdf').insertAdjacentHTML(
    'beforebegin',
    '<button onclick="openLessons()" id="lessonsBtn" title="Animated lessons">Lessons</button>',
  )
/** Called at the end of stats() in app.js, which runs after every draw. */
function lessonStats() {
  const button = $('lessonsBtn')
  if (button) {
    button.classList?.toggle('busy', !!L.job)
    // Stays until the list has been opened, because the notice about it is gone in seconds.
    button.classList?.toggle('failed', !L.job && !!L.error && !L.errorSeen)
    button.title = L.job ? 'Writing lessons…' : L.error ? 'Lessons stopped early' : 'Animated lessons'
  }
  lessonCard()
}
/** What the card offers for the current passage: [text, action], or null for no card. */
function lessonOffer() {
  const part = book.code ? lessonPartAt(S.i) : L.chapters.find((chapter) => chapter.ch === cur().ch)
  if (!part || !lessonIdOK(part.id)) return null
  const chapter = !part.ch && window.walkNext?.()
  if (chapter)
    return [
      '▶  Walkthrough: ' + chapter.title + ' · ' + lessonMinutes(lessonReady(chapter.id)),
      "watchLesson('" + chapter.id + "')",
    ]
  const info = lessonReady(part.id),
    mine = S.lessons[part.id],
    what = book.code && !part.ch ? 'this project' : 'this chapter'
  if (info) {
    const text = mine?.scene || mine?.step
      ? 'Continue the animated lesson'
      : mine?.done
        ? 'Watch the lesson again'
        : book.code && !part.ch
          ? 'Watch the animated map of this project'
          : 'Watch ' + what + ' as an animated lesson'
    return [
      '▶  ' + text + ' · ' + (mine?.scene || mine?.step ? lessonRest(part.id) : lessonMinutes(info)),
      "watchLesson('" + part.id + "')",
    ]
  }
  if (lessonWriting(part.id)) return ['Writing the lesson for ' + what + '…', 'lessonProgressPanel()']
  if (!bridge || !lessonTutor() || L.job) return null
  const text =
    book.code && !part.ch
      ? 'Create an animated map of this project with '
      : 'Create an animated lesson of ' + what + ' with '
  return ['✦  ' + text + lessonTutor(), "createLessons(['" + part.id + "'])"]
}
function lessonCard() {
  const stage = $('stage'),
    offer = lessonOffer()
  const part = !book.code && lessonPartAt(S.i)
  const dive = part?.parts > 1 && lessonReady(part.id) && lessonIdOK(part.id)
  const old = stage.querySelector?.('#lessonCard')
  const key = (offer ? offer.join('\n') : '') + (dive ? part.id : '')
  // stats() also runs on a timer. Leaving an unchanged card alone keeps its focus and hover.
  if (old && key === L.cardKey) return
  old?.remove()
  L.cardKey = key
  if (!offer && !dive) return
  const html = '<div id="lessonCard" class="ls-cards">' +
    (offer ? btn(esc(offer[0]), offer[1], 'ls-card') : '') +
    (dive ? btn('▶ Deep dive · ' + esc(chapterPages(part) || 'Part ' + part.part),
      "watchLesson('" + part.id + "')", 'ls-card ls-dive') : '') + '</div>'
  // A visual stop has no room: its picture fills the stage. The lesson stays one click away in the header.
  const reading = stage.querySelector?.('.reading'),
    title = stage.querySelector?.('.codeTitle')
  if (reading) reading.insertAdjacentHTML('beforeend', html)
  else if (title) title.insertAdjacentHTML('afterend', html)
}
/** The button in a repository's file viewer (codebase.js). */
function lessonFileButton(i) {
  const id = 'f' + i
  if (lessonReady(id)) return btn('Watch explanation', "watchLesson('" + id + "')")
  if (!bridge) return ''
  if (lessonWriting(id)) return '<button class="ghost" disabled>Writing…</button>'
  return btn('Explain file', 'explainFile(' + i + ')')
}
function explainFile(i) {
  if (!book.code || !files[i] || !lessonCanWrite()) return
  lessonStartJob({ ids: ['f' + i], open: 'f' + i }, { file: i })
}

// ---- The list of lessons

function lessonPanel(view, title, html, kind = false) {
  panel(title, html, kind, view === 'path' || view === 'audit', view)
  L.view = view
}
function lessonFold(ch, open) {
  L.unfolded[ch] = open
}
/** The lesson to watch now: the walkthrough first, then the chapter you are in, or the next one that
    is not finished. What was left out before it comes last. */
function lessonUpNext() {
  const chapter = window.walkNext?.()
  if (chapter) return chapter.id
  const open = (book.code ? lessonParts() : L.chapters).filter(({ id }) => lessonReady(id) && !S.lessons[id]?.done)
  return (open.find(({ ch }) => ch >= cur().ch) || open[0])?.id
}
/** One lesson of the list. `next` is the id of the one to watch now: only its button stands out. */
function lessonRow(id, title, { sub = '', number, next } = {}) {
  if (!lessonIdOK(id)) return ''
  const info = lessonReady(id),
    mine = S.lessons[id]
  let action = ''
  if (info)
    action = btn(
      (mine?.done ? '✓ ' : '') +
        (mine?.scene || mine?.step
          ? 'Continue · ' + lessonRest(id)
          : (mine?.done ? 'Watch again · ' : '▶ Watch · ') + lessonMinutes(info)),
      "watchLesson('" + id + "')",
      id === next ? 'solid' : 'ghost',
    )
  else if (lessonWriting(id)) action = '<button class="ghost" disabled>Writing…</button>'
  // Only what the plan offers can be created from here. The chapters of a walkthrough are written together.
  else if (bridge && lessonTutor() && id[0] === 'c')
    action = L.job
      ? '<button class="ghost" disabled>Create</button>'
      : btn('Create', "createLessons(['" + id + "'])")
  if (info && lessonWriting(id)) sub = 'Being written again…'
  else if (info) sub = ''
  return (
    '<div class="ls-row">' +
    (number == null ? '' : '<span class="ls-number">' + esc(number) + '</span>') +
    '<div><b>' +
    esc(title) +
    '</b>' +
    (sub ? '<small>' + esc(sub) + '</small>' : info ? lessonHonesty(info) : '') +
    '</div>' +
    (info?.discovery && window.Discovery ? btn('Try it', "Discovery.tutor('" + id + "')") : '') +
    action +
    lessonMore(id, title) +
    '</div>'
  )
}
/** What can be done with a saved lesson now and then. Each menu opens below its own button. */
function lessonMore(id, title) {
  if (!lessonCanRewrite(id)) return ''
  return '<button class="ls-dots" popovertarget="lsMore-' + id + '" style="anchor-name:--' + id + '" title="More" aria-label="' +
    esc('More for ' + title) + '">' + icon('more', 18, true) + '</button>' +
    '<div id="lsMore-' + id + '" class="ls-menu" popover style="position-anchor:--' + id + '">' +
    btn('Write it again…', "lessonRewrite('" + id + "')", '') + '</div>'
}
function chapterPages(chapter) {
  const [start, last] = chapter.pages || [A[chapter.from]?.p, A[chapter.to - 1]?.p]
  return start && last ? (start === last ? 'p. ' + start : 'pp. ' + start + '–' + last) : ''
}
function deepDiveRows(dives, current, next) {
  return dives.map((part) => lessonRow(part.id, (part === current ? 'This scene · ' : '') + part.title,
    { sub: chapterPages(part), next })).join('')
}
function lessonMissing(parts) {
  return parts.filter((part) => lessonIdOK(part.id) && !lessonReady(part.id)).map((part) => part.id)
}
// ---- How the book is taught

/** The ways of teaching: [key, name, line]. None with an app or a list of lessons from before them. */
const lessonFields = () => (window.canChooseField && L.index?.field && L.index.fields) || []
/** What the learner chose. A newer Cadence may have stored a way that this one does not know. */
const lessonFieldChosen = () => lessonFields().find(([k]) => k === S.field)
/** The line that says how lessons are taught from now on, with the choice of another way. */
function lessonFieldLine() {
  const chosen = lessonFieldChosen(),
    guess = L.index?.field,
    field = chosen || lessonFields().find(([k]) => k === guess.k)
  if (!field) return ''
  const also = !chosen && guess.sure && lessonFields().find(([k]) => k === guess.second)
  const options = lessonFields().map(([k, name]) =>
    '<option value="' + esc(k) + '"' + (k === field[0] ? ' selected' : '') + '>' + esc(name) +
    (k === guess.k && guess.sure ? ' (suggested)' : '') + '</option>')
  return '<p class="ls-field">Taught as <b>' + esc(field[1]) + '</b>' +
    (also ? ' with <b>' + esc(also[1]) + '</b>' : '') +
    (chosen || guess.sure ? '' : ', because the subject was not clear') + ': ' + esc(field[2]) +
    ' <label class="ls-change">Change<select id="lsField" aria-label="Taught as" onchange="lessonTeach(this.value)">' +
    options.join('') + '</select></label><small>A change counts for lessons written from now on.</small></p>'
}
function lessonTeach(k) {
  // The suggestion is not kept as a choice, so that a better one can take its place later.
  if (k === L.index.field.k) delete S.field
  else S.field = k
  save()
  openLessons()
  $('lsField')?.focus?.()
}

// ---- The list itself

function openLessons() {
  const keep = L.view === 'shelf' ? dlg.scrollTop : -1
  const parts = book.code ? lessonParts() : L.chapters,
    ready = L.index?.ready || {},
    tutor = lessonTutor(),
    next = lessonUpNext()
  const missing = lessonMissing(parts),
    dives = lessonMissing(L.chapters.flatMap((chapter) => chapter.dives))
  let body = '<h2>Animated lessons</h2>'
  if (L.job)
    body += L.job.cancelled
      ? '<div class="ls-note">Stopping… Finished lessons are kept.</div>'
      : '<div class="ls-note">Writing ' +
        (L.job.walk
          ? 'the walkthrough, ' + L.job.done.length + ' chapters ready'
          : L.job.ids.length > 1
            ? L.job.done.length + ' of ' + L.job.ids.length + ' lessons'
            : 'a lesson') +
        '… ' +
        btn('Show progress', 'lessonProgressPanel()') +
        '</div>'
  if (L.error)
    body += '<div class="ls-note ls-warn">The last lessons stopped early. ' + esc(L.error) + '</div>'
  L.errorSeen = !!L.error
  if (!bridge)
    body +=
      '<p class="summary">Lessons are written in Cadence.app. The ones already made can be watched here.</p>'
  else if (!tutor)
    body +=
      (book.code ? '<p>A lesson explains a part of this project' : '<p>Each lesson explains one chapter') +
      ' with pictures that build up step by step while a voice explains them. They are written by your own Claude or ChatGPT account.</p><div class="actions"><span class="summary">Nothing is sent until you ask for a lesson.</span>' +
      btn('Choose your tutor', "send('tutorSettings')", next ? 'ghost' : 'solid') +
      '</div>'
  else
    body +=
      '<p class="summary">' +
      (book.code
        ? 'Written by ' + esc(tutor) + ' and checked against the source.'
        : 'One animation per chapter. Deep dives cover individual sections.') +
      ' Check each scene against its source.' +
      (!book.code && missing.length + dives.length
        ? ' Create sends the chapter text to ' + esc(tutor) + '. ' + LESSON_COST
        : '') +
      '</p>'
  body += '<div class="ls-doors">' + (window.Discovery?.offer() || '') +
    (bridge && tutor ? btn(icon('ask') + ' Ask a question', 'askLesson()', 'ls-ask') : '') + '</div>'
  if (bridge && tutor) {
    body += lessonFieldLine()
    if (!book.code && !L.job) body += lessonBatch(parts, missing, dives, next)
    if (L.planFailed)
      body += '<div class="ls-note ls-warn" role="status">' + lessonPlanProblem() + btn('Try again', 'lessonPlanAgain()') + '</div>'
    else if (!lessonParts().length) body += '<p class="summary" role="status">Preparing the list of lessons…</p>'
  }
  if (book.code) {
    body += window.walkShelf?.(next) ?? ''
    if (bridge && tutor && !L.job && missing.length > 1)
      body += '<div class="actions ls-batch">' + btn('Create every lesson · ' + missing.length, 'createEvery()') + '</div>'
    for (const part of parts) {
      const row = lessonRow(part.id, part.title, { number: part.ch ? pad(part.ch) : null, next })
      body += part.ch
        ? row
        : '<div class="ls-start"><div class="label">Start here · how it fits together</div>' + row + '</div>'
    }
  } else {
    for (const chapter of parts) {
      const { id, ch, title, dives } = chapter
      body += '<section class="ls-book' + (ch === cur().ch ? ' ls-current' : '') + '">' +
        lessonRow(id, title, { sub: chapterPages(chapter), number: ch ? pad(ch) : '', next })
      if (dives.length) {
        const count = dives.filter((part) => ready[part.id]).length
        body += '<details class="ls-chapter" ' + ((L.unfolded[ch] ?? ch === cur().ch) ? 'open' : '') +
          ' ontoggle="lessonFold(' + Number(ch) + ',this.open)"><summary><span>Deep dives</span><span>' +
          count + ' of ' + dives.length + ' saved</span></summary>' + deepDiveRows(dives, null, next) + '</details>'
      }
      body += '</section>'
    }
    // Keep a previously written lesson for a generated opening or an older plan reachable.
    const listed = new Set(parts.flatMap((chapter) => [chapter.id, ...chapter.dives.map((part) => part.id)]))
    const older = Object.keys(ready).filter((id) => /^c[0-9]+p[0-9]+$/.test(id) && !listed.has(id))
    if (older.length)
      body += '<h3>Saved lessons</h3>' + older.map((id) => lessonRow(id, ready[id].title)).join('')
  }
  const numbered = (letter) =>
    Object.keys(ready)
      .filter((id) => id[0] === letter && /^\d+$/.test(id.slice(1)))
      .sort((a, b) => b.slice(1) - a.slice(1))
  const asked = numbered('q'),
    explained = numbered('f')
  if (asked.length)
    body +=
      '<h3>Your questions</h3>' +
      asked.map((id) => lessonRow(id, ready[id].question || ready[id].title)).join('')
  if (book.code && explained.length)
    body +=
      '<h3>Explained files</h3>' +
      explained.map((id) => lessonRow(id, files[id.slice(1)]?.path || ready[id].title)).join('')
  lessonPanel('shelf', 'Lessons', '<div class="ls-shelf">' + body + '</div>')
  if (keep >= 0) dlg.scrollTop = keep
  // Your place can be far down. What went wrong, or is being written, stands at the top and comes first.
  else if (!L.job && !L.error) {
    const here = $('panel').querySelector('.ls-row .solid, .ls-current > .ls-row')
    if (here && here.getBoundingClientRect().bottom > dlg.getBoundingClientRect().bottom)
      here.scrollIntoView({ block: 'center' })
  }
  lessonNeedPlan()
}
/** The buttons that write many lessons of a book at once, for what is not there yet. */
function lessonBatch(parts, missing, dives, next) {
  const loud = next ? 'ghost' : 'solid'
  const chapters = missing.length &&
    btn((missing.length === parts.length ? 'Create all chapters' : 'Create remaining chapters') + ' · ' + missing.length,
      'createEvery()', dives.length ? 'ghost' : loud)
  const both = dives.length &&
    btn((missing.length ? 'Create everything' : 'Create remaining deep dives') + ' · ' + (missing.length + dives.length),
      'prepareBook()', loud)
  const only = chapters && both && btn('Create only deep dives · ' + dives.length, "prepareBook('dives')")
  return chapters || both ? '<div class="actions ls-batch">' + [both, chapters, only].filter(Boolean).join('') + '</div>' : ''
}

// ---- Asking the app to write lessons

function lessonCanWrite() {
  if (!bridge) {
    toast('Lessons are written in Cadence.app.')
    return false
  }
  if (!lessonTutor()) {
    openLessons()
    return false
  }
  if (L.job) {
    lessonProgressPanel()
    return false
  }
  return true
}
function lessonJob(job) {
  return { ids: [], done: [], open: '', question: '', line: '', started: Date.now(), waiting: false, ...job }
}
function lessonStartJob(job, message) {
  // A lesson being watched goes on. Its list of deep dives shows what is being written.
  const stay = L.play && !L.play.ended && L.view === 'player'
  const back = job.question ? L.askAt.back : L.play?.id
  const started = (L.job = lessonJob({ own: true, back, ...job }))
  L.error = ''
  lessonSubmit(started, message)
  if (stay) {
    toast('Writing it now. You can keep watching.')
    lessonPartsBar()
  } else lessonProgressPanel()
  lessonStats()
}
function lessonSubmit(started, message) {
  started.heard = false
  // Settings can change in another window between confirmation and the native request.
  if (started.tutor) message.tutor = started.tutor
  const field = lessonFieldChosen()
  if (field) message.field = field[0]
  send('lessonMake', message)
  // The app answers at once when it starts a job. Silence means it is still writing another book's
  // lessons and only showed a notice, so nothing is being written for this page.
  setTimeout(() => {
    if (L.job !== started || started.heard) return
    L.job = null
    if (L.view === 'progress' && started.question)
      askAgain('Your question was not sent, because other lessons are being written. Try again later.')
    else if (L.view === 'progress') openLessons()
    else lessonRedraw()
  }, 5000)
}
function createLessons(ids) {
  ids = ids.filter((id) => lessonIdOK(id) && !lessonReady(id))
  if (!ids.length || !lessonCanWrite()) return
  // Many lessons take a while and use up a plan or cost money, so say so before starting.
  if (ids.length > 6 && L.view !== 'confirm') {
    L.pending = ids
    return lessonPanel(
      'confirm',
      'Lessons',
      '<h2>Create ' +
        ids.length +
        ' lessons?</h2><p>' +
        esc(lessonTutor()) +
        ' takes a few minutes for each one. ' + LESSON_COST +
        ' You can keep studying while they are written, and stop at any time. Finished lessons are kept.</p><div class="actions">' +
        btn('Back', 'openLessons()') +
        btn('Create ' + ids.length + ' lessons', 'createLessons(L.pending)', 'solid') +
        '</div>',
    )
  }
  const first = ids.slice(0, LESSON_BATCH)
  lessonStartJob({ ids, open: ids.length === 1 ? ids[0] : '', tutor: lessonTutor(), submitted: first.length },
    { ids: first })
}
/** Whether a saved lesson can be written again: one that the plan of a book still offers. A walkthrough
    has its own way to start over, and an answer can be asked for again. */
function lessonCanRewrite(id) {
  return !!(bridge && window.canChooseField && lessonTutor() && !L.job && lessonReady(id) &&
    L.chapters.some((chapter) => chapter.id === id || chapter.dives.some((part) => part.id === id)))
}
/** Write a saved lesson again. It takes as long and costs as much as a new one, so it is asked first. */
function lessonRewrite(id, sure = false) {
  if (!lessonCanRewrite(id)) return lessonCanWrite() && openLessons()
  if (sure)
    return lessonStartJob({ ids: [id], open: id, again: true, tutor: lessonTutor() }, { ids: [id], again: true })
  const chapter = L.chapters.find((entry) => entry.id === id || entry.dives.some((part) => part.id === id)),
    dive = chapter.dives.find((part) => part.id === id),
    field = lessonFieldChosen() || lessonFields().find(([k]) => k === L.index.field.k)
  lessonPanel('confirm', 'Lessons',
    '<h2>Write this lesson again?</h2><p class="ls-about">' + esc((dive || chapter).title) + '</p>' +
    '<p>' + lessonWriter() + ' reads this part of the book once more and writes a new lesson' +
    (field ? ', taught as ' + esc(field[1]) : '') + '. ' + LESSON_COST + '</p>' +
    '<p class="summary ls-aside">The lesson you have stays until the new one is ready. Then your place in it and your answers to its questions are gone, because the new one has other scenes.</p>' +
    '<div class="actions">' + btn('Back', 'openLessons()') +
    btn('Write it again', "lessonRewrite('" + id + "',true)", 'solid') + '</div>')
}
// The import offers one decision for the whole PDF. The plan is local. Choosing a tutor
// or receiving a late plan must never submit a request or replace an unrelated panel.
function prepareBook(scope = 'all') {
  if (book.code || !bridge) return
  L.planFailed = false
  if (!lessonTutor() || !lessonParts().length) {
    lessonPanel('prepare', 'Animated lessons',
      '<h2>Prepare lessons for this book?</h2>' +
      '<p>Watch a chapter overview, then jump straight to a deep dive on any part of a long chapter.</p>' +
      '<div class="actions">' + btn('Read without lessons', 'closePanel()') +
      (lessonTutor() ? '<span role="status">Finding chapters and deep dives…</span>' :
        btn('Choose your tutor', "send('tutorSettings')", 'solid')) +
      '</div><p class="summary">Nothing is sent until you confirm. You can also do this later in Lessons.</p>')
    lessonNeedPlan()
    return
  }
  if (!lessonCanWrite()) return
  // Submit in reading order so the opening chapter and its parts can be watched first.
  const chapters = scope === 'dives' ? 0 : lessonMissing(L.chapters).length
  const entries = L.chapters.flatMap(ch => {
    if (scope === 'chapters') return [ch]
    if (scope === 'dives') return ch.dives
    return [ch, ...ch.dives]
  })
  L.pending = lessonMissing(entries)
  const count = L.pending.length, dives = count - chapters
  if (!count) return openLessons()
  const totals = [chapters && (chapters + ' chapter lesson' + (chapters === 1 ? '' : 's')),
    dives && (dives + ' deep dive' + (dives === 1 ? '' : 's'))].filter(Boolean).join(' + ')
  lessonPanel('confirm', 'Animated lessons',
    '<h2>' + (chapters ? 'Prepare this book?' : 'Prepare the deep dives?') + '</h2>' +
    '<div class="ls-note"><b>' + totals + '</b></div>' +
    '<p>Cadence sends the text for these lessons to ' + lessonWriter() +
    '. ' + LESSON_COST + ' It may take many requests.</p>' +
    '<p class="summary ls-aside">Keep reading while lessons are written. Each one is available as soon as it’s ready. Saved lessons are skipped.</p>' +
    (count > LESSON_BATCH ? '<p class="ls-aside">Keep this book open to start each batch of 400 lessons.</p>' : '') +
    '<div class="actions">' + (scope === 'import' ? btn('Read without lessons', 'closePanel()') : btn('Back', 'openLessons()')) +
    btn('Create ' + count + (count === 1 ? ' lesson' : ' lessons'), 'createLessons(L.pending)', 'solid') + '</div>')
}
function createEvery() {
  if (book.code) return createLessons(lessonMissing(lessonParts()))
  prepareBook('chapters')
}
/** Who writes, for example "Claude (Opus 5.6)". The app asks the tutor for the name of the model,
    so that part is filled in by tutorModelNamed a moment later. */
function lessonWriter() {
  send('tutorModel')
  return esc(lessonTutor()) + '<span id="lsModel"></span>'
}
function tutorModelNamed(name) {
  const place = $('lsModel')
  if (place) place.textContent = name ? ' (' + name + ')' : ''
}
function lessonProgressPanel() {
  const job = L.job
  if (!job || job.cancelled) return openLessons()
  const count = job.ids.length
  lessonPanel(
    'progress',
    'Lessons',
    '<h2>' +
      (job.walk
        ? 'Explaining the whole project'
        : job.lab
          ? 'Building your lab'
          : job.question
            ? 'Working on your answer'
            : count > 1
              ? 'Writing ' + count + ' lessons'
              : 'Writing your lesson') +
      '</h2><p class="summary">' +
      (job.question
        ? '“' + esc(job.question) + '”'
        : lessonWriter() +
          (job.walk
            ? ' draws the map of the project, explains each part and follows requests through it. Each chapter can be watched as soon as it is ready.'
            : ' reads the source, plans the scenes and writes the narration. Cadence then checks every scene against the source.')) +
      '</p><p id="lsStatus" class="ls-status" role="status"></p><p class="summary"><span id="lsElapsed"></span> ' +
      (job.walk
        ? 'A small project takes five to ten minutes, a large one half an hour or more.'
        : 'A lesson usually takes a few minutes.') +
      '</p><div class="actions">' +
      btn('Cancel', 'lessonCancel()') +
      (lessonIdOK(job.back || '') ? btn('Back to the lesson', "watchLesson('" + job.back + "',{paused:true})") : '') +
      btn('Keep studying', 'closePanel()', 'solid') +
      '</div><p class="summary">Keep studying closes this window. Writing goes on, and Cadence tells you when a lesson is ready.</p>',
  )
  job.waiting = true
  clearInterval(L.clock)
  L.clock = setInterval(lessonTick, 1000)
  lessonTick()
}
function lessonTick() {
  const job = L.job
  if (!job || L.view !== 'progress') return clearInterval(L.clock)
  const seconds = Math.floor((Date.now() - job.started) / 1000)
  $('lsElapsed').textContent = Math.floor(seconds / 60) + ':' + pad(seconds % 60) + ' so far.'
  $('lsStatus').textContent =
    (job.ids.length > 1 ? job.done.length + ' of ' + job.ids.length + ' ready · ' : '') +
    (job.line || 'Starting…')
}
/** The app stops the tutor and answers with lessonDone, usually within seconds. Until then it is busy. */
function lessonCancel() {
  const job = L.job
  if (!job) return openLessons()
  send('lessonCancel')
  job.cancelled = true
  openLessons()
  // The list must never stay locked because an answer went missing.
  setTimeout(() => L.job === job && lessonFinished(''), 15000)
}
// The app may still be writing for this edition after the page was opened again.
function lessonProgress(text) {
  L.job ??= lessonJob({ own: false })
  L.job.heard = true
  L.job.line = String(text)
  if (L.view === 'progress') lessonTick()
  else lessonStats()
}
// A saved lesson and the end of the job often arrive together, and reading the index takes a moment.
// Handling the app's messages in order keeps "ready" from being overtaken by "done".
// Without an id it is the plan that is ready.
function lessonsChanged(id = '') {
  return lessonNext(async () => {
    await lessonRefresh()
    if (id) return lessonArrived(String(id))
    if (L.view === 'prepare' && !lessonParts().length) return lessonPlanFailed()
    window.walkResume?.()
  })
}
function lessonDone(error = '') {
  return lessonNext(() => lessonFinished(String(error)))
}
/** The app's messages are handled one after another, and one that fails must not hold up the rest. */
function lessonNext(work) {
  return (L.busy = L.busy.then(work).catch((error) => globalThis.console?.error(error)))
}
async function lessonArrived(id) {
  delete L.broken[id]
  const info = id && lessonReady(id)
  if (!info) return
  L.reading.delete(id)
  delete L.data[id] // an older copy of this lesson may have been read
  const job = L.job
  if (job) job.heard = true
  if (job && !job.done.includes(id)) job.done.push(id)
  const answer = job?.question && id[0] === 'q'
  const awaited = job && (job.open === id || answer)
  if (answer) {
    L.draft = null
    if (job.back) {
      lessonPlace(id).back = job.back
      save()
    }
  }
  // Written again, it has other scenes. Your place and "watched" belong to the old ones, and would
  // keep the new lesson from being offered.
  if (S.lessons[id]) {
    if (!job?.again && S.lessons[id].text) await lessonScript(id) // to compare it with the old one
    if (job?.again || lessonChanged(id)) {
      lessonForget(id)
      save()
    }
  }
  if (awaited && job.waiting && L.view === 'progress' && lessonIdOK(id)) {
    if (!job.lab) return watchLesson(id)
    // Start with a prediction. Narration could give away the answer.
    if (info.discovery) return Discovery.tutor(id)
    return lessonPanel(
      'labResult',
      'Your lab',
      '<h2>No checked exercise this time</h2><p>The animated lesson is ready. It came without a usable exercise linked to the source.</p>' +
        '<div class="actions">' + btn('Back to map', 'Discovery.path()') +
        btn('Watch lesson', "watchLesson('" + id + "')", 'solid') + '</div>',
    )
  }
  toast((id[0] === 'q' ? 'Answer ready: ' : 'Lesson ready: ') + info.title)
  lessonRedraw()
}
function lessonFinished(error) {
  const job = L.job
  // Continue a confirmed book only after the previous batch finishes successfully.
  if (!error && !job?.cancelled && job && job.submitted < job.ids.length) {
    if (job.tutor !== lessonTutor()) error = 'Tutor changed. Confirm the remaining lessons again.'
    else {
      const ids = job.ids.slice(job.submitted, job.submitted + LESSON_BATCH)
      job.submitted += ids.length
      lessonSubmit(job, { ids })
      return
    }
  }
  L.job = null
  clearInterval(L.clock)
  if (job?.cancelled) {
    toast('Stopped. Finished lessons are kept.')
    error = ''
  }
  const made = job?.done.length || 0
  if (L.view === 'player') lessonPartsBar()
  if (L.view === 'dives') showDives()
  if (error) {
    L.error = error
    L.errorSeen = false
    // Never take a test or a lesson off the screen for this, and open nothing for a job that was
    // started before this page was. The list keeps the reason.
    // Nor stop the narration of the book. The mark on the Lessons button stays instead.
    if (job?.own && (L.view === 'progress' || (!dlg.open && !playing))) {
      L.errorSeen = true
      lessonPanel(
        'failed',
        'Lessons',
        '<h2>' +
          (made ? 'Some lessons were not written' : 'That didn’t work') +
          '</h2><p>' +
          esc(error) +
          '</p>' +
          (job.question ? '<div class="ls-note">' + esc(job.question) + btn('Ask again', 'askAgain()') + '</div>' : '') +
          (made
            ? '<p class="summary">' +
              made +
              (made === 1 ? ' lesson was' : ' lessons were') +
              ' finished and kept.</p>'
            : job.again
              ? '<p class="summary">The lesson you have was not changed.</p>'
              : '') +
          '<div class="actions">' +
          btn('Tutor Settings', "send('tutorSettings')") +
          btn('Lessons', 'openLessons()', 'solid') +
          '</div>',
      )
    } else {
      toast('Lessons stopped: ' + error)
      if (L.view === 'progress' || L.view === 'shelf') openLessons() // it still says "Writing…"
    }
  } else if (L.view === 'progress' || L.view === 'shelf') openLessons()
  lessonStats()
}
function updateTutor(label) {
  const same = window.tutorLabel === String(label || '')
  window.tutorLabel = String(label || '')
  L.queuedWalk = null
  lessonNeedPlan()
  if (tab === 2) draw() // only a tutor may have better tests to offer
  // A form that names who gets the text must not stay open when that is someone else now.
  // With the same tutor only the model can have changed.
  if (dlg.open && $('panel').querySelector('#betterQuestions')) betterQuestions()
  else if (L.view === 'prepare') prepareBook('import')
  else if (same && L.view === 'confirm') send('tutorModel')
  else if (L.view === 'path') window.Discovery?.path()
  else if (L.view === 'player') lessonPartsBar()
  else if (['shelf', 'failed', 'confirm', 'dives'].includes(L.view)) openLessons()
  else lessonStats()
}

// ---- Asking a question

function generatedOpening(item) {
  return !book.code && item === A[0] && item?.t?.endsWith('. Listen for the main idea and how you could use it.')
}
function labPosition() {
  if (book.code || !generatedOpening(cur())) return S.i
  return A.findIndex(item => !generatedOpening(item) && !item.focus && !item.quiz)
}
/** The file that a scene, or a lesson about one file, explains. Null in a book. */
function lessonFile(P, scene) {
  return book.code ? files[scene?.ref?.file ?? scene?.file ?? P.lesson.source?.file] : null
}
/** What a question from a lesson is about. "Why does this wait?" means what is on the screen, not
    where the audio is, and the tutor does not see the screen. So the question names it. */
function lessonPlaceAsked(P) {
  const scene = P.ended ? null : P.lesson.scenes[P.scene],
    file = lessonFile(P, scene),
    source = P.lesson.source || {}
  // A walkthrough and a lesson about one file belong to no chapter. The chapter of the file decides
  // which other files the tutor is given.
  const named = source.ch ?? (file ? C.findIndex((chapter) => chapter.name === file.area) : -1)
  const ch = named >= 0 ? named : A[S.i].ch
  return {
    ch,
    i: scene?.ref?.i ?? source.from ?? C[ch]?.at ?? S.i,
    about: 'About “' + (scene?.title || P.lesson.title || '').slice(0, 120) + '”' + (file ? ' in ' + file.path.slice(-160) : '') + ': ',
    back: P.id,
  }
}
function askLesson(lab = false) {
  // Only one job can run. The lesson on the screen need not end for that.
  if (L.play && L.job) return toast('A question has to wait until the other lessons are written. You can stop those in Lessons.')
  if (!lessonCanWrite()) return
  const position = lab ? labPosition() : S.i
  if (position < 0) return toast('No readable passage for a lab. Try the offline sample.')
  const at = L.play && !lab ? lessonPlaceAsked(L.play) : { ch: A[position].ch, i: position, about: '', back: '' }
  askForm({ ...at, tutor: lessonTutor(), lab }, L.draft?.askAt.lab === lab ? L.draft.question : '')
}
/** The form once more with a question that has no answer yet, about the same place. */
function askAgain(problem = '') {
  if (L.draft && lessonCanWrite()) askForm({ ...L.draft.askAt, tutor: lessonTutor() }, L.draft.question, problem)
}
function askForm(askAt, question, problem = '') {
  L.askAt = askAt
  const { lab, ch, about } = askAt
  const tutor = esc(askAt.tutor)
  const back = lab ? 'Discovery.path()'
    : askAt.back ? "watchLesson('" + askAt.back + "',{paused:true})" : 'openLessons()'
  const prompt = lab
    ? '<h2>Build a lab · ' + esc(C[ch].name) + '</h2><p class="summary">Pick one thing to change. Your tutor will try to build an experiment alongside the animation. Your request and '
    : '<h2>What is unclear?</h2>' + (about ? '<p class="ls-about">' + esc(about.replace(/: $/, '')) + '</p>' : '') +
      '<p class="summary">' + tutor + ' answers with a short animated lesson. Your question and '
  lessonPanel(
    'ask',
    'Ask ' + lessonTutor(),
    prompt +
      (book.code ? 'source files from this snapshot' : 'text from this chapter') +
      ' are sent to ' +
      tutor +
      (lab ? '. ' + LESSON_COST + ' This request excludes your practice history' : '') +
      '.</p><textarea id="lsQuestion" maxlength="' +
      (LESSON_QUESTION - about.length) +
      '" aria-label="Your question" placeholder="For example: why does this step come first?"></textarea><p id="lsAskError" class="summary error" role="alert"></p><div class="actions">' +
      btn('Back', back) +
      btn('Ask ' + tutor, 'sendQuestion()', 'solid') +
      '</div>',
  )
  const example = book.code
    ? 'Trace one input through this chapter’s code. If I change one condition, what breaks first and why?'
    : 'What changes if I remove one key assumption? Compare the outcomes and show where the idea stops working.'
  $('lsQuestion').value = question || (lab ? example : '')
  $('lsAskError').textContent = problem
  $('lsQuestion').focus?.()
}
function sendQuestion() {
  const question = String($('lsQuestion').value || '').trim()
  if (question.length < 3) return ($('lsAskError').textContent = 'Write your question first.')
  if (L.askAt.tutor !== lessonTutor()) {
    // Changed in Tutor Settings while the form was open. Never send to someone it does not name.
    L.askAt.tutor = lessonTutor()
    return ($('lsAskError').textContent =
      'Your tutor is now ' + (lessonTutor() || 'off') + '. Press the button again to send it there.')
  }
  // Begun meanwhile, for example in another window. The form keeps what was typed.
  if (L.job)
    return ($('lsAskError').textContent = 'Other lessons are being written. Send your question when they are ready.')
  if (!lessonCanWrite()) return
  // Kept until the answer is there. A usage limit must not cost what was typed.
  L.draft = { question, askAt: L.askAt }
  const job = { question: L.askAt.about + question, ...(L.askAt.lab ? { lab: true } : {}) }
  lessonStartJob(job, { ...job, ch: L.askAt.ch, i: L.askAt.i })
}

// ---- Opening a lesson

/** A short mark of what a lesson says. The id of a step is made from its sentence. */
function lessonText(flat) {
  let mark = 0
  for (const letter of flat.map((entry) => entry.id).join()) mark = (mark * 31 + letter.charCodeAt(0)) >>> 0
  return flat.length + '.' + mark.toString(36)
}
/** Whether a lesson says something else now than when you had a place in it. A place from before this was
    kept has no mark and counts as unchanged. */
function lessonChanged(id) {
  const text = S.lessons[id]?.text,
    flat = Scenes.flatten(L.data[id])
  return !!text && flat.length > 0 && text !== lessonText(flat)
}
/** Forget your place in a lesson that has other scenes now. What is kept beside the place stays: recall.js
    has there what you said about the lesson in your own words. */
function lessonForget(id) {
  const { scene, step, done, picks, again, text, ...kept } = S.lessons[id]
  if (Object.keys(kept).length) S.lessons[id] = { scene: 0, step: 0, done: false, picks: {}, ...kept }
  else delete S.lessons[id]
}
/** Your place in a lesson, at the start if there is none yet. */
function lessonPlace(id) {
  const mine = (S.lessons[id] ??= { scene: 0, step: 0, done: false, picks: {} })
  mine.picks ??= {}
  return mine
}
/** A lesson that is listed but cannot be read counts as missing, so that it can be created again. The
    pipeline keeps a damaged file under another name and leaves it out of the next plan. */
function lessonUnreadable(id, missing) {
  L.broken[id] = true
  toast('This lesson can’t be opened, because its file is ' + (missing ? 'missing' : 'damaged') +
    (bridge && lessonTutor() && id[0] === 'c' ? '. You can create it again in Lessons.' : '.'))
  lessonRedraw()
  if (bridge) send('lessonPlan')
}
/** Open a lesson where you left it. `restart` begins again, `paused` shows it without speaking. A `visit`
    looks at one scene and changes nothing that is kept: not the place, the answers or whether it is done. */
async function watchLesson(id, { restart = false, paused = false, visit = null } = {}) {
  if (!lessonIdOK(id)) return
  const token = ++L.navigation
  const result = L.data[id] ? 'cached' : await lessonScript(id)
  if (token !== L.navigation) return
  if (result === 'replaced') return toast('This lesson was updated. Select it again in Lessons.')
  const lesson = L.data[id]
  const flat = Scenes.flatten(lesson)
  if (!flat.length) return lessonUnreadable(id, !lesson && result === 'missing')
  delete L.broken[id]
  if (!visit && lessonChanged(id)) lessonForget(id)
  const picks = visit && !lessonChanged(id) && S.lessons[id]?.picks,
    mine = visit ? { scene: lessonExplains(lesson, clamp(visit.scene, 0, lesson.scenes.length - 1)), step: 0, done: false, picks: { ...picks } } : lessonPlace(id)
  mine.text = lessonText(flat)
  if (restart) Object.assign(mine, { scene: 0, step: 0 })
  // Seen to the end and opened again, its questions are asked again. What was answered first stays.
  if (restart || (mine.done && !mine.scene && !mine.step)) mine.again = {}
  const chapter = L.chapters.find((entry) => entry.id === id)
  const group = chapter || L.chapters.find(entry => entry.dives.some(part => part.id === id))
  const at = flat.findIndex((entry) => entry.scene === mine.scene && entry.step === mine.step)
  // Without any way to speak, a lesson that waited for the voice would never move.
  const voiceless = !bridge && !window.speechSynthesis
  const P = {
    id,
    lesson,
    chapter,
    group,
    flat,
    steps: lesson.scenes.map((_, k) => flat.filter((entry) => entry.scene === k).length),
    left: flat.map((_, n) => flat.slice(n).reduce((sum, entry) => sum + entry.say.length, 0)), // letters still to be said
    tones: Scenes.tones(lesson), // a thing keeps its colour in every scene
    mine, // your place. A new walkthrough may remove it from S while this lesson is open
    n: 0,
    scene: -1, // the scene that is drawn
    drawing: null,
    playing: false,
    muted: L.muted || voiceless,
    tell: voiceless, // whether to say how one goes on without sound
    wait: '', // 'pick' or 'lab' while the lesson waits for the learner
    visit, // {scene, back}: opened from a question elsewhere, which back() shows again
    review: null, // the scene that is seen again from the last screen
    card: null, // the last screen, once it has been made
    counted: {}, // the answers that Recall has been given
    answered: '', // and how they were when the last screen was made
    ended: false,
    spoken: -1, // the step whose sentence has been said to the end
    token: 0, // changes whenever narration is stopped, so a late end of speech is ignored
    loading: -1, // the step whose audio is being made
    heard: -1, // the step in the audio element
    ready: new Set(), // steps whose audio exists
    kinds: {}, // and the kind of its file, by step: 'm4a' or 'wav'
    mute: new Set(), // steps that the narrator cannot say. The Mac voice says them
    told: false, // whether the app has been told that this lesson is playing
    audio: typeof Audio === 'function' ? new Audio() : null,
    speaking: false,
    timer: 0,
    offer: 0,
    watchdog: 0,
  }
  lessonPanel('player', 'Lesson · ' + lesson.title, lessonPlayer(P), 'theater') // closes the last one
  L.play = P
  $('lsCount').innerHTML = lessonSceneMenu(P)
  if (L.cinema) lessonAwake()
  P.playing = !paused && !P.muted
  lessonGo(Math.max(0, at), { instant: true })
  if (L.transcript) lessonTranscript(true)
  // The dialog gives focus to its close button, where Space would end the lesson.
  $('lsPlay').focus?.()
}

// ---- The player around the picture

// Icons that only the player needs. icon() in app.js draws them.
Object.assign(glyphs, {
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  more: 'M3 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0M17 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  silent: 'M3 9h4l5-4v14l-5-4H3ZM16 9l6 6M22 9l-6 6',
  captions: 'M3 5h18v14H3ZM7 11h3M14 11h3M7 15h6M17 15h0',
  plain: 'M3 5h18v14H3ZM5 22L19 2',
  transcript: 'M4 5h16M4 10h10M4 15h16M4 20h7',
  cinema: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  ask: 'M4 4h16v12h-9l-5 4v-4H4ZM9.8 8.3q.2-1.5 2.2-1.5t2.2 1.6q0 1.1-2.2 2M12 13.1v.1',
})
/** A control of the player: an icon, its name where the window has room for it, and a tip with its key. */
function lessonTool(id, action, glyph, name) {
  return '<button id="' + id + '" class="ls-tool" onclick="' + action + '" aria-label="' + name + '">' +
    '<i>' + icon(glyph, 18) + '</i><span>' + name + '</span></button>'
}
/** A tip names a control and its key. lesson.css shows it for the keyboard focus too, which the Mac does
    not do with a title. */
const lessonTip = (text) => ' data-tip="' + text + '"'
/** Everything around the picture, made once for a lesson. lessonGo, lessonHead and lessonControls only
    fill in what changes, so nothing loses the focus or jumps. */
function lessonPlayer(P) {
  const name = esc(lessonName(P)),
    deeper = P.chapter && (P.chapter.dives.length || (bridge && lessonTutor()))
  return (
    '<div id="lsPlayer" class="ls-player"><div class="ls-head">' +
    '<button id="lsLeave" class="ls-back" onclick="lessonLeave()">' + icon('left', 16) +
    '<span id="lsBack"></span></button><div class="ls-where">' +
    (P.group?.dives.length
      ? '<button class="ls-name" title="' + name + '" popovertarget="lsChapter"><span>' + name + icon('down', 14) + '</span></button>' +
        '<div id="lsChapter" class="ls-menu" popover ontoggle="lessonMenuShown(this)">' +
        '<div id="lsParts" class="ls-parts" role="group" aria-label="Chapter and deep dives"></div></div>'
      : '<div class="ls-name" title="' + name + '"><span>' + name + '</span></div>') +
    '<h2 id="lsTitle"></h2></div><div id="lsLinks" class="ls-links"></div></div>' +
    '<div class="ls-body"><div class="ls-show">' +
    '<div class="ls-picture"><div class="ls-frame"><div id="lsStage" class="ls-stage"></div></div>' +
    '<div id="lsOffer" class="ls-pill" hidden></div>' +
    '<div id="lsPill" class="ls-pill" hidden><span id="lsHint" role="status"></span>' +
    '<button id="lsGo" onclick="lessonOn()"></button></div></div>' +
    '<div class="ls-words">' + lessonRoom(P) + '<div id="lsCaption" class="ls-caption" onclick="lessonTap()"></div></div>' +
    '<div id="lsExact" class="ls-exact" role="region" aria-label="Exact details" tabindex="0" hidden></div></div>' +
    '<section id="lsText" class="ls-text" aria-label="Transcript" hidden><div class="ls-find">' +
    '<input id="lsFind" type="search" placeholder="Find in this lesson" aria-label="Find in this lesson" autocomplete="off" spellcheck="false" oninput="lessonFind(this.value)" onkeydown="lessonFindKey(event)">' +
    '<button onclick="lessonTranscript(false)" aria-label="Close the transcript">×</button></div>' +
    // Whoever scrolls or drags reads somewhere else. lessonLineNow() takes that back while the sentence is in view.
    '<div id="lsLines" class="ls-lines" onclick="lessonLineClick(event)" onwheel="L.play.away=true" onmousedown="L.play.away=true" onscroll="lessonLineSeen()"></div>' +
    '<button id="lsNow" class="ls-now-button" onclick="lessonLineBack()" hidden>Back to the current sentence</button></section></div>' +
    // A click in the line leaves the focus where it is, so that Space and the arrows keep their meaning.
    '<div id="lsBar" class="ls-bar" role="group" aria-label="Scenes" onmousedown="event.preventDefault()">' + lessonSegments(P) + '</div>' +
    '<div class="ls-controls"><div><button onclick="lessonStep(-1)" aria-label="Previous step"' +
    lessonTip('Previous step (←)') + '>' + icon('back', 18, true) + '</button>' +
    '<button id="lsPlay" class="solid" onclick="lessonToggle()"></button>' +
    '<button onclick="lessonStep(1)" aria-label="Next step"' + lessonTip('Next step (→)') + '>' +
    icon('next', 18, true) + '</button><div id="lsCount" class="ls-jump"></div><span id="lsTime" class="ls-time"></span></div>' +
    '<div><button id="lsSpeed" onclick="lessonSpeed()"' + lessonTip('Speed. Click for the next one') + '></button>' +
    lessonTool('lsSound', 'lessonSound()', 'sound', 'Voice') +
    lessonTool('lsCaptions', 'lessonCaptions()', 'captions', 'Captions') +
    lessonTool('lsTranscript', 'lessonTranscript()', 'transcript', 'Transcript') +
    lessonTool('lsCinema', 'lessonCinema()', 'cinema', 'Cinema') +
    '<button id="lsMore" onclick="walkToggle()"' + lessonTip('The exact version of this scene. D reads it aloud') + ' hidden>Exact details</button>' +
    (deeper ? '<button onclick="lessonDeeper()"' + lessonTip(P.chapter.dives.length ? 'Lessons about the parts of this chapter' : 'Ask for a closer look at this scene') + '>Go deeper</button>' : '') +
    (bridge ? '<button onclick="askLesson()"' + lessonTip('Ask about this scene') + '>Ask</button>' : '') +
    '<button popovertarget="lsKeys" aria-label="Keys"' + lessonTip('All keys (?)') + '>?</button></div></div>' +
    '<div id="lsKeys" class="ls-keys" popover><h3>Keys in a lesson</h3><dl>' +
    LESSON_KEYS.filter(([key]) => key !== 'D' || window.walkRead).map(([keys, does]) =>
      '<dt>' + keys.split(' ').map((key) => '<kbd>' + key + '</kbd>').join('') + '</dt><dd>' + does + '</dd>').join('') +
    '</dl></div></div>'
  )
}
/** What the question mark shows. The help of the app (extras.js) has the same list. */
const LESSON_KEYS = [
  ['Space', 'Play and pause, or go on'],
  ['← →', 'The sentence before and after'],
  ['↑ ↓', 'The scene before and after'],
  ['1 2 3', 'Choose an answer'],
  ['M', 'Voice on or off'],
  ['C', 'Text below the picture on or off'],
  ['T', 'The whole text, with a search'],
  ['F', 'Cinema: only the picture and its text'],
  ['D', 'Read the exact details aloud'],
  ['Return', 'At the end, start what comes next'],
  ['Esc', 'Leave the cinema, then the lesson'],
]
/** What lesson this is. Its scene has its own title beside it. */
function lessonName(P) {
  const dive = P.group?.dives.findIndex((part) => part.id === P.id) ?? -1
  return (dive < 0 ? '' : 'Deep dive ' + (dive + 1) + ' · ') + (P.lesson.title || '')
}
/** Whether the picture of a step already shows its sentence. A question does, with its explanation. */
const lessonInPicture = (P, entry) => P.lesson.scenes[entry.scene].kind === 'quiz'
/** Invisible copies of the longest sentences. They keep the room for the caption at any width of the
    window, so that the picture never moves. */
function lessonRoom(P) {
  return P.flat.filter((entry) => !lessonInPicture(P, entry)).map((entry) => entry.say)
    .sort((a, b) => b.length - a.length).slice(0, 3)
    .map((say) => '<div class="ls-room" aria-hidden="true">' + esc(say) + '</div>').join('')
}
/** The scenes as one line: each is as wide as it has steps, and a question or a lab has a mark. */
function lessonSegments(P) {
  let before = 0
  return P.lesson.scenes.map((scene, k) => {
    const late = 2 * before + P.steps[k] > P.flat.length // its tip opens to the left, inside the window
    before += P.steps[k]
    const kind = scene.kind === 'quiz' ? 'question' : Scenes.slidersOf(scene) ? 'lab' : '',
      title = esc(scene.title || ''),
      mark = kind && '<b class="ls-mark">' + (kind === 'lab' ? icon('tune', 11) : '?') + '</b>'
    return '<button class="ls-seg' + (late ? ' ls-late' : '') + '" style="flex:' + P.steps[k] + '" tabindex="-1" onclick="lessonScene(' + k + ')"' +
      ' aria-label="Scene ' + (k + 1) + (kind ? ', ' + kind : '') + ': ' + title + '"' + lessonTip((k + 1) + ' · ' + title) + '><i></i>' + mark + '</button>'
  }).join('')
}
/** Show in the line of scenes how far the lesson has come. */
function lessonBar(P) {
  const here = P.ended ? null : P.flat[P.n],
    stop = here?.scene ?? P.lesson.scenes.length - 1 // where Tab enters the line
  Array.from($('lsBar').children || []).forEach((segment, k) => {
    const filled = !here || k < here.scene ? 100 : k > here.scene ? 0 : (100 * (here.step + 1)) / P.steps[k]
    segment.firstChild.style.width = filled + '%'
    segment.classList.toggle('ls-done', filled === 100)
    segment.classList.toggle('ls-now', k === here?.scene)
    if (k === here?.scene) segment.setAttribute('aria-current', 'step')
    else segment.removeAttribute('aria-current')
    segment.tabIndex = k === stop ? 0 : -1
  })
}
/** All scenes in the Mac's own menu, which lies unseen over its text. In a chapter it marks the scene
    that is nearest to the audio. */
function lessonSceneMenu(P) {
  let near = -1, distance = Infinity
  if (P.chapter && cur().ch === P.chapter.ch)
    P.lesson.scenes.forEach((scene, k) => {
      const passage = scenePassage(scene), gap = Math.abs(passage - S.i)
      if (passage == null || A[passage]?.ch !== P.chapter.ch || gap >= distance) return
      distance = gap
      near = k
    })
  return '<span id="lsScene"></span>' + icon('down', 14) +
    '<select id="lsJump" aria-label="Go to a scene" onchange="lessonScene(Number(this.value));$(\'lsPlay\').focus()">' +
    P.lesson.scenes.map((scene, k) => '<option value="' + k + '">' + (k + 1) + ' · ' + esc(scene.title || '') +
      (near === k ? ' · Near your audio' : '') + '</option>').join('') + '</select>'
}
/** A long menu opens at the entry that belongs to what is on the screen. */
function lessonMenuShown(menu) {
  if (menu.matches(':popover-open')) menu.querySelector('.ls-here, [aria-current]')?.scrollIntoView({ block: 'nearest' })
}
/** How long the rest of the text takes at this speed. What a question or a lab takes is up to you. */
function lessonTime(P) {
  const { minutes } = lessonReady(P.id) || P.lesson
  if (P.ended || !minutes) return ''
  const left = (minutes * P.left[P.n]) / P.left[0] / S.rate
  return left < 1 ? 'under 1 min left' : Math.round(left) + ' min left'
}

// ---- What belongs to a scene: its deep dive, its picture, its title and its source

// A scene's verified source identifies its deep dive. The audio can be in a different chapter.
function scenePassage(scene) {
  if (scene?.kind === 'figure') return scene.item
  if (scene?.ref?.checked) return scene.ref.i
}
// A chapter and its parts share navigation, but keep separate scenes, answers and audio.
function sceneDive(P) {
  if (!P.chapter || P.ended) return
  const here = scenePassage(P.lesson.scenes[P.scene])
  return P.chapter.dives.find(part => part.from <= here && here < part.to)
}
function lessonPartsBar() {
  const P = L.play
  if (!P?.group?.dives.length) return
  const bar = $('lsParts'), current = sceneDive(P)
  const html = [P.group, ...P.group.dives].map((part, i) => {
    const id = part.id
    if (!lessonIdOK(id)) return ''
    const active = id === P.id, ready = lessonReady(id)
    const name = i ? 'Deep dive ' + i : 'Overview'
    const pages = i ? chapterPages(part) : ''
    const label = name + (pages ? ' · ' + pages : '')
    let action = '', state = ''
    if (active) state = 'Current'
    else if (ready) {
      action = "watchLesson('" + id + "')"
      const mine = S.lessons[id]
      state = mine?.done ? 'Watch again' : mine?.scene || mine?.step ? 'Continue' : 'Watch'
    } else if (lessonWriting(id)) state = L.job.ids.length > 1 ? 'Queued' : 'Writing…'
    else if (bridge && lessonTutor() && !L.job) {
      action = "createLessons(['" + id + "'])"
      state = 'Create'
    } else state = 'Not saved'
    const hint = (part === current ? 'This scene · ' : '') + state
    const title = esc(hint + ' · ' + label + ' · ' + part.title)
    return '<button data-part="' + id + '" aria-label="' + title + '"' +
      (active ? ' aria-current="true"' : '') + (part === current ? ' class="ls-here"' : '') +
      (action ? ' onclick="' + action + '"' : ' disabled') + '>' +
      '<span><small>' + (part === current ? 'This scene · ' : '') + esc(label) + '</small>' + esc(part.title) + '</span>' +
      '<em>' + (active ? 'You are here' : ready ? state + ' · ' + lessonMinutes(ready) : state) + '</em></button>'
  }).join('')
  if (html === P.partsHTML) return
  P.partsHTML = html
  const focused = document.activeElement?.dataset?.part
  bar.innerHTML = html
  if (focused && lessonIdOK(focused)) bar.querySelector('[data-part="' + focused + '"]')?.focus()
}
function lessonDeeper() {
  const P = L.play
  if (!P?.chapter) return
  const scene = P.lesson.scenes[P.scene]
  if (!P.chapter.dives.length) {
    askLesson()
    if (L.view === 'ask')
      $('lsQuestion').value = 'Can you explain “' + (scene?.title || P.chapter.title).slice(0, 450) +
        '” with a concrete example and show where it breaks down?'
    return
  }
  L.divePanel = { chapter: P.chapter, current: sceneDive(P) }
  showDives()
}
function showDives() {
  const { chapter, current } = L.divePanel
  const missing = lessonMissing(chapter.dives),
    open = chapter.dives.filter((part) => lessonReady(part.id) && !S.lessons[part.id]?.done),
    next = (open.includes(current) ? current : open[0])?.id
  lessonPanel(
    'dives', 'Deep dives',
    '<h2>' + esc(chapter.title) + '</h2>' +
      '<p class="summary">Each deep dive explores one part of the chapter. Your place in the chapter lesson is saved.</p>' +
      (missing.length > 1 && bridge && lessonTutor() && !L.job
        ? '<div class="ls-note">' + esc(lessonTutor()) + ' writes these. ' + LESSON_COST +
          btn('Create ' + missing.length + ' deep dives', 'createLessons(lessonMissing(L.divePanel.chapter.dives))') + '</div>'
        : '') +
      deepDiveRows(chapter.dives, current, next) +
      '<div class="actions">' + btn('All lessons', 'openLessons()') +
      btn('Back to chapter', "watchLesson('" + chapter.id + "',{paused:true})", next ? 'ghost' : 'solid') + '</div>',
  )
}
function lessonImages(i) {
  const q = A[i]
  if (!q) return []
  // The same pictures as the visual stop in draw() of app.js: the figure cut out of its page, or the page.
  const list = q.fig ? ['figures/' + q.fig + '.png'] : [],
    crops = q.crops || [],
    place = crops.length === 1 && region(i)
  if (place) return [...list, { page: 'pages/' + q.p + '.webp', region: place }]
  for (const [page, part] of crops)
    list.push((book.title ? 'pages/' + page : 'excerpts/' + page + '-' + part) + '.webp')
  return list
}
function lessonDraw(P, k) {
  P.drawing?.destroy()
  const host = $('lsStage')
  host.innerHTML = ''
  P.scene = k
  P.ended = false
  P.drawing = Scenes.draw(host, P.lesson.scenes[k], {
    images: lessonImages,
    open: lessonOpenAt,
    part: window.walkPart && ((k) => walkPart(k)),
    pick: (choice) => lessonPick(choice),
    picked: lessonPicks(P.mine)[k],
    revealed: lessonRevealed,
    tones: P.tones,
  })
}
/** Show step n of the flat list, and speak it when the lesson is playing. */
function lessonGo(n, { instant = false } = {}) {
  const P = L.play
  if (!P) return
  lessonHush()
  P.wait = ''
  P.spoken = -1
  n = Math.max(0, n)
  const entry = P.flat[n]
  // A scene that is seen again leads back to the end, unless somebody turns to another one.
  if (!entry || (P.review != null && entry.scene > P.review)) return lessonEnd()
  if (entry.scene !== P.review) P.review = null
  const mine = P.mine,
    fresh = entry.scene !== P.scene
  if (fresh) lessonDraw(P, entry.scene)
  // Arriving in the middle of a scene means coming back to it, so nothing should animate in again.
  P.drawing.apply(entry.step, instant || (fresh && entry.step > 0))
  if (n !== P.n) P.tell = false
  P.n = n
  if (P.review == null) Object.assign(mine, { scene: entry.scene, step: entry.step })
  if (fresh) save()
  else saveSoon()
  $('lsCaption').textContent = lessonInPicture(P, entry) ? '' : entry.say
  if (fresh) lessonHead()
  if (P.playing) lessonNarrate(n)
  lessonControls()
  lessonLineNow()
}
/** The first line, for a new scene: its title and its source. */
function lessonHead() {
  const P = L.play,
    scene = P.lesson.scenes[P.scene],
    links = $('lsLinks')
  lessonPartsBar()
  $('lsScene').textContent = 'Scene ' + (P.scene + 1) + ' of ' + P.lesson.scenes.length
  $('lsJump').value = P.scene
  $('lsTitle').textContent = $('lsTitle').title = scene.title || ''
  const focused = links.contains?.(document.activeElement)
  links.innerHTML = lessonChip(scene) + lessonSources(scene)
  if (focused) links.querySelector('button:enabled')?.focus()
  window.walkExact?.(scene)
}
/** What else there is about a scene's source, folded away so that its title keeps the room. */
function lessonSources(scene) {
  const places = window.walkProofs?.(scene) ?? [],
    more = [
      ...places,
      lessonFound(scene.ref) && A[scene.ref.i] ? btn('Hear the original', 'lessonHear()') : '',
      lessonCoverage(),
    ].filter(Boolean)
  if (!more.length) return ''
  const tip = places.length ? places.length + ' more in the source' : 'More about the source'
  return '<button class="ls-more" popovertarget="lsSources" aria-label="' + tip + '"' + lessonTip(tip) + '>' +
    (places.length ? '+' + places.length : icon('more', 15, true)) +
    '</button><div id="lsSources" class="ls-menu" popover>' + more.join('') + '</div>'
}
function lessonCoverage() {
  return window.SourceAudit ? btn('Check coverage', 'SourceAudit.open(L.play.lesson)') : ''
}
/** Whether the words that a scene of a book quotes stand in the passage that it names. */
function lessonFound(ref) {
  const plain = (text) => text.replace(/\s+/g, ' ')
  return !book.code && !!ref && ref.checked !== false && ref.p != null &&
    (!ref.quote || !!A[ref.i]?.t && plain(A[ref.i].t).includes(plain(ref.quote)))
}
/** The link from a scene to its place in the source, which also says whether that place was found. */
function lessonChip(scene) {
  const ref = scene.ref,
    lost = ref?.checked === false || (book.code && scene.checked === false)
  if (book.code) {
    const file = ref?.file ?? scene.file,
      line = ref?.line ?? scene.start ?? 1
    // A scene of a walkthrough whose quoted lines were all wrong has no place to open.
    if (lost && file == null)
      return '<button class="ls-chip ls-warn" disabled title="Cadence found no line of the source that proves this scene. Check it before you rely on it.">not proven</button>'
    if (file == null || !files[file]) return ''
    return (
      '<button class="ls-chip' +
      (lost ? ' ls-warn' : '') +
      '" onclick="lessonSource()" title="' + esc(files[file].path) + '. ' +
      (lost
        ? 'Cadence could not find this line in the snapshot. Read the file before you rely on this scene.'
        : 'This line was found in the snapshot. Open the file.') +
      '">' +
      esc(fileName(file) + ' · L' + line) +
      (lost ? ' · not found' : ' ✓') +
      '</button>'
    )
  }
  // The tutor may quote the book and still show a number that is not in it.
  const unsure = scene.checked === false
    ? '<small class="ls-unsure">Some numbers or code here are not in the book. Check them against the source.</small>'
    : ''
  if (!ref) {
    // A figure is the book's own picture: nothing was quoted, so there is nothing to tick.
    const from = lessonFigurePage(scene)
    return unsure + (from
      ? '<button class="ls-chip" onclick="lessonSource()" title="Open the page this picture is from.">p. ' +
          esc(from) +
          '</button>'
      : '')
  }
  const page = ref.p != null ? 'p. ' + ref.p : ''
  if (lost || !page)
    return (
      unsure +
      '<button class="ls-chip ls-warn" ' +
      (page ? 'onclick="lessonSource()"' : 'disabled') +
      ' title="Cadence could not find this scene’s quote in the book. Check the page before you rely on it.">' +
      esc(page + (page ? ' · ' : '') + 'not found in the text') +
      '</button>'
    )
  if (!lessonFound(ref)) return unsure + btn(esc(page) + ' · approximate match', 'lessonSource()', 'ls-chip ls-warn')
  return (
    unsure +
    '<button class="ls-chip" onclick="lessonSource()" title="This scene’s quote was found on this page. Open the page.">' +
    esc(page) +
    ' ✓</button>'
  )
}
function lessonFigurePage(scene) {
  return scene.kind === 'figure' && !book.code ? A[scene.item]?.p : null
}
function lessonSource() {
  const P = L.play
  if (!P || P.ended) return
  const scene = P.lesson.scenes[P.scene],
    back = lessonBack(P.id)
  if (book.code) viewFile(scene.ref?.file ?? scene.file, scene.ref?.line ?? scene.start ?? 1, back)
  else if ((scene.ref?.p ?? lessonFigurePage(scene)) != null)
    page(scene.ref?.p ?? lessonFigurePage(scene), back)
}
function lessonOpenAt(at) {
  const P = L.play
  if (P && book.code && files[at?.file])
    viewFile(at.file, clamp(+at.line || 1, 1, files[at.file].size), lessonBack(P.id))
}
/** Returns to the lesson at the place where it was left, without starting to speak. */
function lessonBack(id) {
  return () => watchLesson(id, { paused: true })
}
function lessonHear() {
  const i = L.play?.lesson.scenes[L.play.scene]?.ref?.i
  if (A[i]) jump(i, true)
}

// ---- Narration

function lessonHush() {
  const P = L.play
  if (!P) return
  P.token++
  P.loading = -1
  clearTimeout(P.timer)
  clearTimeout(P.offer)
  clearTimeout(P.watchdog)
  if ($('lsOffer')) $('lsOffer').hidden = true
  if (P.audio) {
    P.audio.onended = P.audio.onerror = null
    P.audio.pause()
  }
  if (P.speaking) stopSpeech()
  P.speaking = P.exact = false // walkthrough.js: the exact details were being read
}
function lessonNarrate(n) {
  const P = L.play
  if (!P || P.muted) return
  if (P.exact) lessonHush() // the exact details are being read, in another voice
  const token = ++P.token,
    { say } = P.flat[n]
  send('speaking') // pauses the other windows
  const heart = bridge && P.audio && heartWanted()
  if (heart) lessonWarm(n)
  // A Mac voice that only stands in for Heart reads what Heart has not read yet, and nothing else.
  if (heart && !P.mute.has(n) && (voiceNow() === 'heart' || P.ready.has(n))) {
    if (P.ready.has(n)) return lessonStream(n, token)
    P.loading = n
    P.offer = setTimeout(() => {
      if (L.play !== P || P.loading !== n) return
      $('lsOffer').hidden = false
      $('lsOffer').innerHTML =
        'Still preparing the voice. <button onclick="fallback(true)">Use Mac voice now</button>'
      // The app's voice ends when it has had nothing to do for a while. A request that reached it just then
      // is lost, and asking twice does no harm.
      P.offer = setTimeout(() => lessonWarm(n), 9000)
    }, 4000)
    P.watchdog = setTimeout(() => {
      if (L.play === P && P.loading === n) fallback()
    }, 40000)
    return lessonControls()
  }
  P.speaking = true
  sayText(say, () => lessonSpoken(n, token))
}
/** Ask for the audio of this step and the next few. The app answers with lessonAudio for each. */
function lessonWarm(n) {
  const P = L.play,
    steps = []
  for (let k = n; k < P.flat.length && steps.length < 6; k++)
    if (!P.ready.has(k) && !P.mute.has(k)) steps.push(k)
  if (steps.length) send('warmLesson', { lesson: P.id, steps, keys: steps.map((k) => P.flat[k].id) })
}
/** The app has the audio of a step. `kind` is the ending of its file, which an older app does not say. */
function lessonAudio(lesson, step, kind = 'wav') {
  window.heartWorks?.() // a Mac voice that stood in for it is not needed any more
  const P = L.play
  if (!P || P.id !== lesson) return
  P.ready.add(step)
  P.kinds[step] = kind === 'm4a' ? 'm4a' : 'wav'
  if (P.playing && P.loading === step) lessonStream(step, P.token)
}
/** The narrator cannot say this step, but can go on with the others. */
function lessonUnspeakable(lesson, step) {
  const P = L.play
  if (!P || P.id !== lesson) return
  P.mute.add(step)
  if (P.loading === step) lessonVoiceChanged()
}
function lessonStream(n, token) {
  const P = L.play,
    audio = P.audio
  clearTimeout(P.offer)
  clearTimeout(P.watchdog)
  $('lsOffer').hidden = true
  P.loading = -1
  P.heard = n
  const fail = (error) => {
    // Paused before the file had begun to play, which the browser reports here as well.
    if (error?.name === 'AbortError') return
    // One file that will not play should not end the lesson. Speak this step with the Mac voice.
    if (L.play !== P || token !== P.token) return
    P.ready.delete(n)
    P.speaking = true
    sayText(P.flat[n].say, () => lessonSpoken(n, token))
  }
  audio.onended = () => lessonSpoken(n, token)
  audio.onerror = fail
  audio.src = 'audio/' + P.flat[n].id + '.' + (P.kinds[n] || 'wav')
  audio.playbackRate = S.rate
  audio
    .play()
    ?.then(() => {
      if (token === P.token) audio.playbackRate = S.rate
    })
    .catch(fail)
  lessonControls()
}
/** The neural voice failed or was given up, for good or for this step. fallback() in app.js calls this. */
function lessonVoiceChanged() {
  const P = L.play
  if (!P || !P.playing || P.loading < 0) return
  lessonHush() // no longer waiting for a file
  lessonNarrate(P.n)
  lessonControls()
}
/** What this step wants from the viewer before the lesson goes on: 'pick', 'guess', 'lab' or nothing. */
function lessonAsks(P) {
  const entry = P.flat[P.n],
    scene = P.lesson.scenes[entry.scene]
  if (scene.kind === 'quiz' && entry.step === 0 && lessonPicks(P.mine)[entry.scene] == null) return 'pick'
  if (P.drawing.hidden()) return 'guess'
  if (Scenes.slidersOf(scene) && P.flat[P.n + 1]?.scene !== entry.scene) return 'lab'
  return ''
}
/** A value that the picture hid was shown. After the last one a waiting lesson goes on, when it was read. */
function lessonRevealed() {
  const P = L.play
  if (!P || P.drawing.hidden()) return
  if (P.wait === 'guess') {
    P.wait = lessonAsks(P) // the same picture can have sliders
    const token = P.token
    if (P.playing && !P.wait)
      P.timer = setTimeout(() => {
        if (L.play === P && token === P.token) lessonGo(P.n + 1)
      }, 1600)
  }
  lessonControls()
}
/** The narration of step n ended: move on, unless the scene wants something from the learner first. */
function lessonSpoken(n, token) {
  const P = L.play
  if (!P || token !== P.token || P.n !== n) return
  P.speaking = false
  P.spoken = n
  const last = P.flat[n + 1]?.scene !== P.flat[n].scene
  P.wait = lessonAsks(P)
  if (P.wait) return lessonControls()
  // A short breath between steps, a longer one before the picture changes.
  P.timer = setTimeout(
    () => {
      if (L.play === P && token === P.token) lessonGo(n + 1)
    },
    last ? 900 : 350,
  )
}

// ---- Controls

function lessonToggle() {
  const P = L.play
  if (!P) return
  if (P.ended) return watchLesson(P.id, { restart: true, visit: P.visit })
  if (P.wait || P.muted) return lessonOn()
  if (P.playing) {
    P.playing = false
    // An audio file can go on from where it stopped. The Mac voice starts the sentence again.
    const resumable = P.audio && P.heard === P.n && P.loading < 0 && !P.speaking
    if (resumable) {
      clearTimeout(P.timer)
      P.audio.pause()
    } else lessonHush()
    return lessonControls()
  }
  P.playing = true
  send('speaking') // also when a paused file goes on, which lessonNarrate never sees
  const audio = P.audio
  // Paused in the breath after a sentence: do not say it again.
  if (P.spoken === P.n) lessonSpoken(P.n, P.token)
  else if (audio && P.heard === P.n && audio.onended && !audio.ended && audio.currentTime > 0)
    audio.play()?.catch((error) => {
      if (error?.name !== 'AbortError' && L.play === P && P.playing) lessonNarrate(P.n)
    })
  else lessonNarrate(P.n)
  lessonControls()
}
/** Go on from a question without an answer, from a lab, or to the next sentence without sound. */
function lessonOn() {
  const P = L.play
  if (!P || P.ended) return
  if (P.drawing.hidden()) return P.drawing.reveal() // and then lessonRevealed goes on
  P.playing = !P.muted // the sound may have been off and on again while the lesson waited
  lessonGo(P.n + 1)
}
/** The media keys and the buttons of headphones. app.js asks here first, and true means that a lesson is
    open and has dealt with it. Only `toggle` moves a waiting lesson on: headphones also send `play` when
    they are put in, and that must not give an answer away. */
function lessonMedia(action) {
  const P = L.play
  if (!P) return false
  const waits = P.wait || P.muted
  if (action === 'pause' && P.exact) lessonHush() // walkthrough.js: the exact details are being read
  else if (!P.ended && (action === 'toggle' || (!waits && P.playing === (action === 'pause')))) lessonToggle()
  return true
}
/** A click on the caption moves on when the sound is off, which makes reading a lesson comfortable. */
function lessonTap() {
  if (L.play?.muted && !L.play.ended) lessonGo(L.play.n + 1)
}
function lessonStep(d) {
  const P = L.play
  if (!P) return
  if (P.ended) return d < 0 && lessonGo(P.flat.length - 1, { instant: true })
  lessonGo(P.n + d, { instant: d < 0 })
}
/** Go to the start of scene k. */
function lessonScene(k) {
  const P = L.play
  if (!P) return
  const n = P.flat.findIndex((entry) => entry.scene === k)
  if (n < 0) return
  P.review = null
  lessonGo(n, { instant: P.ended || k <= P.scene })
}
/** Previous first returns to the start of this scene, as a music player does with a song. */
function lessonSceneBy(d) {
  const P = L.play
  if (!P) return
  if (P.ended) return d < 0 && lessonScene(P.lesson.scenes.length - 1)
  const here = P.flat[P.n]
  if (d < 0) return lessonScene(here.step > 0 ? here.scene : Math.max(0, here.scene - 1))
  if (here.scene + 1 < P.lesson.scenes.length) lessonScene(here.scene + 1)
  else lessonGo(P.flat.length)
}
/** An option of a question scene was chosen, by click (scenes.js has shown it) or by key. */
function lessonPick(choice, redraw = false) {
  const P = L.play
  if (!P || P.ended) return
  const scene = P.lesson.scenes[P.scene],
    picks = lessonPicks(P.mine)
  if (scene.kind !== 'quiz' || picks[P.scene] != null || !scene.options?.[choice]) return
  if (P.flat[P.n].step > 0) return // the answer is on the screen, so a choice says nothing now
  picks[P.scene] = choice
  P.mine.picks[P.scene] ??= choice
  save()
  if (redraw) {
    const step = P.flat[P.n].step
    lessonDraw(P, P.scene)
    P.drawing.apply(step, true)
  }
  const reveal = P.flat.findIndex((entry) => entry.scene === P.scene && entry.step === 1)
  if (P.flat[P.n].step === 0 && reveal >= 0) {
    // Choosing an answer asks for the explanation, also when the lesson was paused.
    P.playing = !P.muted
    lessonGo(reveal)
  }
}
function lessonSpeed() {
  const P = L.play
  S.rate = LESSON_RATES[(LESSON_RATES.indexOf(S.rate) + 1) % LESSON_RATES.length]
  save()
  if (P?.audio) P.audio.playbackRate = S.rate
  lessonControls()
}
function lessonSound() {
  const P = L.play
  if (!P) return
  L.muted = P.muted = P.tell = !P.muted
  if (P.muted) {
    lessonHush()
    P.playing = false
  } else if (!P.ended && !P.wait) {
    P.playing = true
    lessonNarrate(P.n)
  }
  lessonControls()
}
/** Show on a control whether it is on, and what pressing it would do now. */
function lessonSwitch(id, on, tip, glyph) {
  const button = $(id)
  button.setAttribute('aria-pressed', String(on))
  button.setAttribute('data-tip', tip)
  if (button.firstChild) button.firstChild.innerHTML = icon(glyph, 18)
}
/** Bring everything around the picture up to date. */
function lessonControls() {
  const P = L.play
  if (!P) return
  // The media keys go to what the app was told is playing.
  const speaks = P.playing && !P.wait && !P.ended
  if (speaks !== P.told) send('playing', { active: (P.told = speaks), title: P.lesson.title || 'Cadence' })
  const [name, glyph] = P.ended ? ['Watch again', 'redo'] : P.muted ? ['Next step', 'next'] : P.wait ? ['Continue', 'play'] : P.playing ? ['Pause', 'pause'] : ['Play', 'play']
  $('lsPlay').innerHTML = icon(glyph, 20, glyph !== 'redo')
  $('lsPlay').setAttribute('aria-label', name)
  $('lsPlay').setAttribute('data-tip', name + (P.ended ? '' : ' (Space)'))
  $('lsBack').textContent = P.visit ? 'Back to the question' : P.review != null ? 'Back to the end' : 'Lessons'
  $('lsLeave').classList.toggle('ls-return', !!P.visit || P.review != null)
  $('lsSpeed').textContent = S.rate + '×'
  $('lsSpeed').setAttribute('aria-label', 'Speed, ' + S.rate + ' times')
  const captions = S.captions !== false || P.muted // without the voice, the text is all there is
  lessonSwitch('lsSound', !P.muted, P.muted ? 'Turn the voice on (M)' : 'Read without the voice (M)', P.muted ? 'silent' : 'sound')
  lessonSwitch('lsCaptions', captions, captions ? 'Hide the text below the picture (C)' : 'Show the text below the picture (C)', captions ? 'captions' : 'plain')
  lessonSwitch('lsTranscript', L.transcript, L.transcript ? 'Close the text beside the picture (T)' : 'The whole text beside the picture (T)', 'transcript')
  lessonSwitch('lsCinema', L.cinema, L.cinema ? 'Leave the cinema (F)' : 'Only the picture and its text (F)', 'cinema')
  const look = $('lsPlayer').classList
  look.toggle('ls-silent', P.muted)
  look.toggle('ls-plain', !captions)
  look.toggle('ls-cinema', L.cinema)
  // While the voice speaks, a screen reader that read the same sentence would talk over it.
  $('lsCaption').setAttribute('aria-live', speaks ? 'off' : 'polite')
  $('lsTime').textContent = lessonTime(P)
  const [hint, go] = lessonHint(P)
  $('lsHint').textContent = hint
  $('lsGo').textContent = go
  $('lsGo').hidden = !go
  $('lsPill').hidden = !hint
  lessonBar(P)
}
/** What the learner can do or has to know now, and the name of the button that goes on. It stands on the
    lower edge of the picture, where it moves nothing. */
function lessonHint(P) {
  if (P.ended) return ['', '']
  // Said from the start of a question, not when the voice has finished reading it.
  const asks = lessonAsks(P)
  if (asks === 'pick') {
    const keys = P.lesson.scenes[P.scene].options?.length === 2 ? '1 or 2' : '1, 2 or 3'
    return ['Choose an answer, or press ' + keys, 'Show the answer']
  }
  if (asks === 'guess')
    return P.drawing.hidden() > 1
      ? ['Guess the new values. Each ? shows one', 'Show them']
      : ['Guess the new value. The ? shows it', 'Show it']
  if (asks === 'lab') {
    const one = Scenes.slidersOf(P.lesson.scenes[P.scene]) === 1
    return ['Move the slider' + (one ? '' : 's') + ' and see what happens', 'Continue']
  }
  if (P.loading >= 0) return ['Preparing the voice…', '']
  return [P.tell ? 'The sound is off. Space shows the next sentence.' : '', '']
}

// ---- Cinema, captions and the transcript

function lessonCaptions() {
  if (L.play.muted) return toast('The text stays while the voice is off.')
  if (S.captions === false) delete S.captions
  else S.captions = false
  save()
  lessonControls()
}
/** Only the picture, its sentence and a thin line. Everything else fades until somebody moves. */
function lessonCinema(on = !L.cinema) {
  L.cinema = on
  lessonControls()
  lessonAwake()
}
/** Somebody is there. Show what the cinema hides, and hide it again after a while without a movement. */
function lessonAwake() {
  clearTimeout(L.idle)
  if (!L.play) return
  $('lsPlayer').classList.remove('ls-idle')
  if (!L.cinema) return
  L.idle = setTimeout(() => {
    if (L.play && L.cinema && !dlg.querySelector(':popover-open')) $('lsPlayer').classList.add('ls-idle')
  }, 2500)
}
/** WebKit also reports a movement when the picture changes under a mouse that rests. */
function lessonMouse(e) {
  const at = e.screenX + ' ' + e.screenY
  if (at !== L.mouse) lessonAwake()
  L.mouse = at
}
/** Escape leaves the cinema first and the lesson second. An open menu closes before either, by itself.
    A lesson that was opened for a question leads back to the question. */
function lessonEscape(e) {
  if (!L.play || (!L.cinema && !L.play.visit)) return
  e.preventDefault()
  e.stopImmediatePropagation() // extras.js would close the lesson
  if (L.cinema) lessonCinema(false)
  else lessonLeave()
}
for (const kind of ['keydown', 'mousedown', 'wheel'])
  document.addEventListener(kind, lessonAwake, { capture: true, passive: true })
document.addEventListener('mousemove', lessonMouse, true)
dlg.addEventListener?.('cancel', lessonEscape, true)

/** The whole text beside the picture, to read instead of watching, or to find a place. */
function lessonTranscript(on = !L.transcript) {
  const P = L.play
  L.transcript = on
  if (!on && document.activeElement?.closest?.('#lsText')) $('lsTranscript').focus()
  $('lsText').hidden = !on
  P.find = $('lsFind').value = ''
  P.away = false
  $('lsLines').innerHTML = on ? lessonLines(P) : ''
  lessonControls()
  lessonLineNow()
}
/** The text by scene. With a search word, only the scenes that have it, and the word marked. */
function lessonLines(P, word = '') {
  const line = ({ n, say }) => '<span class="ls-line" data-n="' + n + '">' + lessonMarked(say, word) + '</span> '
  return P.lesson.scenes.map((scene, k) => {
    const lines = P.flat.flatMap(({ scene, say }, n) => (scene === k ? [{ n, say }] : [])),
      title = String(scene.title || '')
    if (!lines.length || ![title, ...lines.map(({ say }) => say)].some((text) => text.toLowerCase().includes(word))) return ''
    const quiz = scene.kind === 'quiz',
      answered = lessonPicks(P.mine)[k] != null || (P.scene === k && P.flat[P.n]?.step > 0)
    return '<section><h3><button onclick="lessonScene(' + k + ')">' + (k + 1) + ' · ' + lessonMarked(title, word) + '</button></h3><p>' +
      (quiz ? line(lines[0]) : lines.map(line).join('')) + '</p>' +
      (quiz ? '<ol>' + (scene.options || []).map((option) => '<li>' + esc(option) + '</li>').join('') + '</ol>' +
        // Folded, so that reading on does not give it away.
        '<details class="ls-answer"' + (answered || word ? ' open' : '') + '><summary>Show the answer</summary><p>' +
        lines.slice(1).map(line).join('') + '</p></details>' : '') + '</section>'
  }).join('')
}
/** Text with the search word marked wherever it stands. */
function lessonMarked(text, word) {
  const low = text.toLowerCase()
  if (!word || low.length !== text.length) return esc(text) // a few letters change their length
  let html = '', from = 0
  for (let at; (at = low.indexOf(word, from)) >= 0; from = at + word.length)
    html += esc(text.slice(from, at)) + '<mark>' + esc(text.slice(at, at + word.length)) + '</mark>'
  return html + esc(text.slice(from))
}
/** Mark the sentence on the screen and keep it in view, unless somebody has scrolled away to read. */
function lessonLineNow() {
  const P = L.play,
    box = $('lsLines')
  if (!P || !L.transcript) return
  const before = box.querySelector('[aria-current]')
  if (before && lessonLineInView(before)) P.away = false
  before?.removeAttribute('aria-current')
  const line = P.ended ? null : box.querySelector('[data-n="' + P.n + '"]')
  if (line) {
    line.closest('details')?.setAttribute('open', '')
    line.setAttribute('aria-current', 'true')
    if (!P.away && !P.find)
      box.scrollTo({ top: line.offsetTop - box.clientHeight / 3, behavior: Scenes.kit.still() ? 'auto' : 'smooth' })
  }
  lessonLineSeen()
}
function lessonLineInView(line) {
  const box = $('lsLines'), top = line.offsetTop - box.scrollTop
  return top + line.offsetHeight > 0 && top < box.clientHeight
}
/** Offer the way back while the current sentence is out of sight. */
function lessonLineSeen() {
  const line = $('lsLines').querySelector('[aria-current]')
  $('lsNow').hidden = !line || !L.play?.away || lessonLineInView(line)
}
function lessonLineBack() {
  L.play.away = false
  if (L.play.find) lessonTranscript(true)
  else lessonLineNow()
}
/** Go to the sentence that was clicked. Selecting text to copy it is not a click. */
function lessonLineClick(e) {
  const line = e.target.closest('[data-n]')
  if (!line || String(getSelection())) return
  L.play.away = false
  lessonGo(Number(line.dataset.n))
}
function lessonFind(text) {
  const P = L.play
  P.find = text.trim().toLowerCase()
  $('lsLines').innerHTML = lessonLines(P, P.find) || '<p class="summary" role="status">“' + esc(text.trim()) + '” is not in this lesson.</p>'
  $('lsLines').scrollTop = 0
  lessonLineNow()
}
/** In the search field Enter goes to the next place, and Escape empties the field, then leaves it. */
function lessonFindKey(e) {
  const P = L.play
  if (e.key === 'Enter' && P.find) {
    const places = P.flat.flatMap(({ say }, n) => (say.toLowerCase().includes(P.find) ? [n] : []))
    const next = places.find((n) => n > P.n) ?? places[0]
    if (next != null) {
      lessonGo(next)
      $('lsLines').querySelector('[aria-current]')?.scrollIntoView({ block: 'center' })
    }
  }
  if (e.key !== 'Escape') return
  e.preventDefault() // the dialog would close
  if (e.target.value) lessonFind((e.target.value = ''))
  else $('lsPlay').focus()
}
/** Keys while the player is open. Called first by the key handler in extras.js. True when handled. */
function lessonKey(e) {
  const P = L.play
  if (!P || L.view !== 'player') return false
  const target = e.target,
    arrow = /^Arrow(Up|Down|Left|Right)$/.exec(e.key)?.[1]
  // A scene may have a control of its own that has used this key already.
  if (e.defaultPrevented) return false
  // What is typed stays in its field, and the arrows move the slider that has the focus. Space does
  // nothing in a slider, and the hint asks for it there.
  if (target?.matches?.('input,textarea,select') && !(e.key === ' ' && target.type === 'range')) return false
  // Space presses a focused button, as everywhere else. The play button has the focus at first. In the
  // line of scenes it plays and pauses, because that scene is on the screen already.
  const inBar = target?.closest?.('.ls-seg')
  if (e.key === ' ' && !inBar && target?.closest?.('button,a,summary')) return false
  // The arrows scroll a pane of code or the exact details, if there is more of it. [ and ] still change the scene.
  const pane = arrow && target?.closest?.('.sc-code-pane, .ls-exact'),
    upDown = arrow === 'Up' || arrow === 'Down'
  if (pane && (upDown ? pane.scrollHeight > pane.clientHeight + 1 : pane.scrollWidth > pane.clientWidth + 1))
    return false
  if (lessonMenuKey(e, arrow)) return true
  // In the line of scenes the arrows go from scene to scene, and the focus goes with them.
  const last = P.lesson.scenes.length - 1,
    along = inBar &&
      { ArrowLeft: () => lessonSceneBy(-1), ArrowRight: () => lessonSceneBy(1), Home: () => lessonScene(0), End: () => lessonScene(last) }[e.key]
  if (along) {
    e.preventDefault()
    along()
    $('lsBar').children[P.ended ? last : P.scene]?.focus()
    return true
  }
  const quiz = !P.ended && P.lesson.scenes[P.scene].kind === 'quiz'
  const action =
    {
      // At the end Space does nothing: it may have been meant for the last sentence.
      ' ': () => P.ended || lessonToggle(),
      Enter: P.ended && !target?.closest?.('button,a,summary') ? () => $('lsStage').querySelector('.ls-next')?.click() : null,
      ArrowRight: () => lessonStep(1),
      ArrowLeft: () => lessonStep(-1),
      ArrowUp: () => lessonSceneBy(-1),
      '[': () => lessonSceneBy(-1),
      ArrowDown: () => lessonSceneBy(1),
      ']': () => lessonSceneBy(1),
      d: window.walkRead,
      m: lessonSound,
      c: lessonCaptions,
      t: () => lessonTranscript(),
      f: () => lessonCinema(),
      '?': () => $('lsKeys').togglePopover(),
      // A letter means the same with Caps Lock on.
    }[e.key.length === 1 ? e.key.toLowerCase() : e.key] ||
    (quiz && /^[123]$/.test(e.key) ? () => lessonPick(e.key - 1, true) : null)
  if (!action) return false
  e.preventDefault()
  if (!e.repeat) action()
  return true
}

/** An open menu of the player takes the arrows. Everything else is left to it too. */
function lessonMenuKey(e, arrow) {
  const menu = dlg.querySelector('.ls-menu:popover-open')
  if (!menu) return false
  const entries = Array.from(menu.querySelectorAll('button:enabled')),
    at = entries.indexOf(document.activeElement)
  if (arrow === 'Down' || arrow === 'Up') {
    e.preventDefault()
    entries[clamp(at + (arrow === 'Down' ? 1 : -1), 0, entries.length - 1)]?.focus()
  }
  return true
}

// ---- The end of a lesson, and leaving it

function lessonEnd() {
  const P = L.play,
    mine = P.mine,
    stage = $('lsStage'),
    answers = { ...lessonPicks(mine) },
    answered = JSON.stringify(answers)
  P.drawing?.destroy()
  P.drawing = null
  P.scene = -1
  P.ended = true
  P.review = null
  lessonPartsBar()
  P.playing = false
  P.n = P.flat.length
  // Done, and the next visit starts at the beginning again.
  Object.assign(mine, { scene: 0, step: 0, done: true })
  save()
  // Back from a scene that was seen again, the same screen is there with everything done on it.
  const same = P.card && P.answered === answered
  if (same) stage.replaceChildren(P.card)
  else {
    stage.innerHTML = lessonEndCard(P)
    P.card = stage.firstElementChild
  }
  $('lsScene').textContent = 'The end'
  $('lsTitle').textContent = $('lsTitle').title = '' // the card says it
  $('lsLinks').innerHTML = ''
  $('lsCaption').textContent = ''
  window.walkExact?.(null)
  lessonControls()
  lessonLineNow()
  lessonAwake()
  // From here Space must not start the lesson again by accident, and VoiceOver says that it is over.
  if ([$('lsPlay'), document.body, null].includes(document.activeElement ?? null)) $('lsEnd').focus?.({ preventScroll: true })
  if (same || P.visit) return
  // Recall gets each answer once, also when the end is reached twice.
  const fresh = mine.again && Object.fromEntries(Object.entries(answers).filter(([k]) => P.counted[k] == null))
  P.counted = answers
  P.answered = answered
  window.Recall?.atLessonEnd($('lessonRecall'), P.id, fresh)
}
/** The last screen: on the left what the lesson was about, on the right what comes next. */
function lessonEndCard(P) {
  const { lesson } = P,
    [first, ...others] = lessonAfter(P)
  return '<div class="ls-end"><div class="ls-did"><div class="label">Lesson complete</div>' +
    '<h2 id="lsEnd" tabindex="-1">' + esc(lesson.title) + '</h2>' +
    // Recall asks for the main idea from memory, so it must not stand here already.
    (lesson.summary && !window.Recall ? '<p>' + esc(lesson.summary) + '</p>' : '') +
    '<h3>You should now be able to explain</h3><ul class="ls-able">' +
    lessonKeyScenes(P).map(({ k, mark }) =>
      '<li class="' + mark + '"><button onclick="lessonAgain(' + k + ')"><span>' + esc(lesson.scenes[k].title) + '</span><small>' +
      (mark === 'ls-missed' ? 'Missed · ' : '') + 'See it again</small></button></li>').join('') +
    '</ul><div id="lessonRecall"></div><div class="ls-proof">' + lessonHonesty(lessonReady(P.id) || lesson) + lessonCoverage() + '</div></div>' +
    '<div class="ls-then"><button class="ls-next" onclick="' + first.act + '"><span>' +
    (first.title ? '<small>' + [first.verb, first.minutes].filter(Boolean).join(' · ') + '</small>' : '') +
    '<b>' + esc(first.title || first.verb) + '</b></span>' + icon('right', 26) + '</button>' +
    '<p>or press Return</p>' +
    others.map(({ verb, title, minutes, act }) =>
      '<button class="ls-other" onclick="' + act + '"><b>' + verb + '</b><span>' + esc(title) + '</span><small>' + minutes + '</small></button>').join('') +
    '</div></div>'
}
/** The scene that explains what question k asks: the last one before it that is not a question. */
function lessonExplains(lesson, k) {
  let scene = k
  while (scene > 0 && lesson.scenes[scene].kind === 'quiz') scene--
  return lesson.scenes[scene].kind === 'quiz' ? k : scene
}
/** Three to five scenes that say what a lesson was about: first those that its questions asked about, then
    others from all over it. Only a correct answer shows that something can be explained. */
function lessonKeyScenes(P) {
  const { scenes } = P.lesson,
    picks = lessonPicks(P.mine),
    marks = new Map()
  for (const [k, scene] of scenes.entries()) {
    if (scene.kind !== 'quiz' || picks[k] == null) continue
    const at = lessonExplains(P.lesson, k)
    if (marks.get(at) !== 'ls-missed') marks.set(at, picks[k] === (scene.answer ?? 0) ? 'ls-right' : 'ls-missed')
  }
  const add = (from, count) => {
    const open = from.filter((k) => !marks.has(k))
    for (let i = 0; i < Math.min(count, open.length); i++) marks.set(open[Math.floor(((i + 0.5) * open.length) / Math.min(count, open.length))], '')
  }
  const told = [...scenes.keys()].filter((k) => scenes[k].kind !== 'quiz' && P.steps[k])
  // The opening, a list of words and a summary say little as a line of their own.
  add(told.slice(1).filter((k) => !['points', 'terms'].includes(scenes[k].kind)), 4 - marks.size)
  add(told, 3 - marks.size)
  const all = [...marks].map(([k, mark]) => ({ k, mark })),
    missed = all.filter(({ mark }) => mark === 'ls-missed')
  return [...missed, ...all.filter((entry) => !missed.includes(entry))].slice(0, Math.max(5, missed.length)).sort((a, b) => a.k - b.k)
}
/** What can come after a lesson: one step that is shown large, and at most two others. The most useful is
    the first: back to where a question came up, then trying the idea, then the next lesson that can be
    watched, and only then one that would have to be written. */
function lessonAfter(P) {
  const steps = [],
    add = (verb, title, act, minutes = '') => steps.some((step) => step.act === act) || steps.push({ verb, title, act, minutes }),
    watch = (part, verb = 'Watch next') => part && lessonIdOK(part.id) && lessonReady(part.id) &&
      add(verb, part.title || lessonReady(part.id).title, "watchLesson('" + part.id + "')", lessonMinutes(lessonReady(part.id)))
  if (P.visit) return [{ verb: 'Back to the question', title: '', act: 'lessonLeave()', minutes: '' }]
  const asking = S.lessons[P.id]?.back || ''
  if (lessonIdOK(asking) && lessonReady(asking))
    add('Back to the lesson', lessonReady(asking).title, "watchLesson('" + asking + "',{paused:true})", lessonRest(asking))
  const exercise = lessonIdOK(P.id) && window.Discovery && P.lesson.discovery
  if (exercise && !('prediction' in (S.discovery?.records?.['g' + P.lesson.discoveryId] || {})))
    add('Try it yourself', exercise.title, "Discovery.tutor('" + P.id + "')")
  const inWalk = P.id[0] === 'w' && !!window.walkChapters,
    parts = inWalk ? walkChapters() : book.code ? lessonParts() : L.chapters,
    at = parts.findIndex((part) => part.id === P.id),
    parent = L.chapters.find((chapter) => chapter.dives.some((dive) => dive.id === P.id)),
    dive = parent?.dives[parent.dives.findIndex(({ id }) => id === P.id) + 1],
    next = at >= 0 ? parts[at + 1] : L.chapters[L.chapters.indexOf(parent) + 1]
  watch(dive)
  if (parent && !S.lessons[parent.id]?.done) watch(parent, 'Back to the chapter')
  if (at >= 0 || parent) watch(next)
  const unwritten = [dive, at >= 0 || parent ? next : null].find((part) => part && lessonIdOK(part.id) && !lessonReady(part.id))
  if (unwritten && bridge && lessonTutor() && !L.job && !inWalk)
    add('Create next', unwritten.title, "createLessons(['" + unwritten.id + "'])")
  const part = parts[at] || parent
  if (part && !parent && part.ch >= 1 && (P.chapter || part.part === part.parts) && tests[part.ch] && !(S.tests[part.ch]?.length >= tests[part.ch].length))
    add('Take the chapter test', tests[part.ch].length + ' questions, from memory', 'test(' + Number(part.ch) + ')', '5 min')
  watch(parent, 'Back to the chapter')
  if (inWalk) watch(parts.find((chapter) => chapter.kind === 'picture' && chapter.id !== P.id), 'Back to the whole')
  if (P.chapter?.dives.length) add('Go deeper', 'Lessons about the parts of this chapter', 'lessonDeeper()')
  // The way back to the book is always one of the three.
  if (!inWalk) {
    let i = S.i
    if (book.code && part) for (i = part.from; i < part.to && S.seen[i]; ) i++
    i = clamp(i, 0, A.length - 1)
    steps.splice(2)
    add('Back to listening', C[A[i].ch]?.name || '', 'jump(' + i + ',true)')
  }
  add('All lessons', '', 'openLessons()')
  return steps.slice(0, 3)
}
/** What is left of a lesson that was left in the middle. */
function lessonRest(id) {
  const { minutes, scenes } = lessonReady(id),
    seen = Math.min(1, (S.lessons[id]?.scene || 0) / (scenes || 1))
  return Math.max(1, Math.round(((minutes || 0) * (1 - seen)) / S.rate)) + ' min left'
}
/** See a scene again from the last screen, which comes back when the scene is over. */
function lessonAgain(k) {
  const P = L.play,
    n = P?.flat.findIndex((entry) => entry.scene === k) ?? -1
  if (n < 0) return
  P.review = k
  P.playing = !P.muted
  lessonGo(n)
}
/** Show one scene of a lesson for a question that was asked elsewhere, see recall.js. A button leads back
    to it. For the scene of a question, the scene that explains it opens: the question itself was just read. */
function lessonShow(id, scene, back) {
  return watchLesson(id, { paused: true, visit: { scene, back } })
}
/** The button at the top left leads to where this came from. */
function lessonLeave() {
  const P = L.play
  if (P?.visit) P.visit.back()
  else if (P?.review != null) lessonEnd()
  else openLessons()
}
/** Another panel takes the dialog, or it closes. panel() and closePanel() in extras.js call this. */
function lessonClosed(nextView) {
  // Background arrivals redraw these lists without changing the reader's selection.
  const refresh = nextView === L.view && ['shelf', 'dives', 'path'].includes(nextView)
  if (!refresh) L.navigation++
  window.Discovery?.closed()
  const P = L.play
  if (P) {
    lessonHush()
    P.drawing?.destroy()
    L.play = null
    if (P.told) send('playing', { active: false, title: P.lesson.title || 'Cadence' })
    save()
  }
  if (L.job) L.job.waiting = false
  clearInterval(L.clock)
  L.view = ''
}

lessonRefresh()
