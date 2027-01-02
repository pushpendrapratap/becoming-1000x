// Remembering: brings back the questions of lessons and chapter tests when they are about to be
// forgotten, at most eight at a time. A right answer on its day makes the next wait longer, with the same
// steps as the chapter tests (daysUntilReview in extras.js). A miss comes back tomorrow.
//
//   S.recall["<lesson>:<fingerprint>"]   a question of a lesson: {level, due, miss, last}
//     level  right answers in a row, each on its day or later. From 3 on, the last one came after a week
//     due    the day it comes back     miss  how often it was missed     last  the day it was last asked
//   S.cards["<chapter>-<question>"]      the same for chapter tests, where extras.js writes it too
//
// The words stay in lessons/<id>.js and are read when they are needed. The fingerprint is made from them
// and not from the number of the scene, so a lesson that is written again keeps the cards of the questions
// that it keeps. A question that is gone is not asked, and its card stays in the file.
'use strict'
window.Recall = (() => {
  const SESSION = 8 // questions in one go, about three minutes
  const NEW_PER_DAY = 10
  const MEMORY = 3 // the level from which on a question counts as remembered
  const NEVER = 100000 // the day of a question that the learner does not want to see again, in the year 2243
  S.recall ??= {}

  let round = null // the questions being asked: {queue, at, planned, answers}
  let ending = null // the questions asked again at the end of a lesson: {element, id, missed, at}
  const gone = new Set() // cards whose question is no longer in its lesson
  const unread = new Set() // lessons whose file could not be read

  const minutes = (count) => Math.max(1, Math.round((count * 3) / SESSION))
  function when(days) {
    if (days <= 1) return 'tomorrow'
    if (days < 28) return 'in ' + days + ' days'
    return days < 60 ? 'in ' + Math.round(days / 7) + ' weeks' : 'in ' + Math.round(days / 30) + ' months'
  }

  // ---- The cards

  function fingerprint(words) {
    let hash = 0
    for (const character of words.toLowerCase().replace(/\s+/g, ' ').trim())
      hash = (Math.imul(hash, 31) + character.codePointAt(0)) >>> 0
    return hash.toString(36)
  }
  /** The questions of a lesson that has been read. One that a tutor wrote badly cannot be asked. */
  function questions(id) {
    const found = new Map()
    for (const [scene, item] of (L.data[id]?.scenes || []).entries()) {
      if (item?.kind !== 'quiz' || !item.question || !Array.isArray(item.options)) continue
      const right = item.options[item.answer]
      if (item.options.length < 2 || right === undefined) continue
      const key = id + ':' + fingerprint(item.question + ' ' + right)
      if (!found.has(key))
        found.set(key, { key, lesson: id, scene, title: item.title || item.question, q: item.question,
          options: item.options, right: item.answer, why: item.why || '' })
    }
    return [...found.values()]
  }
  /** What an answer does to a card. */
  function answered(card, ok, day = today()) {
    if (!ok) return { ...card, level: 0, due: day + 1, miss: (card.miss || 0) + 1, last: day }
    // Practice before the day is welcome, but shows little about memory. It never moves the day.
    if (card.due > day) return { ...card, last: day }
    const level = card.level + 1
    return { ...card, level, due: day + daysUntilReview(level), last: day }
  }

  /** Make cards for the questions that were answered or passed by in these lessons. Their files have been
      read. True when there are new ones. */
  function collect(ids, day = today()) {
    const fresh = []
    for (const id of ids) {
      const { picks, done } = S.lessons[id] || {}
      questions(id).forEach((question, order) => {
        const pick = picks?.[question.scene]
        if (S.recall[question.key] || (pick == null && !done)) return
        fresh.push({ ...question, order, rank: pick == null ? 1 : pick === question.right ? 2 : 0 })
      })
    }
    // A course that was watched before this existed brings a hundred questions at once. A few a day are
    // enough: first those that were missed, then those passed by, and one from each lesson at a time.
    const taken = {}
    for (const card of Object.values(S.recall))
      if (card && card.last === undefined) taken[card.due] = (taken[card.due] || 0) + 1
    for (const { key, rank } of fresh.sort((a, b) => a.rank - b.rank || a.order - b.order)) {
      const level = rank === 2 ? 1 : 0
      let due = day + daysUntilReview(level)
      while (taken[due] >= NEW_PER_DAY) due++
      taken[due] = (taken[due] || 0) + 1
      S.recall[key] = { level, due, miss: rank ? 0 : 1 }
    }
    return fresh.length > 0
  }

  const lessonOf = (key) => key.slice(0, key.indexOf(':'))
  /** The chapter a lesson belongs to. A chapter of a walkthrough stands for itself. */
  const placeOf = (id) => lessonReady(id)?.ch ?? lessonParts().find((part) => part.id === id)?.ch ?? id
  /** Every card whose question still exists: {kind, key, card, place}. */
  function cards() {
    const list = [],
      sound = (card) => Number.isFinite(card?.level) && Number.isFinite(card.due) && card.due < NEVER
    for (const [key, card] of Object.entries(S.recall)) {
      const lesson = lessonOf(key)
      if (sound(card) && lessonReady(lesson) && !gone.has(key))
        list.push({ kind: 'lesson', key, card, lesson, place: placeOf(lesson) })
    }
    for (const [key, card] of Object.entries(S.cards)) {
      const [ch, id] = key.split('-').map(Number),
        row = tests[ch]?.[id]
      if (!sound(card) || !row) continue
      // Without choices a question is answered in your own words. So is one whose correction has begun.
      const words = row.length < 5 || S.oral[key] || card.deferred
      list.push({ kind: words ? 'words' : 'test', key, card, place: ch })
    }
    return list
  }
  const byUrgency = (day) => (a, b) => lateness(b.card, day) - lateness(a.card, day) || a.card.level - b.card.level
  function due(day = today()) {
    return cards()
      .filter(({ card }) => card.due <= day)
      .sort(byUrgency(day))
  }
  const quick = ({ kind }) => kind !== 'words'
  /** The same questions with neighbours from different chapters, as far as that is possible. Going back and
      forth between ideas is harder than one idea at a time, and is what makes them stay apart. */
  function mix(list) {
    const left = [...list],
      mixed = []
    const waiting = (place) => left.filter((item) => item.place === place).length
    while (left.length) {
      const before = mixed.at(-1)?.place
      const next = left
        .filter((item) => item.place !== before)
        .sort((a, b) => waiting(b.place) - waiting(a.place))[0]
      mixed.push(...left.splice(Math.max(0, left.indexOf(next)), 1))
    }
    return mixed
  }
  /** Exercises of the tutor that are ready to be tried from memory, as the ids of their lessons. */
  function practice(day = today()) {
    const records = S.discovery?.version === 1 ? S.discovery.records : null
    if (!records || !window.DiscoveryPlan) return []
    return Object.entries(L.index?.ready || {})
      .filter(([id, info]) => lessonIdOK(id) && info.discovery && DiscoveryPlan.due(records['g' + info.discoveryId], day))
      .map(([id]) => id)
  }
  /** What today offers: how many short questions, and what takes longer. */
  function waiting() {
    const list = due()
    return {
      count: Math.min(SESSION, list.filter((item) => quick(item) && !unread.has(item.lesson)).length),
      words: list.find((item) => !quick(item))?.key,
      practice: practice()[0],
    }
  }
  /** What is known about the chapters: how many questions each has, whether one of them is remembered, and
      the day the next one is due. */
  function memories() {
    const places = new Map()
    for (const { place, card } of cards()) {
      const { count, remembered, due } = places.get(place) ?? { count: 0, remembered: false, due: Infinity }
      places.set(place, { count: count + 1, remembered: remembered || card.level >= MEMORY, due: Math.min(due, card.due) })
    }
    return places
  }

  // ---- Reading the questions

  /** Have the words of a lesson. False when they cannot be read now. */
  async function read(id) {
    if (L.data[id]) return true
    // The player is fetching this file for somebody who waits for it. A second request would replace that one.
    if (L.reading.has(id)) return false
    const result = await lessonScript(id)
    if (L.data[id]) return true
    if (result !== 'replaced') unread.add(id)
    return false
  }
  /** The first `count` cards of this list together with their questions. */
  async function gather(list, count = SESSION) {
    const found = []
    for (const item of list) {
      if (found.length === count) break
      if (item.kind === 'test') {
        const [ch, id] = item.key.split('-').map(Number),
          [p, q, why, ...options] = tests[ch][id]
        found.push({ ...item, p, q, why, options, right: 0, title: q })
      } else if (await read(item.lesson)) {
        const question = questions(item.lesson).find(({ key }) => key === item.key)
        if (question) found.push({ ...item, ...question })
        else gone.add(item.key)
      }
    }
    return found
  }
  /** Make the cards of answers that have none: given before this existed, or in a lesson left in the middle. */
  async function catchUp() {
    const have = {},
      held = new Set(Object.keys(L.data)),
      known = []
    for (const key of Object.keys(S.recall)) have[lessonOf(key)] = (have[lessonOf(key)] || 0) + 1
    for (const id of Object.keys(S.lessons)) {
      const { done, picks } = S.lessons[id] || {},
        made = have[id] || 0
      if (!lessonIdOK(id) || !lessonReady(id)) continue
      if (done ? made : Object.keys(picks || {}).length <= made) continue
      if (await read(id)) known.push(id)
    }
    const fresh = collect(known)
    // These files were needed once. The player reads the one it shows by itself.
    for (const id of known) if (!held.has(id) && L.play?.id !== id) delete L.data[id]
    return fresh
  }

  // ---- Asking

  /** Ask what is due. With a chapter, ask its questions, also before their day. */
  async function open(place) {
    const token = ++L.navigation,
      day = today()
    unread.clear()
    let list = due(day)
    if (place !== undefined) {
      const ids = Object.keys(S.lessons).filter((id) => lessonReady(id) && placeOf(id) === place)
      for (const id of ids) await read(id)
      collect(ids)
      list = cards()
        .filter((item) => item.place === place)
        .sort(byUrgency(day))
    }
    const queue = mix(await gather(list.filter(quick)))
    if (token !== L.navigation) return // something else was opened in the meantime
    // What a chapter asks in your own words takes longer, so it comes at the end.
    const words = place === undefined ? [] : list.filter((item) => !quick(item)).map(({ key }) => key)
    round = { queue, at: 0, planned: queue.length, answers: [], words }
    queue.length ? show() : finish()
  }
  /** Where a question comes from. */
  function origin(item) {
    const chapter = item.place === finalTest ? finalTitle : item.place ? 'Chapter ' + item.place : ''
    if (item.kind === 'lesson')
      return [Number.isInteger(item.place) ? chapter : '', lessonReady(item.lesson)?.title].filter(Boolean).join(' · ')
    // Questions that AI wrote are sometimes wrong, so they say where they come from, as in the test itself.
    return chapter + ' · ' + (book.generated ? testMaker(item.place) : 'Chapter test')
  }
  function shuffled(length) {
    const order = Array.from({ length }, (_, k) => k)
    for (let i = length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    return order
  }
  /** The choices, as buttons. Once one is picked they show which is right, in words and marks. */
  function choices(item, act, covered = false) {
    item.order ??= shuffled(item.options.length) // remembering the place of an answer is not remembering it
    const open = item.picked === undefined
    return item.order
      .map((k, i) => {
        const right = !open && k === item.right,
          mine = !open && k === item.picked
        const said = right ? ', the right answer' : mine ? ', your answer' : ''
        return '<button class="answer' + (right ? ' correct' : mine ? ' wrong' : '') + '" onclick="' + act + '(' + k + ')"' +
          (open && !covered ? '' : ' disabled') + (said ? ' aria-label="' + esc(i + 1 + '. ' + item.options[k] + said) + '"' : '') +
          '><b>' + (i + 1) + '</b><span>' + esc(item.options[k]) + '</span>' +
          (said ? '<i aria-hidden="true">' + (right ? '✓' : '✕') + '</i>' : '') + '</button>'
      })
      .join('')
  }
  function show() {
    const item = round.queue[round.at]
    lessonPanel('recall', 'Recall · ' + (item.again ? 'Once more' : round.at + 1 + ' of ' + round.planned),
      '<section id="recall"><div class="rc-bar" aria-hidden="true">' +
        round.queue.map((_, i) => '<i class="' + (i < round.at ? 'done' : i === round.at ? 'now' : '') + '"></i>').join('') +
        '</div><div class="row rc-from"><span>' + esc(origin(item)) + '</span>' +
        '<button onclick="Recall.hear()" aria-label="Hear it" title="Hear it  R">' + icon('sound', 18) + '</button></div>' +
        '<div class="question" id="rcQuestion" tabindex="-1">' + esc(item.q) + '</div>' +
        '<div id="rcChoices" role="group" aria-label="Choices" tabindex="-1"></div>' +
        '<div id="rcResult" role="status"></div><div id="rcActions" class="actions"></div></section>')
    draw()
    if (item.picked === undefined) $('rcQuestion').focus?.({ preventScroll: true })
  }
  /** One question goes through three states: thinking, choosing and answered. Everything follows from `item`. */
  function draw() {
    const item = round.queue[round.at],
      thinking = !item.shown,
      open = item.picked === undefined
    // The choices have their place from the start, so that nothing moves when they appear.
    $('rcChoices').className = thinking ? 'rc-covered' : ''
    $('rcChoices').innerHTML =
      (thinking
        ? '<div class="rc-cover"><div><p>Answer it in your head first</p>' +
          btn('Show the choices', 'Recall.reveal()', 'solid rc-main') + '<small>or press Space</small></div></div><div aria-hidden="true">'
        : '<div>') + choices(item, 'Recall.pick', thinking) + '</div>'
    $('rcResult').innerHTML = open ? '' : verdict(item)
    $('rcActions').innerHTML = !open
      ? source(item) + btn('Next →', 'Recall.next()', 'solid rc-main')
      : thinking ? ''
        : btn('<b>' + (item.options.length + 1) + '</b> I don’t know', 'Recall.pick(-1)', 'ghost rc-unknown')
  }
  function verdict(item) {
    const ok = item.picked === item.right
    const title = ok ? 'Correct.' : item.picked < 0 ? 'Here it is.' : 'Not quite.'
    // A question that is asked again is not counted again: it returns tomorrow in any case.
    const later = round.queue.slice(round.at + 1).some(({ key }) => key !== item.key)
    const back = item.again ? 'It comes back tomorrow.'
      : ok ? 'It comes back ' + when(item.days) + '.'
        : later ? 'Once more at the end, and again tomorrow.' : 'It comes back tomorrow.'
    return '<div class="rc-why' + (ok ? '' : ' rc-missed') + '"><b>' + title + '</b> ' + esc(item.why) + '</div>' +
      '<p class="summary">' + (item.dropped ? 'It won’t be asked again. ' : back + ' ') +
      btn(item.dropped ? 'Undo' : 'Don’t ask again', 'Recall.drop()', 'rc-drop') + '</p>'
  }
  const storeOf = (item) => (item.kind === 'lesson' ? S.recall : S.cards)
  /** A question can be wrong, or not worth a place in memory. Its day moves out of reach, which older
      versions of Cadence understand too. Pressed again, it has its day back. */
  function drop() {
    const item = round.queue[round.at],
      store = storeOf(item)
    if (item.dropped) store[item.key] = item.dropped
    item.dropped = item.dropped ? null : store[item.key]
    if (item.dropped) store[item.key] = { ...item.dropped, due: NEVER }
    save()
    draw()
    $('rcResult').querySelector?.('.rc-drop')?.focus()
  }
  /** The way to the scene or page that answers the question, and back. */
  function source(item) {
    if (item.kind === 'test') return btn(sourceLabel(item.p), 'Recall.see()')
    return typeof lessonShow === 'function' ? btn('See it again', 'Recall.see()') : ''
  }
  function see() {
    const item = round.queue[round.at]
    if (item.kind === 'test') page(item.p, show)
    else lessonShow(item.lesson, item.scene, show)
  }
  function hear() {
    const { shown, picked, q, why, order, options } = round.queue[round.at]
    sayText(picked !== undefined ? why : shown ? q + order.map((k, i) => ' ' + (i + 1) + '. ' + options[k] + '.').join('') : q)
  }
  function reveal() {
    round.queue[round.at].shown = true
    draw()
    $('rcChoices').focus?.({ preventScroll: true })
  }
  /** Choose option k. -1 says "I don't know", which is honest and counts like a wrong choice. */
  function pick(k) {
    const item = round.queue[round.at]
    if (!item.shown || item.picked !== undefined) return
    stopSpeech()
    item.picked = k
    if (!item.again) record(item, k === item.right)
    draw()
    $('rcResult').scrollIntoView?.({ block: 'nearest' })
    $('panel').querySelector('.rc-main')?.focus({ preventScroll: true })
  }
  function record(item, ok) {
    const day = today(),
      store = storeOf(item),
      card = store[item.key] ?? item.card,
      next = answered(card, ok, day)
    // The cards of chapter tests keep the shape that extras.js and older versions of Cadence know.
    store[item.key] = item.kind === 'lesson' ? next : { ...card, level: next.level, due: next.due }
    item.days = next.due - day
    round.answers.push(item)
    if (!ok) round.queue.push({ ...item, again: item, shown: false, picked: undefined, order: undefined })
    save()
  }
  function next() {
    const { key } = round.queue[round.at++]
    // With nothing asked in between, the answer is still on the screen. Tomorrow is soon enough.
    while (round.queue[round.at]?.again?.dropped || round.queue[round.at]?.key === key) round.at++
    round.at < round.queue.length ? show() : finish()
  }

  // ---- The end of a round

  function list(title, mark, items, days = true) {
    return items.length
      ? '<h3>' + title + '</h3><ul class="rc-list">' +
        items.map((item) => '<li><i aria-hidden="true">' + mark + '</i><span>' + esc(item.title) + '</span>' +
          (days ? '<small>' + when(item.days) + '</small>' : '') + '</li>').join('') + '</ul>'
      : ''
  }
  /** What is solid now and what comes back tomorrow. There is no score: it would only say how hard the day was. */
  function finish() {
    const kept = round.answers.filter((item) => !item.dropped),
      solid = kept.filter((item) => item.picked === item.right),
      back = kept.filter((item) => item.picked !== item.right),
      rest = waiting(),
      words = round.words[0] ?? rest.words,
      all = cards()
    let heading = 'Done for now',
      text = ''
    if (!round.answers.length) {
      heading = words || rest.practice ? 'One thing to recall' : unread.size ? 'Recall has to wait' : 'Nothing to recall today'
      if (heading.startsWith('Nothing'))
        text = all.length
          ? 'The next question comes back ' + when(Math.min(...all.map(({ card }) => card.due)) - today()) + '.'
          : 'Questions from the lessons you watch and the tests you take come back here, a little later each time.'
    }
    // What takes longer comes after the short questions, one at a time.
    const long = words
      ? btn('Explain one in your own words', "Recall.explain('" + words + "')", 'solid')
      : rest.practice
        ? btn('Try “' + esc(lessonReady(rest.practice).title) + '” from memory', "Discovery.tutor('" + rest.practice + "')", 'solid')
        : ''
    const more = rest.count ? btn('Another round · ' + minutes(rest.count) + ' min', 'Recall.open()') : ''
    lessonPanel('recall', 'Recall',
      '<section id="recall"><h2 id="rcQuestion" tabindex="-1">' + heading + '</h2>' + (text ? '<p>' + text + '</p>' : '') +
        list('Solid for now', '✓', solid) + list('Back tomorrow', '↻', back, false) +
        (unread.size
          ? '<p class="coach retry">' + (unread.size === 1 ? 'The questions of one lesson are waiting: its file' :
              'The questions of ' + unread.size + ' lessons are waiting: their files') +
            ' could not be read. Open Lessons to check ' + (unread.size === 1 ? 'it' : 'them') + '.</p>'
          : '') +
        '<div class="actions">' + (more || btn('Close', 'closePanel()')) +
        (long || (window.Today ? btn('What’s next →', 'Today.open()', 'solid') : btn('Done', 'closePanel()', 'solid'))) +
        '</div></section>')
    $('rcQuestion').focus?.({ preventScroll: true })
  }
  /** One question that is answered in your own words. The spoken review of extras.js and oral.js asks it. */
  function explain(key) {
    round ??= { queue: [], at: 0, planned: 0, answers: [], words: [] }
    round.words = round.words.filter((other) => other !== key)
    const after = () => {
      const { level, due } = S.cards[key]
      // The offline case leaves a new card at the first step, but only a miss comes back tomorrow.
      round.answers.push({ title: title(key), days: due - today(), right: 0, picked: level || due > today() + 1 ? 0 : -1 })
      finish()
    }
    session = { keys: [key], index: 0, review: true, correct: 0, after }
    question()
  }
  const title = (key) => tests[Number(key.split('-')[0])][Number(key.split('-')[1])][1]

  // ---- The end of a lesson

  /** lesson.js calls this at the end of a lesson with an empty element in its last picture. Questions that
      were missed are asked again at once, then the lesson can be told in one sentence. `picks` are the
      answers of this time, if they are not the first ones. */
  function atLessonEnd(element, id, picks) {
    const first = S.lessons[id]?.picks || {},
      all = questions(id),
      known = all.filter(({ key }) => S.recall[key])
    collect([id])
    if (picks && picks !== first)
      for (const { key, scene, right } of known)
        if (picks[scene] != null) S.recall[key] = answered(S.recall[key], picks[scene] === right)
    save()
    button()
    const missed = all.filter(({ key, scene, right }) => {
      const pick = (picks || first)[scene]
      // One that has been answered from memory since the first time is settled.
      return pick != null && pick !== right && !S.recall[key]?.level
    })
    ending = { element, id, missed, at: 0 }
    drawEnding()
  }
  function drawEnding() {
    const { element, id, missed, at } = ending,
      item = missed[at]
    const sentence = L.data[id]?.summary && window.DiscoveryReason && !S.lessons[id]?.reason?.completed
    element.className = 'rc-ending'
    if (!item)
      element.innerHTML = sentence ? btn('Explain it in one sentence', "Recall.sentence('" + id + "')", 'ghost') : ''
    else
      element.innerHTML =
        '<div class="label">Once more</div><div class="question">' + esc(item.q) + '</div>' +
        '<div class="rc-three">' + choices(item, 'Recall.retry') + '</div>' +
        '<div class="rc-said" role="status">' + (item.picked === undefined ? ''
          : '<p><b>' + (item.picked === item.right ? 'Correct.' : 'Not quite.') + '</b> ' + esc(item.why) + '</p>' +
            btn(at + 1 < missed.length ? 'Next question' : 'Go on', 'Recall.goOn()', 'ghost rc-main')) + '</div>'
  }
  function retry(k) {
    const item = ending.missed[ending.at]
    if (item.picked !== undefined) return
    // The answer was given minutes ago, so this is practice and changes nothing: the card returns tomorrow.
    item.picked = k
    drawEnding()
    ending.element.querySelector?.('.rc-main')?.focus()
  }
  function goOn() {
    ending.at++
    drawEnding()
    ending.element.querySelector?.('button')?.focus()
  }
  /** Say the idea of a lesson in one sentence. The explanation flow of the practice activities does the rest. */
  async function sentence(id) {
    const token = ++L.navigation
    const there = await read(id)
    if (token !== L.navigation) return
    const lesson = L.data[id]
    if (!there || !lesson.summary) return toast('This lesson can’t be read now. Open it again from Lessons.')
    const mine = (S.lessons[id] ??= { scene: 0, step: 0, done: false, picks: {} })
    lessonPanel('sentence', 'In your own words',
      '<section id="recall"><div id="rcReason"></div><div class="actions">' +
        btn('Watch again', "Recall.leave();watchLesson('" + id + "')") +
        '<button id="rcOn" onclick="Recall.leave();' + (window.Today ? 'Today.open()' : 'closePanel()') + '">What’s next →</button></div></section>')
    // While the sentence is written, checking it is the button that matters.
    const buttons = () => ($('rcOn').className = mine.reason?.completed ? 'solid' : 'ghost')
    leaveSentence = DiscoveryReason.mount($('rcReason'),
      { teach: 'Tell the main idea of “' + lesson.title + '” in one sentence.', criteria: [lesson.summary] }, mine, () => {
        buttons()
        saveSoon(1500)
      })
    buttons()
  }
  let leaveSentence = null // stops a recording that is still running
  function leave() {
    leaveSentence?.()
    leaveSentence = null
  }

  // ---- The button in the header, and the keys

  /** How long it takes, and not how many are waiting: a number that grows is a reason to stay away. */
  function button() {
    const { count, words, practice } = waiting()
    $('due').innerHTML = count || words || practice ? 'Recall · ' + (count ? minutes(count) : 3) + ' min'
      : unread.size ? 'Recall' : '' // opening it says what could not be read
    $('due').title = 'Questions you are about to forget'
  }
  /** Keys while a question is open. The key handler in extras.js asks here. True when handled. */
  function key(e) {
    if (L.view !== 'recall') return false
    const pressed = e.target?.closest?.('button,a,summary')
    let target = null
    if (e.key === ' ' || e.key === 'Enter') {
      if (pressed) return false // the browser presses it
      target = $('panel').querySelector('.rc-main')
    } else if (/^[1-9]$/.test(e.key)) {
      // The number after the last choice says "I don't know".
      const choices = $('panel').querySelectorAll('.answer, .rc-unknown')
      target = choices[e.key - 1]
    } else if (e.key.toLowerCase() === 'r' && $('rcChoices')) {
      if (!e.repeat) hear()
      return true
    }
    if (!target || e.repeat) return false
    e.preventDefault()
    if (!target.disabled) target.click()
    return true
  }

  // stats() in app.js draws the header after every change. Its button for reviews belongs to Recall, which
  // also knows the questions of lessons, the button for the day belongs to Today, and the one for a note to
  // extras.js.
  const header = stats
  stats = () => {
    header()
    button()
    window.Today?.button?.()
    drawNoteButton()
  }
  // Editions keep their own index.html, in which this button still opens the review of chapter tests.
  $('due').onclick = () => open()
  button()

  /** Read the questions that are due, so that nothing is offered that cannot be asked. */
  async function prepare() {
    await gather(due().filter(quick))
    button()
  }
  // The list of lessons is a file of its own and arrives a moment after the page. lesson.js takes the
  // script that reads it out of the page when it has arrived, or when there is none.
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const ready = (async () => {
    const reading = () => !L.index && document.querySelector('script[src*="lessons/index.js"]')
    for (let n = 0; n < 40 && reading(); n++) await wait(50)
    await prepare()
  })()
  ready
    .then(() => wait(2000)) // opening an edition comes first
    .then(catchUp)
    .catch((error) => globalThis.console?.error(error))

  return {
    open, drop, due, cards, collect, answered, questions, mix, gather, prepare, catchUp, waiting, memories, placeOf, minutes, when, ready,
    show, reveal, pick, next, see, hear, explain, atLessonEnd, retry, goOn, sentence, leave, button, key,
  }
})()
