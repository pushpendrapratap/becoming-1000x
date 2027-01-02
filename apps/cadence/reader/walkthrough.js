// The walkthrough of a repository: a set of lessons (w0, w1 …) that explain the whole system, first
// the big picture, then how requests travel through it, then every part. This file has what a
// walkthrough adds to lesson.js: its chapters in the list of lessons, starting one, the exact
// details below a scene, the card of a part, and the account of what was read and what was not.
// Loaded only by repository editions, after lesson.js.
//
//   walk()   the `walk` field of lessons/index.js, or {}. docs/architecture.md describes it:
//            reach                 how much each depth can read at most, in percent
//            depth, by, chapters   what was asked for, and every chapter, written or not
//            parts                 the parts of the map, with the numbers of their files
//            read, lines, skipped, dropped, unproven, lost    what the finished chapters rest on
//            unlinked              links of the survey that are not on the map
const WALK_SMALL_REACH = 50 // tutor.py asks for a confirmation below this
const WALK_DEPTHS = { essentials: 'Essentials', thorough: 'Thorough' }
const walk = () => L.index?.walk || {}
const walkPartOf = (k) => (walk().parts || []).find((part) => part.k === k)
const walkCount = (n, noun) => number(+n || 0) + ' ' + noun + (n === 1 ? '' : 's')
/** A function, not a const, because lesson.js looks for it on window. */
function walkChapters() {
  return (walk().chapters || []).filter((chapter) => lessonIdOK(chapter.id))
}
/** How many chapters are saved. A different walkthrough deletes them all (start_walk in tutor.py), also
    those that an index made again from the files does not list as chapters. */
const walkSaved = () => Object.keys(L.index?.ready || {}).filter((id) => id[0] === 'w').length

/** The journeys that were told while a chapter they build on was missing. They can be told again. */
const walkOutdated = () =>
  walkChapters().filter((chapter) => (walk().outdated || []).includes(chapter.id)).length

// ---- In the list of lessons

/** The walkthrough's place at the top of the list. lesson.js calls this for a repository, with the
    lesson to watch now. */
function walkShelf(next) {
  const chapters = walkChapters(),
    canStart = bridge && lessonTutor() && !L.job
  if (!chapters.length)
    return (
      '<div class="ls-start"><div class="label">Walkthrough · the whole project</div><div class="ls-row"><div><b>See how it all works</b><small>The big picture, how requests travel, then every part. Easy to follow, with the exact details one key away.</small></div>' +
      (canStart ? btn('Create walkthrough', 'walkForm()', next ? 'ghost' : 'solid') : '') +
      '</div></div>'
    )
  const group = (kind) =>
    chapters
      .filter((chapter) => chapter.kind === kind)
      .map((chapter) =>
        lessonRow(chapter.id, chapter.title, { sub: L.job ? 'Not written yet' : 'Not explained yet', next }),
      )
      .join('')
  const missing = chapters.filter((chapter) => !lessonReady(chapter.id)).length,
    outdated = walkOutdated(),
    journeys = group('journey')
  return (
    '<div class="ls-start"><div class="label">Walkthrough · start here</div>' +
    group('picture') +
    '</div>' +
    (journeys ? '<h3>From start to end</h3>' + journeys : '') +
    '<h3>Part by part</h3>' +
    group('part') +
    '<div class="actions">' +
    btn(walkSummary() + ' · what was left out', 'walkCoverage()') +
    (!canStart
      ? '<span></span>'
      : missing || outdated
        ? '</div><div class="actions">' +
          btn('Change depth', 'walkForm()') +
          btn(
            'Try ' + (missing ? 'the missing ' : '') + walkCount(missing || outdated, 'chapter') + ' again',
            'walkAgain()',
            next ? 'ghost' : 'solid',
          )
        : walk().depth === 'essentials'
          ? btn('Go deeper', 'walkForm()')
          : '<span></span>') +
    '</div><h3>Folder by folder</h3>'
  )
}
/** Rounded down, so that it never says 100 percent when a line is missing. */
function walkSummary() {
  const [shown, all] = walk().lines || [0, 0]
  return Math.floor((100 * shown) / Math.max(1, all)) + '% of the lines read'
}
/** Another walkthrough has other chapters under the same ids, so your place in the old ones means
    nothing any more. lesson.js calls this whenever it has read the index. */
function walkForget() {
  const { depth, by, chapters } = walk()
  if (!chapters) return
  const made = [depth, by, ...chapters.map((chapter) => chapter.title)].join('|')
  if (S.walked === made) return
  for (const id in S.lessons) if (id[0] === 'w') delete S.lessons[id]
  S.walked = made
}
/** The chapter to watch now: the first that is written and not finished. */
function walkNext() {
  return walkChapters().find((chapter) => lessonReady(chapter.id) && !S.lessons[chapter.id]?.done)
}

// ---- Starting one

function walkForm() {
  if (!lessonCanWrite()) return
  const tutor = esc(lessonTutor()),
    reach = walk().reach || {},
    written = walkSaved()
  const choice = (depth, about) => {
    const share = reach[depth] ?? 100,
      replaces = written > 0 && !walkIsThis(depth)
    return (
      '<div class="ls-row"><div><b>' +
      WALK_DEPTHS[depth] +
      '</b><small>' +
      about +
      '</small>' +
      (share < 100
        ? '<small class="ls-warn">At most about ' +
          Number(share) +
          '% of this project fits. The rest is listed as not read.</small>'
        : '') +
      (replaces
        ? '<small>Replaces the ' + walkCount(written, 'chapter') + ' you have.</small>'
        : '') +
      '</div>' +
      // Only what this form said counts as confirmed. The rest is asked when it is known.
      btn('Start', "startWalkthrough('" + depth + "'," + (depth in reach) + ',' + replaces + ')', 'solid') +
      '</div>'
    )
  }
  const small = Math.max(reach.essentials ?? 100, reach.thorough ?? 100) < WALK_SMALL_REACH
  lessonPanel(
    'confirm',
    'Walkthrough',
    '<h2>Explain the whole project</h2><p>' +
      lessonWriter() +
      ' first reads the project and draws its map, then explains each part and follows requests from start to end.</p>' +
      choice('essentials', 'The core of every part. A small project takes five to ten minutes.') +
      choice(
        'thorough',
        'Every file that fits, with several chapters for a large part. Half an hour or more for a large project.',
      ) +
      (small
        ? '<div class="ls-note ls-warn">This project is very large. Import one of its folders for a walkthrough that covers everything in it.</div>'
        : '') +
      '<p class="summary">The text of the source files, and the messages of recent commits if Cadence has them, are sent to ' +
      tutor +
      '. ' + LESSON_COST + ' You can stop at any time and go on later.</p><div class="actions">' +
      btn('Back', 'openLessons()') +
      btn('Change model', "send('tutorSettings')") +
      '</div>',
  )
}
/** Whether the chapters there are came from this tutor at this depth. Any other start replaces them. */
function walkIsThis(depth) {
  return walk().depth === depth && walk().by === lessonTutor()
}
/** Ask the app for a walkthrough. The app calls this too, after an import where a guide was chosen.
    `large` means that the reader was told how little of a very large project fits, and went on.
    `replace` means the same for the chapters that this one would replace. */
async function startWalkthrough(depth, large = false, replace = false) {
  if (!Object.hasOwn(WALK_DEPTHS, depth)) return
  const tutor = lessonTutor()
  if (!L.index) await lessonScript('index') // called while the page is still opening
  if (!lessonCanWrite()) return
  if (tutor !== lessonTutor()) return walkForm() // changed meanwhile, and the new one was not confirmed
  const { reach } = walk(),
    same = walkIsThis(depth)
  if (!reach) {
    // Just imported, or by an older Cadence: how much of it fits is not known yet.
    toast('Looking at how much of the project fits…')
    L.queuedWalk = [depth, large, replace]
    L.planAsked = true
    return send('lessonPlan')
  }
  if (same && !walkOutdated() && walkChapters().every((chapter) => lessonReady(chapter.id)))
    return openLessons()
  if ((reach[depth] < WALK_SMALL_REACH && !large) || (!same && walkSaved() && !replace)) return walkForm()
  lessonStartJob({ walk: depth, open: same ? '' : 'w0', tutor }, { walk: depth, large: !!large })
}
/** The plan is ready. Go on with the walkthrough that waited for it. */
function walkResume() {
  const queued = L.queuedWalk
  L.queuedWalk = null
  if (!queued) return
  if (walk().reach) return startWalkthrough(...queued)
  toast('Could not look at the project. Run setup.sh in apps/cadence.')
}
function walkAgain() {
  // Another tutor would start from the beginning, and nothing has said yet that it gets the text.
  if (!walkIsThis(walk().depth)) return walkForm()
  // What was read before is remembered, and this size of project has been confirmed before.
  startWalkthrough(walk().depth, true)
}

// ---- Exact details below a scene

/** Show the exact version of a scene when it is wanted. lesson.js calls this for every scene, and with
    null at the end. The button and the open box stay where they are for a scene without one, so that
    the picture keeps its size. */
function walkExact(scene) {
  const button = $('lsMore'),
    box = $('lsExact')
  button.hidden = !L.play.lesson.scenes.some((entry) => entry.precise)
  button.disabled = !scene?.precise
  button.setAttribute('aria-expanded', String(!!L.exact))
  box.hidden = !scene || button.hidden || !L.exact
  if (box.hidden) return
  box.scrollTop = 0
  if (!scene.precise) return (box.innerHTML = '<div class="summary">There are no exact details for this scene.</div>')
  box.innerHTML =
    '<div><b>Exactly</b> ' +
    esc(scene.precise).replace(/`([^`]+)`/g, '<code>$1</code>') +
    (scene.dropped
      ? ' <span class="ls-warn">' +
        walkCount(scene.dropped, 'quoted line') +
        ' could not be found in the source and ' +
        (scene.dropped === 1 ? 'was' : 'were') +
        ' dropped.</span>'
      : '') +
    '</div><button onclick="walkRead()" title="Read aloud  D" aria-label="Read the exact details aloud">' +
    icon('sound', 17) +
    '</button>'
}
function walkToggle() {
  const P = L.play
  if (!P || P.ended) return
  L.exact = !L.exact
  walkExact(P.lesson.scenes[P.scene])
}
/** Read the exact details aloud, or stop reading them. The lesson waits meanwhile. */
function walkRead() {
  const P = L.play,
    precise = P && !P.ended && P.lesson.scenes[P.scene].precise
  if (!precise) return
  const stop = P.exact
  P.playing = false
  lessonHush() // also ends P.exact
  if (!stop) {
    if (!L.exact) walkToggle() // an open box stays as it is, with the focus on the button in it
    P.exact = P.speaking = true
    send('speaking') // pauses the other windows
    sayText(precise, () => (P.exact = P.speaking = false))
  }
  lessonControls()
}
/** The other places a scene rests on, beside the one lesson.js shows: a button for each. */
function walkProofs(scene) {
  return (scene.also || [])
    .filter((place) => files[place.file])
    .map(
      (place) =>
        '<button class="ls-chip" title="This line was found in the snapshot. Open the file." onclick="lessonOpenAt({file:' +
        Number(place.file) +
        ',line:' +
        Number(place.line) +
        '})">' +
        esc(files[place.file].path + ' · L' + place.line) +
        ' ✓</button>',
    )
}

// ---- The card of a part

/** Clicked on the map: what a part is for, what it is connected to, its files and its chapter. */
function walkPart(k, from = L.play?.id || '') {
  const part = walkPartOf(k)
  if (!part) return
  const chapters = walkChapters().filter((chapter) => chapter.part === k && lessonReady(chapter.id))
  const others = (label, keys) => {
    const known = (keys || []).map(walkPartOf).filter(Boolean)
    if (!known.length) return ''
    return (
      '<div class="ls-linked"><span>' +
      label +
      '</span>' +
      known.map((other) => btn(esc(other.name), walkCall('walkPart', other.k, from))).join('') +
      '</div>'
    )
  }
  const members = (part.files || []).filter((i) => files[i])
  lessonPanel(
    'part',
    'Part of the map',
    '<h2>' +
      esc(part.name) +
      '</h2><p>' +
      esc(part.say) +
      '</p><p class="summary">' +
      (part.inside ? walkCount(members.length, 'file') : 'Outside the imported files') +
      '</p>' +
      others('Calls', part.calls) +
      others('Called by', part.called) +
      '<div class="actions">' +
      (from ? btn('Back to the lesson', "watchLesson('" + from + "',{paused:true})") : btn('Lessons', 'openLessons()')) +
      chapters
        .map((chapter) => btn('▶ ' + esc(chapter.title), "watchLesson('" + chapter.id + "')", 'solid'))
        .join('') +
      '</div>' +
      walkFiles(members, walkCall('walkPart', k, from)),
  )
}
/** An onclick value. The key was made by the pipeline, but the index is a file anyone can edit. */
function walkCall(name, k, from) {
  return /^[\w.-]+$/.test(k) && (!from || lessonIdOK(from)) ? name + "('" + k + "','" + from + "')" : ''
}
/** Rows that open a file and come back to where they were clicked. */
function walkFiles(list, back) {
  const most = 200
  return (
    '<div class="ls-files">' +
    list
      .slice(0, most)
      .map((i) => line(files[i].path, walkState(i), 'viewFile(' + Number(i) + ',1,()=>' + back + ')'))
      .join('') +
    (list.length > most
      ? '<p class="summary">and ' + walkCount(list.length - most, 'more file') + '</p>'
      : '') +
    '</div>'
  )
}

// ---- What was read, and what was not

// One digit for each file, written by coverage() in walkthrough.py.
const WALK_STATES = ['not read', 'read in part', 'read', 'quoted']
const walkState = (i) => WALK_STATES[walk().read?.[i] ?? 0]

function walkCoverage() {
  const { read = '', skipped = [], dropped = 0, unproven = 0, lost = 0, unlinked = 0, by } = walk()
  const states = files.map((_, i) => Number(read[i] || 0)),
    having = (state) => files.map((_, i) => i).filter((i) => states[i] === state)
  const passed = new Map(skipped.filter(([i]) => files[i]))
  const missing = walkChapters().filter((chapter) => !lessonReady(chapter.id))
  const fold = (title, list, open = false) =>
    list.length
      ? '<details class="ls-chapter"' +
        (open ? ' open' : '') +
        '><summary><span>' +
        title +
        '</span><span>' +
        walkCount(list.length, 'file') +
        '</span></summary>' +
        walkFiles(list, 'walkCoverage()') +
        '</details>'
      : ''
  const note = (n, noun, text) => (n ? '<li>' + walkCount(n, noun) + ' ' + text + '</li>' : '')
  lessonPanel(
    'coverage',
    'Walkthrough',
    '<h2>' +
      walkSummary() +
      '</h2><p class="summary">What ' +
      esc(by || 'the guide') +
      ' was shown when it wrote the chapters, and what those chapters quote. Every quoted line was looked up in the source.</p><ul class="ls-left">' +
      note(missing.length, 'chapter', (L.job ? 'not written yet: ' : 'could not be explained: ') + esc(missing.map((c) => c.title).join(', '))) +
      note(unproven, 'scene', 'without a line of the source that proves ' + (unproven === 1 ? 'it' : 'them')) +
      note(dropped, 'quoted line', 'not found in the source and dropped') +
      note(lost, 'scene', 'left out because Cadence could not draw ' + (lost === 1 ? 'it' : 'them')) +
      note(unlinked, 'connection', 'between parts that the map does not show') +
      '</ul>' +
      fold('Not read', having(0), true) +
      fold('Read in part, too long to fit', having(1), true) +
      (passed.size
        ? '<details class="ls-chapter" open><summary><span>Read, and passed over with a reason</span><span>' +
          walkCount(passed.size, 'file') +
          '</span></summary><div class="ls-files">' +
          [...passed]
            .map(([i, why]) => line(files[i].path, why, 'viewFile(' + Number(i) + ',1,walkCoverage)'))
            .join('') +
          '</div></details>'
        : '') +
      fold('Read, but not quoted', having(2).filter((i) => !passed.has(i))) +
      fold('Quoted', having(3)) +
      '<div class="actions">' +
      btn('Lessons', 'openLessons()') +
      '</div>',
  )
}
