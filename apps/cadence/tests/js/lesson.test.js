// Animated lessons in the page (reader/lesson.js): which lesson belongs to a passage, what is asked
// of the app, and the player's steps, pauses, keys and saved place. Drawing is replaced by a recorder,
// because scenes.js needs a real page for that and has its own test.
//   node tests/js/lesson.test.js EDITION_FOLDER      (an edition imported with the current reader)
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { loadEdition } = require('./load-edition')
const folder = process.argv[2]

const settle = () => new Promise((resolve) => setImmediate(resolve))
const sample = (name) => fs.readFileSync(path.join(__dirname, '../lessons', name + '.json'), 'utf8')

/** Open the edition with a recorder in place of drawing, timers that wait to be fired, and a silent Audio. */
function open(savedState) {
  const page = loadEdition(folder, savedState)
  page.run(`
    var drawn = [], timers = [], players = []
    Scenes.draw = (host, scene, options) => {
      const view = { scene, options, applied: [], destroyed: false }
      drawn.push(view)
      return { apply: (step, instant) => view.applied.push([step, !!instant]), destroy: () => (view.destroyed = true) }
    }
    setTimeout = (callback) => timers.push(callback)
    var fire = () => timers.splice(0).forEach((callback) => callback())
    var Audio = function () {
      players.push(this)
      this.play = () => { this.playing = true; return Promise.resolve() }
      this.pause = () => { this.playing = false }
    }
    // Array.from: the list of sent messages belongs to Node, and deepEqual wants arrays made in the page.
    var ops = (op) => Array.from(sent.filter((message) => message.op === op))
    var key = (name, target = {}) => {
      let stopped = false
      const handled = lessonKey({ key: name, target: { matches: () => false, closest: () => null, ...target }, preventDefault: () => (stopped = true) })
      return [handled, stopped]
    }
    // A plan as tutor.py writes it: one part per chapter, from its first passage to the next chapter.
    var planned = C.map((c, ch) => ({ id: 'c' + ch + 'p1', ch, part: 1, parts: 1, title: c.name, from: c.at, to: end(ch), words: 100, pages: [1, 1] }))
    var lesson = JSON.parse(${JSON.stringify(sample('book'))})
    var mapLesson = JSON.parse(${JSON.stringify(sample('repo'))})
    var summary = (l) => ({ title: l.title, scenes: l.scenes.length, steps: Scenes.flatten(l).length, minutes: 4, by: 'Claude', checked: l.checked, covered: l.covered })
  `)
  return page
}

async function main() {
  // ---- No tutor chosen: nothing is asked of the app, and nothing is offered.
  let { run, sent } = open()
  await settle()
  run(`
    openLessons()
    assert.equal(L.view, 'shelf')
    assert.match($('panel').innerHTML, /Choose your tutor/)
    lessonIndex({ version: 1, plan: planned, ready: {} })
    createLessons(['c1p1'])
    createEvery()
    askLesson()
    assert.equal(lessonOffer(), null, 'no card without a tutor')
    assert.equal(sent.filter((m) => /^lesson|^warmLesson/.test(m.op)).length, 0, 'nothing sent without a tutor')
    assert.equal(lessonPartAt(C[1].at).id, 'c1p1')
    assert.equal(lessonPartAt(end(1) - 1).id, 'c1p1', 'the test passage belongs to its chapter')
    assert.equal(lessonPartAt(0).id, 'c0p1')
    // An index this page does not understand is ignored.
    lessonIndex({ version: 99, plan: planned, ready: {} })
    assert.equal(lessonPartAt(0), null)
    // A lesson that exists can be watched without a tutor.
    lessonIndex({ version: 1, plan: planned, ready: { c1p1: summary(lesson) } })
    S.i = C[1].at
    assert.match(lessonOffer()[0], /Watch .* as an animated lesson · \\d+ min/)
    openLessons()
    assert.match($('panel').innerHTML, /Watch · /)
    assert.doesNotMatch($('panel').innerHTML, />Create</)
    closePanel()
    assert.equal(L.view, '')
    // Several windows: one that starts to speak tells the app, which calls this in the others.
    start()
    assert.equal(playing, true)
    assert.equal(ops('speaking').length, 1, 'a window that starts to speak tells the app')
    quietForOtherWindow()
    assert.equal(playing, false, 'narration pauses when another window speaks')
    const before = ops('playing').length + ops('save').length
    quietForOtherWindow()
    assert.equal(ops('playing').length + ops('save').length, before, 'a silent window is left alone')
    // Something read aloud on request stops too.
    sayText('A page read aloud')
    quietForOtherWindow()
    assert.equal(sent.at(-1).op, 'stop')
  `)

  // ---- With a tutor: the plan, creating, progress, and opening the lesson that was waited for.
  ;({ run, sent } = open())
  await settle()
  run(`
    updateTutor('Claude')
    updateTutor('Claude')
    assert.equal(ops('lessonPlan').length, 1, 'the plan is asked for once')
    lessonIndex({ version: 1, plan: planned, ready: {} })
    S.i = C[1].at
    assert.match(lessonOffer()[0], /Create an animated lesson of this chapter with Claude/)
    assert.equal(lessonOffer()[1], "createLessons(['c1p1'])")
    openLessons()
    assert.match($('panel').innerHTML, />Create</)
    createLessons(['c1p1'])
    assert.deepEqual(ops('lessonMake'), [{ op: 'lessonMake', ids: ['c1p1'] }])
    assert.equal(L.view, 'progress')
    assert.match(lessonOffer()[0], /Writing/)
    // One job at a time.
    createLessons(['c0p1'])
    if (book.code) explainFile(0)
    assert.equal(ops('lessonMake').length, 1)
    lessonProgress('Reading the chapter')
    assert.match($('lsStatus').textContent, /Reading the chapter/)
    // The lesson is saved, and the end of the job arrives right behind it.
    lessonIndex({ version: 1, plan: planned, ready: { c1p1: summary(lesson) } })
    lessonScript = async (name) => { if (name === 'c1p1') lessonData('c1p1', lesson) }
    lessonsChanged('c1p1')
    lessonDone('')
  `)
  await settle()
  await settle()
  run(`
    assert.equal(L.view, 'player', 'the lesson that was waited for opens')
    assert.equal(L.play.id, 'c1p1')
    assert.equal(L.job, null)
    closePanel()

    // Every missing lesson of a chapter, and of the book.
    lessonIndex({ version: 1, plan: [...planned, { ...planned[1], id: 'c1p2', part: 2, parts: 2 }], ready: {} })
    createChapter(1)
    assert.deepEqual(ops('lessonMake').at(-1).ids, ['c1p1', 'c1p2'])
    assert.equal(L.job.open, '', 'several lessons: none opens by itself')
    // Cancelling: the app is busy until it confirms, so nothing new starts before that.
    lessonCancel()
    assert.equal(ops('lessonCancel').length, 1)
    assert.match($('panel').innerHTML, /Stopping/)
    createEvery()
    assert.equal(ops('lessonMake').length, 2)
    lessonDone('Cancelled. Finished lessons are kept.')
  `)
  await settle()
  run(`
    assert.equal(L.job, null)
    assert.equal(L.view, 'shelf')
    assert.equal(L.error, '', 'stopping on request is not a failure')
    // The app is writing for another book: it shows a notice and never answers this request.
    createLessons(['c1p2'])
    assert.equal(L.view, 'progress')
    fire()
    assert.equal(L.job, null, 'no word from the app: nothing is being written')
    assert.equal(L.view, 'shelf')
    createEvery()
    assert.equal(ops('lessonMake').at(-1).ids.length, planned.length + 1)
    lessonProgress('Asking Claude…')
    fire()
    assert.ok(L.job, 'a job the app has answered goes on')
    lessonsChanged('c0p1') // not in the index: nothing to announce
    lessonDone('The usage limit of your plan was reached.')
  `)
  await settle()
  await settle()
  run(`
    assert.equal(L.view, 'failed')
    assert.match($('panel').innerHTML, /usage limit/)
    openLessons()
    assert.match($('panel').innerHTML, /stopped early/)

    // A question goes out with the chapter and passage it was asked at.
    S.i = C[1].at + 1
    askLesson()
    assert.equal(L.view, 'ask')
    sendQuestion()
    assert.equal(ops('lessonMake').length, 4, 'an empty question is not sent')
    $('lsQuestion').value = '  Why a limit?  '
    sendQuestion()
    assert.deepEqual(ops('lessonMake').at(-1), { op: 'lessonMake', question: 'Why a limit?', ch: 1, i: C[1].at + 1 })
    lessonIndex({ version: 1, plan: planned, ready: { q1: { ...summary(lesson), question: 'Why a limit?' } } })
    lessonScript = async (name) => { if (name === 'q1') lessonData('q1', { ...lesson, id: 'q1' }) }
    lessonsChanged('q1')
  `)
  await settle()
  await settle()
  run(`
    assert.equal(L.play?.id, 'q1', 'the answer opens when it is ready')
    lessonDone('')
  `)
  await settle()

  // ---- A job that was started before this page was opened: it is followed, and nothing is forced open.
  ;({ run, sent } = open())
  await settle()
  run(`
    lessonIndex({ version: 1, plan: planned, ready: { c1p1: summary(lesson) } })
    lessonsChanged('')
    lessonsChanged('c1p1')
    lessonProgress('Writing 2 of 5')
    assert.equal(L.job.own, false)
    lessonDone('The connection was lost.')
  `)
  await settle()
  await settle()
  run(`
    assert.equal(L.job, null)
    assert.equal(L.view, '', 'no panel for a job this page did not start')
    assert.ok(!dlg.open)
    assert.equal(L.error, 'The connection was lost.')
    assert.equal(ops('lessonPlan').length + ops('lessonMake').length, 0)
  `)

  // ---- The player.
  ;({ run, sent } = open())
  await settle()
  run(`
    updateTutor('Claude')
    lessonIndex({ version: 1, plan: planned, ready: { c1p1: summary(lesson) } })
    lessonData('c1p1', lesson)
    watchLesson('c1p1')
  `)
  await settle()
  run(`
    const P = L.play, flat = Scenes.flatten(lesson), saved = () => JSON.parse(ops('save').at(-1).value).lessons.c1p1
    const at = (kind, step = 0) => flat.findIndex((x) => lesson.scenes[x.scene].kind === kind && x.step === step)
    assert.equal(flat.length, 28)
    assert.equal(drawn.length, 1)
    assert.equal(drawn[0].scene, lesson.scenes[0])
    assert.deepEqual(drawn[0].applied, [[0, true]])
    assert.equal($('lsCaption').textContent, flat[0].say)
    assert.equal($('lsTitle').textContent, 'The question')
    if (!book.code) {
      assert.match($('lsLinks').innerHTML, /p\\. 1 ✓/)
      assert.match($('lsLinks').innerHTML, /Hear the original/)
    }
    // The neural voice: ask for this step and the next ones, play when the app says a file exists.
    assert.deepEqual(ops('warmLesson'), [{ op: 'warmLesson', lesson: 'c1p1', steps: [0, 1, 2, 3, 4, 5], keys: flat.slice(0, 6).map((x) => x.id) }])
    assert.equal(P.loading, 0)
    assert.ok(!players[0]?.playing, 'nothing plays before the app says the file exists')
    lessonAudio('other', 0)
    lessonAudio('c1p1', 1)
    assert.ok(!players[0]?.playing, 'nothing plays before the app says the file exists')
    lessonAudio('c1p1', 0)
    assert.equal(players[0].src, 'audio/' + flat[0].id + '.wav')
    assert.equal(players[0].playing, true)
    // The end of a sentence moves on after a breath, inside the same picture.
    players[0].onended()
    assert.equal(P.n, 0)
    fire()
    assert.equal(P.n, 1)
    assert.deepEqual(drawn[0].applied.at(-1), [1, false])
    assert.equal(players[0].src, 'audio/' + flat[1].id + '.wav', 'a file that is ready plays at once')
    assert.equal(drawn.length, 1)
    // Space pauses and resumes. Paused, nothing advances.
    assert.deepEqual(key(' '), [true, true])
    assert.equal(P.playing, false)
    assert.equal(players[0].playing, false)
    key(' ')
    assert.equal(P.playing, true)
    // Another window starts to speak: the lesson pauses like that too, and only once.
    assert.ok(ops('speaking').length, 'a lesson that speaks tells the app')
    quietForOtherWindow()
    assert.deepEqual([P.playing, players[0].playing], [false, false])
    quietForOtherWindow()
    assert.equal(P.playing, false)
    const told = ops('speaking').length
    key(' ')
    assert.equal(P.playing, true)
    assert.ok(ops('speaking').length > told, 'going on after a pause tells the app too')
    // Space on a focused button is that button's, and keys typed into a slider are the slider's.
    assert.deepEqual(key(' ', { closest: () => ({}) }), [false, false])
    assert.deepEqual(key('ArrowRight', { matches: () => true }), [false, false])
    assert.deepEqual(key('x'), [false, false])
    // Arrows: steps, and a new picture when the scene changes.
    key('ArrowRight')
    key('ArrowRight')
    assert.equal(P.n, 3)
    assert.equal(drawn.length, 2)
    assert.equal(drawn[0].destroyed, true)
    assert.deepEqual(drawn[1].applied, [[0, false]])
    assert.equal(saved().scene, 1, 'the place is saved when the scene changes')
    key('ArrowLeft')
    assert.equal(P.n, 2)
    assert.deepEqual(drawn[2].applied, [[2, true]], 'going back shows the finished picture at once')
    key('ArrowDown')
    assert.equal(flat[P.n].scene, 1)
    key(']')
    assert.equal(flat[P.n].scene, 2)
    key('ArrowRight')
    key('ArrowUp')
    assert.deepEqual([flat[P.n].scene, flat[P.n].step], [2, 0], 'previous scene first returns to the start of this one')
    key('[')
    assert.equal(flat[P.n].scene, 1)

    // From here on every file exists, so narration starts at once.
    flat.forEach((_, n) => P.ready.add(n))

    // A lab waits at its end, so the sliders can be tried.
    lessonGo(at('lab', 2))
    assert.equal(P.wait, '')
    lessonSpoken(P.n, P.token)
    assert.equal(P.wait, 'lab')
    fire()
    assert.equal(P.n, at('lab', 2))
    assert.match($('lsHint').textContent, /Move the sliders/)
    key(' ')
    assert.equal(P.n, at('code'))

    // A question waits for an answer. A number key chooses, and the explanation follows.
    lessonGo(at('quiz'))
    const quiz = flat[P.n].scene
    lessonSpoken(P.n, P.token)
    assert.equal(P.wait, 'pick')
    fire()
    assert.equal(P.n, at('quiz'))
    assert.deepEqual(key('2'), [true, true])
    assert.equal(S.lessons.c1p1.picks[quiz], 1)
    assert.equal(P.n, at('quiz', 1))
    assert.equal(drawn.at(-1).options.picked, 1, 'the picture is drawn again with the choice')
    key('3')
    assert.equal(S.lessons.c1p1.picks[quiz], 1, 'one answer only')
    // A click in the picture arrives through the option given to Scenes.draw.
    delete S.lessons.c1p1.picks[quiz]
    lessonGo(at('quiz'))
    drawn.at(-1).options.pick(0)
    assert.equal(S.lessons.c1p1.picks[quiz], 0)
    assert.equal(P.n, at('quiz', 1))

    // Leaving for the page keeps the exact place, and Back returns to it without speaking.
    lessonGo(at('diagram', 2))
    if (book.code) panel('Another panel', '')
    else lessonSource()
    assert.equal(L.play, null)
    assert.equal(drawn.at(-1).destroyed, true)
    assert.deepEqual([saved().scene, saved().step], [1, 2])
    if (book.code) watchLesson('c1p1', { paused: true })
    else returnPage()
  `)
  await settle()
  run(`
    assert.deepEqual([L.play.n, L.play.playing], [flat.findIndex((x) => x.scene === 1 && x.step === 2), false])
    assert.deepEqual(drawn.at(-1).applied, [[2, true]])
    // The end: marked done, the next visit starts over, and the next lesson is offered.
    lessonIndex({ version: 1, plan: [...planned.slice(0, 2), { ...planned[1], id: 'c1p2', title: 'Part two' }], ready: L.index.ready })
    lessonGo(flat.length - 1)
    lessonStep(1)
    assert.equal(L.play.ended, true)
    const mine = JSON.parse(ops('save').at(-1).value).lessons.c1p1
    assert.deepEqual([mine.done, mine.scene, mine.step], [true, 0, 0])
    assert.match($('lsStage').innerHTML, /Lesson complete/)
    assert.match($('lsStage').innerHTML, /Create next: Part two/)
    assert.match($('lsStage').innerHTML, /9 of 9 (scenes found in the book|code references found) · covers 1 of 1 sections/)
    assert.match($('lsStage').innerHTML, /Back to listening/)
    lessonStep(-1)
    assert.deepEqual([L.play.ended, L.play.n], [false, flat.length - 1])
    closePanel()
    assert.equal(L.play, null)
    S.i = C[1].at
    assert.match(lessonOffer()[0], /Watch the lesson again/)

    // Sound off: no audio is asked for, and Space or a click on the sentence is the next step.
    L.muted = true
    watchLesson('c1p1', { restart: true })
  `)
  await settle()
  run(`
    const before = ops('warmLesson').length + ops('speak').length
    assert.equal(L.play.n, 0)
    key(' ')
    lessonTap()
    assert.equal(L.play.n, 2)
    assert.equal(ops('warmLesson').length + ops('speak').length, before)
    lessonSound()
    assert.equal(L.play.playing, true)
    // The neural voice gave up: the step that was waiting is spoken by the Mac voice instead.
    L.play.ready.clear()
    lessonGo(3)
    assert.equal(L.play.loading, 3)
    fallback()
    assert.equal(ops('speak').at(-1).t, Scenes.flatten(lesson)[3].say)
    assert.equal(L.play.loading, -1, 'no longer waiting for a file')
    assert.equal($('lsOffer').hidden, true)
    assert.doesNotMatch($('lsHint').textContent, /Preparing/)
    // The app reports the end of the sentence, and the lesson goes on in the same voice.
    spoken(gen)
    fire()
    assert.equal(L.play.n, 4)
    assert.equal(ops('speak').at(-1).t, Scenes.flatten(lesson)[4].say)
    closePanel()
  `)

  // ---- The saved place is where a lesson opens again.
  ;({ run, sent } = open({ lessons: { c1p1: { scene: 3, step: 1, done: false, picks: {} } } }))
  await settle()
  run(`
    lessonIndex({ version: 1, plan: planned, ready: { c1p1: summary(lesson) } })
    lessonData('c1p1', lesson)
    S.i = C[1].at
    assert.match(lessonOffer()[0], /Continue the animated lesson/)
    watchLesson('c1p1')
  `)
  await settle()
  run(`
    assert.equal(drawn[0].scene.kind, 'sequence')
    assert.deepEqual(drawn[0].applied, [[1, true]])
    watchLesson('c1p1', { restart: true })
  `)
  await settle()
  run(`
    assert.equal(L.play.n, 0)
    closePanel()
  `)

  // ---- A repository: the map comes first, files can be explained, links open the source.
  ;({ run, sent } = open())
  await settle()
  if (run('!!book.code')) {
    run(`
      updateTutor('ChatGPT')
      lessonIndex({ version: 1, plan: planned, ready: { c0p1: summary(mapLesson), f0: { ...summary(mapLesson), file: 0 } } })
      lessonData('c0p1', mapLesson)
      S.i = 0
      assert.match(lessonOffer()[0], /animated map of this project/)
      openLessons()
      assert.match($('panel').innerHTML, /Start here/)
      assert.match($('panel').innerHTML, /Explained files/)
      assert.match($('panel').innerHTML, /3 of 3 code references found/)
      assert.match(lessonFileButton(0), /Watch explanation/)
      assert.match(lessonFileButton(1), /Explain file/)
      explainFile(1)
      assert.deepEqual(ops('lessonMake'), [{ op: 'lessonMake', file: 1 }])
      assert.equal(L.job.open, 'f1')
      lessonCancel()
      watchLesson('c0p1')
    `)
    await settle()
    run(`
      assert.match($('lsLinks').innerHTML, /L1 ✓/)
      let opened = null
      viewFile = (...where) => (opened = where)
      drawn.at(-1).options.open({ file: 1, line: 2 })
      assert.deepEqual(opened.slice(0, 2), [1, 2])
      drawn.at(-1).options.open({ file: 99999, line: 2 })
      assert.deepEqual(opened.slice(0, 2), [1, 2], 'a link to a file that is not there does nothing')
    `)
  } else {
    // A book: a scene whose quote was not found says so.
    run(`
      const doubtful = JSON.parse(JSON.stringify(lesson))
      doubtful.scenes[0].ref.checked = false
      doubtful.checked = [8, 9]
      lessonIndex({ version: 1, plan: planned, ready: { c1p1: summary(doubtful) } })
      lessonData('c1p1', doubtful)
      openLessons()
      assert.match($('panel').innerHTML, /8 of 9 scenes found in the book · 1 not found/)
      watchLesson('c1p1', { paused: true })
    `)
    await settle()
    run(`
      assert.match($('lsLinks').innerHTML, /not found in the text/)
      assert.doesNotMatch($('lsLinks').innerHTML, /Hear the original/)
      assert.deepEqual(lessonImages(2), (A[2].fig ? ['figures/' + A[2].fig + '.png'] : []).concat((A[2].crops || []).map(([n, m]) => 'pages/' + n + '.webp')))
    `)
  }
  console.log('PASS lessons in the page · ' + path.basename(folder).slice(0, 8))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
