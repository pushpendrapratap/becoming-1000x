// Imports as the page shows them: while one runs, when it read the book badly, and when files of an
// edition are missing.
//   node tests/js/import-problems.test.js EDITION_FOLDER
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const assert = require('node:assert/strict')
const { loadEdition } = require('./load-edition')

const edition = process.argv[2]
const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-problems-'))

// ---- The start page, which no book is open on. Only a book has questions that text recall can replace.
{
  const html = fs.readFileSync(path.join(__dirname, '../../reader/welcome.html'), 'utf8'),
    elements = {},
    element = () => ({ setAttribute() {}, removeAttribute() {}, firstChild: { style: {} } }),
    page = vm.createContext({ document: { getElementById: (id) => (elements[id] ??= element()) }, window: {} })
  vm.runInContext(html.match(/<script>([^]*?)<\/script>/)[1] + '\nwindow.importing = importing', page)
  const offers = (...given) => (page.window.importing('Reading…', ...given), !elements.quick.hidden)
  assert.deepEqual([offers('book'), offers(), offers('repository'), offers()], [true, true, false, false])
  // An app that was built before this page says only whether it is a repository.
  assert.deepEqual([offers(false), offers(true)], [true, false])
}

// ---- While an import runs
loadEdition(edition).run(`
  const find = document.getElementById
  document.getElementById = (id) =>
    id === 'importStatus' && !find('panel').innerHTML?.includes(id) ? null : find(id)
  const cancelled = () => sent.filter((message) => message.op === 'cancelOral').length
  const shown = () => dlg.open && $('importStatus')?.textContent

  // The panel covers the recording controls, so it stops a recording. Its later messages do not, because
  // by then another answer may be under way.
  for (const status of ['Opening PDF…', 'Reading page 5 of 300']) {
    oralBusy = true
    importing(status, 'book')
    assert.equal(shown(), status)
    assert.equal(cancelled(), 1, status)
  }
  assert.match($('panel').innerHTML, /listening plan.*text recall.*Cancel import/)

  // Whatever you open meanwhile stays, and you are told once how to see the import.
  test(1)
  const testPanel = $('panel').innerHTML
  oralBusy = true
  const before = cancelled()
  importing('Reading page 10 of 300', 'book')
  assert.equal($('panel').innerHTML, testPanel, 'a test stays open')
  assert.equal(cancelled(), before, 'and its recording goes on')
  assert.match($('toast').textContent, /⌘O/)
  toast('')
  importing('Reading page 15 of 300', 'book')
  assert.equal($('toast').textContent, '')
  oralBusy = false
  closePanel()
  S.voice = 'system'
  jump(0, true)
  importing('Building field test 3 of 13', 'book')
  assert.ok(playing && !dlg.open, 'listening goes on')

  // ⌘O asks for it. The app names no kind of source then.
  importing('Building field test 3 of 13')
  assert.equal(shown(), 'Building field test 3 of 13')
  assert.match($('panel').innerHTML, /listening plan/)
  closePanel()
  importing('Building field test 4 of 13')
  assert.ok(dlg.open, 'also when nothing else was open since it was closed')
  closePanel()

  importing('Reading repository…', 'repository')
  assert.match($('panel').innerHTML, /source tour.*Cancel import/)
  assert.doesNotMatch($('panel').innerHTML, /text recall/)
  // Before its sheet opens, src/RepositoryOptions.swift looks at the branches. That can take a while.
  closePanel()
  importing('Reading repository branches…', 'repository')
  assert.equal(shown(), 'Reading repository branches…')
  closePanel()
  importing('Indexing file 200…', 'repository')
  assert.ok(!dlg.open)
  importing('Indexing file 200…')
  assert.match($('panel').innerHTML, /source tour/, 'it is still a repository')
  closePanel()

  // An app that was built before this page says only whether it is a repository. So it is between an update
  // and the next build.
  importing('Opening PDF…', false)
  assert.match($('panel').innerHTML, /listening plan.*text recall/)
  closePanel()
  importing('Opening PDF…', true)
  assert.match($('panel').innerHTML, /source tour/)
  closePanel()
  importing('Indexing file 200…')
  assert.match($('panel').innerHTML, /source tour/)
  closePanel()

  // ---- Better questions for a book that an older version imported
  const offer = () => {
    tab = 2
    draw()
    return $('list').innerHTML.match(/Write better questions<small>([^<]+)/)?.[1]
  }
  const everyTest = tests.length - 1
  assert.equal(offer(), undefined, 'this book has the newest questions')
  delete book.questionRules
  assert.equal(offer(), undefined, 'an app that cannot write them does not offer it')
  window.canRewriteQuestions = true
  assert.equal(offer(), 'For the ' + everyTest + ' tests you haven’t begun')
  // Those with an answer, an explanation or a review card stay as they are.
  const saved = JSON.stringify(S)
  S.tests = { 1: [{ ok: true }], 2: [] }
  assert.equal(openTests().length, everyTest - 1)
  S.tests = {}
  S.retakes = { 1: [] }
  S.oral = { '1-3': { stage: 'initial' } }
  S.cards = { '2-0': { level: 0, due: 1 }, '2-1': { level: 0, due: 1 } }
  assert.equal(openTests().length, everyTest - 2)
  assert.equal(offer(), 'For the ' + (everyTest - 2 === 1 ? 'test' : everyTest - 2 + ' tests') + ' you haven’t begun')
  for (let ch = 1; ch <= everyTest; ch++) S.cards[ch + '-0'] = { level: 0, due: 1 }
  assert.equal(offer(), undefined, 'nothing could change')
  Object.assign(S, { tests: {}, retakes: {}, oral: {}, cards: {} })
  // A chapter that is only a title has nothing to quote. rewrite_tests.py leaves it out as well.
  const spoken = A.filter(({ ch }) => ch === 1),
    written = spoken.map(({ t }) => t)
  spoken.forEach((item, i) => (item.t = i ? '' : 'Part two. The bees of the harbour'))
  assert.deepEqual(openTests(), [...tests.keys()].slice(2))
  spoken[0].t = '蜂群在冬天聚成一团，靠颤动翅膀取暖。'.repeat(5)
  assert.equal(openTests().length, everyTest, 'a language without spaces')
  spoken.forEach((item, i) => (item.t = written[i]))
  assert.equal(openTests().length, everyTest)

  // Without a tutor this Mac writes them, and the panel says where better ones could come from.
  const asked = (label) => {
    sent.length = 0
    eval($('panel').innerHTML.match(new RegExp('onclick="([^"]+)"[^>]*>' + label + '<'))[1])
    return sent.find((message) => message.op === 'rewriteQuestions')
  }
  betterQuestions()
  assert.match($('panel').innerHTML, new RegExp(everyTest + ' tests have no answer yet'))
  assert.match($('panel').innerHTML, /An earlier version of Cadence wrote/)
  assert.match($('panel').innerHTML, /tutorSettings/)
  assert.deepEqual(asked('Let this Mac write them'), { op: 'rewriteQuestions' })
  importing('Reading the questions…', 'questions')
  assert.equal(shown(), 'Reading the questions…')
  assert.match($('panel').innerHTML, /Writing better questions.*go on reading.*text recall.*>Stop</)
  closePanel()
  importNoted = false
  importing('Writing new questions for test 1 of ' + everyTest, 'questions')
  assert.ok(!dlg.open)
  assert.match($('toast').textContent, /^The questions are still being written.*⌘O/)

  // A tutor writes better ones for every book, and its name on the panel says who gets the text.
  closePanel()
  const panelWith = (part) => $('panel').innerHTML.includes(part)
  book.questionRules = 1
  assert.equal(offer(), undefined)
  updateTutor('Claude')
  assert.match($('list').innerHTML, /Write better questions/, 'the list that is open changes with the tutor')
  assert.equal(offer(), 'For the ' + everyTest + ' tests you haven’t begun', 'also for the newest questions of this Mac')
  book.generated[0] = 'ChatGPT'
  assert.deepEqual(openTests(), [...tests.keys()].slice(2), 'but not in place of those of a tutor')
  betterQuestions()
  assert.match($('panel').innerHTML, /sent to Claude\. This uses your plan/)
  assert.ok(!panelWith('this Mac write them') && !panelWith('tutorSettings'))
  L.index = { field: { k: 'general' }, fields: [['general', 'General', ''], ['medicine', 'Medicine', '']] }
  window.canChooseField = true
  S.field = 'medicine'
  assert.deepEqual(asked('Let Claude write them'), { op: 'rewriteQuestions', tutor: 'Claude', field: 'medicine' })
  importing('Reading the questions…', 'tests')
  assert.match($('panel').innerHTML, /tutor writes the tests.*finished tests are kept.*>Stop</)
  assert.ok(!panelWith('text recall'))
  // After Stop the program still says what it has finished. That is no news of ongoing work.
  toast('')
  importNoted = false
  eval($('panel').innerHTML.match(/onclick="([^"]+)"[^>]*>Stop</)[1])
  closePanel()
  importing('2 tests have new questions from Claude. The others stay as they are.', 'tests')
  assert.equal($('toast').textContent, '')
  // A test that one begins has the same offer, until the first answer.
  const offersMore = (key) => {
    session = { keys: [key], index: 0, ch: 2 }
    question()
    return $('panel').innerHTML.match(/onclick="([^"]+)">Get better questions</)?.[1]
  }
  assert.ok(!offersMore('1-0'), 'a tutor wrote this one')
  eval(offersMore('2-0'))
  assert.match($('panel').innerHTML, /sent to Claude.*onclick="test.2."[^>]*>Not now</)
  S.tests[2] = [{ ok: true }]
  assert.ok(!offersMore('2-1'))
  delete S.tests[2]
  closePanel()
  // Apple Intelligence can be asked again when it gave no answer, with or without a tutor.
  book.questionRules = 0
  betterQuestions()
  assert.match($('panel').innerHTML, /did not answer about every chapter/)
  assert.ok(panelWith('Let Claude write them') && panelWith('Let this Mac write them'))
  // Another tutor was chosen in another window.
  $('panel').querySelector = (selector) => (selector === '#betterQuestions' ? {} : null)
  updateTutor('ChatGPT')
  $('panel').querySelector = () => null
  assert.match($('panel').innerHTML, /sent to ChatGPT/)
  updateTutor('')
  closePanel()
  book.generated[0] = true
  delete book.questionRules
  delete S.field

  // They take the place of the old ones in the open page. One that is on the screen is asked anew.
  const fresh = () => JSON.parse(JSON.stringify({ tests, rubrics, repairs, caseBank }))
  const banks = fresh()
  banks.tests[1][0][1] = 'Why do the workers never wait?'
  banks.rubrics[1][0][0] = 'A new idea'
  banks.repairs[1][0][0] = 'A new hint'
  banks.caseBank[1][3][0] = 'A new case'
  const queue = { tests, rubrics, repairs, caseBank }
  test(1)
  const find1 = $('panel').querySelector
  $('panel').querySelector = (selector) =>
    $('panel').innerHTML.includes(selector.replace(/^([.#])(.*)/, (_, sign, name) => (sign === '#' ? 'id="' : 'class="') + name + '"')) ? { style: {}, focus() {} } : null
  assert.doesNotMatch($('panel').innerHTML, /never wait/)
  const about = { generated: tests.slice(1).map(() => true), questionRules: 1 }
  newQuestions(banks, '3 tests have new questions.', about)
  assert.match($('panel').innerHTML, /never wait/)
  assert.equal($('toast').textContent, '3 tests have new questions.')
  for (const [name, rows] of Object.entries(queue)) assert.equal(JSON.stringify(rows), JSON.stringify(banks[name]), name)
  assert.equal(offer(), undefined, 'and the offer is gone')
  // A question says who wrote it.
  assert.match($('panel').innerHTML, /Made on this Mac · Check against PDF/)
  about.generated[0] = 'Claude'
  newQuestions(banks, '', about)
  assert.match($('panel').innerHTML, /Written by Claude · Check against PDF/)
  // An answered question stays on the screen until you go on.
  banks.tests[1][0][1] = 'Another one?'
  session.answered = true
  newQuestions(banks, '', about)
  assert.match($('panel').innerHTML, /never wait/)
  // Recall and the exercises have questions too. Those stay, although a test was open before.
  session.answered = false
  panel('Recall', '<div class="question">What is asked here?</div>')
  newQuestions(banks, '', about)
  assert.match($('panel').innerHTML, /What is asked here/)
  closePanel()
  $('panel').querySelector = find1
  // Nobody can ask about a page that only says "Part two", so its test is not counted.
  const allOpen = openTests(), texts = A.map((a) => a.t)
  A.forEach((a) => a.ch === 2 && !a.focus && !a.quiz && (a.t = '.'))
  assert.deepEqual(openTests(), allOpen.filter((ch) => ch !== 2))
  A.forEach((a, i) => (a.t = texts[i]))

  // The panel that waited for them is closed, or says why there are none.
  importing('Writing new questions for test 2 of 3')
  newQuestions(banks, 'One test has new questions.', about)
  assert.ok(!dlg.open)
  importing('Writing new questions for test 2 of 3')
  questionsFailed('The <b>disk</b> is full.')
  assert.match($('panel').innerHTML, /stay as they are.*The &lt;b&gt;disk&lt;.*is full/)
  closePanel()
  questionsFailed('The disk is full.')
  assert.ok(!dlg.open)
  assert.equal($('toast').textContent, 'No new questions. The disk is full.')
  Object.assign(S, JSON.parse(saved))

  // ---- A repository on GitHub
  const ask = (address) => {
    $('githubUrl').value = address
    $('urlError').textContent = ''
    sent.length = 0
    importGithub()
    return sent.find((message) => message.op === 'github')?.url ?? $('urlError').textContent
  }
  for (const address of [
    'https://github.com/owner/repo', 'http://github.com/owner/repo', ' github.com/owner/repo ',
    'www.github.com/owner/repo', 'https://www.GitHub.com/owner/repo',
  ])
    assert.equal(ask(address), 'https://github.com/owner/repo')
  assert.equal(ask('github.com/owner/repo/tree/dev'), 'https://github.com/owner/repo/tree/dev', 'names a branch')
  for (const address of ['', 'owner/repo', 'https://github.com/owner', 'https://github.com.example.com/a/b'])
    assert.match(ask(address), /^Enter a public/, address)
`)

try {
  for (const name of fs.readdirSync(edition))
    if (/\.(js|html)$/.test(name)) fs.copyFileSync(path.join(edition, name), path.join(copy, name))

  loadEdition(copy).run(`assert.ok(!$('modal').open)`)

  fs.appendFileSync(path.join(copy, 'book.js'), '\nbook.problems = ["Page <3> is unreadable."]\n')
  fs.appendFileSync(path.join(copy, 'book.js'), 'window.newPDF = true\n')
  loadEdition(copy).run(`
    assert.match($('panel').innerHTML, /Page &lt;3&gt; is unreadable/)
    assert.ok($('panel').innerHTML.includes("prepareBook('import')"))
    assert.notEqual(L.view, 'prepare', 'the warning comes first')
  `)
  fs.appendFileSync(path.join(copy, 'book.js'), 'window.newPDF = false\n')
  const { run, sent } = loadEdition(copy)
  assert.ok(!sent.some(m => m.op === 'save'), 'Opening a scan warning must preserve saved progress')
  run(`
    assert.ok($('modal').open)
    assert.match($('panel').innerHTML, /Page &lt;3&gt; is unreadable/)
    closePanel()
    assert.ok(!$('modal').open)
  `)

  // Calm about one or two pages, but not about more, or about the whole book.
  const notice = (...problems) => run('book.problems = ' + JSON.stringify(problems) + "; showProblems(); $('panel').innerHTML")
  const unreadable = 'Some text is unreadable on '
  const calm = /found no problems in the rest/
  const strong = /Some of this may sound wrong.*had trouble reading.*Another copy/
  assert.match(notice(unreadable + 'page 817.'), /One page may sound wrong/)
  assert.match(notice(unreadable + 'page 817.'), calm)
  assert.match(notice(unreadable + 'pages 3, 9.'), /Two pages may sound wrong/)
  assert.match(notice('No text was found on the scanned page 3.', unreadable + 'page 9.'), /Two pages/)
  assert.match(notice('No text was found on the scanned page 3.', unreadable + 'page 3.'), /One page/)
  for (const problems of [
    [unreadable + 'pages 1, 2, 3.'],
    [unreadable + 'pages 1, 2, 3, 4, 5, 6, 7, 8 and 5 more.'],
    ['About 40% of the passages break off in the middle of a sentence.'],
    ['Most of the text on pages 3, 4 is not read aloud, about 40% of the book.'],
    ['About 40% of the passages break off in the middle of a sentence.', unreadable + 'page 3.'],
  ]) {
    assert.match(notice(...problems), strong)
    assert.doesNotMatch(notice(...problems), calm)
  }

  // Not again once the listener has started.
  const state = run('JSON.parse(JSON.stringify({ ...S, seen: { 0: true } }))')
  loadEdition(copy, state).run(`assert.ok(!$('modal').open)`)

  // ---- A book that was made again, because its book.js was lost (start_over in edition.py)
  const bookFile = path.join(copy, 'book.js')
  const withProblems = fs.readFileSync(bookFile, 'utf8')
  fs.appendFileSync(bookFile, "\nbook.setAside = ['progress-2027-01-02-101530.json', 'lessons-<2>']\n")
  const again = loadEdition(copy)
  assert.ok(!again.sent.some((message) => message.op === 'save'))
  again.run(`
    assert.ok(dlg.open)
    assert.match($('panel').innerHTML, /book\\.js was missing.*beginning.*Nothing was deleted/)
    assert.match($('panel').innerHTML, /progress-2027-01-02-101530\\.json.*lessons-&lt;2&gt;.*showProgress/)
    assert.doesNotMatch($('panel').innerHTML, /is unreadable/, 'one message at a time')
    ;(0, eval)($('panel').innerHTML.match(/class="solid" onclick="([^"]+)"/)[1])
    assert.match($('panel').innerHTML, /Page &lt;3&gt; is unreadable/, 'then what may sound wrong')
  `)
  loadEdition(copy, state).run(`assert.ok(!$('modal').open, 'not again once the listener has started')`)
  fs.appendFileSync(bookFile, 'book.problems = []\n')
  loadEdition(copy).run(`
    ;(0, eval)($('panel').innerHTML.match(/class="solid" onclick="([^"]+)"/)[1])
    assert.ok(!dlg.open)
  `)
  fs.writeFileSync(bookFile, withProblems)

  // ---- Questions that were made again, because one of their files was lost (set_questions_aside in edition.py)
  fs.appendFileSync(
    bookFile,
    "\nbook.problems = []; book.newQuestions = { date: '2027-01-02-101530', kept: ['tests-2027-01-02-101530.js'] }\n",
  )
  const answered = {
    ...JSON.parse(run('JSON.stringify(S)')),
    seen: { 0: true },
    notes: { 0: 'Mine' },
    tests: { 1: [{ choice: 0, correct: true }] },
    oral: { '1-1': { stage: 'answer' } },
    cards: { '1-0': { level: 2, due: 1 } },
  }
  const fresh = loadEdition(copy, answered)
  const { newQuestions, oldAnswers, ...rest } = JSON.parse(fresh.sent.findLast(({ op }) => op === 'save').value)
  assert.deepEqual([rest.tests, rest.retakes, rest.oral, rest.cards], [{}, {}, {}, {}], 'they answer other questions')
  assert.deepEqual(oldAnswers['2027-01-02-101530'].tests, answered.tests, 'and are kept')
  assert.deepEqual(oldAnswers['2027-01-02-101530'].cards, answered.cards)
  assert.equal(rest.notes[0], 'Mine')
  fresh.run(`
    assert.match($('panel').innerHTML, /new questions.*answers.*no longer count.*progress\\.json.*tests-2027-01-02-101530\\.js/)
    ;(0, eval)($('panel').innerHTML.match(/class="solid" onclick="([^"]+)"/)[1])
    assert.ok(!dlg.open)
  `)
  const later = { ...rest, newQuestions, oldAnswers, tests: { 1: [{ choice: 1 }] } }
  const next = loadEdition(copy, later)
  next.run(`assert.ok(!dlg.open, 'it says so once')`)
  assert.deepEqual(JSON.parse(next.run('JSON.stringify(S.tests)')), later.tests, 'new answers count')
  // Somebody who has answered nothing only hears where the old questions are.
  loadEdition(copy, state).run(`assert.doesNotMatch($('panel').innerHTML, /answers/)`)
  fs.writeFileSync(bookFile, withProblems)

  // ---- Files that are missing or damaged, for example after a copy to another Mac that stopped half way
  // A page goes on with its next script when one has failed, and DOMContentLoaded comes after all of them.
  const { createContext, runInContext } = vm
  let ready, address
  vm.createContext = (globals) => {
    ready = () => {}
    if (address) globals.location = { pathname: address }
    globals.document.addEventListener = (type, listener) => type === 'DOMContentLoaded' && (ready = listener)
    return createContext(globals)
  }
  vm.runInContext = (code, context, options) => {
    try {
      return runInContext(code, context, options)
    } catch (error) {
      if (!options.filename) throw error
    }
  }
  const open = (name, content) => {
    fs.writeFileSync(path.join(copy, name), content)
    const page = loadEdition(copy, state)
    ready()
    page.run(`
      assert.ok(dlg.open, 'explained')
      assert.ok($('panel').innerHTML.includes(${JSON.stringify(name)}), 'by name')
      assert.match($('panel').innerHTML, /incomplete.*progress is in a file of its own.*showProgress/)
    `)
    assert.ok(!page.sent.some((message) => message.op === 'save'), 'nothing is saved over the progress')
    return page
  }
  // Only without book.js is there nothing that says which passage the saved progress means.
  const advice = (name) => {
    fs.renameSync(path.join(copy, name), path.join(copy, 'away'))
    fs.writeFileSync(path.join(copy, name), '')
    const page = loadEdition(copy, state)
    ready()
    fs.renameSync(path.join(copy, 'away'), path.join(copy, name))
    return page.run(`$('panel').innerHTML`)
  }
  assert.match(advice('tests.js'), /tests\.js to the Trash and import the same PDF again.*all questions again.*no longer count/)
  assert.doesNotMatch(advice('tests.js'), /beginning/)
  assert.match(advice('book.js'), /book\.js to the Trash and import the same PDF again.*beginning.*new names/)
  // The importer would add an ordinary book beside the hand-made one, and leave that broken.
  address = '/Users/me/apps/cadence/reader/library/evals/index.html'
  for (const name of ['book.js', 'cases.js']) {
    assert.match(advice(name), /keeps your progress.*evals-edition\/build_edition\.py/)
    assert.doesNotMatch(advice(name), /Trash|send\('import'\)/)
  }
  address = undefined
  for (const name of ['book.js', 'pages.js', 'tests.js', 'rubrics.js', 'repairs.js', 'cases.js']) {
    const whole = fs.readFileSync(path.join(edition, name), 'utf8')
    const damaged = ['', whole.slice(0, whole.length / 2), whole.replace(/=[^]*/, `= JSON.parse('{"items":[')`)]
    for (const content of damaged) {
      const { run, sent } = open(name, content)
      if (['rubrics.js', 'repairs.js', 'cases.js'].includes(name)) {
        // Only the tests need these. The book can still be heard.
        run(`closePanel(); S.voice = 'system'; start(); assert.ok(playing)`)
        continue
      }
      // Nothing of the page works, but the app can still repair this book or open another one.
      assert.deepEqual(sent.map((message) => message.op), ['library'])
      run(`
        shelf([{ key: 'abc', title: 'A < B', detail: '30%' }, { key: 'this', title: 'This one', detail: '' }], 'this')
        const list = $('otherBooks').innerHTML
        assert.ok(list.includes('A &lt; B') && !list.includes('This one'), list)
        ;(0, eval)(list.match(/onclick="([^"]+)"/)[1])
        importing('Reading page 5 of 300', 'book')
        assert.equal($('importStatus').textContent, 'Reading page 5 of 300')
        closePanel()
        assert.ok(dlg.open && $('panel').innerHTML.includes('incomplete'), 'there is nothing behind it')
        panel('Import failed', '<h2>No</h2>')
        assert.equal($('importStatus').innerHTML, '<h2>No</h2>')
      `)
      assert.equal(sent.at(-1).key, 'abc')
    }
    fs.writeFileSync(path.join(copy, name), whole)
  }
  console.log('PASS import panel, GitHub addresses, scan warnings, incomplete editions')
} finally {
  fs.rmSync(copy, { recursive: true })
}
