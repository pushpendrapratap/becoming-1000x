// What to do now: the next step, the course at a glance, and the listening plan that starts again from today.
//   node tests/js/today.test.js EDITION_FOLDER
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { loadEdition } = require('./load-edition')
const folder = process.argv[2]
const isCode = loadEdition(folder).run('!!book.code')
const made = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-today-'))
process.on('exit', () => fs.rmSync(made, { recursive: true }))

/** A made-up book with `chapters` chapters, each of two passages and a test. `minutes` is its length. */
function madeUpBook(chapters, minutes) {
  const place = fs.mkdtempSync(path.join(made, 'book-'))
  const items = [{ p: 1, ch: 0, sec: 'Opening', t: 'Welcome.', w: 12, id: 'opening' }],
    parts = [{ name: 'Introduction', page: 1, at: 0 }],
    spoken = Math.round((minutes * 145) / (2 * chapters)) // words in each passage
  for (let ch = 1; ch <= chapters; ch++) {
    parts.push({ name: 'Part ' + ch, page: ch, at: items.length })
    for (const k of [1, 2]) items.push({ p: ch, ch, sec: 'Section', t: 'Text.', w: spoken, id: 't' + ch + k })
    items.push({ p: ch, ch, sec: 'Section', t: 'Time for a field test.', w: 8, id: 'q' + ch, quiz: true })
  }
  const all = (entry) => [null, ...Array.from({ length: chapters + 1 }, entry)]
  const data = {
    book: { title: 'Made up', author: '', pages: chapters, chapters: parts, items },
    pageText: ['', ...parts.slice(1).map((part) => part.name)],
    tests: all(() => [0, 1, 2, 3].map((k) => [1, 'Question ' + k + '?', 'Because.', ...(k < 3 ? ['right', 'wrong', 'worse'] : [])])),
    rubrics: all(() => [0, 1, 2, 3].map((k) => ['Idea ' + k, 'Criterion ' + k, 'Prompt ' + k, 1])),
    repairs: all(() => [0, 1, 2].map((k) => ['Prompt ' + k, 'Criterion ' + k])),
    caseBank: all(() => Array.from({ length: 7 }, () => ['good', 'bad', 'why', 'misconception'])),
  }
  const files = { book: 'book', pageText: 'pages', tests: 'tests', rubrics: 'rubrics', repairs: 'repairs', caseBank: 'cases' }
  for (const [name, file] of Object.entries(files))
    fs.writeFileSync(path.join(place, file + '.js'), 'const ' + name + '=' + JSON.stringify(data[name]))
  fs.copyFileSync(path.join(__dirname, '../../reader/edition.html'), path.join(place, 'index.html'))
  return place
}

// Lessons for a made-up book: lessons({ 1: 2, 2: 1 }) gives chapter 1 an overview with two deep dives and
// chapter 2 a single lesson. walkthrough([...]) lists the chapters of a repository's walkthrough instead.
const COURSE = `
  const ready = (title, more) => ({ title, minutes: 10, scenes: 10, steps: 30, checked: [1, 1], ...more })
  function lessons(chapters, more = {}) {
    const plan = [], made = {}
    for (const [ch, parts] of Object.entries(chapters)) {
      const { at, name } = C[ch], length = Math.max(1, Math.floor((end(+ch) - at) / parts))
      for (let part = 1; part <= parts; part++) {
        const id = 'c' + ch + 'p' + part, from = at + length * (part - 1)
        plan.push({ id, ch: +ch, part, parts, title: name, from, to: part === parts ? end(+ch) : from + length, words: 9 })
        made[id] = ready((parts > 1 ? 'Dive ' + part + ' of ' : 'Lesson ') + ch, { ch: +ch })
      }
      if (parts > 1) made['c' + ch + 'p0'] = ready('Lesson ' + ch, { ch: +ch })
    }
    lessonIndex({ version: 1, plan, ready: { ...made, ...more } })
  }
  const watched = (...ids) => { for (const id of ids) S.lessons[id] = { scene: 0, step: 0, done: true, picks: {} } }
  const hear = (ch, share = 1) => { const at = C[ch].at, to = end(ch); for (let i = at; i < at + (to - at) * share; i++) S.seen[i] = true }
  /** The first offer and the two others: what they say, and what they do. */
  const offers = () => [...shown().matchAll(/<button class="(?:solid td-go|td-other)" onclick="([^"]*)"/g)].map((m) => m[1].replaceAll('&quot;', '"'))
  const main = () => words().slice(0, words().indexOf('Your course'))
  const tile = (n) => shown().match(new RegExp('<button class="td-tile[^>]*aria-label="' + n + '[ ,.·][^"]*"'))?.[0]
  const marks = (n) => tile(n)?.match(/aria-label="[^"]*?\\. ([^"]*)"/)[1]
`

// Each check gets a fresh page. Saved progress goes through JSON, as it does in the app.
async function check(name, code, { edition = folder, state } = {}) {
  try {
    const { run } = loadEdition(edition, state && structuredClone(state))
    run(`
      const same = (a, b, ...message) => assert.equal(JSON.stringify(a), JSON.stringify(b), ...message)
      const shown = () => $('panel').innerHTML
      const saved = () => sent.filter((message) => message.op === 'save').at(-1)?.value ?? ''
      const words = () => shown().replace(/<[^>]+>/g, ' ').replace(/&nbsp;|×|\\s+/g, ' ').replace(/ +/g, ' ')
    `)
    const result = await run('(async () => {' + code + '})()')
    console.log('PASS ' + name)
    return result && JSON.parse(result)
  } catch (error) {
    console.error('FAIL ' + name + '\n' + error.stack)
    process.exitCode = 1
  }
}

async function main() {
  // ---- The listening plan. Repositories have a plan without dates.

  if (!isCode)
    for (const [minutes, each] of [[420, '71 min'], [1260, '3 h 11 min']])
      await check(
        'an overdue listening plan starts again from today, with sittings of ' + each,
        `
        assert.equal(dayCount, 7)
        S.rate = 1
        const plan = (elapsed, heard = 0) => {
          S.start = today() - elapsed
          S.seen = {}
          for (let i = 0; i < days[heard]; i++) S.seen[i] = true
          week()
          closePanel()
          return words()
        }
        // On time, or ahead: what is left is divided by the days that are left.
        assert.match(plan(0), /plan ${each} per day over 7 days remaining/)
        assert.match(plan(1, 4), /min per day over 6 days remaining/)
        // Behind, no day gets more than its share. The last planned day used to get the whole book.
        for (const elapsed of [1, 6, 7, 400]) {
          assert.match(plan(elapsed), /plan 7 sittings left, about ${each} each, allowing/, elapsed + ' days')
          assert.doesNotMatch(words(), /per day|remaining/)
        }
        assert.match(plan(400, 6), /plan 1 sitting left, about .* min, allowing/)
        assert.match(plan(400, 7), /All passages complete/)
      `,
        { edition: madeUpBook(14, minutes) },
      )

  // ---- The next step

  if (!isCode) {
    const book = madeUpBook(5, 250) // five chapters of 50 minutes
    await check(
      'the next step follows the chapter: watch, try, listen, explain, and then the next chapter',
      COURSE + `
      S.rate = 1
      lessons({ 1: 3, 2: 1, 3: 1 })
      Object.assign(L.index.ready.c1p0, { discovery: true, discoveryId: 'a'.repeat(24) })
      Today.open()
      assert.match(main(), /Chapter 1 · Watch Lesson 1 .*10 min/)
      same(offers(), ["watchLesson('c1p0')", "Discovery.tutor('c1p0')", 'jump(1,true)'])
      watched('c1p0')
      Today.open()
      assert.match(main(), /Chapter 1 · Try it Lesson 1/)
      same(offers()[0], "Discovery.tutor('c1p0')")
      S.discovery = { version: 1, records: { ['g' + 'a'.repeat(24)]: { prediction: 1, reason: { completed: true } } } }
      Today.open()
      assert.match(main(), /Chapter 1 · Listen Part 1 .*50 min/)
      same(offers(), ['jump(1,true)', 'test(1)', "watchLesson('c2p1')"])
      hear(1, 0.9)
      S.discovery.records = {}
      S.discovery.records['g' + 'a'.repeat(24)] = { prediction: 1, deferred: true, studied: today() }
      Today.open()
      assert.match(main(), /Chapter 1 · Explain/)
      same(offers().slice(0, 2), ["Recall.sentence('c1p0')", 'test(1)'])
      S.lessons.c1p0.reason = { completed: true }
      Today.open()
      assert.match(main(), /Chapter 2 · Watch Lesson 2/)
      // Chapter 4 has no lesson: listening comes first, and the test takes the place of the sentence.
      watched('c3p1', 'c2p1')
      for (const ch of [2, 3]) { hear(ch); S.lessons['c' + ch + 'p1'].reason = { completed: true } }
      Today.open()
      assert.match(main(), /Chapter 4 · Listen Part 4/)
      hear(4)
      Today.open()
      same(offers()[0], 'test(4)')
      assert.match(main(), /Chapter 4 · Test .*[Ff]our questions/)
      // Heard from beginning to end, a chapter does not have to be watched as well.
      S.i = C[5].at
      L.index.plan.push({ id: 'c5p1', ch: 5, part: 1, parts: 1, title: 'Part 5', from: C[5].at, to: end(5) })
      L.index.ready.c5p1 = ready('Lesson 5', { ch: 5 })
      lessonIndex(L.index)
      Today.open()
      same(offers()[0], "watchLesson('c5p1')")
      hear(5)
      Today.open()
      same(offers().slice(0, 2), ["Recall.sentence('c5p1')", 'test(5)'])
    `,
      { edition: book },
    )

    await check(
      'a part of a chapter that was watched is not offered again while the other parts are not written',
      COURSE + `
      S.rate = 1
      lessons({ 1: 5, 2: 1 })
      const { c2p1 } = L.index.ready
      L.index.ready = { c1p1: ready('The first part', { ch: 1, discovery: true, discoveryId: 'a'.repeat(24) }), c2p1 }
      lessonIndex(L.index)
      Today.open()
      same(offers()[0], "watchLesson('c1p1')")
      watched('c1p1')
      Today.open()
      assert.match(main(), /Chapter 1 · Try it The first part/)
      same(offers(), ["Discovery.tutor('c1p1')", 'jump(1,true)', "watchLesson('c2p1')"])
      // On the page of the chapter it can be watched again, but that is not the next step there either.
      Today.chapter(1)
      const button = (words) => shown().match(new RegExp('<button class="([a-z]+)"[^>]*>' + words))?.[1]
      same([button('Watch again'), button('Try it')], ['ghost', 'solid'])
      // The next part is offered as soon as it is there.
      L.index.ready.c1p2 = ready('The second part', { ch: 1 })
      lessonIndex(L.index)
      Today.open()
      assert.match(main(), /Chapter 1 · Watch The second part/)
      same(offers()[0], "watchLesson('c1p2')")
    `,
      { edition: book },
    )

    await check(
      'the exercise made from the text of a chapter is offered after the chapter, or after its lesson',
      COURSE + `
      const asked = []
      Discovery.local = (ch) => { asked.push(ch); return { key: 'c' + ch + '-77', open() {} } }
      Today.open()
      same(offers().slice(0, 2), ['jump(1,true)', 'Discovery.local(1).open()'])
      // Building an exercise takes a moment, so a course does not have them all built for one look.
      assert.ok(asked.every((ch) => ch < 4), String(asked))
      lessons({ 1: 1 })
      watched('c1p1')
      Today.open()
      same(offers().slice(0, 2), ['Discovery.local(1).open()', 'jump(1,true)'])
      S.discovery = { version: 1, records: { 'c1-77': { prediction: 2 } } }
      Today.open()
      same(offers()[0], 'jump(1,true)')
      chapter(1)
      assert.match(shown(), /onclick="Discovery.local\\(1\\).open\\(\\)">Practice</)
    `,
      { edition: book },
    )

    await check(
      'a lesson or test left in the middle comes first, then a warm-up, and a few questions only second',
      COURSE + `
      S.rate = 2
      lessons({ 1: 1, 2: 1, 3: 1 })
      watched('c1p1')
      S.lessons.c2p1 = { scene: 4, step: 1, done: false, picks: {} }
      const due = (count) => { S.cards = {}; for (let n = 0; n < count; n++) S.cards[1 + (n >> 2) + '-' + (n % 3)] = { level: 1, due: today() } }
      due(6)
      Today.open()
      assert.match(main(), /Go on where you stopped Lesson 2 Scene 5 of 10\\. Continue · 3 min left/)
      same(offers().slice(0, 2), ["watchLesson('c2p1')", 'Recall.open()'])
      S.lessons.c2p1.done = true   // watched before, and looked at again
      Today.open()
      assert.match(main(), /Warm up .*questions/)
      same(offers()[0], 'Recall.open()')
      due(3)
      Today.open()
      assert.match(main(), /Chapter 2 · Listen/)
      same(offers()[1], 'Recall.open()')
      S.tests[2] = [{ ok: true }, { ok: false }]
      Today.open()
      assert.match(main(), /Go on where you stopped .*Chapter 2.*2 of 4 questions/)
      same(offers()[0], 'test(2)')
      // A test that was given up two chapters ago is not brought up every day.
      S.tests = { 1: [{ ok: true }] }
      due(0)
      Today.open()
      assert.match(main(), /Chapter 2 · Listen/)
    `,
      { edition: book },
    )

    await check(
      'the current chapter is that of the audio or of the newest lesson, whichever is further on',
      COURSE + `
      lessons({ 1: 1, 2: 1, 3: 1, 4: 1 })
      S.i = C[3].at
      Today.open()
      assert.match(main(), /Chapter 3 · Watch/)
      watched('c3p1', 'c4p1')
      S.lessons.c1p1 = { scene: 0, step: 0, done: false, picks: {} }   // opened and closed again
      Today.open()
      assert.match(main(), /Chapter 4 · Listen/)
      assert.match(tile(4), /td-tile here/)
      assert.match(tile(4), /You are here/)
      assert.doesNotMatch(tile(3), /here/)
    `,
      { edition: book },
    )

    await check(
      'every chapter shows what it has been through, and only what really happened',
      COURSE + `
      lessons({ 1: 2, 2: 1, 3: 1 })
      const at = (n) => { Today.open(); return marks(n) }
      assert.equal(at(1), 'You are here. Not seen, tried, explained or remembered yet.')
      hear(1, 0.3) // one of its two passages
      assert.match(at(1), /Not seen/)
      hear(1, 1)
      assert.equal(at(1), 'You are here. Seen. Not tried, explained or remembered yet.')
      S.seen = {}
      watched('c1p1')      // one of two deep dives is not the chapter
      assert.match(at(1), /Not seen/)
      watched('c1p2')
      assert.match(at(1), /Seen/)
      S.lessons.c1p2.picks = { 3: 0 }
      assert.match(at(1), /Seen, tried\\. Not explained or remembered yet/)
      S.tests[2] = [{ ok: true }]
      S.cards['2-0'] = { level: 1, due: today() + 3 }
      assert.match(at(2), /^Tried\\. Not seen, explained or remembered yet/)
      S.tests[2] = [0, 1, 2, 3].map((k) => ({ ok: k < 3 }))
      assert.doesNotMatch(at(2), /Explained/, 'the explanation was put off')
      S.tests[2][3] = { ok: true, offline: true } // chosen in an offline case, and not told
      Today.open()
      assert.match(at(2), /^Tried\\. Not seen, explained or remembered yet/)
      S.tests[2][3] = { ok: true }
      S.cards['2-0'].level = 2
      assert.match(at(2), /^Tried, explained\\. Not seen or remembered yet/)
      S.cards['2-0'].level = 3 // right after seven days
      assert.match(at(2), /^Tried, explained, remembered\\. Not seen yet/)
      hear(2)
      assert.equal(at(2), 'Seen, tried, explained and remembered.')
      S.discovery = { version: 1, records: { 'c3-123': { prediction: 0 } } }
      assert.match(at(3), /^Tried\\./)
      S.discovery.records['c3-123'].reason = { completed: true }
      assert.match(at(3), /^Tried, explained\\./)
      S.discovery = { version: 9, records: 'unknown' }
      assert.match(at(3), /^Not seen, tried/)
      for (const word of ['Seen', 'Tried', 'Explained', 'Remembered']) assert.match(words(), new RegExp('Your course.*' + word))
    `,
      { edition: book },
    )

    await check(
      'when everything has been done Today says so, after the final review',
      COURSE + `
      for (let ch = 0; ch < C.length; ch++) hear(ch)
      for (let ch = 1; ch < finalTest; ch++) S.tests[ch] = tests[ch].map(() => ({ ok: true }))
      Today.open()
      same(offers()[0], 'test(finalTest)')
      S.tests[finalTest] = tests[finalTest].map(() => ({ ok: true }))
      Today.open()
      assert.match(main(), /You have been through everything/)
      assert.equal(offers().filter((act) => /undefined|NaN/.test(act)).length, 0)
    `,
      { edition: book },
    )

    for (const [name, edition] of [['a book of one chapter', madeUpBook(1, 3)], ['a book of 90 chapters', madeUpBook(90, 3000)]])
      await check(
        name + ' has a next step and a plan, also without lessons and with an older app',
        COURSE + `
        assert.equal(L.index, null)
        Today.open()
        assert.match(main(), /Chapter 1 · Listen Part 1/)
        same(offers()[0], 'jump(1,true)')
        assert.equal((shown().match(/class="td-tile[ "]/g) || []).length, lastChapter)
        assert.match(shown(), /onclick="week\\(\\)">Listening plan/)
        assert.doesNotMatch(words(), /undefined|NaN|null/)
        window.Discovery = undefined
        Today.open()
        for (let ch = 1; ch < finalTest; ch++) { chapter(ch); assert.doesNotMatch(words(), /undefined|NaN|null/) }
      `,
        { edition },
      )

    // ---- Opening by itself

    await check(
      'Today opens by itself once on a new day, and never over something else',
      COURSE + `
      const day = today()
      const day0 = (state) => { Object.assign(S, { opened: undefined, start: null }, state); gen = 0; if (dlg.open) closePanel(); gen = 0; $('panel').innerHTML = '' }
      const opens = () => { Today.arrive(true); return !!dlg.open && L.view === 'today' }
      const writes = () => sent.filter((message) => message.op === 'save').length

      // A progress file from before this existed, and somebody who never pressed play: nothing opens, nothing is written.
      day0({})
      let before = writes()
      assert.equal(opens(), false)
      assert.equal(writes(), before)
      assert.equal(S.opened, day)

      day0({ start: day })
      assert.equal(opens(), false, 'the first day')
      day0({ start: day - 1 })
      assert.equal(opens(), true)
      assert.match(saved(), /opened/)
      closePanel()
      assert.equal(opens(), false, 'once a day')
      day0({ opened: day - 1 })
      assert.equal(opens(), true)
      day0({ opened: day + 3 })
      assert.equal(opens(), false, 'the clock was set back')

      for (const [what, set, undo] of [
        ['an unreadable progress file', () => (window.progressUnreadable = true), () => (window.progressUnreadable = false)],
        ['a new import', () => (window.newPDF = true), () => (window.newPDF = false)],
        ['a shared link', () => jump(3), () => {}],
        ['another panel', () => settings(), () => {}],
        ['narration', () => (playing = true), () => (playing = false)],
      ]) {
        day0({ opened: day - 2 })
        set()
        const panel = $('panel').innerHTML
        Today.arrive(true)
        assert.equal(L.view === 'today', false, what)
        assert.equal($('panel').innerHTML, panel, what)
        undo()
      }
      // The window stayed open over night. Coming back to it is a new day too.
      day0({ opened: day - 1 })
      jump(3)
      Today.arrive()
      assert.equal(L.view, 'today')
    `,
      { edition: book },
    )

    await check(
      'after an absence Today says welcome back with the number of questions it asks',
      COURSE + `
      for (const key of ['1-0', '1-1', '1-2', '2-0', '2-1']) S.cards[key] = { level: 1, due: today() - 20 }
      S.opened = today() - 20
      gen = 0
      Today.arrive(true)
      assert.match(main(), /Welcome back 5 questions bring the most important ideas back/)
      assert.doesNotMatch(words(), /overdue|streak|missed|behind|late/i)
    `,
      { edition: book },
    )

    await check(
      'Space and Escape go straight back, and Return takes the first offer',
      COURSE + `
      const press = (key, target = null) => Today.key({ key, target, preventDefault() {} })
      Today.open()
      assert.equal(press(' '), true)
      assert.equal(dlg.open, false)
      assert.equal(press(' '), false, 'not while it is closed')
      Today.open()
      let went = ''
      $('panel').querySelector = (selector) => selector === '.td-go' ? { click: () => (went = offers()[0]) } : null
      assert.equal(press('Enter', { closest: () => ({}) }), false, 'a focused button is pressed by the browser')
      assert.equal(press('Enter'), true)
      assert.equal(went, 'jump(1,true)')
      settings()
      assert.equal(press(' '), false)
    `,
      { edition: book },
    )

    await check(
      'a chapter shows its four steps with what can be done now',
      COURSE + `
      S.rate = 1
      lessons({ 1: 2, 2: 1 })
      hear(1, 0.3) // one of its two passages
      chapter(1)
      assert.match(words(), /Seen .*49% heard.*Watch · 10 min.*Listen · 25 min/)
      assert.match(words(), /Explained .*One sentence.*Chapter test/)
      assert.match(words(), /Remembered .*Its questions come back here/)
      assert.match(words(), /Sections/)
      S.lessons.c1p0 = { scene: 2, step: 0, done: false, picks: {} }
      S.cards['1-0'] = { level: 3, due: today() + 4 }
      S.tests[1] = [{ ok: true }]
      chapter(1)
      assert.match(words(), /Continue · 8 min/)
      assert.match(words(), /Resume test/)
      assert.match(words(), /Remembered 1 question, back in 4 days Ask me now/)
      assert.match(shown(), /onclick="Recall.open\\(1\\)"/)
      const acts = [...shown().matchAll(/onclick="([^"]*)"/g)].map((m) => m[1])
      assert.ok(acts.includes("watchLesson('c1p0')") && acts.includes('test(1)') && acts.includes("Recall.sentence('c1p0')"))
    `,
      { edition: book },
    )
  }

  await check(
    'the header button opens Today, in old editions too, and the plan stays one click away',
    `
    assert.equal($('week').innerHTML.includes('<b>'), true)
    $('week').onclick()
    assert.equal(L.view, 'today')
    assert.match(shown(), /onclick="week\\(\\)"/)
    week()
    assert.match(words(), /Listening plan/)
  `,
  )

  if (isCode)
    await check(
      'a repository shows the chapters of its walkthrough, and the chapters of the tour without one',
      `
      const ready = (title) => ({ title, minutes: 10, scenes: 10, steps: 30, checked: [1, 1] })
      Today.open()
      assert.equal((shown().match(/class="td-tile[ "]/g) || []).length, lastChapter)
      assert.match(words(), /Chapter 1 · Listen/)
      const list = [['w0', 'picture', 'The big picture'], ['w1', 'journey', 'A request'], ['w2', 'part', 'Engine, part 1 of 2'], ['w3', 'part', 'Engine, part 2 of 2']]
      lessonIndex({ version: 1, plan: [], ready: Object.fromEntries(list.slice(0, 3).map(([id, , title]) => [id, ready(title)])),
        walk: { depth: 'thorough', by: 'Claude', chapters: list.map(([id, kind, title]) => ({ id, kind, title })) } })
      S.lessons.w0 = { scene: 0, step: 0, done: true, picks: { 3: 1 } }
      Today.open()
      assert.equal((shown().match(/class="td-tile[ "]/g) || []).length, 4)
      assert.match(words(), /Explain/)
      assert.match(shown(), /onclick="Recall.sentence\\('w0'\\)"/)
      assert.match(shown(), /onclick="watchLesson\\('w1'\\)"/)
      assert.match(shown(), /aria-label="1, The big picture\\. You are here\\. Seen, tried\\. Not explained or remembered yet\\."/)
      Today.chapter('w0')
      assert.match(words(), /The big picture.*Seen.*Watch again · .*Explained.*One sentence.*Remembered/)
      assert.doesNotMatch(words(), /Listen|Chapter test|undefined|NaN/)
      Today.chapter('w3')
      assert.match(words(), /Engine, part 2 of 2.*not written yet/i)
      assert.doesNotMatch(shown(), /watchLesson\\('w3'/)

      // A long walkthrough is shown part by part, where a chapter needs only its number.
      const parts = [['a', 'Engine'], ['b', 'Everything else']]
      const long = [list[0], list[1], ...Array.from({ length: 24 }, (_, n) => ['w' + (n + 2), 'part', 'Engine, part ' + (n + 1) + ' of 24', 'a']), ['w26', 'part', 'Everything else', 'b']]
      lessonIndex({ version: 1, plan: [], ready: Object.fromEntries(long.map(([id, , title]) => [id, ready(title)])),
        walk: { depth: 'thorough', by: 'Claude', parts: parts.map(([k, name]) => ({ k, name })),
          chapters: long.map(([id, kind, title, part]) => ({ id, kind, title, part })) } })
      Today.open()
      same([...shown().matchAll(/<h4>([^<]*)</g)].map((m) => m[1]), ['The whole project', 'From start to end', 'Engine', 'Everything else'])
      assert.equal((shown().match(/class="td-tile[ "]/g) || []).length, 27)
      assert.match(shown(), /aria-label="26, Engine, part 24 of 24\\. [^"]*" title="Engine, part 24 of 24"><b>24<\\/b>/)
    `,
    )
}
main()
