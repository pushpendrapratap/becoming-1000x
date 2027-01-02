// Draws every sample lesson on a small stand-in for a page (fake-page.js) and plays it: step by step, back,
// in one jump, and faster than things can move. What it looks like has to be judged in a browser, with
// tests/lessons/demo.html. This only makes sure that nothing breaks on the way and that things end up
// where the lesson sends them.
//   node tests/js/scenes-drawing.test.js
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { fakePage } = require('./fake-page')
const page = fakePage()
const root = path.join(__dirname, '../..')
globalThis.Scenes = require(path.join(root, 'reader/scenes.js'))
for (const more of ['data', 'math', 'amounts', 'ideas']) require(path.join(root, `reader/scenes-${more}.js`))

const problems = []
console.error = (error) => problems.push(error)

/** The scene on a fresh stage, and what is on it. */
function draw(scene, options = {}) {
  const host = document.createElement('div')
  page.body.replaceChildren(host)
  const view = Scenes.draw(host, scene, options)
  assert.deepEqual(problems.splice(0).map(String), [], `“${scene.title}” (${scene.kind}) can be drawn`)
  assert.equal(host.querySelector('.sc-empty'), null, `“${scene.title}” (${scene.kind}) is not empty`)
  return { ...view, host }
}
/** What the learner sees, as text: every class, place and number. */
const look = (element) =>
  [element.tagName, element.className, element.words, element.value, JSON.stringify(element.attributes), JSON.stringify(element.style), element.children.map(look)].join('|') // prettier-ignore

// ---- Every sample lesson, in every direction
let scenes = 0
const samples = fs.readdirSync(path.join(root, 'tests/lessons')).filter((name) => name.endsWith('.json'))
for (const name of samples) {
  const made = JSON.parse(fs.readFileSync(path.join(root, 'tests/lessons', name), 'utf8')),
    lesson = made.lesson || made
  for (const scene of lesson.scenes || []) {
    scenes++
    const options = { tones: Scenes.tones(lesson), open() {}, images: () => ['figure.png'] },
      steps = (scene.steps || []).length
    const played = draw(scene, options),
      jumped = draw(scene, options)
    played.apply(-1, true)
    for (let n = 0; n < steps; n++) {
      played.apply(n)
      page.later(4000)
      assert.equal(page.waiting, 0, `“${scene.title}” comes to rest after step ${n}`)
    }
    for (let n = steps - 1; n >= -1; n--) {
      played.apply(n)
      page.later(4000)
    }
    for (let n = 0; n < steps; n++) played.apply(n) // Next, Next, Next, before anything has arrived
    page.later(4000)
    jumped.apply(steps - 1, true)
    assert.deepEqual(problems.splice(0).map(String), [], `“${scene.title}” (${scene.kind}) can be played`)
    if (scene.kind === 'lab')
      assert.deepEqual(
        played.host.querySelectorAll('input').map((slider) => slider.value),
        jumped.host.querySelectorAll('input').map((slider) => slider.value),
        `“${scene.title}”: a hurried learner ends with the sliders where the lesson wants them`,
      )
    played.destroy()
    jumped.destroy()
  }
}
console.log(`PASS ${scenes} scenes of ${samples.length} sample lessons can be played forwards, backwards and in a hurry`)

// ---- A box says what is true by now
{
  const scene = {
    kind: 'diagram', title: 'Gate', layout: 'flow',
    nodes: [{ k: 'gate', label: 'Gate', note: 'shut' }, { k: 'iron', label: 'Iron' }],
    edges: [{ k: 'gate>iron', from: 'gate', to: 'iron', label: 'lets out' }],
    steps: [{ show: ['gate'] }, { show: ['gate>iron', 'gate', 'iron'], note: { gate: 'open again', iron: 'flows' } }, { show: ['iron'], note: { iron: 'used up' } }],
  } // prettier-ignore
  const view = draw(scene),
    notes = () => view.host.querySelectorAll('.sc-node-note').map((note) => note.textContent.trim()),
    boxes = () => view.host.querySelectorAll('.sc-node').map((box) => box.title)
  for (const [step, expected] of [[0, ['shut', '']], [1, ['open again', 'flows']], [2, ['open again', 'used up']], [1, ['open again', 'flows']], [-1, ['shut', '']], [2, ['open again', 'used up']]]) {
    view.apply(step, step !== 1)
    assert.deepEqual(notes(), expected, 'after step ' + step)
  } // prettier-ignore
  assert.deepEqual(boxes(), ['Gate — open again', 'Iron — used up'], 'the pointer finds the note of now as well')
  assert.match(view.host.querySelector('.sc-hidden').textContent, /open again/, 'and so does a screen reader')
  assert.doesNotMatch(view.host.querySelector('.sc-hidden').textContent, /shut/)
}
console.log('PASS a step can change what stands in a box of a diagram')

// ---- Text is measured as it is when there is most of it
{
  // The page of these tests has no layout. So the sizes that count are worked out here, 20 letters to a line.
  let refit
  globalThis.ResizeObserver = class {
    constructor(done) {
      refit = done
    }
    observe() {}
    disconnect() {}
  }
  const has = (element, sizes) => {
    for (const [name, get] of Object.entries(sizes)) Object.defineProperty(element, name, { get, configurable: true })
  }
  const lines = (words) => Math.ceil(words.length / 20)
  /** How many lines of its note a box shows, and how many there are. */
  const noteIn = (height, words) => {
    const view = draw({ kind: 'diagram', title: 'Box', nodes: [{ k: 'a', label: 'Queue', note: words }, { k: 'b', label: 'B' }], edges: [], steps: [{ show: ['a'] }] }),
      [box] = view.host.querySelectorAll('.sc-node'),
      [label, note] = box.children,
      shown = () => Math.min(lines(note.textContent), box.classList.contains('sc-tight') ? 1 : box.style['--sc-note-lines'] || 2)
    has(label, { offsetHeight: () => 30, clientHeight: () => 30, scrollHeight: () => 30 })
    has(note, { offsetHeight: () => shown() * 22, clientHeight: () => shown() * 22, scrollHeight: () => lines(note.textContent) * 22 })
    has(box, { clientHeight: () => height, scrollHeight: () => 30 + shown() * 22 })
    view.host.clientWidth = 600 // the window gets smaller, so everything is fitted again
    refit()
    return [shown(), lines(words)]
  } // prettier-ignore
  const long = 'holds every job that nobody has taken from it so far' // three lines
  assert.deepEqual(noteIn(170, long), [3, 3], 'a high box shows all of a long note')
  assert.deepEqual(noteIn(100, long), [2, 3], 'a low one does not write over its border')
  assert.deepEqual(noteIn(170, 'holds the jobs'), [1, 1])

  const why = 'It grows for as long as more requests arrive each second than leave. '.repeat(4),
    view = draw({ kind: 'quiz', title: 'Quiz', question: 'What happens?', options: ['a', 'b', 'c'], answer: 1, why, steps: [{}, {}] }), // prettier-ignore
    [quiz] = view.host.querySelectorAll('.sc-quiz'),
    [said] = view.host.querySelectorAll('.sc-why')
  view.apply(0, true)
  has(said, { offsetHeight: () => lines(said.textContent) * 30 })
  has(quiz, { clientHeight: () => 568, scrollHeight: () => quiz.style['--sc-scale'] * (300 + lines(said.textContent) * 30) })
  view.host.clientWidth = 600
  refit()
  assert.equal(said.textContent, '', 'the explanation is measured, and not shown')
  const size = quiz.style['--sc-scale'],
    room = said.style.minHeight
  view.apply(1, true)
  assert.ok(quiz.scrollHeight <= 569, 'there is room for the explanation')
  assert.ok(parseFloat(room) >= said.offsetHeight, 'and it was kept free, so nothing moves when it appears')
  assert.equal(quiz.style['--sc-scale'], size)

  // Where a formula would only fit in small letters, the name that stands right above it is left out.
  const vars = [{ k: 'hits', label: 'Relevant results', min: 1, max: 9 }]
  const written = (width) => {
    const lab = draw({ kind: 'lab', title: 'l', vars, expr: 'hits / 9', result: { label: 'Precision' }, steps: [] }),
      [formula] = lab.host.querySelectorAll('.sc-expr'),
      letters = () => (/Precision/.test(formula.textContent) ? 48 : 30)
    has(formula, { clientWidth: () => width, scrollWidth: () => letters() * parseFloat(formula.style.fontSize) })
    lab.host.clientWidth = 600
    refit()
    return [/Precision/.test(formula.textContent), formula.style.fontSize]
  }
  assert.deepEqual([1300, 1150, 600].map(written), [[true, '27px'], [false, '27px'], [false, '20px']])
  delete globalThis.ResizeObserver
}
console.log('PASS a long note uses the height of its box, and a quiz has room for its explanation')

// ---- A lab: the curve from before a change says so, and its words cover no curve
{
  const vars = ['x', 'size'].map((k) => ({ k, label: k, min: 1, max: 9, step: 1, value: 3 }))
  const steps = [{ say: 'a', set: { size: 9 } }, { say: 'b', set: { x: 9 } }, { say: 'c', set: { size: 1, x: 2 } }]
  for (const expr of ['x / size', 'size - x', 'x * size', '9 * size - 8 * x', '5 + size - size']) {
    const view = draw({ kind: 'lab', title: 'l', vars, expr, plot: 'x', steps })
    const names = steps.map((_, n) => {
      view.apply(n, true)
      return view.host.querySelectorAll('.sc-before').map((one) => one.textContent)
    })
    assert.deepEqual(names, [['before: 3'], [], ['before: 9']], expr)
  }
}
console.log('PASS the curve from before a change has a name')

// ---- A lab: sliders travel, and the learner can take one over
{
  const vars = ['a', 'b'].map((k) => ({ k, label: k, min: 0, max: 100, step: 1, value: 0 }))
  const scene = {
    kind: 'lab', title: 'Sum', vars, expr: 'a + b', result: { label: 'sum' }, plot: 'a',
    steps: [{ say: '1', set: { a: 50 } }, { say: '2', set: { b: 80 } }, { say: '3' }],
  } // prettier-ignore
  const lab = draw(scene),
    sliders = lab.host.querySelectorAll('input'),
    at = () => sliders.map((slider) => slider.value)
  lab.apply(0)
  page.later(300)
  assert.ok(at()[0] > 0 && at()[0] < 50, 'the slider is on its way')
  lab.apply(1)
  page.later(2000)
  assert.deepEqual(at(), [50, 80], 'the first slider still arrives when Next comes early')
  lab.apply(0)
  page.later(2000)
  lab.apply(1)
  page.later(100)
  sliders[0].value = '10'
  sliders[0].fire('input')
  assert.deepEqual(at(), [10, 80], 'the learner moves one slider, and the other is where the lesson sent it')
  page.later(2000)
  assert.deepEqual(at(), [10, 80], 'and nothing moves it away again')
  lab.apply(2)
  page.later(2000)
  assert.deepEqual(at(), [10, 80], 'a step that says nothing about the sliders leaves them alone')
}
console.log('PASS sliders reach what the lesson sets, also when Next comes early or the learner moves one')

// ---- Keys that every object already has
{
  const steps = [{ say: 'a', show: ['constructor', 'toString'] }]
  for (const scene of [
    { kind: 'diagram', title: 'd', nodes: [{ k: 'constructor', label: 'A' }, { k: 'toString', label: 'B' }], edges: [{ from: 'constructor', to: 'toString' }], steps },
    { kind: 'sequence', title: 's', actors: [{ k: 'constructor', label: 'A' }, { k: 'b', label: 'B' }], messages: [{ k: 'toString', from: 'constructor', to: 'b', label: 'asks' }], steps },
    { kind: 'terms', title: 't', terms: [{ k: 'constructor', term: 'A', meaning: 'a' }], steps },
  ]) /* prettier-ignore */ {
    const drawn = draw(scene)
    drawn.apply(0)
    assert.deepEqual(problems.splice(0), [])
    assert.ok(drawn.host.querySelectorAll('.sc-now').length, scene.kind)
  }
}
console.log('PASS a box may be called "constructor"')

// ---- A chart: pointing at a column, and bars with long names
{
  const series = [{ k: 's', label: 'Before', values: [1, 2, 3] }, { k: 't', label: 'After', values: [3, 2, 1] }] // prettier-ignore
  const steps = [{ say: 'all', show: ['s', 't'] }, { say: 'the second', show: [], point: [1] }, { say: 'all' }]
  for (const type of ['bar', 'line']) {
    const chart = draw({ kind: 'chart', title: type, type, x: ['one', 'two', 'three'], series, steps }),
      pointed = () => chart.host.querySelectorAll('text').filter((e) => e.classes.has('sc-pointed') && e.classes.has('sc-tick')).map((e) => e.textContent) // prettier-ignore
    chart.apply(0)
    assert.deepEqual(pointed(), [])
    chart.apply(1)
    assert.deepEqual(pointed(), ['two'], type)
    assert.ok(chart.host.querySelector('.sc-pointing'))
    chart.apply(0)
    assert.deepEqual([pointed(), chart.host.querySelector('.sc-pointing')], [[], null], 'going back lets go')
  }
  const x = ['Authentication', 'Forecasting', 'Kubernetes', 'Geocoding', 'Journals', 'Delivery', 'Imports', 'History', 'Exports', 'Billing', 'Logging', 'Catalogue'] // prettier-ignore
  const values = x.map((_, i) => i)
  const many = { kind: 'chart', title: 'many', type: 'bar', x, series: [{ k: 's', label: 'n', values }], steps }
  const names = (scene) => draw(scene).host.querySelectorAll('.sc-row-name').map((e) => e.textContent)
  assert.deepEqual(names(many), x, 'every name can be read in full, because the bars lie on their side')
  assert.deepEqual(names({ ...many, series: [{ k: 's', label: 'n', values: values.map((v) => v - 5) }] }), [], 'not below zero') // prettier-ignore
}
console.log('PASS a chart can be explained column by column, and its bars keep their names')

// ---- A chart: its numbers and colours stay apart
{
  const bars = (a, b, x = ['one', 'two', 'three', 'four']) => ({
    kind: 'chart', title: 'two', type: 'bar', x, steps: [{ say: 'all', show: ['p', 'f'] }],
    series: [{ k: 'p', label: 'Producer', values: a }, { k: 'f', label: 'Replica fetcher', values: b }],
  }) // prettier-ignore
  const numbers = (scene) => {
    const host = draw(scene).host,
      size = parseInt(host.querySelector('.sc-chart').style['--sc-value'])
    return [size, host.querySelectorAll('.sc-value').filter((e) => !e.classes.has('sc-value-asked')).map((e) => e.textContent)]
  } // prettier-ignore
  assert.deepEqual(numbers(bars([1, 2, 3], [4, 5, 6], ['one', 'two', 'three'])), [30, ['1', '2', '3', '4', '5', '6']])
  const [size, shown] = numbers(bars([1480, 1510, 1490, 1500], [1510, 1495, 1470, 1505]))
  assert.ok(size < 24 && shown.length === 8, `“1,480” and “1,510” do not run together: ${size}`)
  const long = numbers(bars([-1234.5, 13510, 1, 2], [11510, 12.5, 3, 4]))
  assert.deepEqual(long[1], ['-1,234.5', '13.5K'], 'where eight find no room, the highest and the lowest stay')
  // Five of the six colours belong to things that the lesson keeps coming back to.
  const tones = new Map(['producer', 'broker', 'topic', 'consumer', 'group'].map((name, i) => [name, i + 1]))
  const entries = draw(bars([1, 2], [3, 4]), { tones }).host.querySelectorAll('.sc-legend-entry')
  const colours = entries.map((e) => e.className.match(/sc-tone\d/)[0])
  assert.deepEqual(colours, ['sc-tone1', 'sc-tone6'], 'the other one gets the colour that is free')
  const sizeOf = (unit, ...labels) => {
    const series = labels.map((label, i) => ({ k: 's' + i, label, values: [1, 2] }))
    return parseInt(draw({ kind: 'chart', title: 'l', type: 'bar', unit, x: ['a', 'b'], series, steps: [] }).host.querySelector('.sc-legend').style.fontSize)
  } // prettier-ignore
  assert.equal(sizeOf('ms', 'Before', 'After'), 25)
  const small = sizeOf('thousand requests per second', 'Synchronous replication', 'Asynchronous replication', 'No replication')
  assert.ok(small < 20 && small >= 16, `long names leave the unit its place: ${small}`)
  // The numbers of the last column would cover the names of the lines.
  const steps = [[], [0], [1]].map((point) => ({ say: 'look', show: ['p', 'f'], point }))
  const line = draw({ ...bars([2, 960], [1, 900], ['one', 'two']), type: 'line', steps })
  const left = (n) => (line.apply(n), line.host.querySelector('.sc-said-list').classes.has('sc-said-left'))
  assert.deepEqual([left(1), left(2)], [false, true])
}
console.log('PASS the numbers and the colours of a chart can be told apart')

// ---- Code: the margin that all lines share goes, the numbers of the lines stay
{
  const code = ['\t\tdef get(self):', '', '\t\t\treturn self.items'],
    scene = { kind: 'code', title: 'c', start: 40, code, marks: [{ k: 'm', from: 42, to: 42, note: 'n' }], steps: [{ say: 'a', show: ['m'] }] } // prettier-ignore
  const lines = draw(scene).host.querySelectorAll('.sc-code-line').map((line) => line.textContent)
  assert.deepEqual(lines, ['40def get(self):', '41 ', '42\treturn self.items'])
}
console.log('PASS an excerpt from deep inside a file starts at the left')

// ---- A figure: the view moves to the part that a step talks about
{
  const steps = [{ say: 'all' }, { say: 'there', look: 'bottom right' }]
  const moves = (pictures) => {
    const figure = draw({ kind: 'figure', title: 'f', item: 1, steps }, { images: () => pictures })
    return [0, 1, 0].map((n) => (figure.apply(n), figure.host.querySelector('.sc-figure').style['--sc-look']))
  }
  assert.deepEqual(moves(['a.png']), ['none', 'translate(-38%,-38%) scale(1.76)', 'none'])
  assert.deepEqual(moves(['a.png', 'b.png']), ['none', 'none', 'none'], 'which one of two is not known')
}
console.log('PASS a figure shows the part that is being explained')

// ---- A figure of an imported book: only its part of the page, in the proportions of the page
{
  const region = [0.1, 0.2, 0.9, 0.6, 0.75]
  const figure = draw({ kind: 'figure', title: 'f', item: 1, steps: [{ say: 'all' }] }, { images: () => [{ page: 'pages/7.webp', region }] }) // prettier-ignore
  const picture = figure.host.querySelector('.sc-figure').children[0],
    part = picture.children[0]
  assert.equal(picture.getAttribute('viewBox'), '0 0 600 400')
  assert.equal(part.getAttribute('viewBox'), '75 200 600 400')
  assert.deepEqual(['href', 'width', 'height'].map((name) => part.children[0].getAttribute(name)), ['pages/7.webp', '750', '1000']) // prettier-ignore
  part.children[0].onerror()
  assert.match(figure.host.querySelector('.sc-figure').textContent, /Look at this figure in the book/)
}
console.log('PASS a figure of a book is cut out of its page')

// ---- For people who hear the picture: what it shows so far, and nothing of what is still to come
{
  const nodes = [{ k: 'p', label: 'Producer', note: 'sends orders' }, { k: 'b', label: 'Broker' }, { k: 'c', label: 'Consumer' }],
    edges = [{ k: 'send', from: 'p', to: 'b', label: 'append' }, { k: 'read', from: 'b', to: 'c' }]
  const scene = { kind: 'diagram', title: 'd', layout: 'flow', nodes, edges, steps: [{ say: '1', show: ['send'] }, { say: '2', show: ['read'] }] } // prettier-ignore
  const view = draw(scene),
    stage = view.host.querySelector('.sc-stage')
  const heard = (n) => (view.apply(n), view.host.querySelector('.sc-hidden').textContent)
  assert.equal(heard(0), 'Producer, sends orders. Broker. Producer to Broker: append')
  assert.equal(heard(1), 'Producer, sends orders. Broker. Consumer. Producer to Broker: append. Broker to Consumer')
  assert.equal(stage.getAttribute('aria-describedby'), view.host.querySelector('.sc-hidden').id)
}
console.log('PASS a picture can be heard, as far as it has come')

// ---- Formulas: with the names at the sliders, and read aloud as one says them
{
  const vars = [['hits', 'Relevant results'], ['k', 'Results returned']].map(([k, label]) => ({ k, label, min: 1, max: 9, value: 3 })) // prettier-ignore
  const written = (expr, label) => {
    const lab = { kind: 'lab', title: 'l', vars, expr, result: { label }, steps: [] }
    return draw(lab).host.querySelector('.sc-expr').querySelector('math').getAttribute('aria-label')
  }
  assert.equal(written('hits / k', 'Precision'), Scenes.kit.mathWords('"Precision" = "Relevant results" / "Results returned"'))
  assert.match(written('1e3 * hits', ''), /^1e3|^1 ?000|^1/, 'the e of a number is no name')
  const heard = (...parts) => {
    const scene = { kind: 'formula', title: 'f', parts: parts.map(([words, note], i) => ({ k: 'p' + i, text: words, note })), steps: [] } // prettier-ignore
    const view = draw(scene)
    view.apply(0)
    return view.host.querySelector('.sc-hidden').textContent
  }
  assert.equal(heard(['precision', 'what is right'], ['='], ['hits']), 'precision, what is right. =. hits')
  assert.equal(heard(['E', 'energy'], ['='], ['m'], ['c^2', 'light']).split('. ').at(-1), Scenes.kit.mathWords('c^2') + ', light')
}
console.log('PASS formulas have the names of their sliders and can be heard')

// ---- Less motion: everything is there at once
{
  page.calm = true
  const lab = draw({ kind: 'lab', title: 'l', vars: [{ k: 'a', label: 'a', min: 0, max: 9, value: 0 }], expr: 'a', steps: [{ say: 's', set: { a: 9 } }] }) // prettier-ignore
  lab.apply(0)
  assert.equal(page.waiting, 0)
  assert.equal(Number(lab.host.querySelector('input').value), 9)
}
console.log('PASS nothing moves for a learner who asked for less motion')
