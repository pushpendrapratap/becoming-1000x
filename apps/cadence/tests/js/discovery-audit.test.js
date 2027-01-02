// Coverage must expose missing and uncertain evidence without counting a citation as comprehension.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const passage = 'Throughput rose by 10% only if warmed. It did not improve cold.'
const base = { lines: ['Throughput rose by 10% only if warmed.', 'It did not improve cold.'],
  extracted: [0, 1], spoken: [0] }
const scene = { title: 'A gain', steps: [{ say: 'Throughput always rose.' }],
  ref: { checked: true, p: 1, i: 0, quote: base.lines[0] } }
const reader = {
  book: { pages: 3, sourceAudit: [base, { lines: [], extracted: [], spoken: [], ocr: true },
    { ...base, visual: true, extracted: [0] }] },
  generatedOpening: () => false, pageCount: 3, pageText: ['', passage, 'OCR', passage],
  listeningNote: i => i === 2 ? { t: 'Four < five.', image: true } : undefined,
  A: [{ p: 1, t: passage }, { p: 1, t: 'An omitted exception.' }, { p: 2, t: 'OCR' }],
  esc: x => String(x).replaceAll('<', '&lt;'), btn: (text, action) => '[' + text + '|' + action + ']',
  lessonPanel: (_, title, body) => { reader.html = body },
}
reader.window = reader
vm.runInNewContext(fs.readFileSync(require.resolve('../../reader/discovery-audit.js'), 'utf8'), reader)
const audit = reader.SourceAudit
audit.open({ id:'q1', scenes: [scene, { ...scene, ref: { ...scene.ref, i: 1, quote: 'not an exact match' } }] })
assert.match(reader.html, /1 of 3 passages/)
assert.match(reader.html, /10%/)
assert.match(reader.html, /only/)
assert.match(reader.html, /not an exact match/i)
assert.match(reader.html, /1 line unmatched in page text/)
assert.match(reader.html, /2 lines unmatched in narration/)
assert.match(reader.html, /1 added recording/)
assert.match(reader.html, /Four &lt; five/)
assert.match(reader.html, /SourceAudit.hear\(2\)/)
assert.match(reader.html, /OCR/)
assert.match(reader.html, /An omitted exception/)
reader.book.sourceAudit = [base, { ...base, extracted: [], reordered: [0, 1] },
  { ...base, extracted: [0], watermarks: [1] }]
audit.open()
assert.match(reader.html, /0 lines unmatched in page text/)
assert.match(reader.html, /2 lines in a different order/)
assert.match(reader.html, /1 excluded watermark/)
assert.match(reader.html, /Check cell order/)
assert.match(reader.html, /Watermark omitted/)
assert.match(reader.html, /3 lines unmatched in narration/)
reader.book.sourceAudit = undefined
audit.open()
assert.match(reader.html, /Line check unavailable/)
let requests = 0
reader.canAuditPDF = true
reader.send = op => { assert.equal(op, 'auditPDF'); requests++ }
reader.L = { view: 'audit' }
reader.dlg = { querySelectorAll: () => [], scrollTop: 0 }
audit.open()
audit.open()
assert.equal(requests, 1)
assert.match(reader.html, /Checking/)
assert.doesNotMatch(reader.html, /Only flagged rows/)
audit.receive(null)
assert.match(reader.html, /Line check unavailable/)
assert.match(reader.html, /View original page/)
audit.open()
audit.receive(JSON.stringify([base]))
assert.match(reader.html, /Line check unavailable/)
audit.open()
reader.L.view = 'path'
reader.html = 'practice'
audit.receive(JSON.stringify([base, base, base]))
assert.equal(reader.html, 'practice')
audit.open()
assert.equal(requests, 3)
assert.match(reader.html, /6 embedded lines/)
assert.match(reader.html, /saved page numbers/)
reader.book = { code: true }
reader.files = [{ path: '<bad>', size: 4 }, { path: 'b', size: 3 }]
const ref = { file: 0, line: 2, checked: true }
audit.open({ id:'q2', scenes: [{ ...scene, ref }, { ...scene, ref },
  { ...scene, ref: { ...ref, line: 5 } }, { ...scene, ref: { ...ref, line: 3, checked: false } }] })
assert.match(reader.html, /1 of 7 lines/)
assert.match(reader.html, /L1, L3–4/)
assert.doesNotMatch(reader.html, /<bad>/)
console.log('PASS source audit · omissions, caveats, partial matches, stale editions, code ranges')

audit.open({ id:'q3', scenes: [], discovery: { title: 'Measured on a cluster' } })
assert.match(reader.html, /exercise is outside this check/)

// A lesson late in a long book opens at its own pages, and the filter leaves out what is merely worth a look.
const pages = 60
const clean = { lines: ['A line.'], extracted: [0], spoken: [0] }
const audited = Array.from({ length: pages }, () => ({ ...clean }))
audited[4] = { ...clean, visual: true }
audited[5] = { ...clean, spoken: [] }
audited[9] = { ...clean, extracted: [] }
reader.book = { pages, sourceAudit: audited }
reader.pageCount = pages
reader.pageText = []
reader.listeningNote = () => undefined
reader.A = Array.from({ length: pages }, (_, i) => ({ p: i + 1, t: 'Passage ' + (i + 1) + '.' }))
const late = { title: 'Late chapter', source: { from: 40, to: 43 },
  scenes: [{ title: 'S', steps: [{ say: 'x' }], ref: { checked: true, p: 41, i: 40, quote: 'Passage 41.' } }] }
const rowsShown = () => [...reader.html.matchAll(/<summary>Page (\d+)/g)].map(m => Number(m[1]))
audit.open(late)
assert.equal(rowsShown()[0], 33, 'the batch that holds the first cited page')
assert.match(reader.html, /Page 42 · <span class="sa-warn">1 uncited/)
assert.doesNotMatch(reader.html, /Page 44 · <span[^>]*>[^<]*uncited/, 'outside the lesson is no gap')
audit.filter()
assert.deepEqual(rowsShown(), [42, 43])
audit.open()
audit.filter()
assert.deepEqual(rowsShown(), [10])
audit.notices()
assert.deepEqual(rowsShown(), [5, 6, 10])
audit.open()
audit.jump('50')
assert.ok(rowsShown().includes(50))
audit.jump('999')
assert.equal(rowsShown().at(-1), 60)
console.log('PASS source audit · opens at the lesson, real problems only, jump to a page')
