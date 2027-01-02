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
      const view = { scene, options, applied: [], destroyed: false, hidden: 0 }
      drawn.push(view)
      return {
        apply: (step, instant) => view.applied.push([step, !!instant]),
        destroy: () => (view.destroyed = true),
        hidden: () => view.hidden,
        reveal() {
          while (view.hidden) {
            view.hidden--
            options.revealed()
          }
        },
      }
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
    region = () => undefined // app.js reads the places of the figures from a file, and this page has none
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

/** What reader/walkthrough.js adds for a repository. The index is made up, as tutor.py writes it. */
async function walkthrough() {
  let { run, sent } = open()
  await settle()
  run(`
    var walkLesson = JSON.parse(${JSON.stringify(sample('walk'))})
    updateTutor('Claude')
    // Nothing yet: it is offered, and starting it says what is sent and how much fits.
    lessonIndex({ version: 1, plan: planned, ready: {}, walk: { reach: { essentials: 7, thorough: 60 } } })
    openLessons()
    assert.match($('panel').innerHTML, /Create walkthrough/)
    walkForm()
    assert.match($('panel').innerHTML, /messages of recent commits if Cadence has them, are sent to Claude/)
    assert.match($('panel').innerHTML, /At most about 7% of this project fits/)
    assert.equal(ops('lessonMake').length, 0, 'looking at the form sends nothing')
    // The app is asked which model writes, and changing it keeps the form open.
    assert.equal(ops('tutorModel').length, 1)
    tutorModelNamed('Opus <9>')
    assert.equal($('lsModel').textContent, ' (Opus <9>)')
    updateTutor('Claude')
    assert.equal(L.view, 'confirm')
    assert.equal(ops('tutorModel').length, 2)
    tutorModelNamed('')
    assert.equal($('lsModel').textContent, '')
    startWalkthrough('everything')
    startWalkthrough('essentials')
    assert.equal(ops('lessonMake').length, 0, 'most of it would not fit: that has to be confirmed')
    var asked = ops('tutorModel').length
    startWalkthrough('essentials', true)
    assert.deepEqual(ops('lessonMake'), [{ op: 'lessonMake', walk: 'essentials', large: true, tutor: 'Claude' }], 'the app refuses it if the tutor is another by then')
    assert.match($('panel').innerHTML, /Explaining the whole project/)
    assert.equal(ops('tutorModel').length, asked + 1, 'the progress names the model too')
    lessonProgress('Step 1 of 3')

    // The chapters arrive one by one. The first opens by itself, because it was waited for.
    var chapters = [
      { id: 'w0', kind: 'picture', title: 'The big picture' },
      { id: 'w1', kind: 'journey', title: 'A job runs' },
      { id: 'w2', kind: 'part', title: 'Web <API>', part: 'api' },
      { id: 'w3', kind: 'part', title: 'Workers', part: 'worker' },
    ]
    var walkIndex = {
      reach: { essentials: 100, thorough: 100 }, depth: 'essentials', by: 'Claude', chapters,
      parts: [
        { k: 'api', name: 'Web <API>', kind: 'entry', inside: true, say: 'The only door.', files: [0, 1], calls: ['db'], called: [] },
        { k: 'worker', name: 'Workers', kind: 'job', inside: true, say: 'They work.', files: [2], calls: [], called: [] },
        { k: 'db', name: 'Database', kind: 'store', inside: false, say: 'It keeps jobs.', files: [], calls: [], called: ['api'] },
      ],
      read: '312' + '0'.repeat(files.length - 3), lines: [996, 1000], skipped: [[2, 'Only <names>']], dropped: 1, unproven: 2,
    }
    S.lessons.w2 = { scene: 4, step: 0, done: true, picks: {} }
    lessonIndex({ version: 1, plan: planned, ready: { w0: summary(walkLesson) }, walk: walkIndex })
    lessonScript = async (name) => { if (name[0] === 'w') lessonData(name, walkLesson) }
    lessonsChanged('w0')
  `)
  await settle()
  await settle()
  run(`
    assert.equal(L.play?.id, 'w0', 'the big picture opens when it is ready')
    assert.equal(S.lessons.w2, undefined, 'a place in a chapter that was replaced is forgotten')
    // A part of the map opens its card, and the card leads back.
    var scenes = walkLesson.scenes
    drawn.at(-1).options.part('api')
    assert.equal(L.view, 'part')
    assert.match($('panel').innerHTML, /Web &lt;API&gt;/)
    assert.match($('panel').innerHTML, /2 files/)
    assert.match($('panel').innerHTML, /Calls/)
    assert.doesNotMatch($('panel').innerHTML, /Called by/)
    assert.match($('panel').innerHTML, /watchLesson\\('w0',\\{paused:true\\}\\)/)
    walkPart('db')
    assert.match($('panel').innerHTML, /Outside the imported files/)
    watchLesson('w0', { paused: true })
  `)
  await settle()
  run(`
    // Exact details: folded at first, kept open from scene to scene, and read aloud with D.
    assert.equal($('lsExact').hidden, true)
    assert.equal($('lsMore').hidden, false)
    walkToggle()
    assert.equal($('lsExact').hidden, false)
    assert.ok($('lsExact').innerHTML.includes(esc(scenes[0].precise)))
    lessonScene(1)
    assert.ok($('lsExact').innerHTML.includes(esc(scenes[1].precise)))
    walkToggle()
    assert.equal($('lsExact').hidden, true)
    assert.deepEqual(key('d'), [true, true])
    assert.equal(ops('speak').at(-1).t, scenes[1].precise)
    assert.deepEqual([L.play.exact, L.play.playing], [true, false], 'the lesson waits')
    key('d')
    assert.equal(L.play.exact, false, 'D again stops it')
    key('d')
    key('ArrowRight')
    assert.equal(L.play.exact, false, 'moving on stops it too')
    // A long text starts at its top in every scene, and the button in it is still there after it was pressed.
    $('lsExact').scrollTop = 80
    lessonScene(0)
    assert.equal($('lsExact').scrollTop, 0)
    $('lsExact').innerHTML = 'as it was'
    walkRead()
    assert.equal(L.play.exact, true)
    assert.equal($('lsExact').innerHTML, 'as it was')
    walkRead()
    // Every proof is a link. A scene that has none says so, and names what was dropped.
    var doubtful = JSON.parse(JSON.stringify(walkLesson))
    doubtful.scenes[0].also = [{ file: 1, line: 2 }, { file: 99999, line: 1 }]
    Object.assign(doubtful.scenes[1], { ref: { checked: false }, dropped: 2 })
    lessonData('w1', doubtful)
    watchLesson('w1', { paused: true })
  `)
  await settle()
  run(`
    assert.equal($('lsLinks').innerHTML.match(/ ✓/g).length, 2)
    lessonScene(1)
    assert.match($('lsLinks').innerHTML, /not proven/)
    assert.match($('lsExact').innerHTML, /2 quoted lines could not be found/)

    // The list: what is missing says so while and after writing.
    openLessons()
    assert.match($('panel').innerHTML, /Not written yet|Writing…/)
    lessonDone('1 of 4 chapters could not be explained.')
  `)
  await settle()
  run(`
    openLessons()
    assert.match($('panel').innerHTML, /Not explained yet/)
    assert.match($('panel').innerHTML, /99% of the lines read/, 'rounded down')
    assert.match($('panel').innerHTML, /Try the missing 3 chapters again/)
    assert.match($('panel').innerHTML, /walkForm\\(\\)[^>]*>Change depth/, 'starting over needs no second tutor')
    assert.doesNotMatch($('panel').innerHTML, /createLessons\\(\\['w/, 'a chapter is never asked for alone')
    walkAgain()
    assert.deepEqual(ops('lessonMake').at(-1), { op: 'lessonMake', walk: 'essentials', large: true, tutor: 'Claude' })
    lessonDone('')
  `)
  await settle()
  run(`
    // The account of what was read.
    walkCoverage()
    var account = $('panel').innerHTML
    assert.match(account, /3 chapters could not be explained: A job runs, Web &lt;API&gt;, Workers/)
    assert.match(account, /2 scenes without a line/)
    assert.match(account, /1 quoted line not found/)
    assert.match(account, /Not read/)
    assert.match(account, /Read in part/)
    assert.match(account, /Only &lt;names&gt;/)
    for (const file of files.slice(0, 5)) assert.ok(account.includes(esc(file.path)), file.path)

    // Complete: the main screen leads to the next chapter, and asking again asks nothing.
    var all = Object.fromEntries(chapters.map(({ id }) => [id, summary(walkLesson)]))
    lessonIndex({ version: 1, plan: planned, ready: all, walk: walkIndex })
    S.i = 0
    S.lessons.w0.done = true
    assert.match(lessonOffer()[0], /Walkthrough: A job runs/)
    const asked = ops('lessonMake').length
    startWalkthrough('essentials')
    assert.equal(ops('lessonMake').length, asked)
    assert.match($('panel').innerHTML, /Go deeper/)

    // Every chapter is there, but a journey was told before a part on its way: that can be tried again.
    lessonIndex({ version: 1, plan: planned, ready: all, walk: { ...walkIndex, outdated: ['w1'] } })
    openLessons()
    assert.match($('panel').innerHTML, /walkAgain\\(\\)[^>]*>Try 1 chapter again/)
    walkAgain()
    assert.equal(ops('lessonMake').length, asked + 1)
    lessonDone('')
  `)
  await settle()
  run(`
    lessonIndex({ version: 1, plan: planned, ready: all, walk: walkIndex })
    watchLesson('w1', { paused: true })
  `)
  await settle()
  run(`
    lessonGo(L.play.flat.length)
    assert.match($('lsStage').innerHTML, /Watch next[^<]*<\\/small><b>Web &lt;API&gt;/)
    assert.doesNotMatch($('lsStage').innerHTML, /Back to listening/)
    assert.match($('lsStage').innerHTML, /class="ls-other" onclick="watchLesson\\('w0'\\)"><b>Back to the whole<\\/b>/)
    assert.match($('lsStage').innerHTML, /class="ls-other" onclick="openLessons\\(\\)"/)
    closePanel()

    // Another tutor: a form that named the first one closes, and going on names the new one first.
    var made = ops('lessonMake').length
    walkForm()
    assert.doesNotMatch($('panel').innerHTML.split('Thorough')[0], /Replaces/, 'the same again replaces nothing')
    assert.match($('panel').innerHTML.split('Thorough')[1], /Replaces the 4 chapters you have/)
    updateTutor('ChatGPT')
    assert.equal(L.view, 'shelf', 'the form that named Claude is closed')
    lessonIndex({ version: 1, plan: planned, ready: { w0: summary(walkLesson) }, walk: walkIndex })
    walkAgain()
    assert.equal(ops('lessonMake').length, made, 'nothing is sent before the form')
    assert.match($('panel').innerHTML, /are sent to ChatGPT/)
    assert.match($('panel').innerHTML.split('Thorough')[0], /Replaces the 1 chapter you have/)
    // The import sheet does not know that there are chapters, so the form says what would be replaced.
    // They count even when the index was lost and tutor.py found only their files.
    closePanel()
    lessonIndex({ version: 1, plan: planned, ready: { w0: summary(walkLesson) }, walk: { reach: { essentials: 100, thorough: 100 } } })
    startWalkthrough('thorough', true)
    assert.equal(ops('lessonMake').length, made, 'saved chapters are not replaced without a word')
    assert.match($('panel').innerHTML, /Replaces the 1 chapter you have/)
    assert.ok($('panel').innerHTML.includes("startWalkthrough('thorough',true,true)"), 'the form said both')
    askLesson()
    $('lsQuestion').value = 'Why does this wait?'
    updateTutor('Claude')
    sendQuestion()
    assert.equal(ops('lessonMake').length, made, 'the question form named ChatGPT')
    assert.match($('lsAskError').textContent, /Your tutor is now Claude/)

    // The account while chapters are still being written, and what could not be shown.
    lessonProgress('Step 2 of 3')
    lessonIndex({ version: 1, plan: planned, ready: { w0: summary(walkLesson) }, walk: { ...walkIndex, lost: 1, unlinked: 2 } })
    walkCoverage()
    assert.match($('panel').innerHTML, /3 chapters not written yet: A job runs/)
    assert.match($('panel').innerHTML, /1 scene left out because Cadence could not draw it/)
    assert.match($('panel').innerHTML, /2 connections between parts that the map does not show/)
    lessonDone('')
  `)
  await settle()
  run(`
    // Unknown how much fits: the plan is asked for first, and a small share needs the form.
    var plans = ops('lessonPlan').length
    lessonIndex({ version: 1, plan: planned, ready: {} })
    walkForm()
    assert.ok($('panel').innerHTML.includes("startWalkthrough('essentials',false,false)"), 'neither size nor replacing was mentioned, so neither is confirmed')
    startWalkthrough('essentials')
    assert.deepEqual([ops('lessonPlan').length, ops('lessonMake').length], [plans + 1, made])
    lessonIndex({ version: 1, plan: planned, ready: {}, walk: { reach: { essentials: 30, thorough: 90 } } })
    lessonsChanged('')
  `)
  await settle()
  await settle()
  run(`
    assert.equal(ops('lessonMake').length, made, 'too little of it fits')
    assert.match($('panel').innerHTML, /At most about 30% of this project fits/)
    lessonIndex({ version: 1, plan: planned, ready: {} })
    startWalkthrough('essentials')
    lessonIndex({ version: 1, plan: planned, ready: {}, walk: { reach: { essentials: 100, thorough: 100 } } })
    lessonsChanged('')
  `)
  await settle()
  await settle()
  run(`
    assert.equal(ops('lessonMake').length, made + 1, 'all of it fits, so it starts')
    lessonDone('')
  `)
  await settle()
  await settle()
  run(`
    // A plan that fails says so once, and does not ask for ever.
    lessonIndex({ version: 1, plan: planned, ready: {} })
    startWalkthrough('essentials')
    plans = ops('lessonPlan').length
    lessonsChanged('')
  `)
  await settle()
  await settle()
  run(`
    assert.deepEqual([ops('lessonPlan').length, L.queuedWalk], [plans, null])

    // The tutor changes while the page is still opening: the new one was not confirmed.
    L.index = null
    startWalkthrough('essentials')
    updateTutor('ChatGPT')
    lessonIndex({ version: 1, plan: planned, ready: {} })
  `)
  await settle()
  run(`
    assert.equal(L.queuedWalk, null)
    assert.match($('panel').innerHTML, /are sent to ChatGPT/)
    updateTutor('Claude')

    // New chapters arrive while an old one is open: it goes on, and its place is forgotten.
    lessonIndex({ version: 1, plan: planned, ready: all, walk: walkIndex })
    lessonsChanged('w0')
  `)
  await settle()
  await settle()
  run("watchLesson('w3', { paused: true })")
  await settle()
  run(`
    S.lessons.w1 = { scene: 2, step: 0, done: true, picks: {} }
    lessonIndex({ version: 1, plan: planned, ready: all, walk: { ...walkIndex, depth: 'thorough' } })
    lessonsChanged('w0')
  `)
  await settle()
  await settle()
  run(`
    assert.deepEqual([S.lessons.w1, S.lessons.w3], [undefined, undefined], 'also after the page was opened again')
    lessonScene(1)
    lessonGo(L.play.flat.length)
    assert.equal(L.play.ended, true)
    closePanel()
    watchLesson('w3', { paused: true })
  `)
  await settle()
  run(`
    // Space while the exact details are read: that voice stops before the lesson speaks.
    S.voice = 'heart'
    key('d')
    assert.equal(L.play.exact, true)
    var stops = ops('stop').length
    key(' ')
    assert.deepEqual([L.play.exact, L.play.playing, ops('stop').length], [false, true, stops + 1])
    closePanel()
  `)

  // A replacement walkthrough reuses w0. Complete the superseded script last.
  const page = open()
  await settle()
  await page.run(`(async () => {
    const current = JSON.parse(${JSON.stringify(sample('walk'))})
    const old = { ...current, scenes: current.scenes.slice(0, -1) }
    const scripts = []
    document.createElement = () => ({ remove() {} })
    document.head = { appendChild: script => scripts.push(script) }
    function deliver(script, data) {
      document.currentScript = script
      lessonData('w0', data)
      document.currentScript = null
      script.onload()
    }
    const load = () => watchLesson('w0', { paused: true })
    lessonIndex({ version: 1, plan: planned, ready: { w0: summary(old) } })
    const last = current.scenes.length - 1
    const saved = { scene: last, step: 0, done: false, picks: { 4: 1 } }
    S.lessons.w0 = JSON.parse(JSON.stringify(saved))
    const missing = load()
    scripts.shift().onerror()
    await missing
    assert.match($('toast').textContent, /can’t be opened/)
    const retired = load()
    lessonIndex({ version: 1, plan: planned, ready: { w0: summary(current) } })
    lessonArrived('w0')
    deliver(scripts.shift(), old)
    await retired
    assert.equal(L.data.w0, undefined, 'arrival retires a read even before a new selection')
    assert.match($('toast').textContent, /updated.*select it again/i)
    assert.deepEqual(S.lessons.w0, saved)
    const before = load()
    lessonArrived('w0')
    const after = load()
    assert.equal(scripts.length, 2)
    deliver(scripts[1], current)
    await after
    assert.equal(L.play.scene, last)
    assert.deepEqual(L.play.mine.picks, saved.picks)
    assert.equal(ops('lessonMake').length, 0)
    closePanel()
    const previousNote = $('toast').textContent
    deliver(scripts[0], old)
    await before
    assert.equal($('toast').textContent, previousNote, 'an abandoned read stays silent')
    const reopened = load()
    assert.equal(scripts.length, 2, 'the replacement stays cached')
    await reopened
    assert.equal(JSON.parse(ops('save').at(-1).value).lessons.w0.scene, last)
    assert.equal(L.play.lesson, current)
  })()`)
}

// Bound the race to two outstanding file reads. Explore both orders, checking after
// every completion so even a briefly reopened player (and its save) fails the test.
async function navigation() {
  const { run } = open()
  await settle()
  await run(`(async () => {
    const digest = 'a'.repeat(24)
    const lab = { discoveryId: digest, discovery: { ...DiscoverySource.sample(), scene: 0 },
      scenes: [{ ref: { checked: true, p: 1 } }] }
    lessonIndex({ version: 1, plan: planned, ready: {
      c1p1: summary(lesson), c2p1: summary(lesson),
      q1: { title: 'Example', discovery: true, discoveryId: digest }
    } })
    const second = { ...lab, discoveryId: 'b'.repeat(24),
      discovery: { ...lab.discovery, title: 'Second exercise' } }
    const labs = { q1: lab, q2: second }
    const reads = []
    lessonScript = id => new Promise(resolve => reads.push((ok = true) => {
      if (ok) lessonData(id, labs[id] || { ...lesson, id })
      resolve(ok)
    }))
    const select = id => labs[id] ? Discovery.tutor(id) : watchLesson(id, { paused: true })
    const view = () => L.play?.id || L.view
    // Action before the reads finish, expected panel, whether the last request may open.
    const cases = [
      ['stay', () => {}, 'shelf', true],
      ['refresh', lessonRedraw, 'shelf', true],
      ['close', closePanel, '', false],
      ['replace', () => panel('Test', 'Keep me'), '', false],
      ['missing', () => {}, 'shelf', false],
    ]
    for (const [first, last] of [['c1p1', 'c2p1'], ['q1', 'c2p1'], ['c1p1', 'q1']]) {
      for (const order of [[0, 1], [1, 0]]) {
        for (const [name, act, initial, opens] of cases) {
          openLessons()
          reads.length = 0
          L.data = {}
          S.lessons = {}
          const requests = [select(first), select(last)]
          act()
          const destination = last === 'q1' ? 'discovery' : last
          let expected = initial
          for (const i of order) {
            reads[i](i === 0 || name !== 'missing')
            await requests[i]
            if (i === 1 && opens) expected = destination
            const trace = [first, last, name, order, 'completed ' + i].join(' / ')
            assert.equal(view(), expected, trace)
            assert.equal(S.lessons[first], undefined, trace)
            assert.equal(dlg.open, name !== 'close', trace)
          }
          const retry = select(last)
          if (name === 'missing') reads[2]()
          else assert.equal(view(), destination, 'cached selection opens immediately')
          await retry
          assert.equal(view(), destination, 'a fresh selection can still open')
        }
      }
    }

    // The practice map refreshes while both exercises load into the same view.
    L.index.ready.q2 = { title: 'Second exercise', discovery: true, discoveryId: second.discoveryId }
    for (const order of [[0, 1], [1, 0]]) {
      Discovery.path()
      L.data = {}
      reads.length = 0
      const attempts = [select('q1'), select('q2')]
      lessonRedraw()
      for (const i of order) {
        reads[i]()
        await attempts[i]
        if (i === 1 || order[0] === 1) {
          assert.equal(view(), 'discovery')
          assert.match($('panel').innerHTML, /Second exercise/)
        } else assert.equal(view(), 'path')
      }
    }

    // A stale Try it button can outlive its index entry during a walkthrough update.
    openLessons()
    delete L.data.q1
    const pending = select('q1')
    delete L.index.ready.q2
    await Discovery.tutor('q2')
    assert.match($('toast').textContent, /unavailable/)
    reads.at(-1)()
    await pending
    assert.equal(view(), 'shelf', 'a rejected choice still supersedes the earlier request')

    if (!book.code) {
      const split = [planned[0], { ...planned[1], parts: 2, to: 2 },
        { ...planned[1], id: 'c1p2', from: 2, part: 2, parts: 2 }, planned[2]]
      lessonIndex({ version: 1, plan: split, ready: {
        c1p0: summary(lesson), c1p1: summary(lesson), c1p2: summary(lesson)
      } })
      lessonData('c1p0', lesson)
      await select('c1p0')
      lessonScene(2)
      const overview = L.play
      const firstDive = select('c1p1')
      const secondDive = select('c1p2')
      reads.at(-2)()
      await firstDive
      assert.equal(L.play, overview, 'keep the active player until the selected dive is ready')
      reads.at(-1)()
      await secondDive
      assert.equal(view(), 'c1p2')
      await select('c1p0')
      assert.equal(L.play.scene, 2)

      lessonDeeper()
      delete L.data.c1p1
      const fromList = select('c1p1')
      lessonRedraw()
      reads.at(-1)()
      await fromList
      assert.equal(view(), 'c1p1', 'refreshing the dive list preserves the selection')
    }

    // A stale restart must not erase an earlier attempt, even when the next choice is cached.
    openLessons()
    const saved = { scene: 1, step: 2, done: false, picks: { 4: 1 } }
    S.lessons.c1p1 = JSON.parse(JSON.stringify(saved))
    L.index.ready.q1 = { title: 'Example', discovery: true, discoveryId: digest }
    lessonData('q1', lab)
    delete L.data.c1p1
    const restart = watchLesson('c1p1', { restart: true })
    await select('q1')
    reads.at(-1)()
    await restart
    assert.deepEqual(S.lessons.c1p1, saved)
    assert.equal(view(), 'discovery')
  })()`)
}

/** A page with a tutor, the plan, and a saved lesson for each id. */
async function saved(ids = ['c1p1'], state) {
  const page = open(state)
  await settle()
  page.run(`
    updateTutor('Claude')
    lessonIndex({ version: 1, plan: planned, ready: Object.fromEntries(${JSON.stringify(ids)}.map((id) => [id, summary(lesson)])) })
    for (const id of ${JSON.stringify(ids)}) lessonData(id, { ...lesson, id })
    var kindAt = (kind, step = 0) => Scenes.flatten(lesson).findIndex((x) => lesson.scenes[x.scene].kind === kind && x.step === step)
    var html = () => $('panel').innerHTML
    // The children of an element, which the fake page does not make from HTML.
    var focused = null
    var segments = (count) => Array.from({ length: count }, () => {
      const names = new Set()
      return {
        names, attributes: {}, tabIndex: -1, firstChild: { style: {} },
        classList: { toggle: (name, on) => names[on ? 'add' : 'delete'](name) },
        setAttribute(name, value) { this.attributes[name] = value },
        removeAttribute(name) { delete this.attributes[name] },
        focus() { focused = this },
      }
    })
    // The classes of an element, which the fake page forgets.
    var classes = (id) => {
      const names = new Set()
      $(id).classList = {
        add: (name) => names.add(name),
        remove: (name) => names.delete(name),
        toggle: (name, on = !names.has(name)) => names[on ? 'add' : 'delete'](name),
      }
      return names
    }
  `)
  return page
}

// Each case has a page of its own, so that one failure does not hide the next.
const cases = {
  async 'a finished lesson asks its questions again and keeps the first answers'() {
    const { run } = await saved()
    run(`
      L.muted = true
      watchLesson('c1p1')
      const quiz = kindAt('quiz'), k = L.play.flat[quiz].scene
      lessonGo(quiz)
      key('2')
      lessonGo(L.play.flat.length)
      assert.equal(S.lessons.c1p1.picks[k], 1)
      lessonStep(-1)
      closePanel()
      watchLesson('c1p1')
      assert.equal(drawn.at(-1).options.picked, L.play.scene === k ? 1 : undefined, 'back from the end, the answers are still there')
      lessonGo(L.play.flat.length)
      closePanel()
      watchLesson('c1p1')
      lessonGo(quiz)
      assert.equal(drawn.at(-1).options.picked, undefined, 'watched again, the question is open')
      assert.equal(lessonAsks(L.play), 'pick')
      key('1')
      assert.equal(drawn.at(-1).options.picked, 0, 'the picture shows the answer of this time')
      assert.equal(S.lessons.c1p1.picks[k], 1, 'the first answer stays')
      // In the middle of watching it again, coming back keeps what was answered this time.
      closePanel()
      watchLesson('c1p1')
      lessonGo(quiz)
      assert.equal(drawn.at(-1).options.picked, 0)
      // "Watch again" and a restart do the same.
      watchLesson('c1p1', { restart: true })
      lessonGo(quiz)
      assert.equal(drawn.at(-1).options.picked, undefined)
      assert.equal(S.lessons.c1p1.picks[k], 1)
    `)
  },

  async 'a question names the scene it is about, and goes to the chapter of its file'() {
    const { run } = await saved(['c1p1', 'f2', 'w1'])
    run(`
      L.muted = true
      if (book.code) {
        // The audio is in the first chapter, the file is not.
        S.i = 0
        const other = files.findIndex((file) => file.area !== C[0].name && C.some((c) => c.name === file.area))
        const chapter = C.findIndex((c) => c.name === files[other].area)
        const about = JSON.parse(JSON.stringify(lesson))
        Object.assign(about, { source: { kind: 'repo', walk: 'part' } })
        about.scenes[0].ref = { file: other, line: 1, checked: true }
        lessonData('w1', about)
        watchLesson('w1')
        askLesson()
        $('lsQuestion').value = 'Why does this wait?'
        sendQuestion()
        const asked = ops('lessonMake').at(-1)
        assert.equal(asked.ch, chapter, 'the chapter that holds the file')
        assert.equal(asked.question, 'About “The question” in ' + files[other].path + ': Why does this wait?')
        lessonDone('')
      } else {
        watchLesson('c1p1')
        askLesson()
        assert.match(html(), /About “The question”/, 'the form says so before anything is sent')
        $('lsQuestion').value = 'Why does this wait?'
        sendQuestion()
        assert.equal(ops('lessonMake').at(-1).question, 'About “The question”: Why does this wait?')
      }
    `)
  },

  async 'asking while lessons are written leaves the open lesson alone'() {
    const { run } = await saved()
    run(`
      createLessons(['c2p1'])
      lessonProgress('Writing')
      closePanel()
      watchLesson('c1p1')
      const open = L.play
      askLesson()
      assert.equal(L.play, open, 'the lesson goes on')
      assert.match($('toast').textContent, /wait/)
    `)
  },

  async 'writing a deep dive from the player does not close the lesson'() {
    const { run } = open()
    await settle()
    if (run('!!book.code')) return
    run(`
      updateTutor('Claude')
      const split = [planned[0], { ...planned[1], parts: 2, to: 2 }, { ...planned[1], id: 'c1p2', from: 2, part: 2, parts: 2 }, planned[2]]
      lessonIndex({ version: 1, plan: split, ready: { c1p0: summary(lesson) } })
      lessonData('c1p0', lesson)
      watchLesson('c1p0', { paused: true })
      const open = L.play
      createLessons(['c1p1'])
      assert.deepEqual(ops('lessonMake').at(-1).ids, ['c1p1'])
      assert.equal(L.play, open, 'the lesson stays')
      assert.match($('lsParts').innerHTML, /Writing…/)
      // At the end there is nothing left to watch, so the progress is shown, with a way back.
      lessonDone('')
    `)
    await settle()
    run(`
      lessonGo(L.play.flat.length)
      createLessons(['c2p1'])
      assert.equal(L.view, 'progress')
      assert.ok($('panel').innerHTML.includes("watchLesson('c1p0',{paused:true})"))
      assert.match($('panel').innerHTML, /Back to the lesson/)
    `)
  },

  async 'the progress of a question leads back to the lesson it came from'() {
    const { run } = await saved()
    run(`
      watchLesson('c1p1', { paused: true })
      askLesson()
      $('lsQuestion').value = 'Why a limit?'
      sendQuestion()
      assert.equal(L.view, 'progress')
      assert.ok(html().includes("watchLesson('c1p1',{paused:true})"))
      assert.match(html(), /Back to the lesson/)
    `)
  },

  async 'a list that is open when writing stops says so at once'() {
    const { run } = await saved()
    run(`
      createLessons(['c2p1'])
      lessonProgress('Writing')
      openLessons()
      assert.match(html(), /Writing a lesson/)
      lessonDone('The usage limit was reached.')
    `)
    await settle()
    run(`
      assert.equal(L.view, 'shelf')
      assert.doesNotMatch(html(), /Writing a lesson/)
      assert.match(html(), /stopped early.*usage limit/)
      // The same for the progress of a job that an earlier page had started.
      lessonProgress('Writing 2 of 5')
      lessonProgressPanel()
      lessonDone('The connection was lost.')
    `)
    await settle()
    run(`
      assert.equal(L.view, 'shelf')
      assert.match(html(), /connection was lost/)
    `)
  },

  async 'pausing before a file has started to play keeps the Mac voice silent'() {
    const { run } = await saved()
    run(`
      // As HTML describes it: pause() rejects a play() that has not begun.
      Audio = function () {
        this.play = () => new Promise((_, reject) => (this.reject = reject))
        this.pause = () => this.reject?.(Object.assign(new Error('interrupted'), { name: 'AbortError' }))
        players.push(this)
      }
      watchLesson('c1p1')
      lessonAudio('c1p1', 0)
      var spokenBefore = ops('speak').length
      key(' ')
      assert.equal(L.play.playing, false)
    `)
    await settle()
    run(`
      assert.equal(ops('speak').length, spokenBefore)
      // The same after going on and pausing at once.
      players[0].currentTime = 2
      key(' ')
      key(' ')
    `)
    await settle()
    run("assert.deepEqual([L.play.playing, ops('speak').length], [false, spokenBefore])")
  },

  async 'a lesson whose file cannot be read can be created again'() {
    const { run } = await saved(['c1p1', 'c2p1'])
    run(`
      delete L.data.c1p1
      lessonScript = async () => 'loaded' // a file with a mistake in it loads and calls nothing
      openLessons()
      const plans = ops('lessonPlan').length
      watchLesson('c1p1')
    `)
    await settle()
    run(`
      assert.match($('toast').textContent, /damaged/)
      assert.equal(ops('lessonPlan').length, plans + 1, 'the plan leaves a damaged file out')
      assert.equal(L.view, 'shelf')
      assert.ok(html().includes("createLessons(['c1p1'])"), 'offered at once')
      createLessons(['c1p1'])
      assert.deepEqual(ops('lessonMake').at(-1).ids, ['c1p1'])
      lessonIndex({ version: 1, plan: planned, ready: { c1p1: summary(lesson), c2p1: summary(lesson) } })
      lessonData('c1p1', lesson)
      lessonsChanged('c1p1')
      lessonScript = async (name) => { if (name === 'c1p1') lessonData('c1p1', lesson); return 'loaded' }
    `)
    await settle()
    await settle()
    run(`
      assert.equal(L.play?.id, 'c1p1', 'the new one opens')
      closePanel()
      openLessons()
      assert.ok(html().includes("watchLesson('c1p1')"))
    `)
  },

  async 'a question survives a job that fails'() {
    const { run } = await saved()
    run(`
      watchLesson('c1p1', { paused: true })
      askLesson()
      $('lsQuestion').value = 'Why a <limit>?'
      sendQuestion()
      lessonProgress('Writing')
      lessonDone('The usage limit was reached.')
    `)
    await settle()
    run(`
      assert.equal(L.view, 'failed')
      assert.match(html(), /Why a &lt;limit&gt;\\?/, 'the question is shown')
      assert.match(html(), /Ask again/)
      $('lsQuestion').value = ''
      askAgain()
      assert.equal(L.view, 'ask')
      assert.equal($('lsQuestion').value, 'Why a <limit>?')
      const first = ops('lessonMake').at(-1)
      sendQuestion()
      assert.deepEqual(ops('lessonMake').at(-1), first, 'about the same place')
      // The app is busy with another book and never answers: the form comes back as it was.
      $('lsQuestion').value = ''
      fire()
      assert.equal(L.view, 'ask')
      assert.equal($('lsQuestion').value, 'Why a <limit>?')
      assert.match($('lsAskError').textContent, /not sent/)
      // Answered, it is gone.
      sendQuestion()
      lessonIndex({ version: 1, plan: planned, ready: { c1p1: summary(lesson), q1: summary(lesson) } })
      lessonData('q1', lesson)
      lessonScript = async (name) => { if (name === 'q1') lessonData('q1', lesson) }
      lessonsChanged('q1')
      lessonDone('')
    `)
    await settle()
    await settle()
    run(`
      assert.equal(L.play?.id, 'q1')
      assert.equal(S.lessons.q1.back, 'c1p1', 'the answer knows the lesson it came from')
      closePanel()
      askLesson()
      assert.equal($('lsQuestion').value, '')
    `)
  },

  async 'a question stays in its form when other lessons have begun meanwhile'() {
    const { run } = await saved()
    run(`
      askLesson()
      $('lsQuestion').value = 'Why a limit?'
      lessonProgress('Writing 1 of 30') // begun in another window
      sendQuestion()
      assert.equal(L.view, 'ask')
      assert.equal($('lsQuestion').value, 'Why a limit?')
      assert.match($('lsAskError').textContent, /being written/)
      assert.equal(ops('lessonMake').length, 0)
      // The tutor was switched off before the app's silence was noticed: no form, and no error.
      L.job = null
      sendQuestion()
      updateTutor('')
      fire()
      assert.equal(L.view, 'shelf')
      updateTutor('Claude')
      askLesson()
      assert.equal($('lsQuestion').value, 'Why a limit?', 'still there')
    `)
  },

  async 'a lesson goes on speaking after the sound was off and on at a question'() {
    const { run } = await saved()
    run(`
      watchLesson('c1p1')
      L.play.flat.forEach((_, n) => L.play.ready.add(n))
      lessonGo(kindAt('quiz'))
      lessonSpoken(L.play.n, L.play.token)
      assert.equal(L.play.wait, 'pick')
      lessonSound()
      lessonSound()
      key(' ')
      assert.deepEqual([L.play.n, L.play.playing], [kindAt('quiz', 1), true])
      // With the sound off it still goes on step by step, in silence.
      lessonSound()
      lessonGo(kindAt('quiz'))
      key(' ')
      assert.deepEqual([L.play.n, L.play.playing], [kindAt('quiz', 1), false])
    `)
  },

  async 'a lesson that was written again starts at its beginning'() {
    const { run } = await saved(['c1p1', 'c2p1'])
    run(`
      L.muted = true
      watchLesson('c1p1')
      lessonGo(kindAt('quiz'))
      key('1')
      lessonGo(L.play.flat.length)
      closePanel()
      const first = JSON.stringify(S.lessons.c1p1)
      assert.ok(S.lessons.c1p1.done)
      // The same lesson arrives once more: nothing about it has changed.
      lessonScript = async (name) => { if (name === 'c1p1') lessonData('c1p1', { ...lesson, made: 'later' }) }
      lessonsChanged('c1p1')
    `)
    await settle()
    await settle()
    run(`
      assert.equal(JSON.stringify(S.lessons.c1p1), first)
      const other = JSON.parse(JSON.stringify(lesson))
      other.scenes[0].steps[0] = { say: 'Another sentence.', id: 'another' }
      lessonScript = async (name) => { if (name === 'c1p1') lessonData('c1p1', other) }
      lessonsChanged('c1p1')
    `)
    await settle()
    await settle()
    run(`
      assert.equal(S.lessons.c1p1, undefined, 'neither watched nor answered')
      assert.equal(JSON.parse(ops('save').at(-1).value).lessons.c1p1, undefined)
      // Written again while the book was closed: noticed when it is opened.
      watchLesson('c2p1')
      lessonGo(kindAt('quiz'))
      key('1')
      closePanel()
      // recall.js keeps what you said about the lesson in your own words beside your place.
      S.lessons.c2p1.reason = { draft: 'A queue forgets.' }
      lessonData('c2p1', other)
      watchLesson('c2p1')
      assert.equal(L.play.n, 0)
      assert.deepEqual([S.lessons.c2p1.picks, S.lessons.c2p1.reason], [{}, { draft: 'A queue forgets.' }], 'your own words are not about a scene')
      // A place from before this was kept stays valid.
      closePanel()
      lessonData('c2p1', lesson)
      S.lessons.c2p1 = { scene: 2, step: 1, done: false, picks: { 9: 1 } }
      watchLesson('c2p1')
      assert.deepEqual([L.play.flat[L.play.n].scene, L.play.flat[L.play.n].step, S.lessons.c2p1.picks[9]], [2, 1, 1])
    `)
  },

  async 'a number pressed after the answer was shown is not an answer'() {
    const { run } = await saved()
    run(`
      L.muted = true
      watchLesson('c1p1')
      lessonGo(kindAt('quiz'))
      key(' ')
      assert.equal(L.play.n, kindAt('quiz', 1))
      key('1')
      assert.deepEqual(S.lessons.c1p1.picks, {})
    `)
  },

  async 'keys: a pane of code scrolls, a slider lets Space through, a control of a scene keeps its own'() {
    const { run } = await saved()
    run(`
      L.muted = true
      watchLesson('c1p1')
      const pane = (size) => ({ closest: (what) => (/sc-code-pane/.test(what) ? size : null) })
      const tall = pane({ scrollHeight: 400, clientHeight: 200, scrollWidth: 100, clientWidth: 100 })
      assert.deepEqual(key('ArrowDown', tall), [false, false], 'more lines below')
      assert.deepEqual(key('ArrowRight', tall), [true, true], 'nothing to the side, so the lesson moves')
      assert.equal(L.play.n, 1)
      assert.deepEqual(key(']', tall), [true, true])
      assert.equal(L.play.scene, 1)
      const wide = pane({ scrollHeight: 100, clientHeight: 100, scrollWidth: 400, clientWidth: 200 })
      assert.deepEqual(key('ArrowLeft', wide), [false, false])
      const exact = { closest: (what) => (/ls-exact/.test(what) ? { scrollHeight: 300, clientHeight: 90, scrollWidth: 100, clientWidth: 100 } : null) }
      assert.deepEqual(key('ArrowDown', exact), [false, false], 'more of the exact details below')
      assert.match(html(), /id="lsExact"[^>]* tabindex="0"/, 'so the keys have to be able to get there')
      // The hint of a lab says: move the sliders, then press Space.
      const slider = { type: 'range', matches: () => true }
      let n = L.play.n
      assert.deepEqual(key('ArrowRight', slider), [false, false])
      assert.equal(L.play.n, n)
      assert.deepEqual(key(' ', slider), [true, true])
      assert.equal(L.play.n, n + 1)
      assert.deepEqual(key(' ', { matches: () => true }), [false, false], 'a space that is typed stays text')
      // A new kind of scene handles the keys of its own control first.
      n = L.play.n
      assert.equal(lessonKey({ key: 'ArrowRight', defaultPrevented: true, target: { matches: () => false, closest: () => null }, preventDefault() {} }), false)
      assert.equal(L.play.n, n)
      // Caps Lock.
      if (window.walkRead) lesson.scenes[L.play.scene].precise = 'Exactly so.'
      if (window.walkRead) assert.deepEqual(key('D'), [true, true])
    `)
  },

  async 'a list without a plan says that it failed and can be asked again'() {
    const { run } = open()
    await settle()
    run(`
      updateTutor('Claude')
      openLessons()
      assert.match($('panel').innerHTML, /Preparing the list/)
      const asked = ops('lessonPlan').length
      lessonPlanFailed()
      assert.doesNotMatch($('panel').innerHTML, /Preparing the list/)
      assert.match($('panel').innerHTML, /couldn’t prepare the list/)
      openLessons()
      assert.equal(ops('lessonPlan').length, asked, 'it does not ask for ever')
      lessonPlanAgain()
      assert.equal(ops('lessonPlan').length, asked + 1)
      assert.match($('panel').innerHTML, /Preparing the list/)
    `)
  },

  async 'a list that could not be brought up to date says so, and trying again always asks'() {
    const { run } = await saved()
    run(`
      window.canChooseField = true // this list is older than the ways of teaching
      openLessons()
      const asked = ops('lessonPlan').length
      lessonPlanFailed()
      assert.match(html(), /couldn’t bring the list of lessons up to date/)
      assert.match(html(), /onclick="watchLesson\\('c1p1'\\)"/, 'what is there can still be watched')
      lessonPlanAgain()
      assert.equal(ops('lessonPlan').length, asked + 1)
      assert.doesNotMatch(html(), /couldn’t/)

      // A lesson that cannot be read asks for a new list as well, and then nothing else is missing in the old one.
      L.index.field = { k: 'general', name: 'General', sure: true }
      L.index.fields = [['general', 'General', 'By what it holds.']]
      L.index.walk = { reach: { essentials: 100, thorough: 100 } }
      lessonPlanFailed()
      assert.match(html(), /couldn’t bring the list of lessons up to date/)
      lessonPlanAgain()
      assert.equal(ops('lessonPlan').length, asked + 2)
      assert.doesNotMatch(html(), /couldn’t/)
    `)
  },

  async 'the practice map stays where it was when a lesson arrives'() {
    const { run } = await saved()
    run(`
      const folds = [{ open: false }]
      dlg.querySelectorAll = (what) => (what === 'details' ? folds : [])
      Discovery.path()
      folds[0].open = true
      dlg.scrollTop = 900
      const draw = lessonPanel
      lessonPanel = (...args) => { draw(...args); folds[0] = { open: false } } // a new element, folded again
      lessonRedraw()
      assert.deepEqual([dlg.scrollTop, folds[0].open], [900, true])
    `)
  },

  async 'a step plays in the format it was made in, and the Mac voice says what the narrator cannot'() {
    const { run } = await saved()
    run(`
      watchLesson('c1p1')
      const flat = L.play.flat
      lessonAudio('c1p1', 0, 'm4a')
      assert.equal(players[0].src, 'audio/' + flat[0].id + '.m4a')
      lessonAudio('c1p1', 1, 'wav')
      lessonGo(1)
      assert.equal(players[0].src, 'audio/' + flat[1].id + '.wav')
      // Step 3 cannot be spoken. It is known before its turn, and the steps after it keep their narrator.
      lessonUnspeakable('other', 2)
      lessonUnspeakable('c1p1', 2)
      lessonAudio('c1p1', 3, 'm4a')
      lessonGo(2)
      assert.equal(ops('speak').at(-1).t, flat[2].say)
      spoken(gen)
      fire()
      assert.equal(players[0].src, 'audio/' + flat[3].id + '.m4a')
      // And when the lesson is waiting for it.
      lessonGo(4)
      assert.equal(L.play.loading, 4)
      lessonUnspeakable('c1p1', 4)
      assert.deepEqual([L.play.loading, ops('speak').at(-1).t], [-1, flat[4].say])
      lessonGo(3)
      assert.deepEqual(ops('warmLesson').at(-1).steps, [5, 6, 7, 8, 9, 10], 'it is not asked for again')
    `)
  },

  async 'a Mac voice stands in for the narrator only until the narrator is back'() {
    const { run } = await saved()
    run(`watchLesson('c1p1')`)
    await settle()
    run(`
      const P = L.play, file = (n) => 'audio/' + P.flat[n].id, next = () => { lessonSpoken(P.n, P.token); fire() }
      assert.equal(P.loading, 0)
      const asked = () => Array.from(ops('warmLesson').at(-1).steps)
      assert.deepEqual(asked(), [0, 1, 2, 3, 4, 5])
      // A request can reach the narrator just as it ends. After a while it is sent again.
      const before = ops('warmLesson').length
      timers.splice(0, 1)[0]() // the offer of the Mac voice
      assert.match($('lsOffer').innerHTML, /onclick="fallback\\(true\\)"/)
      timers.pop()()
      assert.equal(ops('warmLesson').length, before + 1)

      fallback() // nothing came for too long
      assert.equal(ops('speak').at(-1).t, P.flat[0].say)
      next()
      assert.deepEqual([P.n, ops('speak').at(-1).t], [1, P.flat[1].say])
      assert.deepEqual(asked(), [1, 2, 3, 4, 5, 6], 'it is still asked for what comes next')
      lessonAudio('c1p1', 2, 'm4a')
      assert.equal(voiceNow(), 'heart', 'also for the book')
      next()
      assert.deepEqual([P.n, players.at(-1).src], [2, file(2) + '.m4a'])

      // It fails once more. What it has read already is played all the same.
      lessonAudio('c1p1', 4, 'm4a')
      next()
      fallback()
      assert.deepEqual([P.n, ops('speak').at(-1).t], [3, P.flat[3].say])
      const spoken = ops('speak').length
      next()
      assert.deepEqual([P.n, players.at(-1).src, ops('speak').length], [4, file(4) + '.m4a', spoken])
      next()
      fallback(true) // you would rather not wait
      const total = ops('warmLesson').length
      assert.deepEqual([P.n, ops('speak').at(-1).t], [5, P.flat[5].say])
      lessonAudio('c1p1', 6, 'm4a')
      next()
      assert.equal(ops('speak').at(-1).t, P.flat[6].say, 'your choice counts for this session')
      assert.equal(ops('warmLesson').length, total)
    `)
  },

  async 'a figure is shown alone when its place on the page is known'() {
    const { run } = await saved()
    run(`
      const places = {}, asked = []
      region = (i) => { asked.push(i); return places[i] }
      const stop = A[2], page = 'pages/' + stop.p + '.webp'
      delete stop.fig
      stop.crops = [[stop.p, 0]]
      assert.deepEqual(Array.from(lessonImages(2)), [page])
      places[2] = [0.1, 0.2, 0.9, 0.6, 0.8]
      assert.deepEqual(JSON.stringify(lessonImages(2)), JSON.stringify([{ page, region: places[2] }]))
      // Two pictures are two pages, and a figure of its own needs no page.
      stop.crops.push([stop.p + 1, 0])
      assert.deepEqual(Array.from(lessonImages(2)), [page, 'pages/' + (stop.p + 1) + '.webp'])
      delete stop.crops
      stop.fig = 'own'
      assert.deepEqual(Array.from(lessonImages(2)), ['figures/own.png'])
      // The places are in a file. It is read before a lesson needs the first one.
      asked.length = 0
      lessonScript = async () => 'loaded'
      lessonsChanged('')
    `)
    await settle()
    run(`assert.equal(asked.length, book.code ? 0 : 1)`)
  },

  async 'the place inside a scene is saved soon, and a new scene at once'() {
    const { run } = await saved()
    run(`watchLesson('c1p1', { paused: true })`)
    await settle()
    run(`
      const P = L.play, n = P.flat.findIndex((entry, k) => entry.step === 1 && P.flat[k - 1]?.step === 0)
      lessonGo(n - 1)
      const saves = () => ops('save').length, kept = () => JSON.parse(ops('save').at(-1).value).lessons.c1p1
      saveNow()
      const before = saves()
      lessonStep(1)
      assert.equal(saves(), before)
      saveNow() // the window is hidden or closed
      assert.deepEqual([saves(), kept().scene, kept().step], [before + 1, P.flat[n].scene, 1])
      lessonScene(P.scene + 1)
      assert.equal(saves(), before + 2)
    `)
  },

  async 'the media keys go to an open lesson'() {
    const { run } = await saved()
    run(`
      assert.equal(lessonMedia('toggle'), false, 'no lesson is open')
      watchLesson('c1p1')
      L.play.flat.forEach((_, n) => L.play.ready.add(n))
      lessonGo(0)
      assert.deepEqual(ops('playing').at(-1), { op: 'playing', active: true, title: lesson.title })
      assert.deepEqual([lessonMedia('play'), L.play.playing], [true, true], 'already playing')
      assert.deepEqual([lessonMedia('pause'), L.play.playing], [true, false])
      assert.equal(ops('playing').at(-1).active, false)
      assert.deepEqual([lessonMedia('pause'), L.play.playing], [true, false])
      assert.deepEqual([lessonMedia('toggle'), L.play.playing], [true, true])
      // Headphones that are put back in must not give an answer away.
      lessonGo(kindAt('quiz'))
      lessonSpoken(L.play.n, L.play.token)
      const n = L.play.n
      assert.deepEqual([lessonMedia('play'), lessonMedia('pause'), L.play.n], [true, true, n])
      lessonMedia('toggle')
      assert.equal(L.play.n, n + 1)
      closePanel()
      assert.equal(ops('playing').at(-1).active, false)
    `)
  },

  async 'a scene with numbers that are not in the book says so beside its source'() {
    const { run } = await saved()
    if (run('!!book.code')) return
    run(`
      const doubtful = JSON.parse(JSON.stringify(lesson))
      doubtful.scenes[0].checked = false
      lessonData('c1p1', doubtful)
      watchLesson('c1p1', { paused: true })
      const links = $('lsLinks').innerHTML
      assert.match(links, /Some numbers or code here are not in the book\\. Check them against the source\\./)
      assert.match(links, /p\\. 1 ✓/, 'its quote was found all the same')
      assert.doesNotMatch(links, /not found in the text/)
      lessonScene(1)
      assert.doesNotMatch($('lsLinks').innerHTML, /Some numbers/)
    `)
  },

  async 'the line of scenes is made once and then only updated'() {
    const { run } = await saved()
    run(`watchLesson('c1p1', { paused: true })`)
    await settle()
    run(`
      const scenes = lesson.scenes, quiz = scenes.findIndex((scene) => scene.kind === 'quiz')
      const made = html().match(/<button class="ls-seg.*?<\\/button>/g)
      assert.equal(made.length, scenes.length)
      scenes.forEach((scene, k) => assert.ok(made[k].includes(esc(scene.title)), 'its title can be read'))
      assert.deepEqual(made.map((segment) => /ls-mark/.test(segment)), scenes.map((scene) => ['quiz', 'lab'].includes(scene.kind)))
      assert.match(made[quiz], />\\?</)
      const bar = ($('lsBar').children = segments(scenes.length))
      let again = 0
      Object.defineProperty($('lsBar'), 'innerHTML', { set: () => again++ })
      lessonGo(kindAt('diagram', 1))
      assert.deepEqual(bar.map((segment) => segment.firstChild.style.width).slice(0, 3), ['100%', (100 * 2) / scenes[1].steps.length + '%', '0%'])
      assert.deepEqual(bar.map((segment) => segment.attributes['aria-current']).slice(0, 3), [undefined, 'step', undefined])
      lessonSpeed()
      lessonGo(kindAt('quiz'))
      assert.equal(again, 0, 'the focus stays, and the line can move')
      assert.equal(bar[1].attributes['aria-current'], undefined)
      assert.deepEqual(bar.flatMap((segment, k) => (segment.tabIndex === 0 ? [k] : [])), [quiz], 'one stop for Tab, at the scene on the screen')
      // In the line itself the arrows go from scene to scene, and the focus goes with them.
      const inBar = { closest: (selector) => (selector === '.ls-seg' ? bar[quiz] : null) }
      lessonScene(1)
      assert.deepEqual(key('ArrowRight', inBar), [true, true])
      assert.deepEqual([L.play.scene, focused], [2, bar[2]])
      key('End', inBar)
      assert.deepEqual([L.play.scene, focused], [scenes.length - 1, bar.at(-1)])
      key('Home', inBar)
      assert.deepEqual([L.play.n, focused], [0, bar[0]])
      // Space there plays and pauses. Pressing the scene again would only start it over.
      const was = L.play.playing
      assert.deepEqual(key(' ', { closest: (selector) => (/button|ls-seg/.test(selector) ? bar[0] : null) }), [true, true])
      assert.equal(L.play.playing, !was)
      assert.match(html(), /id="lsBar"[^>]*onmousedown="event.preventDefault\\(\\)"/, 'a click leaves the focus where it is')
      key('ArrowRight')
      assert.deepEqual([L.play.scene, L.play.n], [0, 1], 'anywhere else they go from step to step')
    `)
  },

  async 'the first line says where you are and keeps its room for the title'() {
    const { run } = await saved(['c1p1', 'c1p2'])
    run(`
      const long = JSON.parse(JSON.stringify(lesson))
      long.scenes[0].title = 'How the <scheduler> keeps the accelerator full'
      long.scenes[0].also = [{ file: 1, line: 2 }, { file: 2, line: 1 }]
      if (book.code) long.scenes[0].ref = { file: 0, line: 1, checked: true }
      lessonIndex({ version: 1, ready: { c1p1: summary(lesson), c1p2: summary(lesson) },
        plan: [planned[0], { ...planned[1], parts: 2, to: 2 }, { ...planned[1], id: 'c1p2', from: 2, part: 2, parts: 2 }, ...planned.slice(2)] })
      lessonData('c1p2', long)
      watchLesson('c1p2', { paused: true })
    `)
    await settle()
    run(`
      assert.match(html(), book.code ? /<div class="ls-name"/ : /<button class="ls-name"[^>]*><span>Deep dive 2 · /)
      assert.equal($('lsTitle').textContent, 'How the <scheduler> keeps the accelerator full')
      assert.match($('lsCount').innerHTML, /How the &lt;scheduler&gt;/, 'the menu of scenes is there for every lesson')
      assert.equal($('lsScene').textContent, 'Scene 1 of ' + lesson.scenes.length)
      const [seen, folded] = $('lsLinks').innerHTML.split('class="ls-menu"')
      assert.equal(seen.match(/ls-chip/g).length, 1, 'one source beside the title')
      if (book.code) {
        assert.match(seen, />\\+2</)
        assert.ok(folded.includes(esc(files[1].path)) && folded.includes(esc(files[2].path)), 'whole paths')
      } else assert.match(folded, />Hear the original</)
    `)
  },

  async 'a thing keeps its colour from scene to scene'() {
    const { run } = await saved()
    run(`
      const tones = Scenes.tones
      let counted = 0
      Scenes.tones = (lesson) => (counted++, tones(lesson))
      watchLesson('c1p1', { paused: true })
    `)
    await settle()
    run(`
      lessonScene(1)
      lessonScene(2)
      assert.equal(counted, 1, 'worked out once')
      assert.ok(drawn.at(-1).options.tones instanceof Map)
      assert.equal(drawn.at(-1).options.tones, drawn[0].options.tones)
    `)
  },

  async 'a question says at once how to answer it and is not repeated below its picture'() {
    const { run } = await saved()
    run(`watchLesson('c1p1')`)
    await settle()
    run(`
      lessonGo(kindAt('quiz'))
      assert.equal($('lsCaption').textContent, '', 'the question is in the picture')
      assert.equal(L.play.wait, '', 'it is still being read aloud')
      assert.match($('lsHint').textContent, /Choose an answer, or press 1, 2 or 3/)
      assert.equal($('lsGo').textContent, 'Show the answer')
      assert.deepEqual([$('lsPill').hidden, $('lsGo').hidden], [false, false])
      lessonOn()
      assert.deepEqual([L.play.n, L.play.playing], [kindAt('quiz', 1), true])
      assert.equal($('lsPill').hidden, !$('lsHint').textContent)
      lessonGo(kindAt('diagram', 1))
      assert.equal($('lsCaption').textContent, L.play.flat[L.play.n].say)
      // The longest sentences keep their room from the start, but not those that are in a picture.
      const room = html().match(/class="ls-room"[^>]*>[^<]*/g).map((line) => line.replace(/^[^>]*>/, ''))
      const sentences = L.play.flat.filter((entry) => lesson.scenes[entry.scene].kind !== 'quiz').map((entry) => esc(entry.say))
      assert.equal(room[0].length, Math.max(...sentences.map((say) => say.length)))
      assert.ok(room.every((say) => sentences.includes(say)))
    `)
  },

  async 'the player says how much is left, and once how to go on without sound'() {
    const { run } = await saved()
    run(`watchLesson('c1p1')`)
    await settle()
    run(`
      assert.equal($('lsTime').textContent, '3 min left', 'four minutes at 1.6 times the speed')
      lessonGo(L.play.flat.length - 1)
      assert.equal($('lsTime').textContent, 'under 1 min left')
      lessonGo(0)
      lessonSound()
      assert.match($('lsHint').textContent, /sound is off.*Space/i)
      key(' ')
      assert.equal($('lsPill').hidden, true, 'said once')
    `)
  },

  async 'captions are on unless they were switched off, and stay when nothing is spoken'() {
    const { run } = await saved()
    run(`watchLesson('c1p1')`)
    await settle()
    run(`
      const look = classes('lsPlayer'), plain = () => look.has('ls-plain')
      lessonControls()
      assert.deepEqual([S.captions, plain()], [undefined, false])
      assert.deepEqual(key('c'), [true, true])
      assert.deepEqual([S.captions, plain()], [false, true])
      assert.equal(JSON.parse(ops('save').at(-1).value).captions, false, 'kept for the next lesson')
      lessonSound()
      assert.equal(plain(), false, 'without sound and text nothing would be left')
      key('C')
      assert.equal(S.captions, false)
      assert.match($('toast').textContent, /text stays/)
      lessonSound()
      assert.equal(plain(), true)
      key('C')
      assert.deepEqual(['captions' in S, plain()], [false, false], 'the default needs no entry, also with Caps Lock')
    `)
  },

  async 'the cinema hides the rest while nobody moves, and Escape leaves it before the lesson'() {
    const { run } = await saved(['c1p1', 'c2p1'])
    run(`watchLesson('c1p1', { paused: true })`)
    await settle()
    run(`
      const look = classes('lsPlayer')
      const escape = () => {
        let stopped = 0
        lessonEscape({ preventDefault: () => stopped++, stopImmediatePropagation: () => stopped++ })
        return stopped
      }
      assert.equal(escape(), 0, 'outside the cinema Escape closes the lesson, as in every panel')
      assert.deepEqual(key('F'), [true, true])
      assert.deepEqual([...look], ['ls-cinema'])
      fire()
      assert.deepEqual([...look], ['ls-cinema', 'ls-idle'])
      lessonMouse({ screenX: 5, screenY: 5 })
      assert.equal(look.has('ls-idle'), false)
      fire()
      lessonMouse({ screenX: 5, screenY: 5 })
      assert.equal(look.has('ls-idle'), true, 'a new picture under a resting mouse is no movement')
      lessonAwake()
      assert.equal(look.has('ls-idle'), false)
      fire()
      assert.equal(escape(), 2)
      assert.deepEqual([...look], [], 'and everything is back')
      fire()
      assert.equal(look.has('ls-idle'), false)
      assert.equal(escape(), 0)
      assert.equal(L.view, 'player')
      // It stays for the next lesson, and hides nothing in another panel.
      key('f')
      watchLesson('c2p1', { paused: true })
    `)
    await settle()
    run(`
      const next = classes('lsPlayer')
      lessonControls()
      assert.ok(next.has('ls-cinema'))
      openLessons()
      fire()
      assert.equal(next.has('ls-idle'), false)
    `)
  },

  async 'the transcript has the whole text, keeps answers folded and finds a word'() {
    const { run } = await saved()
    run(`
      const long = JSON.parse(JSON.stringify(lesson))
      long.scenes[1].steps[1].say = 'A <b>bold</b> queue keeps the Queue short.'
      lessonData('c1p1', long)
      watchLesson('c1p1', { paused: true })
    `)
    await settle()
    run(`
      const P = L.play, lines = () => $('lsLines').innerHTML, quiz = P.lesson.scenes.find((scene) => scene.kind === 'quiz')
      assert.match(html(), /id="lsText"[^>]* hidden>/)
      assert.deepEqual(key('t'), [true, true])
      assert.equal($('lsText').hidden, false)
      for (const { say } of P.flat) assert.ok(lines().includes(esc(say)), say)
      for (const scene of P.lesson.scenes) assert.ok(lines().includes(esc(scene.title)), scene.title)
      for (const option of quiz.options) assert.ok(lines().includes(esc(option)), 'it can be read without the picture')
      assert.match(lines(), /<details class="ls-answer"><summary>Show the answer<\\/summary>/, 'not answered yet')
      // A search leaves the scenes that have the word, and marks it. The text of a lesson stays text.
      lessonFind(' QUEUE keeps ')
      assert.equal(lines().match(/<section/g).length, 1)
      assert.ok(lines().includes('A &lt;b&gt;bold&lt;/b&gt; <mark>queue keeps</mark> the Queue short.'))
      const press = (name, value = '') => {
        const field = { value }
        lessonFindKey({ key: name, target: field, preventDefault() {} })
        return field.value
      }
      let shown = 0
      const find = $('lsLines').querySelector
      $('lsLines').querySelector = () => ({ scrollIntoView: () => shown++, closest: () => null, setAttribute() {}, removeAttribute() {} })
      press('Enter')
      $('lsLines').querySelector = find
      assert.equal(P.n, P.flat.findIndex((entry) => entry.say.includes('queue keeps')), 'Enter goes there')
      assert.equal(shown, 1, 'and the list shows the place')
      lessonFind('no such words')
      assert.match(lines(), /not in this lesson/)
      assert.equal(press('Escape', 'no such words'), '', 'Escape empties the field first')
      assert.equal(lines().match(/<section/g).length, P.lesson.scenes.length)
      document.activeElement = { closest: (selector) => selector === '#lsText' }
      $('lsTranscript').focus = function () { focused = this }
      key('T')
      assert.equal($('lsText').hidden, true)
      assert.equal(focused, $('lsTranscript'), 'the focus does not get lost with the panel')
      document.activeElement = null
      lessonGo(kindAt('quiz'))
      lessonPick(1)
      key('t')
      assert.match(lines(), /<details class="ls-answer" open>/, 'answered, so it can be read')
    `)
  },

  async 'the end says what was learned and missed, and has one next step with its minutes'() {
    const { run } = await saved(['c0p1', 'c1p1', 'c2p1'])
    // The sample repository has two chapters, and in the sample book the first one is only its opening.
    const [id, next] = run('book.code') ? ['c0p1', 'c1p1'] : ['c1p1', 'c2p1']
    run(`
      S.rate = 1
      var asked = []
      window.Recall = { atLessonEnd: (element, id, picks) => asked.push([element === $('lessonRecall'), id, picks && JSON.stringify(picks)]) }
      watchLesson('${id}', { paused: true })
    `)
    await settle()
    run(`
      const { scenes } = L.play.lesson, quiz = scenes.findIndex((scene) => scene.kind === 'quiz'),
        card = () => $('lsStage').innerHTML,
        right = scenes[quiz].answer
      lessonScene(quiz)
      lessonPick(right === 0 ? 1 : 0)
      lessonGo(L.play.flat.length)
      // Three to five scenes, each of which can be seen again. The one whose question was missed says so.
      const rows = [...card().matchAll(/<li class="([^"]*)"><button onclick="lessonAgain\\((\\d+)\\)/g)].map((m) => [Number(m[2]), m[1]])
      assert.ok(rows.length >= 3 && rows.length <= 5, rows.length + ' scenes')
      for (const [k] of rows) assert.notEqual(scenes[k].kind, 'quiz')
      for (const [k] of rows) assert.ok(card().includes(esc(scenes[k].title)))
      assert.deepEqual(rows.filter(([, mark]) => mark), [[quiz - 1, 'ls-missed']], 'the scene before the question explains it')
      assert.match(card(), /Lesson complete/)
      assert.match(card(), /Check coverage/)
      // One large next step with its minutes, and no more than two others.
      assert.match(card(), /class="ls-next" onclick="watchLesson\\('${next}'\\)"><span><small>Watch next · 4 min<\\/small>/)
      assert.equal(card().match(/class="ls-next"/g).length, 1)
      assert.ok(card().match(/class="ls-other"/g).length <= 2)
      assert.match(card(), /class="ls-other"[^>]*jump\\(/, 'the way back to the book is always there')
      assert.deepEqual(asked, [[true, '${id}', undefined]])
      // Answered correctly when it is watched again. Recall gets the answers of this time, each of them once.
      watchLesson('${id}', { restart: true })
    `)
    await settle()
    run(`
      lessonGo(L.play.flat.length)
      assert.match(card(), /<li class=""><button onclick="lessonAgain\\((8)\\)/, 'not answered this time')
      assert.deepEqual(asked.at(-1), [true, '${id}', '{}'])
      lessonScene(quiz)
      lessonPick(right)
      lessonGo(L.play.flat.length)
      assert.match(card(), /<li class="ls-right"><button onclick="lessonAgain\\((8)\\)/)
      assert.deepEqual(asked.at(-1), [true, '${id}', JSON.stringify({ [quiz]: right })])
      let kept = 0
      L.play.card = { card: true }
      $('lsStage').replaceChildren = (card) => kept += card.card ? 1 : 0
      lessonStep(-1)
      lessonStep(1)
      assert.deepEqual([kept, asked.length], [1, 3], 'nothing was answered since, so nothing is counted twice')
      L.play.mine.again[2] = 0 // as if the lesson had another question
      lessonStep(-1)
      lessonStep(1)
      assert.deepEqual(asked.at(-1), [true, '${id}', '{"2":0}'], 'only the new answer')
    `)
  },

  async 'a scene can be seen again from the end, which comes back after it'() {
    const { run } = await saved()
    run(`watchLesson('c1p1', { paused: true })`)
    await settle()
    run(`
      const P = L.play, first = (k) => P.flat.findIndex((entry) => entry.scene === k), stage = $('lsStage')
      let back = 0
      stage.firstElementChild = { card: true }
      stage.replaceChildren = (card) => back += card.card ? 1 : 0
      lessonGo(P.flat.length)
      lessonAgain(2)
      assert.deepEqual([P.ended, P.n, P.playing], [false, first(2), true])
      assert.equal($('lsBack').textContent, 'Back to the end')
      assert.deepEqual([S.lessons.c1p1.scene, S.lessons.c1p1.step, S.lessons.c1p1.done], [0, 0, true], 'the next visit still starts at the beginning')
      lessonGo(first(3) - 1)
      fire()
      assert.equal(P.ended, false)
      lessonSpoken(P.n, P.token)
      fire()
      assert.deepEqual([P.ended, back], [true, 1], 'the scene is over')
      // The same with the button and without the voice.
      lessonAgain(3)
      lessonLeave()
      assert.deepEqual([P.ended, back], [true, 2])
      lessonSound()
      lessonAgain(8)
      key(' ')
      assert.deepEqual([P.ended, back], [true, 3])
      // Going somewhere else by hand ends it.
      lessonAgain(2)
      lessonScene(3)
      assert.deepEqual([P.ended, P.scene, $('lsBack').textContent], [false, 3, 'Lessons'])
      assert.equal(S.lessons.c1p1.scene, 3)
      lessonAgain(2)
      lessonStep(-1)
      assert.deepEqual([P.ended, P.scene], [false, 1])
      lessonGo(first(2))
      assert.equal(P.ended, false)
    `)
  },

  async 'deep dives and answers end with a next step too'() {
    const { run } = await saved(['c1p0', 'c1p1', 'c1p2', 'c2p1', 'q1'])
    run(`
      S.rate = 1
      const plan = [planned[0], { ...planned[1], parts: 2, to: 2 },
        { ...planned[1], id: 'c1p2', part: 2, parts: 2, from: 2, title: 'The second dive' }, ...planned.slice(2)]
      var ready = L.index.ready, offer = (list) => lessonIndex({ version: 1, plan, ready: Object.fromEntries(list.map((id) => [id, { ...ready[id], title: id }])) })
      var next = (id) => {
        watchLesson(id, { paused: true })
        return settled.then(() => {
          lessonGo(L.play.flat.length)
          const [, act, verb, title] = $('lsStage').innerHTML.match(/class="ls-next" onclick="([^"]*)"><span><small>([^<]*)<\\/small><b>([^<]*)/)
          return [act, verb, title]
        })
      }
      var settled = Promise.resolve()
      offer(['c1p0', 'c1p1', 'c1p2', 'c2p1', 'q1'])
    `)
    const end = (id) => run(`next('${id}')`)
    // The lessons of a repository have no chapters with parts of their own.
    if (!run('book.code')) {
      assert.deepEqual([...(await end('c1p1'))], ["watchLesson('c1p2')", 'Watch next · 4 min', 'The second dive'])
      assert.deepEqual([...(await end('c1p2'))], ["watchLesson('c1p0')", 'Back to the chapter · 4 min', run('esc(C[1].name)')], 'its chapter was not watched yet')
      run(`S.lessons.c1p0 = { scene: 0, step: 0, done: true, picks: {} }`)
      assert.deepEqual([...(await end('c1p2'))], ["watchLesson('c2p1')", 'Watch next · 4 min', run('esc(C[2].name)')])
      // A chapter with a test, parts and a next lesson has more steps than there is room for.
      await end('c1p0')
      const others = run(`[...$('lsStage').innerHTML.matchAll(/class="ls-other" onclick="([^"]*)"/g)].map((m) => m[1]).join()`)
      assert.match(others, /^test\(1\),jump\(\d+,true\)$/, 'the way back to the book is one of the three')
      // What can be watched now comes before what would have to be written.
      run(`offer(['c1p0', 'c1p1', 'c2p1', 'q1'])`)
      assert.deepEqual([...(await end('c1p1'))], ["watchLesson('c2p1')", 'Watch next · 4 min', run('esc(C[2].name)')])
      run(`offer(['c1p1', 'q1'])`)
      assert.deepEqual([...(await end('c1p1'))], ["createLessons(['c1p2'])", 'Create next', 'The second dive'])
    }
    // An answer leads back to the lesson in which the question came up, or to the book.
    run(`
      S.lessons.c1p1 = { scene: 5, step: 0, done: false, picks: {} }
      S.lessons.q1 = { scene: 0, step: 0, done: false, picks: {}, back: 'c1p1' }
    `)
    assert.deepEqual([...(await end('q1'))], ["watchLesson('c1p1',{paused:true})", 'Back to the lesson · 2 min left', 'c1p1'])
    run(`delete S.lessons.q1`)
    const [act, verb] = await end('q1')
    assert.match(act, /^jump\(\d+,true\)$/)
    assert.equal(verb, 'Back to listening')
  },

  async 'a scene is shown for a question asked elsewhere, and nothing in the lesson changes'() {
    const { run } = await saved()
    run(`
      var asked = 0, back = 0, scenes = lesson.scenes, quiz = scenes.findIndex((scene) => scene.kind === 'quiz')
      window.Recall = { atLessonEnd: () => asked++ }
      watchLesson('c1p1', { paused: true })
    `)
    await settle()
    run(`
      lessonScene(quiz)
      lessonPick(1)
      lessonScene(2)
      closePanel()
      var before = JSON.stringify(S.lessons)
      lessonShow('c1p1', quiz, () => back++)
    `)
    await settle()
    run(`
      assert.deepEqual([L.view, L.play.scene, L.play.playing], ['player', quiz - 1, false], 'the scene that explains it')
      assert.equal($('lsBack').textContent, 'Back to the question')
      lessonGo(L.play.flat.findIndex((entry) => entry.scene === quiz))
      assert.equal(drawn.at(-1).options.picked, 1)
      lessonGo(L.play.flat.length)
      assert.match($('lsStage').innerHTML, /class="ls-next" onclick="lessonLeave\\(\\)"><span><b>Back to the question/)
      assert.equal(asked, 0, 'looking something up is not watching it again')
      assert.equal(JSON.stringify(S.lessons), before)
      lessonLeave()
      assert.equal(back, 1)
      lessonShow('c1p1', 1, () => back++)
    `)
    await settle()
    run(`
      assert.equal(L.play.scene, 1)
      let stopped = 0
      lessonEscape({ preventDefault: () => stopped++, stopImmediatePropagation: () => stopped++ })
      assert.deepEqual([stopped, back], [2, 2], 'Escape leads back to the question and does not close it')
      // A lesson that was never opened leaves no trace either, and one that is gone says so.
      lessonIndex({ version: 1, plan: planned, ready: { c2p1: summary(lesson) } })
      lessonData('c2p1', { ...lesson, id: 'c2p1' })
      lessonShow('c2p1', 1, () => {})
    `)
    await settle()
    run(`
      assert.equal(S.lessons.c2p1, undefined)
      assert.equal(L.play.id, 'c2p1')
    `)
  },

  async 'at the end Return starts the next step, Space does nothing by accident, and Play watches again'() {
    const { run } = await saved()
    run(`watchLesson('c1p1', { paused: true })`)
    await settle()
    run(`
      let pressed = 0, heading = 0
      $('lsStage').querySelector = () => ({ click: () => pressed++ })
      $('lsEnd').focus = () => heading++
      document.activeElement = $('lsPlay')
      lessonGo(L.play.flat.length)
      assert.equal(heading, 1, 'the end is announced, and Space does not press Play')
      assert.deepEqual(key('Enter'), [true, true])
      assert.equal(pressed, 1)
      assert.deepEqual(key('Enter', { closest: () => ({}) }), [false, false], 'a button that has the focus is pressed itself')
      assert.deepEqual(key('2'), [false, false], 'Recall asks with the same numbers')
      key(' ')
      assert.equal(L.play.ended, true)
      assert.notEqual($('lsPlay').disabled, true)
      const names = {}
      $('lsPlay').setAttribute = (name, value) => (names[name] = value)
      lessonControls()
      assert.equal(names['aria-label'], 'Watch again')
      lessonToggle()
    `)
    await settle()
    run(`assert.deepEqual([L.play.ended, L.play.n, L.play.id], [false, 0, 'c1p1'])`)
  },

  async 'the list has one button for what comes next, and the others are quiet'() {
    const { run } = await saved(['c0p1', 'c1p1', 'c2p1'])
    run(`
      S.rate = 1
      var loud = () => [...$('panel').innerHTML.matchAll(/<button class="solid" onclick="([^"]*)">([^<]*)/g)].map((m) => m[1] + ' ' + m[2])
      var ids = L.index.plan.map((part) => part.id).filter((id) => L.index.ready[id])
      S.i = C[1].at
      openLessons()
      assert.deepEqual(loud(), ["watchLesson('c1p1') ▶ Watch · 4 min"], 'the chapter you are in')
      if (ids.includes('c2p1')) {
        S.i = C[2].at
        openLessons()
        assert.deepEqual(loud(), ["watchLesson('c2p1') ▶ Watch · 4 min"], 'not the first one that was left out')
        S.i = C[1].at
      }
      S.lessons.c1p1 = { scene: 5, step: 0, done: false, picks: {} }
      openLessons()
      assert.deepEqual(loud(), ["watchLesson('c1p1') Continue · 2 min left"])
      S.lessons.c1p1 = { scene: 0, step: 0, done: true, picks: {} }
      openLessons()
      const after = loud()
      assert.equal(after.length, 1)
      assert.match(after[0], ids.includes('c2p1') ? /c2p1/ : /c0p1/, 'then the next one, and at the end what was left out')
      assert.match($('panel').innerHTML, /class="ghost" onclick="watchLesson\\('c1p1'\\)">✓ Watch again · 4 min</)
      S.lessons.c1p1.scene = 5
      openLessons()
      assert.match($('panel').innerHTML, /class="ghost" onclick="watchLesson\\('c1p1'\\)">✓ Continue · 2 min left</, 'it opens there, not at its start')
      assert.match(lessonOffer()[0], /Continue the animated lesson/)
      // Without a tutor, watching what is there comes before choosing one.
      updateTutor('')
      assert.equal(loud().length, 1)
      assert.match(loud()[0], /watchLesson/)
      for (const id of ids) S.lessons[id] = { scene: 0, step: 0, done: true, picks: {} }
      openLessons()
      assert.deepEqual(loud(), ["send('tutorSettings') Choose your tutor"])
      updateTutor('Claude')
      assert.deepEqual(loud().filter((text) => /watch/i.test(text.split(')')[0])), [], 'nothing presses you on when everything was watched')
    `)
  },

  async 'how a book is taught is shown, can be changed, and goes with every request'() {
    const { run } = await saved([])
    run(`
      var fields = [['computer-systems', 'Computer <systems>', 'Break the simple design.'], ['law-policy', 'Law', 'Argue both sides.'], ['general', 'General', 'By what it holds.']]
      var index = (field) => lessonIndex({ version: 1, plan: planned, ready: {}, ...(field && { field, fields }) })
      var guess = { k: 'computer-systems', name: 'Computer <systems>', sure: true }
      var words = () => $('panel').innerHTML.replace(/<select.*?<\\/select>/gs, '').replace(/<[^>]*>/g, '')
      var last = () => ops('lessonMake').at(-1)
      updateTutor('Claude')

      // An app from before this could not pass the choice on.
      index(guess)
      S.field = 'law-policy'
      openLessons()
      assert.doesNotMatch(words(), /Taught as/)
      createLessons(['c1p1'])
      assert.deepEqual(last(), { op: 'lessonMake', ids: ['c1p1'], tutor: 'Claude' })
      L.job = null
      delete S.field

      window.canChooseField = true
      openLessons()
      assert.match(words(), /Taught as Computer &lt;systems&gt;: Break the simple design\\. Change/)
      assert.match(words(), /lessons written from now on/)
      assert.match($('panel').innerHTML, /<option value="computer-systems" selected>Computer &lt;systems&gt; \\(suggested\\)<\\/option><option value="law-policy">Law<\\/option>/)
      createLessons(['c1p1'])
      assert.equal(last().field, undefined, 'the tutor knows its own suggestion')
      L.job = null

      const before = ops('save').length
      lessonTeach('law-policy')
      assert.equal(S.field, 'law-policy')
      assert.ok(ops('save').length > before)
      assert.match(words(), /Taught as Law: Argue both sides\\. Change/)
      createLessons(['c1p1'])
      assert.deepEqual(last(), { op: 'lessonMake', ids: ['c1p1'], tutor: 'Claude', field: 'law-policy' })
      L.job = null
      askLesson()
      $('lsQuestion').value = 'Why does it work?'
      sendQuestion()
      assert.deepEqual([last().question, last().field], ['Why does it work?', 'law-policy'])
      L.job = null
      if (book.code) {
        explainFile(0)
        assert.deepEqual([last().file, last().field], [0, 'law-policy'])
        L.job = null
      }
      // Back to the suggestion, which may become a better one later.
      lessonTeach('computer-systems')
      assert.ok(!('field' in S))
      // A newer Cadence can have stored a way of teaching that this one does not know.
      S.field = 'astrology'
      openLessons()
      assert.match(words(), /Taught as Computer/)
      createLessons(['c1p1'])
      assert.equal(last().field, undefined)
      L.job = null
      delete S.field
      index({ k: 'general', name: 'General', sure: false })
      openLessons()
      assert.match(words(), /Taught as General, because the subject was not clear: By what it holds\\. Change/)
      assert.doesNotMatch($('panel').innerHTML, /suggested/)

      // A book about two fields is taught as the first, and as the second where it turns to that.
      index({ ...guess, second: 'law-policy' })
      openLessons()
      assert.match(words(), /Taught as Computer &lt;systems&gt; with Law: Break the simple design\\. Change/)
      lessonTeach('general')
      assert.match(words(), /Taught as General: By what it holds/, 'a choice is taught as it is')
      lessonTeach('computer-systems')
      index({ ...guess, second: 'astrology' })
      openLessons()
      assert.match(words(), /Taught as Computer &lt;systems&gt;: Break/)

      // A list that an older Cadence made does not say it. It is made again, once.
      const plans = ops('lessonPlan').length
      L.planAsked = false // as when the edition has just been opened
      index(null)
      openLessons()
      openLessons()
      assert.doesNotMatch(words(), /Taught as/)
      assert.equal(ops('lessonPlan').length, plans + 1)
    `)
  },

  async 'a saved lesson can be written again, and stays until the new one has arrived'() {
    const { run } = await saved(['c1p1', 'c2p1', 'c1p7', 'q1'])
    run(`
      updateTutor('Claude')
      var offered = () => [...$('panel').innerHTML.matchAll(/onclick="lessonRewrite\\('([^']*)'\\)"/g)].map((m) => m[1]).join()
      openLessons()
      assert.equal(offered(), '', 'an app from before this could not do it')
      window.canChooseField = true
      L.index.field = { k: 'general', name: 'General', sure: true }
      L.index.fields = [['general', 'General', 'By what it holds.'], ['law-policy', 'Law', 'Argue both sides.']]
      S.field = 'law-policy'
      openLessons()
    `)
    // A repository has its walkthrough, which has its own way to start again.
    if (run('!!book.code')) return run(`assert.equal(offered(), '')`)
    run(`
      assert.equal(offered(), L.index.plan.map((part) => part.id).filter((id) => L.index.ready[id]).join(), 'only what the plan still offers')
      assert.match(offered(), /c1p1/)
      S.lessons.c1p1 = { scene: 4, step: 1, done: false, picks: { 8: 1 }, reason: { draft: 'A queue forgets.' } } // from before places knew their text
      lessonRewrite('c1p1')
      assert.equal(L.view, 'confirm')
      const said = $('panel').innerHTML.replace(/<[^>]*>/g, '')
      assert.match(said, /Write this lesson again\\?/)
      assert.match(said, /Claude .*taught as Law/)
      assert.ok(said.includes(LESSON_COST))
      assert.match(said, /stays until the new one is ready/)
      assert.equal(ops('lessonMake').length, 0, 'asking first')
      lessonRewrite('c1p1', true)
      assert.deepEqual(ops('lessonMake'), [{ op: 'lessonMake', ids: ['c1p1'], again: true, tutor: 'Claude', field: 'law-policy' }])
      assert.equal(L.view, 'progress')

      // It can be watched meanwhile, and nothing else can be started.
      openLessons()
      assert.match($('panel').innerHTML, /Being written again…/)
      assert.match($('panel').innerHTML, /onclick="watchLesson\\('c1p1'\\)"/)
      assert.equal(offered(), '')
      lessonProgressPanel()
      lessonFinished('The connection was lost.')
      assert.equal(L.view, 'failed')
      assert.match($('panel').innerHTML, /The lesson you have was not changed/)
      assert.equal(S.lessons.c1p1.scene, 4)

      lessonRewrite('c1p1', true)
      lessonScript = async (name) => { if (name === 'c1p1') lessonData('c1p1', { ...lesson, title: 'A new one' }) }
      lessonsChanged('c1p1')
      lessonDone('')
    `)
    await settle()
    await settle()
    run(`
      assert.deepEqual([L.view, L.play.lesson.title], ['player', 'A new one'])
      assert.deepEqual([S.lessons.c1p1.scene, Object.keys(S.lessons.c1p1.picks)], [0, []], 'the old place and answers belong to the old lesson')
      assert.equal(S.lessons.c1p1.reason.draft, 'A queue forgets.', 'what you said about it in your own words stays')
    `)
  },

  async 'every control has a name and a tip, and the question mark lists the keys'() {
    const { run } = await saved()
    run(`watchLesson('c1p1', { paused: true })`)
    await settle()
    run(`
      const controls = html().split('class="ls-controls"')[1]
      for (const button of controls.match(/<button.*?<\\/button>/gs)) {
        const words = button.replace(/<svg.*?<\\/svg>/gs, '').replace(/<[^>]*>/g, '').trim()
        assert.ok(/aria-label="[^"]+"/.test(button) || words || /id="ls(Play|Speed)"/.test(button), 'a name: ' + button)
        // The tip of a switch says what it would do now, so it is set while the lesson runs.
        assert.ok(/data-tip="[^"]+"/.test(button) || /id="ls(Play|Sound|Captions|Transcript|Cinema)"/.test(button), 'a tip: ' + button)
      }
      const tips = {}
      for (const id of ['lsPlay', 'lsSound', 'lsCaptions', 'lsTranscript', 'lsCinema'])
        $(id).setAttribute = (name, value) => name === 'data-tip' && (tips[id] = value)
      lessonControls()
      assert.deepEqual(Object.values(tips).map((tip) => tip.match(/\\((.*)\\)/)?.[1]), ['Space', 'M', 'C', 'T', 'F'])
      let listed = 0
      $('lsKeys').togglePopover = () => listed++
      assert.deepEqual(key('?'), [true, true])
      assert.equal(listed, 1)
      const keys = html().split('id="lsKeys"')[1].split('</dl>')[0]
      for (const name of ['Space', '←', '→', '↑', '↓', '1', 'M', 'C', 'T', 'F', 'Esc']) assert.ok(keys.includes('<kbd>' + name + '</kbd>'), name)
      assert.equal(/<kbd>D</.test(keys), !!window.walkRead)
      const sound = L.play.muted
      key('m')
      assert.equal(L.play.muted, !sound)
    `)
  },
}

async function each() {
  const failed = []
  for (const [name, test] of Object.entries(cases))
    try {
      await test()
    } catch (error) {
      failed.push('✗ ' + name + '\n  ' + String(error.stack).split('\n').slice(0, 9).join('\n  '))
    }
  if (failed.length) throw Error(failed.length + ' of ' + Object.keys(cases).length + ' cases failed\n' + failed.join('\n'))
}

async function main() {
  await each()
  await navigation()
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
    askLesson(true)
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
    createLessons([1, 2, 3, 4, 5, 6, 7].map((n) => 'c' + n + 'p9'))
    assert.match($('panel').innerHTML, /Create 7 lessons/)
    closePanel()
    openLessons()
    assert.match($('panel').innerHTML, />Create</)
    createLessons(['c1p1'])
    assert.deepEqual(ops('lessonMake'), [{ op: 'lessonMake', ids: ['c1p1'], tutor: 'Claude' }])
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

    // Both parts still exist in an old book index. The reading card is for the entire chapter.
    var split = [planned[0], { ...planned[1], parts: 2, to: C[1].at + 1 },
      { ...planned[1], id: 'c1p2', from: C[1].at + 1, part: 2, parts: 2 }, ...planned.slice(2)]
    lessonIndex({ version: 1, plan: book.code ? planned : split, ready: {} })
    if (book.code) {
      createEvery()
      assert.deepEqual(ops('lessonMake').at(-1).ids, planned.map(p => p.id))
      assert.equal(L.job.open, '', 'several lessons: none opens by itself')
    } else {
      assert.equal(lessonOffer()[1], "createLessons(['c1p0'])")
      S.i++
      assert.equal(lessonOffer()[1], "createLessons(['c1p0'])")
      createLessons(['c1p0'])
      assert.deepEqual(ops('lessonMake').at(-1).ids, ['c1p0'])
      assert.equal(L.job.open, 'c1p0')
    }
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
    if (!book.code) {
      assert.equal(L.view, 'confirm')
      assert.match($('panel').innerHTML, /2 chapter lessons/)
      assert.equal(ops('lessonMake').length, 3)
      createLessons(L.pending)
      assert.deepEqual(ops('lessonMake').at(-1).ids, ['c1p0', 'c2p1'])
    } else assert.equal(ops('lessonMake').at(-1).ids.length, planned.length)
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

  // ---- A lab is an explicit request from the map. Opening the form sends no excerpt or attempt.
  ;({ run, sent } = open())
  await settle()
  run(`
    S.i = C[1].at
    var mapOpens = 0, labStarts = []
    Discovery.path = () => { mapOpens++ }
    Discovery.tutor = id => { labStarts.push(id); lessonPanel('discovery', 'Predict', '') }
    L.view = 'path'
    updateTutor('Claude')
    assert.equal(mapOpens, 1)
    askLesson(true)
    assert.ok($('panel').innerHTML.includes(esc(C[1].name)))
    assert.match($('panel').innerHTML, /Discovery.path/)
    assert.match($('panel').innerHTML, /sent to Claude/)
    assert.match($('lsQuestion').value, book.code ? /input/ : /assumption/)
    assert.equal(ops('lessonMake').length, 0)
    $('lsQuestion').value = 'What if traffic doubles?'
    S.i = 0
    sendQuestion()
    assert.deepEqual(ops('lessonMake'), [{ op: 'lessonMake', question: 'What if traffic doubles?', ch: 1, i: C[1].at, lab: true }])
    lessonIndex({ version: 1, plan: planned, ready: { q1: { ...summary(lesson), discovery: true } } })
    lessonsChanged('q1')
    lessonDone()
  `)
  await settle()
  run(`
    assert.deepEqual(labStarts, ['q1'])
    assert.equal(L.view, 'discovery')
    assert.equal(L.play, null)
    askLesson(true)
    sendQuestion()
    lessonIndex({ version: 1, plan: planned, ready: { q2: summary(lesson) } })
    lessonsChanged('q2')
    lessonDone()
  `)
  await settle()
  run(`
    assert.match($('panel').innerHTML, /No checked exercise/)
    assert.ok($('panel').innerHTML.includes("watchLesson('q2')"))
    assert.equal(L.play, null)
    assert.deepEqual(labStarts, ['q1'])
  `)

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

  // A pre-update deep dive and a new overview have independent places and quiz answers.
  if (!run('book.code')) {
    const { run: imported } = open()
    await settle()
    imported(`
      const splitChapter = [planned[0], { ...planned[1], parts: 2, to: 2 },
        { ...planned[1], id: 'c1p2', from: 2, part: 2, parts: 2 }, planned[2]]
      prepareBook()
      assert.match($('panel').innerHTML, /Choose your tutor/)
      updateTutor('Claude')
      assert.equal(ops('lessonPlan').length, 1)
      lessonPlanFailed()
      assert.match($('panel').innerHTML, /Try again/)
      assert.doesNotMatch($('panel').innerHTML, /Finding chapters/)
      prepareBook('import')
      assert.equal(ops('lessonPlan').length, 2, 'a failed plan can be retried')
      lessonIndex({ version: 1, plan: splitChapter, ready: {} })
      lessonRedraw()
      assert.match($('panel').innerHTML, /2 chapter lessons/)
      assert.match($('panel').innerHTML, /2 deep dives/)
      assert.deepEqual(L.pending, ['c1p0', 'c1p1', 'c1p2', 'c2p1'])
      assert.equal(ops('lessonMake').length, 0, 'import and tutor selection alone send no text')
      closePanel()
      lessonRedraw()
      assert.ok(!dlg.open, 'a late refresh respects dismissal')
      prepareBook()
      createLessons(L.pending)
      assert.deepEqual(ops('lessonMake').map(m => m.ids), [['c1p0', 'c1p1', 'c1p2', 'c2p1']])
      assert.equal(ops('lessonMake')[0].tutor, 'Claude')
      lessonProgress('Writing')
      closePanel()
      const ready = { c1p0: summary(lesson), c1p1: summary(lesson) }
      lessonIndex({ version: 1, plan: splitChapter, ready })
      lessonData('c1p0', lesson)
      watchLesson('c1p0', { paused: true })
      const player = L.play
      assert.match($('lsParts').innerHTML, /Queued/)
      const scene = lesson.scenes[player.scene]
      const original = scene.ref
      scene.ref = { checked: true, i: 2 }
      lessonPartsBar()
      assert.match($('lsParts').innerHTML, /data-part="c1p2"[^>]*class="ls-here"/)
      scene.ref.checked = false
      lessonPartsBar()
      assert.doesNotMatch($('lsParts').innerHTML, /ls-here/)
      scene.ref = original
      ready.c1p2 = summary(lesson)
      lessonArrived('c1p2')
      assert.ok($('lsParts').innerHTML.includes("watchLesson('c1p2')"))
      assert.equal(L.play, player, 'arrivals do not interrupt playback')
      lessonFinished('Usage limit')
      assert.equal(L.play, player)
      delete ready.c1p2
      prepareBook()
      assert.deepEqual(L.pending, ['c1p2', 'c2p1'], 'retry only missing lessons')
      ready.c2p1 = summary(lesson)
      openLessons()
      assert.match($('panel').innerHTML, /Create .*deep dive/)
      prepareBook()
      assert.deepEqual(L.pending, ['c1p2'], 'can finish dives even after all overviews are saved')
      delete ready.c1p1
      delete ready.c2p1
      prepareBook('dives')
      assert.deepEqual(L.pending, ['c1p1', 'c1p2'])
      watchLesson('c1p0', { paused: true })
      lessonDeeper()
      assert.match($('panel').innerHTML, /Create 2 deep dives/)
      createLessons(lessonMissing(L.divePanel.chapter.dives))
      assert.deepEqual(ops('lessonMake').at(-1).ids, ['c1p1', 'c1p2'])
    `)

    const { run: check } = open({ lessons: { c1p1: { scene: 1, step: 2, done: false, picks: { 4: 1 } } } })
    await settle()
    check(`
      const savedPart = JSON.stringify(S.lessons.c1p1)
      const planWithDives = [planned[0], { ...planned[1], parts: 2, to: 2 },
        { ...planned[1], id: 'c1p2', from: 2, part: 2, parts: 2 }, planned[2]]
      const ready = { c0p1: summary(lesson), c1p1: summary(lesson), c2p1: summary(lesson) }
      lessonIndex({ version: 1, plan: planWithDives, ready })
      updateTutor('Claude')
      openLessons()
      assert.match($('panel').innerHTML, /Create remaining chapters · 1/)
      assert.match($('panel').innerHTML, /Saved lessons/)
      assert.match($('panel').innerHTML, /1 of 2 saved/)
      createEvery()
      assert.deepEqual(L.pending, ['c1p0'])
      updateTutor('ChatGPT')
      assert.equal(L.view, 'shelf', 'a different tutor invalidates confirmation')
      assert.equal(ops('lessonMake').length, 0)
      lessonIndex({ version: 1, plan: planWithDives, ready: { ...ready, c1p0: summary(lesson) } })
      updateTutor('')
      openLessons()
      assert.doesNotMatch($('panel').innerHTML, /createEvery|createLessons/)
      S.i = 2
      assert.equal(lessonOffer()[1], "watchLesson('c1p0')")
      lessonData('c1p0', { ...lesson, id: 'c1p0' })
      lessonData('c1p1', lesson)
      watchLesson('c1p0', { paused: true })
      assert.ok($('lsParts').innerHTML.includes("watchLesson('c1p1')"))
      assert.doesNotMatch($('lsParts').innerHTML, /createLessons/)
      assert.match($('panel').innerHTML, /Go deeper/)
      assert.match($('lsCount').innerHTML, /Where the queue sits/)
      assert.match($('lsCount').innerHTML, /Near your audio/)
      lessonScene(2)
      lessonDeeper()
      assert.ok($('panel').innerHTML.includes("watchLesson('c1p1')"))
      assert.doesNotMatch($('panel').innerHTML, /createLessons/)
      assert.equal(JSON.stringify(S.lessons.c1p1), savedPart)
      watchLesson('c1p1', { paused: true })
      assert.ok($('lsParts').innerHTML.includes("watchLesson('c1p0')"))
      assert.deepEqual([L.play.scene, L.play.mine.step], [1, 2])
      watchLesson('c1p0', { paused: true })
      assert.equal(L.play.scene, 2)
      lessonEnd()
      assert.ok($('lsStage').innerHTML.includes("watchLesson('c2p1')"))
      assert.doesNotMatch($('lsStage').innerHTML, /c1p2/)
      assert.equal(S.i, 2, 'chapter animations leave the listening position unchanged')
      const { text: mark, ...place } = S.lessons.c1p1 // it was opened, which adds the mark of its text
      assert.equal(JSON.stringify(place), savedPart)
      updateTutor('Claude')
      lessonData('c2p1', { ...lesson, id: 'c2p1', source: { ch: 2, from: C[2].at } })
      watchLesson('c2p1', { paused: true })
      lessonDeeper()
      assert.equal(L.askAt.ch, 2)
      assert.match($('lsQuestion').value, /The question/)
      assert.equal(ops('lessonMake').length, 0, 'a suggested question is editable before sending')
      const many = Array.from({ length: 401 }, (_, i) =>
        ({ ...planned[1], ch: i + 1, id: 'c' + (i + 1) + 'p1' }))
      lessonIndex({ version: 1, plan: many, ready: {} })
      createEvery()
      assert.equal(L.pending.length, 401)
      createLessons(L.pending)
      assert.equal(ops('lessonMake')[0].ids.length, 400)
      L.job.done = many.slice(0, 400).map(chapter => chapter.id)
      lessonFinished('')
      assert.deepEqual(ops('lessonMake')[1].ids, ['c401p1'])
      assert.equal(ops('lessonMake')[1].tutor, 'Claude')
      assert.equal(L.job.done.length, 400)
      lessonFinished('')
      assert.equal(ops('lessonMake').length, 2)
      createEvery()
      createLessons(L.pending)
      lessonCancel()
      lessonFinished('')
      assert.equal(ops('lessonMake').length, 3, 'a cancelled book never submits its next batch')
    `)
  }

  // ---- The player.
  ;({ run, sent } = open())
  await settle()
  run(`
    updateTutor('Claude')
    window.SourceAudit = { open() {} }
    lessonIndex({ version: 1, plan: planned, ready: { c1p1: summary(lesson) } })
    lessonData('c1p1', lesson)
    watchLesson('c1p1')
  `)
  await settle()
  run(`
    const P = L.play, flat = Scenes.flatten(lesson), saved = () => JSON.parse(ops('save').at(-1).value).lessons.c1p1
    const at = (kind, step = 0) => flat.findIndex((x) => lesson.scenes[x.scene].kind === kind && x.step === step)
    assert.equal(drawn.length, 1)
    assert.equal(drawn[0].scene, lesson.scenes[0])
    assert.deepEqual(drawn[0].applied, [[0, true]])
    assert.equal($('lsCaption').textContent, flat[0].say)
    assert.equal($('lsTitle').textContent, 'The question')
    assert.match($('lsLinks').innerHTML, /Check coverage/)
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
    assert.deepEqual(key(' ', { closest: (selector) => (/button/.test(selector) ? {} : null) }), [false, false])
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

    // So does any other picture with sliders, and it has the mark of a lab. Variables of a program are none.
    {
      const end = at('lab', 2), k = flat[end].scene, lab = P.lesson.scenes[k]
      for (const [kind, vars, wait] of [
        ['sim', [{}], 'lab'], ['plot', [{}, {}], 'lab'], ['sim', undefined, ''], ['plot', [], ''], ['trace', ['a'], ''],
      ]) {
        P.lesson.scenes[k] = { ...lab, kind, vars }
        lessonGo(end)
        lessonSpoken(P.n, P.token)
        assert.equal(P.wait, wait, kind)
        assert.equal($('lsHint').textContent.replace(/ and.*/, ''), wait && (vars.length > 1 ? 'Move the sliders' : 'Move the slider'))
        assert.equal(lessonSegments(P).includes('Scene ' + (k + 1) + ', lab'), !!wait, kind)
      }
      P.lesson.scenes[k] = lab
    }

    // A value that the picture hides waits for a guess. The last "?" or the button shows it, and the
    // lesson goes on when there was time to read it.
    {
      const n = at('code'), view = () => drawn.at(-1)
      lessonGo(n)
      view().hidden = 2
      lessonSpoken(P.n, P.token)
      assert.equal(P.wait, 'guess')
      assert.match($('lsHint').textContent, /^Guess the new values/)
      assert.equal($('lsGo').textContent, 'Show them')
      fire()
      assert.equal(P.n, n)
      view().hidden = 1 // a click in the picture
      view().options.revealed()
      assert.equal(P.wait, 'guess', 'another one is left')
      key(' ')
      assert.equal(view().hidden, 0)
      assert.deepEqual([P.n, P.wait, $('lsHint').textContent], [n, '', ''], 'first it can be read')
      fire()
      assert.equal(P.n, n + 1)

      // Asked for while the voice still speaks: nothing is left to wait for.
      lessonGo(n)
      view().options.revealed()
      assert.equal(P.n, n)
      lessonSpoken(P.n, P.token)
      assert.equal(P.wait, '')

      // Without sound the first press shows it and the second goes on.
      key('m')
      lessonGo(n)
      view().hidden = 1
      key(' ')
      fire()
      assert.deepEqual([P.n, view().hidden], [n, 0])
      key(' ')
      assert.equal(P.n, n + 1)
      key('m')
    }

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
    var next = book.code ? { ...planned[1], id: 'c1p2', title: 'Part two' } : planned[2]
    lessonIndex({ version: 1, plan: [...planned.slice(0, 2), next], ready: L.index.ready })
    lessonGo(flat.length - 1)
    lessonStep(1)
    assert.equal(L.play.ended, true)
    const mine = JSON.parse(ops('save').at(-1).value).lessons.c1p1
    assert.deepEqual([mine.done, mine.scene, mine.step], [true, 0, 0])
    assert.match($('lsStage').innerHTML, /Lesson complete/)
    assert.match($('lsStage').innerHTML, /Check coverage/)
    assert.ok($('lsStage').innerHTML.includes("createLessons(['" + next.id + "'])"))
    assert.match($('lsStage').innerHTML, /9 of 9 (scenes found in the book|code references found) · covers 1 of 1 sections/)
    assert.match($('lsStage').innerHTML, /Back to listening/)
    lessonStep(-1)
    assert.deepEqual([L.play.ended, L.play.n], [false, flat.length - 1])
    closePanel()
    assert.equal(L.play, null)
    S.i = C[1].at
    assert.match(lessonOffer()[0], /Continue the animated lesson · 1 min left/, 'one step back from the end is where it opens')
    Object.assign(S.lessons.c1p1, { scene: 0, step: 0 })
    assert.match(lessonOffer()[0], /Watch the lesson again · \\d+ min$/)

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
    await walkthrough()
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
