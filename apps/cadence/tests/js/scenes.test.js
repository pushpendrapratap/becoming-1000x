// Checks the parts of reader/scenes.js that work without a page: the formula of a lab, the order
// of a lesson's steps, where the boxes of a diagram go, and what is visible after each step.
// How a scene looks is checked by eye with tests/lessons/demo.html.
//
// Run with: node tests/js/scenes.test.js

'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..', '..')
const Scenes = require(path.join(root, 'reader', 'scenes.js'))
const read = (name) => JSON.parse(fs.readFileSync(path.join(root, 'tests', 'lessons', name), 'utf8'))
const book = read('book.json')
const repo = read('repo.json')
const walk = read('walk.json')
const sceneOf = (lesson, kind) => lesson.scenes.find((scene) => scene.kind === kind)
const sorted = (set) => [...set].sort()

// ---- Formulas. The same file is used by the Python tests, so both sides agree.
const cases = read('expressions.json').cases
let refused = 0
for (const one of cases) {
  const name = JSON.stringify(one.expr) + ' with ' + JSON.stringify(one.vars)
  if (one.nan) assert.ok(Number.isNaN(Scenes.evaluate(one.expr, one.vars)), name + ' has no value')
  else if (one.error) {
    assert.throws(() => Scenes.evaluate(one.expr, one.vars), name + ' should be refused')
    refused++
  } else {
    const got = Scenes.evaluate(one.expr, one.vars)
    assert.ok(
      Math.abs(got - one.value) <= 1e-9 * Math.max(1, Math.abs(one.value)),
      name + ' gave ' + got + ', not ' + one.value,
    )
  }
}
assert.ok(cases.length >= 35 && refused >= 15)
console.log('PASS formulas agree with expressions.json (' + cases.length + ' cases, ' + refused + ' refused)')

for (const unsafe of [
  'constructor',
  'x.y',
  'a[0]',
  '1;2',
  '__proto__',
  'this',
  '(1',
  '1)',
  '   ',
  'x = 1',
  '`1`',
  '"1"',
  '1e',
  '+1',
  '2 ** 3',
  'toString()',
  null,
  undefined,
  {},
  42,
])
  // prettier-ignore
  assert.throws(() => Scenes.evaluate(unsafe, { x: 1, a: [1] }), 'should refuse ' + JSON.stringify(unsafe))
assert.throws(() => Scenes.evaluate('x + 1', {}), 'an unknown name is refused')
assert.throws(() => Scenes.evaluate('x + 1', { x: '2' }), 'a value that is not a number is refused')
assert.throws(() => Scenes.evaluate('toString + 1', {}), 'names that every object has are not variables')
assert.equal(Scenes.evaluate('2 ^ 3 ^ 2'), 512)
assert.equal(Scenes.evaluate('-2 ^ 2'), -4)
assert.equal(Scenes.evaluate('2 * pi', { pi: 3 }), 6)
assert.equal(Number.isFinite(Scenes.evaluate('1 / x', { x: 0 })), false)
console.log('PASS formulas outside the grammar are refused, and nothing is run as code')

// ---- Steps in order
const bookSteps = Scenes.flatten(book)
const repoSteps = Scenes.flatten(repo)
assert.equal(bookSteps.length, 28)
assert.equal(repoSteps.length, 9)
for (const [lesson, steps] of [[book, bookSteps], [repo, repoSteps]]) {
  let i = 0
  lesson.scenes.forEach((scene, s) =>
    scene.steps.forEach((step, n) => {
      assert.deepEqual(steps[i], { scene: s, step: n, say: step.say, id: step.id })
      i++
    }),
  )
} // prettier-ignore
assert.deepEqual(Scenes.flatten(null), [])
// A broken step keeps its place, so that step numbers still match the scene's own list.
assert.deepEqual(
  Scenes.flatten({ scenes: [null, { steps: 'no' }, { steps: [null, { say: 'a', id: 'x' }] }] }),
  [
    { scene: 2, step: 0, say: '', id: '' },
    { scene: 2, step: 1, say: 'a', id: 'x' },
  ],
)
console.log('PASS flatten lists every step in order (book 28, repo 9) and survives broken lessons')

// ---- Where the boxes go
const W = Scenes.width
const H = Scenes.height
const overlap = (a, b) =>
  a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01

function checkDiagram(scene, name) {
  const { nodes, edges } = Scenes.layout(scene)
  const keys = Object.keys(nodes)
  assert.equal(keys.length, scene.nodes.length, name + ': every node has a box')
  for (const k of keys) {
    const box = nodes[k]
    for (const field of ['x', 'y', 'w', 'h'])
      assert.ok(Number.isFinite(box[field]), name + ': ' + k + '.' + field)
    assert.ok(
      box.w >= 150 && box.h >= 50,
      name + ': ' + k + ' is large enough to read (' + box.w + ' by ' + box.h + ')',
    )
    assert.ok(
      box.x >= 0 && box.y >= 0 && box.x + box.w <= W && box.y + box.h <= H,
      name + ': ' + k + ' is on the stage',
    )
  }
  for (let i = 0; i < keys.length; i++)
    for (let j = i + 1; j < keys.length; j++)
      assert.ok(
        !overlap(nodes[keys[i]], nodes[keys[j]]),
        name + ': ' + keys[i] + ' and ' + keys[j] + ' overlap',
      )
  for (const edge of scene.edges) {
    const d = edges[edge.k]
    assert.match(d, /^M-?[\d.]+ -?[\d.]+C(-?[\d.]+[ ,]?){6}$/, name + ': ' + edge.k + ' is a curve')
    assert.ok(!/NaN|Infinity/.test(d), name + ': ' + edge.k)
    // The whole curve stays on the stage, not only its ends.
    const [x1, y1, ax, ay, bx, by, x2, y2] = d.match(/-?[\d.]+/g).map(Number)
    for (let i = 0; i <= 20; i++) {
      const t = i / 20,
        u = 1 - t
      const x = u * u * u * x1 + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * x2,
        y = u * u * u * y1 + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * y2
      assert.ok(
        x >= 0 && x <= W && y >= 0 && y <= H,
        name + ': ' + edge.k + ' leaves the stage at ' + x + ', ' + y,
      )
    }
  }
  assert.deepEqual(Scenes.layout(scene), Scenes.layout(scene), name + ': the same every time')
  return { nodes, edges }
}

const patterns = {
  chain: (keys) => keys.slice(1).map((k, i) => [keys[i], k]),
  fan: (keys) => keys.slice(1).map((k) => [keys[0], k]),
  cycle: (keys) => keys.map((k, i) => [k, keys[(i + 1) % keys.length]]),
  dense: (keys) => keys.flatMap((a, i) => keys.slice(i + 1).map((b) => [a, b])),
  backAndForth: (keys) => keys.slice(1).flatMap((k, i) => [[keys[i], k], [k, keys[i]]]),
  tree: (keys) => keys.slice(1).map((k, i) => [keys[Math.floor(i / 2)], k]),
  none: () => [],
} // prettier-ignore
let diagrams = 0
for (const layout of ['flow', 'down', 'cycle', 'hub'])
  for (let n = 2; n <= 9; n++)
    for (const pattern of Object.keys(patterns)) {
      const keys = Array.from({ length: n }, (_, i) => 'n' + i)
      const seen = new Set()
      const edges = patterns[pattern](keys)
        .filter(([from, to]) => from !== to && !seen.has(from + '>' + to) && seen.add(from + '>' + to))
        .map(([from, to]) => ({ k: from + '>' + to, from, to }))
      checkDiagram(
        { kind: 'diagram', layout, nodes: keys.map((k) => ({ k, label: k })), edges },
        layout + ' ' + pattern + ' ' + n,
      )
      diagrams++
    }
console.log(
  'PASS diagram boxes never overlap and stay on the stage (' +
    diagrams +
    ' diagrams: 4 layouts, 2 to 9 nodes, 7 edge patterns)',
)

// In a flow, an arrow points right; in a down layout, it points down.
{
  const chain = (layout) => ({
    kind: 'diagram', layout,
    nodes: ['a', 'b', 'c'].map((k) => ({ k, label: k })),
    edges: [{ k: 'a>b', from: 'a', to: 'b' }, { k: 'b>c', from: 'b', to: 'c' }],
  }) // prettier-ignore
  const flow = Scenes.layout(chain('flow')).nodes
  assert.ok(flow.a.x < flow.b.x && flow.b.x < flow.c.x && flow.a.y === flow.b.y)
  const down = Scenes.layout(chain('down')).nodes
  assert.ok(down.a.y < down.b.y && down.b.y < down.c.y && down.a.x === down.b.x)
  const hub = Scenes.layout(chain('hub')).nodes
  assert.ok(
    Math.abs(hub.a.x + hub.a.w / 2 - W / 2) < 1 && Math.abs(hub.a.y + hub.a.h / 2 - H / 2) < 1,
    'the first node of a hub is in the middle',
  )
  // Two arrows between the same boxes, there and back, are not drawn on top of each other.
  const pair = Scenes.layout({
    kind: 'diagram', layout: 'flow', nodes: [{ k: 'a', label: 'a' }, { k: 'b', label: 'b' }],
    edges: [{ k: 'a>b', from: 'a', to: 'b' }, { k: 'b>a', from: 'b', to: 'a' }],
  }) // prettier-ignore
  const heightOf = (d) => Number(d.match(/^M-?[\d.]+ (-?[\d.]+)/)[1])
  assert.ok(Math.abs(heightOf(pair.edges['a>b']) - heightOf(pair.edges['b>a'])) >= 20)
  // An arrow that would pass over a box in between goes around it.
  const skip = Scenes.layout({
    kind: 'diagram', layout: 'flow', nodes: ['a', 'b', 'c'].map((k) => ({ k, label: k })),
    edges: [{ k: 'a>b', from: 'a', to: 'b' }, { k: 'b>c', from: 'b', to: 'c' }, { k: 'c>a', from: 'c', to: 'a' }],
  }) // prettier-ignore
  const [x1, y1, , cy1, , cy2] = skip.edges['c>a'].match(/-?[\d.]+/g).map(Number)
  const middle = (y1 + 3 * cy1 + 3 * cy2 + y1) / 8
  assert.ok(
    x1 > 0 && (middle > skip.nodes.b.y + skip.nodes.b.h || middle < skip.nodes.b.y),
    'the arrow back avoids the box in the middle',
  )
  // Odd input: unknown layout, edges to nowhere, repeated and missing keys.
  const odd = Scenes.layout({
    kind: 'diagram', layout: 'spiral',
    nodes: [{ k: 'a', label: 'a' }, { k: 'a', label: 'again' }, null, { label: 'no key' }, { k: 'b' }],
    edges: [{ k: 'a>zz', from: 'a', to: 'zz' }, { k: 'a>a', from: 'a', to: 'a' }, null, { from: 'a', to: 'b' }],
  }) // prettier-ignore
  assert.deepEqual(Object.keys(odd.nodes), ['a', 'b'])
  assert.deepEqual(Object.keys(odd.edges), ['a>b'])
  // What joins the way late stands beside the box before it, with all that leads to it, and not at the far end
  // of a long arrow. A box without an arrow stands where the fewest others are.
  const { nodes: at } = Scenes.layout({
    kind: 'diagram',
    layout: 'flow',
    nodes: ['first', 'cause', 'deeper', 'alone', 'second', 'third', 'last', 'late'].map((k) => ({ k, label: k })),
    edges: ['first second', 'second third', 'third last', 'deeper cause', 'cause last', 'late last'].map((way) => ({ from: way.split(' ')[0], to: way.split(' ')[1] })), // prettier-ignore
  })
  const besides = { cause: 'third', late: 'third', deeper: 'second', alone: 'last' }
  assert.deepEqual(Object.keys(besides).filter((k) => at[k].x !== at[besides[k]].x), []) // prettier-ignore
  // Where a line of boxes turns back, an arrow that has to pass a box runs round the outside with its name.
  // Inside it would cross the arrows that arrive there.
  for (const [layout, along, size, end] of [['flow', 'x', 'w', W], ['down', 'y', 'h', H]]) {
    const ways = ['a b raises', 'b c closes', 'b d closes', 'c e holds back', 'd e holds back', 'e f too little for']
    const scene = {
      kind: 'diagram', layout, nodes: [...'abcdef'].map((k) => ({ k, label: 'Part ' + k })),
      edges: ways.map((way) => ({ k: way[0] + way[2], from: way[0], to: way[2], label: way.slice(4) })),
    }
    const { nodes, edges, labels } = Scenes.layout(scene),
      last = Math.max(...Object.values(nodes).map((box) => box[along] + box[size])),
      far = (k) => Number(edges[k].match(/-?[\d.]+/g)[along === 'x' ? 2 : 3]), // the first control point
      outer = ['ce', 'de'].filter((k) => far(k) > last)
    assert.equal(outer.length, 1, layout + ': one of the two stands beside its goal, and the other runs outside')
    const name = labels[outer[0]]
    assert.ok(name[along] >= last && name[along] + name[size] <= end, layout + ': its name stands there too')
  } // prettier-ignore
  assert.deepEqual(Scenes.layout({ kind: 'diagram' }), { nodes: {}, edges: {}, labels: {} })
  assert.deepEqual(Scenes.layout({ kind: 'points' }), {})
  assert.deepEqual(Scenes.layout(null), {})
}
console.log('PASS layouts point the right way, keep twin arrows apart, go around boxes and survive odd input')

checkDiagram(sceneOf(book, 'diagram'), 'book diagram')
checkDiagram(sceneOf(repo, 'diagram'), 'repo diagram')
console.log('PASS the diagrams of both sample lessons lay out cleanly')

// ---- Sequence: actors left to right, messages top to bottom in the order given
for (const lesson of [book, repo]) {
  const scene = sceneOf(lesson, 'sequence')
  const { actors, messages } = Scenes.layout(scene)
  const columns = scene.actors.map((actor) => actors[actor.k])
  columns.forEach((box, i) => {
    assert.ok(box.x >= 0 && box.x + box.w <= W && box.y >= 0)
    if (i) assert.ok(box.x >= columns[i - 1].x + columns[i - 1].w, 'actors stand side by side')
  })
  const rows = scene.messages.map((message) => messages[message.k])
  rows.forEach((row, i) => {
    const message = scene.messages[i]
    assert.ok(row.y > columns[0].y + columns[0].h && row.y < H, 'a message is under the actors')
    if (i) assert.ok(row.y > rows[i - 1].y + 30, 'each message is under the one before')
    assert.equal(row.x1, actors[message.from].x + actors[message.from].w / 2)
    assert.equal(row.x2, actors[message.to].x + actors[message.to].w / 2)
  })
}
{
  const many = {
    kind: 'sequence',
    actors: Array.from({ length: 5 }, (_, i) => ({ k: 'a' + i, label: 'Actor ' + i })),
    messages: Array.from({ length: 9 }, (_, i) => ({
      k: 'm' + i,
      from: 'a' + (i % 5),
      to: 'a' + ((i + 2) % 5),
      label: 'm',
    })),
  }
  const { messages } = Scenes.layout({
    ...many,
    messages: [...many.messages, { k: 'lost', from: 'a0', to: 'nobody' }],
  })
  const heights = many.messages.map((message) => messages[message.k].y)
  assert.deepEqual(
    heights,
    [...heights].sort((a, b) => a - b),
  )
  assert.ok(heights.at(-1) < H - 20 && heights[1] - heights[0] >= 40)
  assert.equal(messages.lost, undefined)
}
console.log('PASS a sequence keeps its messages in order, top to bottom')

// ---- The map of a repository: one picture, whatever the steps are about
const links = (pairs) =>
  pairs.map(([from, to], i) => ({
    k: from + '>' + to, from, to, label: ['asks for a token', 'reads', 'sends the finished job', 'configuration'][i % 4],
  })) // prettier-ignore
/** A map of n parts. Each step points at `each` links. */
function mapOf(n, pairs, each = 3) {
  const edges = links(pairs.map(([from, to]) => ['p' + from, 'p' + to]))
  const steps = [{ show: ['p0'] }]
  for (let i = 0; i < edges.length; i += each) steps.push({ show: edges.slice(i, i + each).map((e) => e.k) })
  return { kind: 'system', nodes: Array.from({ length: n }, (_, i) => ({ k: 'p' + i, label: 'Part ' + i })), edges, steps }
} // prettier-ignore

/** Points all along a wire: curves in the gaps, straight lines through the columns. */
function pointsOf(d) {
  const points = []
  for (const piece of d.slice(1).split('L')) {
    const [x1, y1, ax, ay, bx, by, x2, y2] = piece.match(/-?[\d.]+/g).map(Number)
    const before = points.at(-1)
    if (before) for (let i = 1; i < 20; i++) points.push({ x: before.x + ((x1 - before.x) * i) / 20, y: y1 })
    for (let i = 0; i <= 20; i++) {
      const t = i / 20,
        u = 1 - t
      points.push({
        x: u * u * u * x1 + 3 * u * u * t * ax + 3 * u * t * t * bx + t * t * t * x2,
        y: u * u * u * y1 + 3 * u * u * t * ay + 3 * u * t * t * by + t * t * t * y2,
      })
    }
  }
  return points
}
const inStage = (box) => box.x >= 0 && box.y >= 0 && box.x + box.w <= W && box.y + box.h <= H

function checkMap(scene, name) {
  const { nodes, edges, labels } = Scenes.layout(scene)
  const parts = Object.entries(nodes)
  assert.equal(parts.length, scene.nodes.length, name + ': every part has a box')
  parts.forEach(([k, box], i) => {
    assert.ok(box.w >= 130 && box.h >= 56 && inStage(box), name + ': ' + k + ' is readable and on the stage')
    for (const [other, its] of parts.slice(0, i))
      assert.ok(!overlap(box, its), name + ': ' + k + ' and ' + other + ' overlap')
  })
  const starts = [...new Set(parts.map(([, box]) => box.x))].sort((a, b) => a - b)
  assert.ok(starts.length <= 5, name + ': at most five columns')
  starts
    .slice(1)
    .forEach((x, i) =>
      assert.ok(x - starts[i] - parts[0][1].w >= 119.9, name + ': a gap has room for the name of a link'),
    )
  for (const x of starts)
    assert.ok(parts.filter(([, box]) => box.x === x).length <= 7, name + ': at most seven rows')
  for (const edge of scene.edges)
    for (const { x, y } of pointsOf(edges[edge.k])) {
      assert.ok(x >= 0 && x <= W && y >= 0 && y <= H, name + ': ' + edge.k + ' leaves the stage')
      for (const [k, box] of parts)
        assert.ok(!overlap({ x, y, w: 0, h: 0 }, box), name + ': ' + edge.k + ' runs over ' + k)
    }
  scene.steps.forEach((step, n) => {
    const { now } = Scenes.state(scene, n),
      shown = scene.edges.filter((edge) => now.has(edge.k))
    shown.forEach(({ k }, i) => {
      assert.ok(labels[k] && inStage(labels[k]), name + ': ' + k + ' has its name on the stage')
      for (const [part, box] of parts)
        assert.ok(!overlap(labels[k], box), name + ': ' + k + ' covers ' + part)
      for (const other of shown.slice(0, i))
        assert.ok(!overlap(labels[k], labels[other.k]), name + ': the names of ' + k + ' and ' + other.k)
    })
  })
  assert.deepEqual(Scenes.layout(scene), { nodes, edges, labels }, name + ': the same every time')
  return { nodes, edges, labels }
}

// prettier-ignore
const thirty = [
  [0, 1], [1, 2], [1, 3], [1, 4], [1, 8], [4, 5], [4, 8], [5, 6], [6, 7], [6, 8], [6, 10], [7, 9], [7, 11], [10, 13], [10, 8],
  [1, 11], [4, 11], [6, 11], [2, 12], [4, 12], [6, 12], [7, 12], [14, 8], [1, 14], [6, 4], [9, 1], [3, 12], [10, 12], [2, 8], [14, 13],
]
// A survey of this app's own pipeline, as a tutor wrote it: links that run in circles, and long names.
const surveyKinds = {
  app: 'actor',
  library: 'store',
  speech: 'service',
  tutor: 'job',
  'pdf-import': 'job',
  'repo-import': 'job',
}
// prettier-ignore
const survey = [
  'app>pdf-import: starts PDF import', 'app>repo-import: starts repository import',
  'app>speech: requests audio', 'app>tutor: requests lessons', 'library>app: opens the course',
  'app>library: saves progress', 'pdf-import>edition: formats the book',
  'repo-import>edition: formats the tour', 'pdf-import>library: installs PDF edition',
  'repo-import>library: installs repository edition', 'pdf-import>study-helper: scans and questions',
  'pdf-import>speech: names audio files', 'repo-import>speech: names audio files',
  'repo-import>github: downloads snapshot', 'repo-import>git: lists files',
  'speech>edition: reads course data', 'library>speech: supplies spoken text',
  'speech>library: adds audio', 'models>speech: loads speech models',
  'speech>lesson-check: decodes lesson steps', 'lesson-check>speech: names step audio',
  'tutor>edition: reads course data', 'library>tutor: supplies source text',
  'tutor>tutor-cli: asks for lesson', 'tutor>lesson-check: submits answers',
  'tutor>library: saves lessons',
].map((line) => {
  const [k, label] = line.split(': '),
    [from, to] = k.split('>')
  return { k, from, to, label }
})
const pipeline = {
  kind: 'system',
  nodes: ['edition', 'speech', 'pdf-import', 'repo-import', 'lesson-check', 'tutor', 'app', 'library', 'study-helper', 'tutor-cli', 'github', 'git', 'models'].map((k) => ({ k, label: k, kind: surveyKinds[k] })),
  edges: survey,
  steps: Array.from({ length: 9 }, (_, i) => ({ show: survey.slice(i * 3, i * 3 + 3).map((edge) => edge.k) })),
} // prettier-ignore
const maps = {
  'the pipeline of this app': pipeline,
  '15 parts, 30 links': mapOf(15, thirty),
  '15 parts, 30 links, 6 in a step': mapOf(15, thirty, 6),
  '15 parts, no links': mapOf(15, []),
  'a chain of 9': mapOf(9, Array.from({ length: 8 }, (_, i) => [i, i + 1])),
  'a cycle of 7': mapOf(7, Array.from({ length: 7 }, (_, i) => [i, (i + 1) % 7])),
  'one part that feeds 14': mapOf(15, Array.from({ length: 14 }, (_, i) => [0, i + 1])),
  'there and back': mapOf(2, [[0, 1], [1, 0]]),
  '2 linked parts, 13 without links': mapOf(15, [[0, 1]]),
  'one part': mapOf(1, []),
} // prettier-ignore
for (const name of Object.keys(maps)) checkMap(maps[name], name)
{
  const { nodes } = Scenes.layout(pipeline)
  const first = Math.min(...Object.values(nodes).map((box) => box.x))
  assert.equal(nodes.app.x, first, 'where links run in circles, the flow starts at who uses it')
}
const sampleMaps = walk.scenes.filter((scene) => scene.kind === 'system')
assert.ok(sampleMaps.length === 3 && sampleMaps[0].nodes.length === 13 && sampleMaps[0].edges.length === 18)
{
  // The scenes of an edition differ in their steps only, so every part and wire stays where it was.
  const [first, ...others] = sampleMaps.map((scene) => checkMap(scene, scene.title))
  for (const other of others) assert.deepEqual([other.nodes, other.edges], [first.nodes, first.edges])
  // An extra link is drawn, but it moves nothing.
  const without = { ...sampleMaps[0], edges: sampleMaps[0].edges.filter((edge) => !edge.extra) },
    plain = Scenes.layout(without)
  assert.ok(without.edges.length < sampleMaps[0].edges.length)
  assert.deepEqual(plain.nodes, first.nodes)
  for (const k of Object.keys(plain.edges)) assert.equal(first.edges[k], plain.edges[k], k + ' stays')
  // The flow runs from left to right.
  assert.ok(first.nodes.dev.x < first.nodes.api.x && first.nodes.api.x < first.nodes.workers.x)
  // Odd input: edges to nowhere, repeated and missing keys, a name without end.
  const odd = Scenes.layout({
    kind: 'system', nodes: [{ k: 'a' }, null, { label: 'no key' }, { k: 3 }, { k: 'a' }],
    edges: [null, { from: 'a', to: 3, label: 'x'.repeat(90) }, { from: 'a', to: 'zz' }, { from: 'a', to: 'a' }], steps: [{ show: ['a>3'] }],
  }) // prettier-ignore
  assert.deepEqual([Object.keys(odd.nodes).sort(), Object.keys(odd.edges)], [['3', 'a'], ['a>3']])
  assert.ok(odd.labels['a>3'].w <= 120 && odd.labels['a>3'].h <= 90)
  assert.deepEqual(Scenes.layout({ kind: 'system' }), { nodes: {}, edges: {}, labels: {} })
}
console.log(
  'PASS a map keeps its parts in place, on the stage and apart, and no wire or name runs over a part (' +
    (Object.keys(maps).length + sampleMaps.length) +
    ' maps)',
)
{
  // "states" is a flow with other boxes.
  const life = sceneOf(walk, 'diagram')
  assert.equal(life.layout, 'states')
  checkDiagram(life, 'states')
  assert.deepEqual(Scenes.layout(life), Scenes.layout({ ...life, layout: 'flow' }))
}
{
  // The names of the arrows stand clear of the boxes and of each other. With more boxes than this,
  // the other layouts have no free place left for the longest names.
  const most = { flow: 9, states: 9, hub: 8, cycle: 9, down: 7 }
  const names = ['asks for a token', 'reads', 'sends the finished job', 'configuration', 'read back later', 'finds template']
  let count = 0
  for (const layout of Object.keys(most))
    for (const pattern of ['chain', 'fan', 'cycle', 'backAndForth', 'tree'])
      for (let n = 2; n <= most[layout]; n++) {
        const keys = Array.from({ length: n }, (_, i) => 'n' + i)
        const edges = new Map(patterns[pattern](keys).map(([from, to]) => [from + '>' + to, { from, to }]))
        const scene = {
          kind: 'diagram', layout, nodes: keys.map((k) => ({ k, label: k })),
          edges: [...edges].map(([k, edge], i) => ({ k, ...edge, label: names[i % names.length] })),
        }
        const name = layout + ' ' + pattern + ' ' + n + ' with names'
        const { nodes } = checkDiagram(scene, name),
          labels = Object.entries(Scenes.layout(scene).labels)
        labels.forEach(([k, label], i) => {
          assert.ok(inStage(label), name + ': the name of ' + k + ' is on the stage')
          for (const node of keys) assert.ok(!overlap(label, nodes[node]), name + ': ' + k + ' covers ' + node)
          for (const [other, its] of labels.slice(0, i)) assert.ok(!overlap(label, its), name + ': ' + k + ' and ' + other)
        })
        count += labels.length
      }
  assert.ok(count > 300)
} // prettier-ignore
console.log('PASS states lie where a flow puts them, and the names of arrows stand clear of the boxes')

// ---- What is visible after each step
{
  const diagram = sceneOf(book, 'diagram')
  assert.deepEqual(sorted(Scenes.state(diagram, -1).on), [])
  assert.deepEqual(sorted(Scenes.state(diagram, -1).now), [])

  // A scene of our own, so that the expected answers can be read here.
  const scene = {
    kind: 'diagram',
    nodes: ['a', 'b', 'c', 'd'].map((k) => ({ k, label: k })),
    edges: [{ k: 'a>b', from: 'a', to: 'b' }, { k: 'b>c', from: 'b', to: 'c' }, { k: 'c>a', from: 'c', to: 'a' }],
    steps: [{ say: '1', show: ['a'] }, { say: '2', show: ['a>b'] }, { say: '3', show: ['b>c', 'a'] }, { say: '4' }, { say: '5', show: ['c>a', 'nothing'] }],
  } // prettier-ignore
  const at = (n) => {
    const { on, now } = Scenes.state(scene, n)
    return [sorted(on).join(' '), sorted(now).join(' ')]
  }
  assert.deepEqual(at(0), ['a', 'a'])
  assert.deepEqual(at(1), ['a a>b b', 'a>b b'], 'an edge brings the node it leads to')
  assert.deepEqual(at(2), ['a a>b b b>c c', 'a b>c c'], 'a key named again is pointed at again')
  assert.deepEqual(at(3), ['a a>b b b>c c', ''], 'a step that shows nothing keeps what is there')
  assert.deepEqual(at(4), ['a a>b b b>c c c>a d', 'c>a d'], 'what no step names appears at the last step')
  assert.deepEqual(at(99), at(4), 'a step past the end is the last step')
  // Backwards gives exactly what forwards gave.
  const forwards = [0, 1, 2, 3, 4].map(at)
  const backwards = [4, 3, 2, 1, 0].map(at).reverse()
  assert.deepEqual(backwards, forwards)
  assert.deepEqual(at(-1), ['', ''])
  assert.deepEqual(at(-7), ['', ''])

  // Every step of both sample lessons: nothing disappears going forwards, "now" is part of "on",
  // only real keys appear, and the last step shows everything.
  let steps = 0
  for (const lesson of [book, repo])
    for (const one of lesson.scenes) {
      let before = new Set()
      one.steps.forEach((step, n) => {
        const { on, now } = Scenes.state(one, n)
        for (const k of before) assert.ok(on.has(k), one.title + ': ' + k + ' stays')
        for (const k of now) assert.ok(on.has(k), one.title + ': ' + k + ' is now, so it is on')
        for (const k of step.show || []) assert.ok(on.has(k) && now.has(k), one.title + ': step shows ' + k)
        before = on
        steps++
      })
      const names = ['points', 'nodes', 'edges', 'rows', 'messages', 'series', 'parts', 'marks'].flatMap(
        (field) => (one[field] || []).map((x) => x.k),
      )
      assert.deepEqual(
        sorted(Scenes.state(one, one.steps.length - 1).on),
        sorted(new Set(names)),
        one.title + ': all is shown at the end',
      )
    }
  assert.equal(steps, 37)
}
console.log('PASS each step shows the right things, an edge brings its nodes, and stepping back undoes it')

{
  // A map is different at its end: what no step mentions stays dim instead of coming up.
  const map = {
    kind: 'system',
    nodes: ['a', 'b', 'c', 'd'].map((k) => ({ k, label: k })),
    edges: [{ k: 'a>b', from: 'a', to: 'b' }, { k: 'b>c', from: 'b', to: 'c' }, { k: 'c>d', from: 'c', to: 'd' }],
    steps: [{ show: ['a>b'] }, { show: ['b>c'] }, { show: ['nothing'] }],
  } // prettier-ignore
  const at = (n) => {
    const { on, now } = Scenes.state(map, n)
    return [sorted(on).join(' '), sorted(now).join(' ')]
  }
  assert.deepEqual(at(-1), ['', ''])
  assert.deepEqual(at(0), ['a a>b b', 'a a>b b'], 'a link brings its two parts')
  assert.deepEqual(at(1), ['a a>b b b>c c', 'b b>c c'], 'both ends of a link light up, also one seen before')
  assert.deepEqual(at(2), ['a a>b b b>c c', ''], 'd and its link were never mentioned')

  // The other new kinds: each step brings what it names, and at the end nothing is missing.
  for (const [kind, field] of [['terms', 'terms'], ['record', 'fields'], ['why', 'parts']]) {
    const scenes = walk.scenes.filter((scene) => scene.kind === kind)
    assert.ok(scenes.length, kind)
    for (const scene of scenes) {
      const keys = scene[field].map((one) => one.k)
      assert.deepEqual(sorted(Scenes.state(scene, 0).now), sorted(scene.steps[0].show), scene.title)
      assert.deepEqual(sorted(Scenes.state(scene, scene.steps.length - 1).on), sorted(keys), scene.title)
      const silent = { ...scene, steps: [{ say: 'nothing is named' }] }
      assert.deepEqual(sorted(Scenes.state(silent, 0).on), sorted(keys), kind + ': nothing stays hidden')
    }
  } // prettier-ignore
  const sure = walk.scenes.filter((scene) => scene.kind === 'why').map((scene) => scene.sure)
  assert.deepEqual(sure, ['record', 'comment', 'inferred'], 'the sample shows every badge')
}
console.log('PASS a map leaves unmentioned parts dim, and terms, records and reasons appear step by step')

// ---- Sliders of a lab
{
  const lab = sceneOf(book, 'lab')
  const defaults = Object.fromEntries(lab.vars.map((one) => [one.k, one.value]))
  assert.deepEqual(Scenes.state(lab, -1).values, defaults)
  let expected = { ...defaults }
  lab.steps.forEach((step, n) => {
    expected = { ...expected, ...(step.set || {}) }
    assert.deepEqual(Scenes.state(lab, n).values, expected)
    assert.ok(
      Number.isFinite(Scenes.evaluate(lab.expr, expected)),
      'the formula of the lab can be worked out',
    )
  })
  assert.deepEqual(
    Scenes.state(lab, 0).values,
    { ...defaults, ...(lab.steps[0].set || {}) },
    'going back puts sliders back',
  )
  const odd = {
    kind: 'lab',
    vars: [{ k: 'x', value: 2, min: 0, max: 4 }],
    steps: [{ set: { x: 99, y: 1, z: 'no' } }, { set: { x: 'no' } }],
  }
  assert.deepEqual(
    Scenes.state(odd, 1).values,
    { x: 4 },
    'a step can only set a slider that exists, to a number inside its range',
  )
}
console.log('PASS a lab step moves the sliders it names, and going back puts them back')

// ---- Scenes with nothing in them
for (const scene of [
  null,
  {},
  { kind: 'points' },
  { kind: 'diagram', steps: [] },
  { kind: 'nonsense', steps: [{}] },
]) {
  const { on, now, values } = Scenes.state(scene, 0)
  assert.ok(on instanceof Set && now instanceof Set && typeof values === 'object')
}
{
  const bare = {
    kind: 'points',
    points: [
      { k: 'a', text: 'a' },
      { k: 'b', text: 'b' },
    ],
  }
  assert.deepEqual(sorted(Scenes.state(bare, 0).on), ['a', 'b'], 'a scene without steps shows everything')
  assert.deepEqual(sorted(Scenes.state(bare, -1).on), [])
}
console.log('PASS empty and broken scenes do not throw')

// ---- The same thing has the same colour in every scene
{
  const box = (k, label) => ({ k, label })
  const lesson = {
    scenes: [
      { kind: 'diagram', nodes: [box('a', 'Producer'), box('b', 'The broker'), box('c', 'Once only')] },
      { kind: 'sequence', actors: [box('a', 'Brokers'), box('b', 'Producers')] },
      { kind: 'compare', columns: ['Broker', 'Queue'], rows: [] },
      { kind: 'terms', terms: [{ k: 't', term: 'producer', meaning: '…' }, null] },
      { kind: 'chart', series: [{ k: 's', label: 'broker' }] },
    ],
  }
  assert.deepEqual(
    [...Scenes.tones(lesson)],
    [
      ['broker', 1],
      ['producer', 2],
    ],
    'counted by scene under one spelling, the most frequent first, and a name that never returns has none',
  )
  assert.equal(Scenes.tones(null).size, 0)
  const many = { scenes: [0, 1].map(() => ({ nodes: [...'abcdefgh'].map((k) => box(k, 'Part ' + k)) })) }
  assert.deepEqual([...Scenes.tones(many).values()], [1, 2, 3, 4, 5, 6], 'there are six colours, never more')

  // Names about the same thing share its colour, also one that stands in a single scene. In one scene they differ.
  const named = (...groups) => ({ kind: 'dist', groups: groups.map((label, i) => box('g' + i, label)) })
  const ill = Scenes.tones({
    scenes: [
      named('Healthy', 'Ill'),
      named('Ill, found', 'Healthy (alarmed)'),
      named('Healthy', 'Ill', 'Doctors'),
      named('Ill', 'Ill, missed'),
    ],
  })
  assert.deepEqual(Object.fromEntries(ill), { ill: 1, healthy: 2, 'ill found': 1, 'healthy alarmed': 2 })

  // So does a name that begins with the name of a thing and says whose or where. Two nouns in a row are another thing.
  const owned = Scenes.tones({ scenes: [named('Ana', 'Log'), named("Ana's hours", 'Log on disk'), named('Log reader', 'Ana')] })
  assert.deepEqual(Object.fromEntries(owned), { ana: 1, log: 2, 'ana s hour': 1, 'log on disk': 2 })

  // A seventh thing shares a colour with one that it never meets, for pictures that need a colour.
  const six = [...'abcdef'].map((k) => 'Part ' + k)
  const more = Scenes.tones({ scenes: [named(...six), named(...six), named('Early', 'Late'), named('Late', 'Early')] })
  assert.deepEqual([...more.values()], [1, 2, 3, 4, 5, 6, 7, 8])
}
console.log('PASS a thing that a lesson returns to keeps one colour')

// ---- Moving: how long, and how
{
  const { motion, glide } = Scenes.kit
  assert.ok(motion.travel(10) < motion.travel(500), 'further takes longer')
  assert.equal(motion.travel(5000), 900, 'but nothing takes so long that the learner has to wait for it')
  assert.deepEqual([glide(0), glide(0.5), glide(1)], [0, 0.5, 1])
  assert.ok(glide(0.1) < 0.1 && glide(0.9) > 0.9, 'slow at both ends')
}
console.log('PASS movement takes a time that fits its distance')

// ---- Numbers as people write them
{
  const { compact, axis } = Scenes.kit
  const written = (...numbers) => numbers.map((n) => compact(n))
  assert.deepEqual(written(0, 7, 2500, 12500, 3e6, 1260000, 999960, 5.25e9), ['0', '7', '2,500', '12.5K', '3M', '1.26M', '1M', '5.25B'])
  assert.deepEqual(written(0.004, 0.0001, 0.125, 3.14159, 123.456, -0.35, -1260000), ['0.004', '0.0001', '0.125', '3.14', '123.5', '-0.35', '-1.26M'])
  // Two lines of an axis never carry the same number.
  for (const [low, high] of [[1200000, 1300000], [0, 0.002], [9000, 21000], [1e9, 1.2e9], [-5, 5], [0.1, 0.35]]) {
    const { ticks, step } = axis(low, high),
      labels = ticks.map((tick) => compact(tick, step))
    assert.equal(new Set(labels).size, labels.length, labels.join(' '))
  }
} // prettier-ignore
console.log('PASS numbers are short without becoming wrong')

// ---- Arrows: each keeps its name close, and none runs under a box that it has nothing to do with
{
  const points = (path) => {
    const [a, b, c, d, e, f, g, h] = path.match(/-?[\d.]+/g).map(Number)
    return Array.from({ length: 51 }, (_, i) => {
      const t = i / 50,
        u = 1 - t
      return { x: u ** 3 * a + 3 * u * u * t * c + 3 * u * t * t * e + t ** 3 * g, y: u ** 3 * b + 3 * u * u * t * d + 3 * u * t * t * f + t ** 3 * h } // prettier-ignore
    })
  }
  const gap = (p, r) => Math.hypot(Math.max(r.x - p.x, 0, p.x - r.x - r.w), Math.max(r.y - p.y, 0, p.y - r.y - r.h))
  const nodes = (n) => Array.from({ length: n }, (_, i) => ({ k: 'n' + i, label: 'Part ' + i }))
  const edge = (from, to, label) => ({ from: 'n' + from, to: 'n' + to, label })
  const cases = {
    'a chain with a way back': ['flow', 5, [edge(0, 1, 'asks for a page'), edge(1, 2, 'reads'), edge(2, 3, 'sends blocks'), edge(3, 4, 'answers'), edge(4, 0, 'remembers the answer')]],
    'an arrow over two columns': ['flow', 4, [edge(0, 1, 'writes'), edge(1, 2, 'copies'), edge(2, 3, 'shows'), edge(0, 3, 'asks about blocks')]],
    'three ways out of one box': ['flow', 5, [edge(0, 1, 'upload packages'), edge(0, 2, 'push images'), edge(0, 3, 'publish an index'), edge(2, 4, 'tags recorded')]],
    'a hub': ['hub', 6, [1, 2, 3, 4, 5].map((i) => edge(0, i, 'talks to ' + i))],
    'a box in the middle row that skips a column': ['flow', 7, [edge(0, 1, 'offloads'), edge(2, 3, 'asks'), edge(2, 6, 'sends'), edge(3, 6, 'fills'), edge(4, 5, 'stores')]],
    'a row of three in the way': ['down', 6, [edge(0, 2, 'copy'), edge(0, 3, 'copy'), edge(0, 4, 'copy'), edge(2, 5, 'one'), edge(3, 5, 'two'), edge(4, 5, 'three'), edge(1, 5, 'runs before')]],
    'two copies that disagree': ['flow', 6, [edge(0, 1, 'after the job'), edge(1, 2, 'collected'), edge(2, 3, 'loads'), edge(2, 4, 'loads'), edge(3, 5, 'says'), edge(4, 5, 'says')]],
  } // prettier-ignore
  for (const [name, [layout, n, edges]] of Object.entries(cases)) {
    const made = Scenes.layout({ kind: 'diagram', layout, nodes: nodes(n), edges })
    for (const { from, to } of edges) {
      const way = points(made.edges[from + '>' + to]),
        label = made.labels[from + '>' + to]
      assert.ok(Math.min(...way.map((p) => gap(p, label))) < 30, `${name}: ${from}>${to} has its name beside it`)
      for (const [k, box] of Object.entries(made.nodes))
        if (k !== from && k !== to)
          assert.ok(way.filter((p) => !gap(p, box)).length < 2, `${name}: ${from}>${to} does not run under ${k}`)
      // An arrow that starts where the head of another one is looks like one arrow with two heads.
      for (const other of edges) {
        const [start, end] = [way[0], points(made.edges[other.from + '>' + other.to]).at(-1)]
        assert.ok(Math.hypot(start.x - end.x, start.y - end.y) > 14, `${name}: ${from}>${to} starts at the head of ${other.from}>${other.to}`)
      }
    }
  }
  // Between five columns there is little room, and a word in two pieces is no word.
  for (const name of ['generated text', 'offloads generation', 'messages', 'parameters']) {
    const edges = [0, 1, 2, 3].map((i) => edge(i, i + 1, name))
    const { labels } = Scenes.layout({ kind: 'diagram', layout: 'flow', nodes: nodes(5), edges: [...edges, edge(0, 4, 'ends')] })
    assert.equal(labels['n0>n1'].lines.join(' '), name)
  }
  const long = { kind: 'diagram', layout: 'flow', nodes: nodes(2), edges: [edge(0, 1, 'AbstractCoordinatorHeartbeatResponseHandlerFactory')] }
  assert.ok(Scenes.layout(long).labels['n0>n1'].lines.every((line) => /^[A-Z]/.test(line)), 'a long name ends its lines where a part of it ends')
}
console.log('PASS arrows keep their names close and stay clear of other boxes')

// ---- A step that shows a chain tells it link by link
{
  const edges = [
    { k: 'b>c', from: 'b', to: 'c' },
    { k: 'a>b', from: 'a', to: 'b' },
    { k: 'a>d', from: 'a', to: 'd' },
    { k: 'c>e', from: 'c', to: 'e' },
  ]
  const turns = (...now) => Scenes.kit.turnsOf(edges, new Set(now))
  assert.deepEqual(turns('a>b', 'b>c', 'a>d'), { 'b>c': 1, 'a>b': 0, 'a>d': 0 })
  assert.deepEqual(turns('a>b', 'c>e'), { 'a>b': 0, 'c>e': 0 }, 'arrows that do not meet start together')
  const ring = ['a>b', 'b>c', 'c>a'].map((k) => ({ k, from: k[0], to: k[2] }))
  const around = Scenes.kit.turnsOf(ring, new Set(['a>b', 'b>c', 'c>a']))
  assert.ok(Object.values(around).every((turn) => turn >= 0 && turn < 3), 'a ring ends somewhere')
}
console.log('PASS arrows are followed in the order in which they lead')

// ---- Colours for code: nothing is lost, and a word inside a string is not a word
{
  const python = Scenes.kit.grammar('python')
  for (const line of ['def f(x):  # say "hi"', "  name = 'a # b' + str(12.5)", '', '   ', "it's odd"])
    assert.equal(python(line).map(([, piece]) => piece).join(''), line, 'every letter is still there')
  assert.deepEqual(python('return "if"'), [['word', 'return'], ['', ' '], ['string', '"if"']])
  assert.deepEqual(python('x = """open'), [['', 'x'], ['', ' = '], ['string', '"""open']])
  assert.deepEqual(python('if still')[0], ['string', 'if still'], 'a long string goes on in the next line')
  const java = Scenes.kit.grammar('Java')
  assert.deepEqual(java('a /* b')[2], ['comment', '/* b'])
  assert.deepEqual(java('c */ int')[0], ['comment', 'c */'])
} // prettier-ignore
console.log('PASS code keeps every letter when it gets its colours')

// ---- The file keeps to itself: one name, no page needed, nothing run as code
{
  const source = fs.readFileSync(path.join(root, 'reader', 'scenes.js'), 'utf8')
  assert.ok(
    !/\beval\s*\(|new Function|\bFunction\s*\(|innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(
      source,
    ),
    'no eval, no Function, no HTML from text',
  )
  const vm = require('node:vm')
  const context = vm.createContext({})
  vm.runInContext(source + '\nthis.names = typeof Scenes', context)
  assert.equal(context.names, 'object')
  assert.deepEqual(Object.keys(context).sort(), ['names'], 'no global name is added')
  // app.js and the other page scripts share one list of top-level names with this file.
  const declared = source.split('\n').filter((line) => /^(const|let|var|function|class)\b/.test(line))
  assert.deepEqual(declared, ['const Scenes = (() => {'])
  assert.throws(() => Scenes.draw(null, {}), 'drawing needs a page')
}
console.log(
  'PASS scenes.js loads without a page, declares only Scenes and never turns text into code or HTML',
)

// ---- A slider of a lab shows the number that the result is worked out with, also between two steps
{
  const page = require('./fake-page').fakePage()
  const host = document.createElement('div')
  page.body.replaceChildren(host)
  const rate = { k: 'r', label: 'Rate', min: 0.05, max: 1.05, value: 0.15, step: 0.1 }
  Scenes.draw(host, { kind: 'lab', expr: 'r * 100', vars: [rate], result: { label: 'R', digits: 0 }, steps: [] })
  assert.equal(host.querySelectorAll('.sc-control-head')[0].children[1].textContent, '0.15')
  assert.equal(host.querySelectorAll('.sc-result-value')[0].textContent, '15')
  // A saved lesson can start or set a slider between two of its positions. The voice says that number.
  const steps = [{ say: 'x' }, { say: 'x', set: { r: 0.42 } }, { say: 'x', set: { r: 3 } }],
    made = document.createElement('div')
  page.body.replaceChildren(made)
  const view = Scenes.draw(made, { kind: 'lab', expr: 'r * 100', vars: [{ ...rate, value: 0.27 }], result: { label: 'R', digits: 0 }, steps }) // prettier-ignore
  const seen = () => [
    made.querySelectorAll('.sc-control-head')[0].children[1].textContent,
    made.querySelectorAll('input')[0].getAttribute('aria-valuetext'),
    made.querySelectorAll('.sc-result-value')[0].textContent,
  ]
  assert.deepEqual(seen(), ['0.27', '0.27', '27'])
  view.apply(1, true)
  assert.deepEqual(seen(), ['0.42', '0.42', '42'])
  const slider = made.querySelectorAll('input')[0]
  slider.value = '0.55'
  slider.fire('input')
  assert.deepEqual(seen(), ['0.55', '0.55', '55'])
  view.apply(2, true)
  assert.deepEqual(seen(), ['1.05', '1.05', '105'], 'and never beyond its end')
}
console.log('PASS a slider of a lab shows its number between two steps')
