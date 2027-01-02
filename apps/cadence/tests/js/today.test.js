// What to do now: the listening plan that starts again from today.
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

// Each check gets a fresh page. Saved progress goes through JSON, as it does in the app.
async function check(name, code, { edition = folder, state } = {}) {
  try {
    const { run } = loadEdition(edition, state && structuredClone(state))
    run(`
      const same = (a, b, ...message) => assert.equal(JSON.stringify(a), JSON.stringify(b), ...message)
      const shown = () => $('panel').innerHTML
      const words = () => shown().replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\\s+/g, ' ')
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
}
main()
