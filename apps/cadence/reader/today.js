// What to do now: one next step with its reason and its minutes, two others, and the course at a glance.
// The listening plan (week() in extras.js) is one click further.
//
// Nothing is stored for it but S.opened, the day on which this edition was last opened. The four marks of
// a chapter follow from what the other files have kept:
//   Seen        its lesson was watched, or 80 percent of it heard      S.lessons, S.seen
//   Tried       one of its questions or exercises was answered         S.lessons, S.tests, S.discovery, S.predictions
//   Explained   its idea was told in the learner's own words           S.lessons, S.tests, S.discovery
//   Remembered  an answer was still there after a week                 S.recall, S.cards, see recall.js
//
// A "place" is one step of the course: the number of a chapter, or the id of a chapter of the walkthrough
// of a repository, which takes the place of the chapters of its tour.
'use strict'
window.Today = (() => {
  const HEARD = 80 // percent of a chapter that count as having heard it
  const WARM_UP = 4 // questions from which on they come first. Fewer are only offered
  const ABSENCE = 7 // days after which coming back deserves a word
  const MANY = 24 // places from which on each gets a line instead of a tile
  // Each mark has a shape of its own, here as an outline and the details inside it.
  const MARKS = [
    ['seen', 'Seen', 'M2 12Q12 0 22 12Q12 24 2 12Z', 'M14.5 12a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0Z'],
    ['tried', 'Tried', 'M4 20l1.2-5.5L16.5 3.2l4.3 4.3L9.5 18.8Z', 'M13.5 6.2l4.3 4.3'],
    ['explained', 'Explained', 'M3 4h18v12.5H11.5L6 21v-4.5H3Z', 'M7.5 8.5h9M7.5 12h5'],
    ['remembered', 'Remembered', 'M22 12a10 10 0 1 0-20 0 10 10 0 1 0 20 0Z', 'M7.5 12.3l3.2 3.2L16.7 9'],
  ]
  function mark(id, done) {
    const [, , outline, detail] = MARKS.find(([name]) => name === id)
    return '<svg class="td-mark' + (done ? ' done' : '') + '" viewBox="0 0 24 24" aria-hidden="true"><path d="' + outline +
      '"/><path d="' + detail + '"/></svg>'
  }

  // ---- The course, and what each place of it has been through

  /** The places in order: {place, n, name, group}. */
  function course() {
    const walkthrough = (book.code && window.walkChapters?.()) || []
    if (!walkthrough.length) return C.slice(1).map(({ name }, i) => ({ place: i + 1, n: i + 1, name }))
    return walkthrough.map(({ id, title, kind, part }, i) => ({
      place: id,
      n: i + 1,
      name: title,
      group: kind === 'part' ? walkPartOf(part)?.name || title : kind === 'journey' ? 'From start to end' : 'The whole project',
    }))
  }
  const isChapter = (place) => typeof place === 'number'
  /** The written lessons of a place. `main` is the one to watch: the overview of a chapter if it has one,
      else its first part that was not watched yet. */
  function lessonsOf(place) {
    const chapter = L.chapters.find(({ ch }) => ch === place), // only books have these
      parts = isChapter(place)
        ? (chapter ? chapter.dives : lessonParts().filter(({ ch }) => ch === place)).map(({ id }) => id)
        : [place]
    const written = (id) => id && lessonIdOK(id) && lessonReady(id),
      done = (id) => !!S.lessons[id]?.done,
      whole = written(chapter?.id) ? chapter.id : null,
      ids = [whole, ...parts].filter(written)
    return {
      ids,
      main: whole ?? ids.find((id) => !done(id)) ?? ids[0],
      watched: done(whole) || (parts.length > 0 && parts.every(done)),
    }
  }
  const records = () => (S.discovery?.version === 1 && S.discovery.records) || {}
  /** The exercise of a place: {open, tried}, or null. One that a tutor made for its lesson comes first.
      One from the text of the chapter is built when it is asked for, so this is not called for every place. */
  function exerciseOf({ place, ids }) {
    if (!window.Discovery) return null
    const tried = (key) => 'prediction' in (records()[key] || {})
    const made = ids.filter((id) => lessonReady(id).discovery).map((id) => ({ id, tried: tried('g' + lessonReady(id).discoveryId) }))
    const next = made.find((exercise) => !exercise.tried) ?? made[0]
    if (next) return { open: "Discovery.tutor('" + next.id + "')", tried: made.some((exercise) => exercise.tried) }
    const local = isChapter(place) && Discovery.local?.(place)
    return local ? { open: 'Discovery.local(' + place + ').open()', tried: tried(local.key) } : null
  }
  /** Everything known about a place. */
  function look(step, memories) {
    const { place } = step,
      { ids, main, watched } = lessonsOf(place),
      memory = memories.get(place) ?? { count: 0, remembered: false, due: null }
    const practised = Object.entries(records())
      .filter(([key]) => key.startsWith('c' + place + '-') || ids.some((id) => key === 'g' + lessonReady(id).discoveryId))
      .map(([, record]) => record)
    const told = practised.some((record) => record.reason?.completed) || ids.some((id) => S.lessons[id]?.reason?.completed)
    let heard = 0, left = 0, next = -1, answers = [], test = false, begun = false, predicted = false
    if (isChapter(place)) {
      heard = progress(C[place].at, end(place))
      for (let i = end(place) - 1; i >= C[place].at; i--)
        if (!S.seen[i] && !A[i].quiz) {
          left += (A[i].w * 60) / 145 / S.rate
          next = i
        }
      // In the middle of this chapter, listening goes on where it stopped, and not at an earlier gap.
      if (cur().ch === place && !S.seen[S.i] && !cur().quiz) next = S.i
      answers = S.tests[place] || []
      test = !!tests[place]
      begun = answers.length < 4 && (answers.length > 0 || Object.keys(S.oral).some((key) => key.startsWith(place + '-') && !S.oral[key].review))
      predicted = Object.keys(S.predictions || {}).some((i) => A[i]?.ch === place)
    }
    const picks = ids.reduce((count, id) => count + Object.keys(S.lessons[id]?.picks || {}).length, 0)
    return {
      ...step, ids, main, watched, memory, heard, left, next, answers, test, begun,
      marks: {
        seen: watched || heard >= HEARD,
        tried: picks > 0 || answers.length > 0 || begun || predicted || practised.some((record) => 'prediction' in record),
        explained: (answers[3]?.ok && !answers[3].offline) || told, // an offline case needs no words of one's own
        remembered: memory.remembered,
      },
    }
  }
  /** "Seen, tried. Not explained or remembered yet." */
  function inWords(marks) {
    const done = MARKS.filter(([id]) => marks[id]).map(([, word]) => word.toLowerCase()),
      open = MARKS.filter(([id]) => !marks[id]).map(([, word]) => word.toLowerCase())
    const list = (words, last) => (words.length > 1 ? words.slice(0, -1).join(', ') + last + words.at(-1) : words.join(''))
    const sentence = (text) => text && text[0].toUpperCase() + text.slice(1) + '.'
    return [sentence(open.length ? done.join(', ') : list(done, ' and ')), sentence(open.length ? 'not ' + list(open, ' or ') + ' yet' : '')]
      .filter(Boolean)
      .join(' ')
  }
  /** Where the learner is: in the audio, or at the lesson that was watched last, whichever is further on. */
  function here(places) {
    // A lesson that was only opened and closed again says nothing.
    const watched = Object.keys(S.lessons).filter((id) => {
      const mine = S.lessons[id]
      return lessonReady(id) && (mine?.done || mine?.scene || mine?.step)
    })
    if (!isChapter(places[0].place)) {
      const last = watched.findLast((id) => places.some(({ place }) => place === id)) ?? walkNext()?.id
      return Math.max(0, places.findIndex(({ place }) => place === last))
    }
    const last = watched.map(Recall.placeOf).filter(isChapter).at(-1) ?? 0
    return clamp(Math.max(cur().ch, last), 1, lastChapter) - 1
  }

  // ---- The next step

  const watch = (id) => "watchLesson('" + id + "')"
  /** The minutes of a lesson that are still to come, when it was left in the middle. */
  function rest(id) {
    const { minutes, scenes } = lessonReady(id),
      seen = (S.lessons[id]?.scene || 0) / (scenes || 1)
    return Math.max(1, Math.round((minutes * (1 - Math.min(1, seen))) / S.rate)) + ' min'
  }
  const inMiddle = (id) => !S.lessons[id]?.done && !!(S.lessons[id]?.scene || S.lessons[id]?.step)
  const listen = ({ next }) => (next === S.i ? 'closePanel();toggle()' : 'jump(' + next + ',true)')
  const where = (place) => (isChapter(place) ? 'Chapter ' + place : 'Walkthrough')
  const testOf = ({ place, name }) => ({ where: where(place), verb: 'Test', title: name, why: 'Four questions, from memory.',
    button: 'Take the test', act: 'test(' + place + ')' })

  /** What is still to do in a place, in the order in which it helps most: first the idea, then a guess,
      then the details, then your own words. */
  function steps(spot) {
    const { place, name, main, watched, heard, left, marks, test, answers } = spot,
      title = lessonReady(main)?.title || name,
      exercise = exerciseOf(spot),
      list = []
    const add = (verb, title, why, button, act) => list.push({ where: where(place), verb, title, why, button, act })
    const tryIt = () => exercise && !exercise.tried &&
      add('Try it', title, 'Guess what happens, then find out. A guess makes the answer stick.', 'Try it', exercise.open)
    // The only part that is written may have been watched already. The chapter is still not seen then.
    if (main && !marks.seen && !S.lessons[main]?.done)
      add('Watch', title, 'See the main idea first. The details are easier afterwards.', 'Watch · ' + rest(main), watch(main))
    if (main) tryIt()
    if (isChapter(place) && heard < HEARD && left)
      add('Listen', name, heard ? heard + '% heard.' : watched ? 'Now the details, in full.' : 'Cadence reads it to you and stops at what you should see.',
        'Listen · ' + mins(left), listen(spot))
    if (!main) tryIt() // without a lesson, the chapter itself is the introduction
    if (marks.seen && !marks.explained) {
      if (main) add('Explain', title, 'Tell its main idea in one sentence, without looking back.', 'Explain', "Recall.sentence('" + main + "')")
      else if (test && answers.length < 4) list.push(testOf(spot))
    }
    return list
  }
  /** A lesson or a test that was left in the middle. One from long ago does not come up every day. */
  function stopped(spot) {
    const last = Object.keys(S.lessons).at(-1),
      id = [last, ...spot.ids].find((id) => id && lessonIdOK(id) && lessonReady(id) && inMiddle(id)),
      verb = 'Go on where you stopped'
    if (id) {
      const { title, scenes } = lessonReady(id)
      return { verb, title, why: 'Scene ' + (S.lessons[id].scene + 1) + ' of ' + scenes + '.', button: 'Continue · ' + rest(id) + ' left', act: watch(id) }
    }
    const final = S.tests[finalTest]?.length,
      answered = (count) => (count ? count + ' of 4 questions answered.' : 'The first question is open.')
    if (spot.begun)
      return { verb, title: spot.name, why: 'Chapter ' + spot.place + ' test. ' + answered(spot.answers.length), button: 'Continue', act: 'test(' + spot.place + ')' }
    return final > 0 && final < 4
      ? { verb, title: finalTitle, why: answered(final), button: 'Continue', act: 'test(finalTest)' }
      : null
  }
  /** Everything that could be done now, the most useful first: {verb, where, title, why, button, act}. Written
      as a generator, because only the first three are needed and a course can have a hundred chapters. */
  function* ideas(all, at, warmUp) {
    const spot = all[at]
    yield stopped(spot)
    yield warmUp
    const now = steps(spot),
      test = spot.test && spot.marks.seen && spot.answers.length < 4 && testOf(spot)
    yield* now
    // The test of this chapter is never in the way of the next one, and never far from it.
    let waits = !now.length
    if (!waits) yield test
    for (const later of all.slice(at + 1))
      for (const step of steps(later)) {
        yield step
        if (waits) yield test
        waits = false
      }
    if (waits) yield test
    const final = isChapter(spot.place) && tests[finalTest] && !(S.tests[finalTest]?.length >= 4) && {
      verb: finalTitle, title: book.title || finalTitle, why: 'Four questions about the whole ' + (book.code ? 'project' : 'book') + '.',
      button: 'Start', act: 'test(finalTest)' }
    // Once everything has been seen, the final review comes before the steps that were skipped.
    const seen = all.every(({ marks }) => marks.seen)
    if (seen) yield final
    for (const earlier of all.slice(0, at)) yield* steps(earlier)
    yield final
  }
  function offers(all, at, away) {
    const { count, words, practice } = Recall.waiting(),
      back = away >= ABSENCE,
      found = []
    const warmUp = {
      verb: back ? 'Welcome back' : 'Warm up',
      title: !count ? 'One idea to recall'
        : count + (count === 1 ? ' question' : ' questions') +
          (back ? (count === 1 ? ' brings' : ' bring') + ' the most important ideas back' : ' you are about to forget'),
      why: 'Answer from memory. What you recall now stays for longer.',
      button: count ? 'Start · ' + Recall.minutes(count) + ' min' : 'Start',
      act: 'Recall.open()',
    }
    for (const offer of ideas(all, at, count >= WARM_UP && warmUp)) {
      if (offer && !found.some(({ act }) => act === offer.act)) found.push(offer)
      if (found.length === 3) break
    }
    // One to three questions do not decide what the day is about, but they are the first thing to choose.
    if (count < WARM_UP && (count || words || practice)) found.splice(1, 0, warmUp)
    return found.length
      ? found.slice(0, 3)
      : [{ verb: 'Nothing left to do', title: 'You have been through everything', why: 'Your questions keep coming back, a little further apart each time.',
          button: 'Done', act: 'closePanel()' }]
  }

  // ---- The panel

  /** The end of a long path says which folder it is. Its beginning is the same for ten of them. */
  function shortened(name) {
    const parts = name.split('/')
    while (name.length > 24 && parts.length > 1) {
      parts.shift()
      name = '…/' + parts.join('/')
    }
    return name
  }
  function tile({ place, n, name, group, marks }, current, short) {
    // In the line of its part, a chapter of a walkthrough needs only its number.
    const inPart = short && group && name.startsWith(group),
      number = inPart ? Number(name.match(/part (\d+) of \d+$/)?.[1]) || 1 : n
    // What is still open is a dot. Hundreds of empty outlines would hide the few marks that are there.
    const signs = MARKS.map(([id]) => (marks[id] ? mark(id, true) : '<u></u>')).join('')
    return '<li><button class="td-tile' + (current ? ' here' : '') + '" onclick="Today.chapter(' + (isChapter(place) ? place : "'" + place + "'") +
      ')" aria-label="' + esc(n + ', ' + name + '. ' + (current ? 'You are here. ' : '') + inWords(marks)) + '"' +
      (short ? ' title="' + esc(name) + '"' : '') + '><b>' + number + '</b><i>' + signs + '</i>' +
      (inPart ? '' : '<span>' + esc(short ? shortened(name) : name) + '</span>') + '</button></li>'
  }
  /** Every place with its four marks. Many of them get a line each, and those of a walkthrough stand together. */
  function map(all, at) {
    const many = all.length > MANY,
      tiles = (list) => list.map((step) => tile(step, step === all[at], many)).join('')
    if (!many || !all[0].group) return '<ul class="td-tiles' + (many ? ' td-many' : '') + '">' + tiles(all) + '</ul>'
    const groups = new Map()
    for (const step of all) groups.set(step.group, [...(groups.get(step.group) || []), step])
    return [...groups].map(([name, list]) => '<div class="td-group"><h4>' + esc(name) + '</h4><ul>' + tiles(list) + '</ul></div>').join('')
  }
  /** `away` is the number of days since the last visit, when this opens by itself. */
  function open(away = 0) {
    const places = course(),
      memories = Recall.memories(),
      all = places.map((step) => look(step, memories)),
      at = here(places),
      [first, ...others] = offers(all, at, away)
    panel(
      'Today',
      '<section id="today"><div class="td-next"><div><div class="label">' + esc([first.where, first.verb].filter(Boolean).join(' · ')) +
        '</div><h2 id="tdTitle" tabindex="-1">' +
        esc(first.title) + '</h2><p>' + esc(first.why) + '</p></div><div class="td-start">' + btn(esc(first.button), esc(first.act), 'solid td-go') +
        '<small>or press Return</small></div></div>' +
        (others.length
          ? '<div class="td-others">' + others.map(({ verb, where, title, button, act }) =>
              btn('<b>' + esc(verb) + '</b><span>' + esc([where, title].filter(Boolean).join(' · ')) + '</span><small>' +
                esc(button.split(' · ')[1] || '') + '</small>', esc(act), 'td-other')).join('') + '</div>'
          : '') +
        '<div class="td-head"><h3>Your course</h3><span class="td-legend" aria-hidden="true">' +
        MARKS.map(([id, word]) => '<span>' + mark(id, true) + word + '</span>').join('') + '</span>' +
        btn('Listening plan', 'week()') + '</div><div id="tdCourse">' + map(all, at) + '</div>' +
        '<p class="td-hint">Space takes you back to where you were</p></section>',
      true,
      true, // opening this changes nothing
    )
    L.view = 'today'
    $('tdTitle').focus?.({ preventScroll: true })
    const box = $('tdCourse'),
      current = box.querySelector?.('.here')
    // Far down a long course, start where the learner is.
    if (current && current.offsetTop - box.offsetTop > box.clientHeight) box.scrollTop = current.offsetTop - box.offsetTop - box.clientHeight / 2
  }

  // ---- One place

  /** What a place has been through, and what can be done in it: one row for each mark. */
  function rows(place) {
    const step = look({ place, name: '' }, Recall.memories()),
      { ids, main, marks, memory, heard, left, answers, begun, test } = step,
      exercise = exerciseOf(step)
    const next = steps(step)[0]?.act
    const button = (label, act) => btn(label, act, act === next ? 'solid' : 'ghost')
    const row = (id, state, ...buttons) => {
      const word = MARKS.find(([name]) => name === id)[1]
      return '<div class="td-row">' + mark(id, marks[id]) + '<b>' + word + '</b><span>' + state + '</span><div>' + buttons.filter(Boolean).join('') + '</div></div>'
    }
    const yet = (id, done) => (marks[id] ? done : 'Not yet'),
      days = memory.due - today()
    const watchLabel = main && (S.lessons[main]?.done ? 'Watch again · ' + lessonMinutes(lessonReady(main))
      : inMiddle(main) ? 'Continue · ' + rest(main) : 'Watch · ' + rest(main))
    const seen = [step.watched ? 'Lesson watched' : '', isChapter(place) && heard ? heard + '% heard' : ''].filter(Boolean).join(' · ')
    let html = row('seen', seen || 'Not yet', main && button(watchLabel, watch(main)), left && button('Listen · ' + mins(left), listen(step)))
    if (!ids.length && !test) return '<div class="td-rows">' + html + '</div>' // the opening of a book
    html +=
      row('tried', yet('tried', 'Questions answered'), exercise && button(exercise.tried ? 'Practice' : 'Try it', exercise.open)) +
      row('explained', yet('explained', 'In your own words'),
        main && button('One sentence', "Recall.sentence('" + main + "')"),
        test && button(begun ? 'Resume test' : answers.length ? 'Test results' : 'Chapter test', 'test(' + place + ')')) +
      row('remembered',
        !memory.count ? 'Its questions come back here once you have answered them'
          : memory.count + (memory.count === 1 ? ' question, ' : ' questions, the next ') +
            (days > 0 ? (memory.count === 1 ? 'back ' : '') + Recall.when(days) : 'for today'),
        memory.count && btn('Ask me now', 'Recall.open(' + (isChapter(place) ? place : "'" + place + "'") + ')'))
    return '<div class="td-rows">' + html + '</div>'
  }
  /** The page of a place, from its tile. */
  function chapter(place) {
    if (isChapter(place) && !book.code) return window.chapter(place, true)
    const places = course(),
      { n, name } = places.find((step) => step.place === place),
      written = isChapter(place) || lessonReady(place)
    panel(
      isChapter(place) ? 'Chapter ' + place : 'Walkthrough · ' + n + ' of ' + places.length,
      '<h2>' + esc(name) + '</h2>' + (written ? rows(place) : '<p>This chapter is not written yet.</p>') + '<div class="actions">' +
        btn('‹ Today', 'Today.open()') +
        (isChapter(place) ? btn('Source stops', 'codeChapter(' + place + ')') : btn('All lessons', 'openLessons()')) + '</div>',
    )
  }

  // ---- The button in the header, the keys, and opening by itself

  /** Runs after stats() in app.js has written the day of the listening plan into the button. */
  function button() {
    const week = $('week')
    week.innerHTML = week.innerHTML.replace(/<b>[^<]*<\/b>/, '<b>Today</b>')
    week.title = 'What to do next, the course and the listening plan'
  }
  /** Keys while Today is open. The key handler in extras.js asks here. True when handled. */
  function key(e) {
    // A focused button is pressed by the browser.
    if (L.view !== 'today' || ![' ', 'Enter'].includes(e.key) || e.target?.closest?.('button,a,summary')) return false
    e.preventDefault()
    if (e.repeat) return true
    if (e.key === ' ') closePanel()
    else $('panel').querySelector('.td-go')?.click()
    return true
  }
  /** Open by itself, once on every day on which there is something to come back to. `first` is true right
      after the page was loaded. Whatever has happened by then, such as a shared link, was asked for. */
  function arrive(first = false) {
    const day = today(),
      last = S.opened ?? S.start
    if (last == null || last >= day) {
      S.opened = day // saved with the next change: looking at a book for the first time writes nothing
      return
    }
    if (dlg.open || playing || loading || window.progressUnreadable || window.newPDF || (first && gen)) return
    S.opened = day
    save()
    open(day - last)
  }

  $('week').onclick = () => open() // editions keep their own index.html, in which this button opens the plan
  button()
  let looked = today()
  Recall.ready.then(() => arrive(true)).catch((error) => globalThis.console?.error(error))
  // A window that stays open over night comes back on a new day without loading anything.
  window.addEventListener?.('focus', () => {
    if (looked === today()) return
    looked = today()
    Recall.prepare().then(() => arrive())
  })

  return { open, chapter, rows, arrive, button, key }
})()
