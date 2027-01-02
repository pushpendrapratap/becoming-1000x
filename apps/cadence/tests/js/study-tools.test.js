// Study tools around the questions: number keys, messages, the picture above a chapter, the figure of a
// visual stop, sources of follow-ups, the online grading notice, and for repositories the file viewer and
// file practice.
//   node tests/js/study-tools.test.js EDITION_FOLDER
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const assert = require('node:assert/strict')

// load-edition.js ignores event listeners, timers and attributes. Keep those that a test uses.
let keydown = []
const createContext = vm.createContext
vm.createContext = (globals) => {
  keydown = []
  globals.document.addEventListener = (type, listener) => type === 'keydown' && keydown.push(listener)
  globals.timers = []
  globals.setTimeout = (callback, ms) => globals.timers.push({ callback, ms })
  globals.document.getElementById('toast').setAttribute = function (name, value) {
    this[name] = value
  }
  // Watches the attributes of the dialog. A test says when they have changed.
  globals.MutationObserver = class {
    constructor(callback) {
      globals.dialogChanged = callback
    }
    observe() {}
  }
  return createContext(globals)
}
const { loadEdition } = require('./load-edition')
const folder = process.argv[2]

async function check(name, code, prepare = () => {}) {
  try {
    const { run } = loadEdition(folder)
    prepare(run)
    // The answer buttons on screen, as objects that remember being disabled until the page changes.
    run(`
      $('response').scrollIntoView = $('fileVerdict').focus = () => {}
      dlg.classList.contains = () => false
      let drawn = '', shown = []
      const buttons = () => {
        const panel = $('panel').innerHTML
        const html = panel + (panel.includes('id="practice"') ? $('practice').innerHTML : '')
        if (html !== drawn) {
          drawn = html
          shown = [...html.matchAll(/<button class="answer[^"]*" onclick="([^"]+)">(.*?)<\\/button>/g)].map(
            ([, action, label]) => ({
              label: label.replace(/<b>.*?<\\/b> /, ''),
              style: {},
              classList: { add() {} },
              click: () => (0, eval)(action),
            }),
          )
        }
        return shown
      }
      const find = document.querySelector
      dlg.querySelectorAll = document.querySelectorAll = (s) => (s === '.answer' ? buttons() : [])
      document.querySelector = (s) => (s === '.answer' ? (buttons()[0] ?? null) : find(s))
    `)
    const press = (key, more) => {
      for (const listener of keydown)
        listener({ key, target: { matches: () => false }, preventDefault() {}, stopPropagation() {}, ...more })
    }
    await run('(async (press) => {' + code + '})')(press)
    console.log('PASS ' + name)
  } catch (error) {
    console.error('FAIL ' + name + '\n' + error.stack)
    process.exitCode = 1
  }
}

const isCode = loadEdition(folder).run('!!book.code')
const loadSources = (run) => {
  for (const file of fs.readdirSync(path.join(folder, 'source')))
    run(fs.readFileSync(path.join(folder, 'source', file), 'utf8'))
  run(`document.createElement = () => { throw Error('source not loaded') }`)
}

async function main() {
  await check(
    'number keys press the answer on screen',
    `
    test(1)
    const right = buttons()[session.order.indexOf(0)]
    right.offsetParent = null
    press(String(session.order.indexOf(0) + 1))
    assert.ok(!session.answered, 'a hidden button is not pressed')
    delete right.offsetParent
    press(String(session.order.indexOf(0) + 1))
    assert.match($('response').innerHTML, /Correct/)
    const before = JSON.stringify(S)
    for (const key of ['1', '2', '3']) press(key)
    assert.equal(JSON.stringify(S), before, 'answered questions ignore keys')

    // An offline case has two choices. Holding a key down counts once.
    S.oral = {}
    test(1)
    answer(1)
    showCase()
    press('3')
    assert.equal(activeOral().localStep, 0)
    press(String(caseSteps()[0].correct + 1), { repeat: true })
    assert.equal(activeOral().localStep, 0)
    press(String(caseSteps()[0].correct + 1))
    assert.equal(activeOral().localStep, 1)
  `,
  )

  await check(
    'a message is shown where you look, is announced and stays long enough to read',
    `
    for (const place of [dlg, document.body]) place.append = (element) => (element.parentNode = place)
    const place = () => $('toast').parentNode
    assert.equal($('toast').role, 'status')
    toast('Saved for revision')
    assert.equal(place(), document.body)
    test(1)
    dialogChanged()
    assert.equal(place(), dlg, 'the dialog covers the page')
    closePanel()
    dialogChanged()
    assert.equal(place(), document.body, 'and hides what is in it when it closes')
    test(1)
    toast('Another message')
    assert.equal(place(), dlg)
    closePanel()

    const shownFor = (text) => {
      toast(text)
      const { callback, ms } = timers.at(-1)
      assert.equal($('toast').textContent, text)
      callback()
      assert.equal($('toast').textContent, '')
      return ms
    }
    assert.equal(shownFor('Saved'), 3000)
    const sentence = 'This lesson can’t be opened, because its file is missing. Create it again from the list.'
    assert.ok(shownFor(sentence) > 6000, 'time for ' + sentence.split(' ').length + ' words')
    assert.equal(shownFor(sentence.repeat(9)), 12000)
  `,
  )

  const theme = fs.readFileSync(path.join(__dirname, '../../reader/theme.css'), 'utf8')
  await check(
    'the picture above a chapter takes its colours from the theme',
    `
    assert.doesNotMatch(landscape, /#[0-9a-f]{3}/i)
    const names = new Set([...landscape.matchAll(/var\\((--[a-z-]+)\\)/g)].map(([, name]) => name))
    assert.equal(names.size, 6)
    for (const name of names) assert.ok(theme.includes(name + ':'), name)
  `,
    (run) => run('(css) => (theme = css)')(theme),
  )

  await check(
    'a follow-up opens its own source',
    `
    let opened
    page = (p) => (opened = p)
    const own = tests[1][3][0]
    // Any valid sources that differ from the question's own.
    const places = book.code
      ? Object.keys(book.refs).map(Number)
      : Array.from({ length: pageCount }, (_, i) => i + 1)
    const [other, last = other] = places.filter((p) => p !== own && (!book.code || book.refs[p]))
    const verdicts = (...met) => met.map((ok) => ({ met: ok, evidence: ok ? 'said so' : '' }))
    const opens = (p, stage) => {
      assert.equal(activeOral().stage, stage)
      assert.ok($('panel').innerHTML.includes(esc(sourceLabel(p)) + '</button>'), stage + ' label')
      oralSource()
      assert.equal(opened, p, stage + ' source')
    }
    const walk = (probe, transfer) => {
      S.oral = {}
      S.tests[1] = [{ ok: true }, { ok: true }, { ok: true }]
      test(1)
      opens(own, 'initial')
      assessed(verdicts(true, false, true))
      opens(probe, 'probe')
      assessed(verdicts(true))
      opens(transfer, 'transfer')
      closePanel()
    }
    rubrics[1].forEach((entry) => (entry.length = 3)) // As in editions made before sources were stored.
    walk(own, own)
    rubrics[1].forEach((entry, i) => (entry[3] = i === 3 ? last : other))
    walk(other, last)
    S.oral = {}
    S.tests[1] = []
    test(1)
    answer(1)
    opens(tests[1][0][0], 'repair')
  `,
  )

  await check(
    'online grading says what it shares',
    `
    updateExaminer('Claude')
    assert.match(examinerPrivacy(), book.code ? /repository excerpts/ : /short passages of the book/)
    updateExaminer('On this Mac')
    assert.match(examinerPrivacy(), /Local grading only/)
  `,
  )

  // Only an imported book has pictures of whole pages. The stops of the Evals edition are excerpts already.
  if (!isCode && loadEdition(folder).run('!!book.title'))
    await check(
      'a visual stop shows its figure alone as soon as its place on the page is known',
      `
      let script
      document.createElement = () => (script = {})
      document.head = { append() {} }
      const i = A.findIndex((q) => q.focus && q.crops?.length === 1)
      jump(i)
      assert.match($('stage').innerHTML, /<img id="crop0"/, 'the whole page until then')
      assert.equal(script.src, 'regions.js')
      script.onerror()
      script = null
      jump(i)
      assert.equal(script.src, 'regions.js', 'asked for again, because it may have been made since')
      window.regions = { [i]: [0.25, 0.25, 0.75, 0.75, 0.8] }
      script.onload()
      assert.match($('stage').innerHTML, /viewBox="0 0 400 500"/)
      assert.match($('stage').innerHTML, /viewBox="200 250 400 500"/)
      assert.doesNotMatch($('stage').innerHTML, /id="crop0"/)
    `,
    )

  if (!isCode) return

  await check(
    'number keys in file practice answer the file, not a chapter question',
    `
    const progress = () => JSON.stringify([S.tests, S.oral, S.cards])
    test(1)
    closePanel()
    const before = progress()
    await practice(0)
    const chosen = buttons()[1]
    press('2')
    assert.equal(progress(), before, 'the chapter question is untouched')
    assert.equal(S.drills[0].attempts, 1)
    assert.equal(S.drills[0].level > 0, chosen.label === esc(drill.options[0]))
    for (const key of ['1', '2', '3']) press(key)
    assert.equal(S.drills[0].attempts, 1, 'the verdict has no answers to press')

    session = null // Practice before any test was opened.
    await practice(1)
    press('1')
    assert.equal(S.drills[1].attempts, 1)
  `,
    loadSources,
  )

  await check(
    'file practice reads the options in the order shown',
    `
    let moved = 0
    for (let i = 0; i < Math.min(files.length, 8); i++) {
      await practice(i)
      const labels = buttons().map((b) => b.label)
      assert.equal(labels.length, 3)
      assert.ok(esc(drill.prompt).endsWith(' ' + labels.join('. ') + '.'), drill.prompt)
      moved += Number(labels[0] !== esc(drill.options[0]))
    }
    assert.ok(moved, 'the right answer is not always first')
  `,
    loadSources,
  )

  await check(
    'one enormous line does not freeze the file viewer',
    `
    const [name] = named().keys()
    $('sourceView').querySelector = () => ({ offsetTop: 0 })
    files[0].size = 3
    showing = { i: 0, n: 2, lines: ['a'.repeat(100000), name + ' (1)', 'b'.repeat(100000)] }
    const started = Date.now()
    renderLines()
    const taken = Date.now() - started
    assert.ok(taken < 1000, taken + ' ms')
    assert.ok($('related').innerHTML.includes(">" + name + "</button>"), 'nearby definitions still found')
  `,
  )
}
main()
