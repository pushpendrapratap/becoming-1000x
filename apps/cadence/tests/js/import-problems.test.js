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
  const { run } = loadEdition(copy)
  run(`
    assert.ok($('modal').open)
    assert.match($('panel').innerHTML, /Page &lt;3&gt; is unreadable/)
    closePanel()
    assert.ok(!$('modal').open)
  `)

  // Not again once the listener has started.
  const state = run('JSON.parse(JSON.stringify({ ...S, seen: { 0: true } }))')
  loadEdition(copy, state).run(`assert.ok(!$('modal').open)`)
} finally {
  fs.rmSync(copy, { recursive: true })
}
