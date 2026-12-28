// The notice about a badly read PDF: shown when the book opens, and only when there is a problem.
//   node tests/js/import-problems.test.js EDITION_FOLDER
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const { loadEdition } = require('./load-edition')

const edition = process.argv[2]
const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'cadence-problems-'))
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
} finally {
  fs.rmSync(copy, { recursive: true })
}
