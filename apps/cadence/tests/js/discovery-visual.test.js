// Exercise the discovery controls with real events and a tiny page. No edition or saved progress.
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const Scenes = require('../../reader/scenes.js')

class Element extends EventTarget {
  constructor(tag) {
    super()
    this.tag = tag
    this.children = []
    this.attributes = {}
    this.style = {}
    this.textContent = ''
  }
  append(...children) { this.children.push(...children) }
  replaceChildren(...children) { this.children = children }
  setAttribute(name, value) { this.attributes[name] = String(value) }
  set innerHTML(_) { assert.fail('Never parse lesson text as HTML') }
  getBoundingClientRect() { return { left: 0, width: 200 } }
  setPointerCapture(id) { this.captured = id }
  focus() { this.focused = true }
  get text() { return this.textContent + this.children.map((child) => child.text).join(' ') }
  all(tag) {
    return [this, ...this.children.flatMap((child) => child.all())].filter((e) => !tag || e.tag === tag)
  }
  fire(name, props) {
    this.dispatchEvent(Object.assign(new Event(name), props))
  }
}

let reduced = true
const frames = new Set()
const context = vm.createContext({
  Scenes, AbortController, performance,
  document: { createElement: (tag) => new Element(tag), createElementNS: (_, tag) => new Element(tag) },
  matchMedia: () => ({ matches: reduced }),
  requestAnimationFrame: (fn) => frames.add(fn) && fn,
  cancelAnimationFrame: (fn) => frames.delete(fn),
})
const script = fs.readFileSync(require.resolve('../../reader/discovery-visual.js'), 'utf8')
const mount = vm.runInContext(script + '\nDiscoveryVisual.mount', context)
const host = new Element('div')
const button = (label) => host.all('button').find((b) => b.text.includes(label))
let saved
function show(visual, initial) {
  saved = null
  const dispose = mount(host, visual, (value) => { saved = structuredClone(value) }, initial)
  assert.equal(saved, null, 'Opening or restoring a visual must not write progress')
  return dispose
}

for (const kind of ['sequence', 'trace']) {
  const steps = [{ label: 'Read', detail: 'Open file' }, { label: 'Parse', detail: '<img onerror=bad()>' }]
  const dispose = show({ kind, steps }, { index: 9 })
  assert.match(host.text, /Open file/)
  button('Parse').fire('click')
  assert.match(host.text, /<img onerror=bad\(\)>/)
  assert.deepEqual(saved, { index: 1 })
  const old = button('Read')
  dispose()
  old.fire('click')
  assert.deepEqual(saved, { index: 1 }, 'Detached controls do not write progress')
  const restored = show({ kind, steps }, saved)
  assert.match(host.text, /<img onerror=bad\(\)>/)
  button('Start again').fire('click')
  assert.deepEqual(saved, { index: 0 })
  button('Read').fire('keydown', { key: 'ArrowDown' })
  assert.equal(button('Parse').focused, true)
  assert.deepEqual(saved, { index: 1 })
  button('Parse').fire('keydown', { key: 'Home' })
  assert.deepEqual(saved, { index: 0 })
  restored()
}
console.log('PASS discovery steps, literal text and teardown')

{
  let seen = 0
  const steps = [{ label: 'Claim', detail: 'one' }, { label: 'Reason', detail: 'two' }]
  const dispose = mount(host, { kind: 'sequence', steps }, () => {}, {}, () => seen++)
  assert.equal(seen, 0)
  button('Reason').fire('click')
  assert.equal(seen, 1, 'opening the last step is reported')
  dispose()
}

const comparison = { kind: 'compare', labels: ['Base', 'Small', 'Wide'], unit: 'ms', condition: 'Fixed load' }
show({ ...comparison, values: [-1.2, 0, -1.1] })
button('Wide').fire('click')
assert.deepEqual(saved, { index: 2 })
assert.match(host.text, /\+0\.1 ms/)
assert.match(host.text, /Fixed load/)
show({ ...comparison, values: [0, 0, 0] }, saved)
assert.match(host.text, /0 ms/)
assert.equal(button('Wide').attributes['aria-pressed'], 'true')
console.log('PASS discovery comparisons with negative, decimal and equal values')

const lab = { kind: 'lab', variable: 'Length', min: -1, max: 1, value: 0, step: 0.1,
  expr: 'x^2', unit: 'm²', condition: 'Square' }
show(lab, { x: -0.5 })
assert.match(host.text, /0\.25 m²/)
assert.match(host.text, /\(-0\.5\)\^2/)
assert.match(host.text, /0 to 1 m²/)
const [range] = host.all('input')
assert.equal(range.attributes['aria-label'], 'Length')
range.value = '0.3'
range.fire('input')
assert.match(host.text, /0\.09 m²/)
range.fire('change')
assert.deepEqual(saved, { x: 0.3 })
const chart = host.all('svg')[0]
const drag = { pointerId: 34, isPrimary: true, button: 0 }
chart.fire('pointerdown', { ...drag, clientX: 10 })
chart.fire('pointermove', { ...drag, clientX: -50 })
assert.equal(range.value, -1)
chart.fire('pointerup', { ...drag, clientX: 900 })
assert.deepEqual(saved, { x: 1 })
show({ ...lab, expr: 'x.constructor()' })
assert.match(host.text, /formula/i)
assert.equal(host.all('input').length, 0)
show({ ...lab, step: 1e-20 })
assert.equal(host.all('input').length, 0)
console.log('PASS discovery lab, bounded range and formula rejection')

const tiles = { kind: 'tiles' }
const dispose = show(tiles, { a: 99, swap: -5 })
assert.match(host.text, /3² \+ 4² = 25/)
button('Join gaps').fire('click')
assert.deepEqual(saved, { a: 3, swap: 1 })
assert.match(host.text, /c² = 25/)
assert.equal(frames.size, 0)
button('Reshape').fire('click')
assert.notEqual(saved.a, 3)
const [floor] = host.all('svg')
const touch = { pointerId: 42, isPrimary: true, button: 0 }
floor.fire('pointerdown', { ...touch, clientX: 100 })
floor.fire('pointermove', { ...touch, clientX: 150 })
floor.fire('pointerup', { ...touch, clientX: 150 })
assert.equal(saved.swap, 0.5)
assert.equal(floor.captured, 42)
reduced = false
host.all('button')[0].fire('click')
assert.equal(frames.size, 1)
const [last] = frames
frames.delete(last)
last(performance.now() + 1500)
assert.equal(saved.swap, 1)
button('Separate gaps').fire('click')
assert.equal(frames.size, 1)
dispose()
assert.equal(frames.size, 0)
console.log('PASS discovery tile motion, drag, reduced motion and animation cleanup')

// At each slider stop, independently project the rigid tiles onto their edge normals.
// A separating line between each pair proves that the areas never double count a patch.
function separated(a, b) {
  return [a, b].some((tile) => tile.some(([x, y], index) => {
    const [x2, y2] = tile[(index + 1) % 3]
    const project = ([px, py]) => (y2 - y) * px - (x2 - x) * py
    const left = a.map(project)
    const right = b.map(project)
    return Math.max(...left) <= Math.min(...right) + 1e-6 ||
      Math.max(...right) <= Math.min(...left) + 1e-6
  }))
}
for (const a of [2, 3, 4, 5]) {
  const close = show(tiles, { a })
  const [scrub] = host.all('input')
  const groups = host.all('svg')[0].children.filter((g) => g.attributes.transform)
  assert.equal(groups.length, 4)
  for (let i = 0; i <= 100; i++) {
    scrub.value = i
    scrub.fire('input')
    const polygons = groups.map(({ attributes, children }) => {
      assert.equal(children[0].attributes.d, 'M0 0H' + a * 30 + 'L0 ' + (7 - a) * 30 + 'Z')
      const pose = attributes.transform.match(/^translate\((\S+) (\S+)\) rotate\((\d+)\)$/)
      const angle = Number(pose[3]) * Math.PI / 180
      const cos = Math.cos(angle), sin = Math.sin(angle)
      return [[0, 0], [30 * a, 0], [0, 30 * (7 - a)]].map(([u, v]) => [
        Number(pose[1]) + cos * u - sin * v, Number(pose[2]) + sin * u + cos * v,
      ])
    })
    for (const [index, triangle] of polygons.entries()) {
      assert.ok(triangle.flat().every((v) => v >= -1e-6 && v <= 210 + 1e-6))
      assert.ok(polygons.slice(index + 1).every((other) => separated(triangle, other)))
    }
  }
  close()
}
console.log('PASS discovery tiles stay inside the floor without overlap at all 404 slider stops')

show({ ...comparison, unit: '%', values: [25, 50, 75] })
button('Small').fire('click')
assert.match(host.text, /\+25 percentage points/)
show({ ...lab, value: 0.15 })
assert.equal(host.all('input').length, 0)
show({ ...lab, expr: '1 / x' })
assert.equal(host.all('input').length, 0)
console.log('PASS discovery percentage points, off-grid start and undefined results')

// One setup cost trades off against a lower cost per item. Neither smaller nor larger
// is always preferable, so the reader should describe the gap without picking a winner.
const duel = { kind: 'duel', variable: 'Items', min: 1, max: 5, step: 1, value: 2,
  labels: ['Single', 'Batch'], exprs: ['3*x', '6+x'], unit: 'ms', condition: 'Fixed setup time' }
reduced = true
const closeDuel = show(duel, { x: 1.5 })
assert.match(host.text, /Items · x = 2/)
assert.match(host.text, /Single.*6 ms/)
assert.match(host.text, /Batch.*8 ms/)
assert.match(host.text, /3 × 2/)
assert.match(host.text, /6\+2/)
assert.match(host.text, /B − A = \+2 ms/)
assert.match(host.text, /Fixed setup time/)
button('Find tie').fire('click')
assert.deepEqual(saved, { x: 3 })
assert.match(host.text, /Tie/)
const marks = host.all('svg')[0].children.filter(el => el.attributes['data-series'])
assert.equal(marks.length, 2)
assert.equal(marks[0].attributes.transform, marks[1].attributes.transform)
button('Step').fire('click')
assert.deepEqual(saved, { x: 4 })
assert.match(host.text, /B − A = −2 ms/)
assert.notEqual(marks[0].attributes.transform, marks[1].attributes.transform)
assert.equal(frames.size, 0)
closeDuel()
console.log('PASS two formulas on one scale, tie, gap and reduced motion')

reduced = false
const stopDuel = show({ ...duel, exprs: ['3*x', '7+x'] }, saved)
assert.match(host.text, /x = 4/)
button('Find switch').fire('click')
assert.deepEqual(saved, { x: 4 })
assert.match(host.text, /Order flips from 3 to 4/)
assert.equal(button('Find tie'), undefined)
button('Play').fire('click')
assert.match(host.text, /x = 1/)
assert.equal(frames.size, 1)
button('Pause').fire('click')
assert.equal(frames.size, 0)
assert.deepEqual(saved, { x: 1 })
button('Resume').fire('click')
const [finish] = frames
frames.delete(finish)
finish(performance.now() + 20000)
assert.deepEqual(saved, { x: 5 })
button('Replay').fire('click')
const [duelPlot] = host.all('svg')
duelPlot.fire('pointerdown', { ...drag, clientX: 0 })
duelPlot.fire('pointerup', { ...drag, clientX: 100 })
assert.deepEqual(saved, { x: 3 })
assert.equal(frames.size, 0)
const [duelRange] = host.all('input')
duelRange.value = '2'
duelRange.fire('input')
duelRange.fire('change')
assert.deepEqual(saved, { x: 2 })
button('Play').fire('click')
assert.equal(frames.size, 1)
stopDuel()
assert.equal(frames.size, 0)
assert.deepEqual(saved, { x: 2 })
console.log('PASS discrete order reversal, resume, replay, scrub and teardown')

show({ ...duel, labels: ['<b>Base</b>', 'Higher'], exprs: ['0.1', 'x + 0.1'], unit: '%' })
assert.match(host.text, /<b>Base<\/b>/)
assert.match(host.text, /\+2 percentage points/)
assert.equal(button('Find tie'), undefined)
assert.equal(button('Find switch'), undefined)
for (const invalid of [
  { exprs: ['x', 'alert(x)'] }, { exprs: ['x', '1 / (x - 5)'] }, { exprs: ['x'] }, { labels: [] },
  { exprs: ['x', 'x + 0'] }, { exprs: ['1', '2'] }, { value: 2.5 }, { step: 0.001 },
]) {
  show({ ...duel, ...invalid })
  assert.equal(host.all('input').length, 0)
  assert.equal(host.all('button').length, 0)
}
console.log('PASS constant reference, percentage units and invalid comparisons')

show({ ...duel, exprs: ['x + 1000000000000', '1000000000003'] })
assert.match(host.text, /B − A = \+1 ms/)
button('Find tie').fire('click')
assert.deepEqual(saved, { x: 3 })
assert.match(host.text, /Tie/)
console.log('PASS large output values do not turn distinct results into a tie')

const alternate = {
  kind: 'trace', steps: [{ label: 'L4', detail: 'if remaining:' }, { label: 'L5', detail: 'return work()' }],
  fork: { change: 'Assume zero.', steps: ['if remaining:', 'Skip work.'] },
}
const cleanupFork = show(alternate)
assert.ok(button('What if'))
button('What if').fire('click')
assert.match(host.text, /Skip work/)
assert.match(host.text, /return work/)
assert.deepEqual(saved, { index: 1, changed: true })
button('L4').fire('click')
assert.match(host.text, /Same step/)
cleanupFork()
show(alternate, saved)
assert.match(host.text, /Assume zero/)
button('Original only').fire('click')
assert.deepEqual(saved, { index: 0, changed: false })
console.log('PASS what-if trace · first change, comparison and restored steps')

show({ ...duel, exprs: ['0.1*x', '0.3'], value: 3 })
assert.match(host.text, /Near tie/)
assert.equal(button('Find switch'), undefined)
console.log('PASS decimal rounding does not imply a change in order')
