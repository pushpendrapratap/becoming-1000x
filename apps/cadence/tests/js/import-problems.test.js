// Imports as the page shows them: while one runs, and when it read the book badly.
//   node tests/js/import-problems.test.js EDITION_FOLDER
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { loadEdition } = require('./load-edition')

const edition = process.argv[2]
const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-problems-'))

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
    importing(status, false)
    assert.equal(shown(), status)
    assert.equal(cancelled(), 1, status)
  }
  assert.match($('panel').innerHTML, /listening plan.*text recall.*Cancel import/)

  // Whatever you open meanwhile stays, and you are told once how to see the import.
  test(1)
  const testPanel = $('panel').innerHTML
  oralBusy = true
  const before = cancelled()
  importing('Reading page 10 of 300', false)
  assert.equal($('panel').innerHTML, testPanel, 'a test stays open')
  assert.equal(cancelled(), before, 'and its recording goes on')
  assert.match($('toast').textContent, /⌘O/)
  toast('')
  importing('Reading page 15 of 300', false)
  assert.equal($('toast').textContent, '')
  oralBusy = false
  closePanel()
  S.voice = 'system'
  jump(0, true)
  importing('Building field test 3 of 13', false)
  assert.ok(playing && !dlg.open, 'listening goes on')

  // ⌘O asks for it. The app names no kind of source then.
  importing('Building field test 3 of 13')
  assert.equal(shown(), 'Building field test 3 of 13')
  assert.match($('panel').innerHTML, /listening plan/)
  closePanel()
  importing('Building field test 4 of 13')
  assert.ok(dlg.open, 'also when nothing else was open since it was closed')
  closePanel()

  importing('Reading repository…', true)
  assert.match($('panel').innerHTML, /source tour.*Cancel import/)
  assert.doesNotMatch($('panel').innerHTML, /text recall/)
  closePanel()
  importing('Indexing file 200…', true)
  assert.ok(!dlg.open)
  importing('Indexing file 200…')
  assert.match($('panel').innerHTML, /source tour/, 'it is still a repository')
  closePanel()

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
    ['About 40% of the passages break off in the middle of a sentence.', unreadable + 'page 3.'],
  ]) {
    assert.match(notice(...problems), strong)
    assert.doesNotMatch(notice(...problems), calm)
  }

  // Not again once the listener has started.
  const state = run('JSON.parse(JSON.stringify({ ...S, seen: { 0: true } }))')
  loadEdition(copy, state).run(`assert.ok(!$('modal').open)`)
  console.log('PASS import panel, GitHub addresses and scan warnings')
} finally {
  fs.rmSync(copy, { recursive: true })
}
