// Checks reader/scenes-data.js: what a row of cells, a table and a running program hold after each step,
// where everything stands, what is read out, and that the page shows just that, whichever way a learner
// came to a step. What it looks like has to be judged in a browser, with tests/lessons/demo.html.
//
// Run with: node tests/js/scenes-data.test.js

'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { fakePage } = require('./fake-page')

const page = fakePage()
const root = path.join(__dirname, '..', '..')
const Scenes = require(path.join(root, 'reader', 'scenes.js'))
globalThis.Scenes = Scenes
require(path.join(root, 'reader', 'scenes-data.js'))

/** Nothing may change a lesson. With this, trying to do so is an error. */
function frozen(value) {
  if (value && typeof value === 'object') Object.values(Object.freeze(value)).forEach(frozen)
  return value
}
const samples = frozen(JSON.parse(fs.readFileSync(path.join(root, 'tests', 'lessons', 'data.json'), 'utf8'))).scenes
const sample = (title) => samples.find((scene) => scene.title.startsWith(title))
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)

// ---- track: what each action does to a row and to a pointer
{
  /** Rows and pointers in short: "a b . @1" has two cells, an empty place and a pointer at the second cell. */
  const short = ({ rows, pointers }) =>
    rows.map((row) => row.cells.map((cell) => cell?.text ?? '.').join(' ')).join(' | ') +
    pointers.map((pointer) => ' @' + pointer.at).join('')
  const after = (row, at, ...actions) =>
    Scenes.trackState(
      {
        rows: [{ k: 'r', label: 'R', ...row }],
        pointers: at == null ? [] : [{ k: 'p', label: 'P', row: 'r', at }],
        steps: [{ do: actions }],
      },
      0,
    )
  const abc = { cells: ['a', 'b', 'c'] },
    ring = { ...abc, size: 4 },
    gap = { cells: ['a', null, 'c'], size: 4 },
    log = { ...abc, numbered: true, start: 40 }
  for (const [row, at, action, expected] of [
    [abc, 1, { add: 'r', text: 'd' }, 'a b c d @1'],
    [abc, 1, { take: 'r' }, 'b c @0'], // the pointer goes along with its cell
    [abc, 0, { take: 'r' }, 'b c @0'],
    [abc, 1, { pop: 'r' }, 'a b @1'],
    [abc, 3, { pop: 'r' }, 'a b @2'],
    [abc, 1, { write: 'r', at: 1, text: 'x' }, 'a x c @1'],
    [abc, 1, { write: 'r', at: 3, text: 'x' }, 'a b c x @1'],
    [abc, 1, { swap: 'r', at: [2, 0] }, 'c b a @1'],
    [abc, 1, { move: 'p', to: 3 }, 'a b c @3'],
    [abc, 1, { move: 'p', to: 9 }, 'a b c @3'],
    [abc, 1, { move: 'p', to: -2 }, 'a b c @0'],
    // A row of a fixed size keeps its empty places.
    [ring, 1, { add: 'r', text: 'd' }, 'a b c d @1'],
    [ring, 1, { take: 'r' }, 'b c . . @0'],
    [ring, 1, { pop: 'r' }, 'a b . . @1'],
    [ring, 4, { pop: 'r' }, 'a b . . @4'],
    [ring, 1, { swap: 'r', at: [0, 3] }, '. b c a @1'],
    [ring, 1, { write: 'r', at: 3, text: 'x' }, 'a b c x @1'],
    [ring, 1, { write: 'r', at: 0, text: '' }, '. b c . @1'],
    // At a place between others, those that stand there make room, and pointers go along with their cells.
    [abc, 1, { add: 'r', text: 'x', at: 1 }, 'a x b c @2'],
    [abc, 0, { add: 'r', text: 'x', at: 1 }, 'a x b c @0'],
    [abc, 2, { add: 'r', text: 'x', at: 0 }, 'x a b c @3'],
    [abc, 3, { add: 'r', text: 'x', at: 0 }, 'x a b c @3'],
    [abc, 3, { add: 'r', text: 'x', at: 3 }, 'a b c x @3'],
    [abc, 2, { take: 'r', at: 1 }, 'a c @1'],
    [abc, 0, { take: 'r', at: 2 }, 'a b @0'],
    [ring, 3, { add: 'r', text: 'x', at: 1 }, 'a x b c @3'],
    [ring, 2, { take: 'r', at: 1 }, 'a c . . @1'],
    [{ ...abc, size: 5 }, 0, { add: 'r', text: 'x', at: 4 }, 'a b c . x @0'],
    [gap, 2, { add: 'r', text: 'x', at: 0 }, 'x a c . @2'], // only as far as the next empty place
    [gap, 2, { add: 'r', text: 'x', at: 1 }, 'a x c . @2'],
    // In a numbered row a place is called by its number.
    [log, 41, { write: 'r', at: 42, text: 'x' }, 'a b x @1'],
    [log, 41, { move: 'p', to: 43 }, 'a b c @3'],
    [log, 41, { add: 'r', text: 'x', at: 42 }, 'a b x c @1'],
    [{ ...log, start: -2 }, null, { move: 'p', to: 0 }, 'a b c'],
    // What cannot be done changes nothing.
    [{ cells: [] }, 0, { take: 'r' }, ' @0'],
    [{ cells: [] }, 0, { pop: 'r' }, ' @0'],
    [{ ...abc, size: 3 }, 0, { add: 'r', text: 'd' }, 'a b c @0'],
    [{ ...abc, size: 3 }, 0, { add: 'r', text: 'd', at: 1 }, 'a b c @0'],
    [abc, 1, { add: 'r', text: 'd', at: 4 }, 'a b c @1'],
    [abc, 1, { add: 'r', text: 'd', at: -1 }, 'a b c @1'],
    [abc, 1, { add: 'r', text: 'd', at: 'x' }, 'a b c @1'],
    [abc, 1, { take: 'r', at: 3 }, 'a b c @1'],
    [gap, 1, { take: 'r', at: 1 }, 'a . c . @1'],
    [abc, 1, { swap: 'r', at: [1, 1] }, 'a b c @1'],
    [abc, 1, { swap: 'r', at: [1, 3] }, 'a b c @1'],
    [abc, 1, { write: 'r', at: 7, text: 'x' }, 'a b c @1'],
    [log, 41, { write: 'r', at: 0, text: 'x' }, 'a b c @1'],
    [abc, 1, { add: 'other', text: 'x' }, 'a b c @1'],
    [abc, 1, { move: 'other', to: 0 }, 'a b c @1'],
    [abc, 1, { move: 'p', to: 0, row: 'other' }, 'a b c @1'],
    [abc, 1, { dance: 'r' }, 'a b c @1'],
  ])
    assert.equal(short(after(row, at, action)), expected, JSON.stringify([row, at, action]))
  // On a full shelf the last one makes room for a new one, and the pointer still shows which goes next.
  const full = { ...abc, size: 3 }
  assert.equal(short(after(full, 2, { pop: 'r' }, { add: 'r', text: 'x', at: 0 })), 'x a b @2')
  assert.equal(short(after(full, 2, { take: 'r', at: 1 }, { add: 'r', text: 'b', at: 0 })), 'b a c @2')
  const many = after({ cells: Array(20).fill('x') }, null, { add: 'r', text: 'y' })
  assert.equal(short(many), Array(16).fill('x').join(' '), '16 at most')
  const twins = { rows: [{ k: 'r', cells: ['a'] }, { k: 'r', cells: ['b'] }, { cells: ['c'] }], pointers: [{ k: 'p', row: 'r' }, { k: 'p', row: 'r' }, { row: 'r' }] } // prettier-ignore
  assert.equal(short(Scenes.trackState(twins, 0)), 'a @0', 'one for each key')

  // After a record was taken from a log, the others keep their numbers.
  const taken = after(log, 41, { take: 'r' }, { mark: 'r', at: [41], as: 'good' })
  assert.deepEqual([taken.rows[0].first, taken.rows[0].cells[0].text, taken.rows[0].cells[0].as], [41, 'b', 'good'])
  assert.equal(after(log, 41, { take: 'r', at: 41 }).rows[0].first, 40, 'the first one is still number 40')

  // A cell stays the same one when it moves, so that the page can move it instead of drawing another.
  const ids = (state) => state.rows.flatMap((row) => row.cells.map((cell) => cell.id))
  assert.deepEqual(ids(after(abc, 0)), [0, 1, 2])
  assert.deepEqual(ids(after(abc, 0, { swap: 'r', at: [0, 2] })), [2, 1, 0])
  assert.deepEqual(ids(after(abc, 0, { write: 'r', at: 1, text: 'x' })), [0, 1, 2])
  assert.deepEqual(ids(after(abc, 0, { take: 'r' }, { add: 'r', text: 'a' })), [1, 2, 0], 'it went to the end')
  assert.deepEqual(ids(after(abc, 0, { take: 'r' }, { add: 'r', text: 'z' })), [1, 2, 3], 'this is another one')
  assert.deepEqual(ids(after(abc, 0, { take: 'r', at: 1 }, { add: 'r', text: 'b', at: 0 })), [1, 0, 2], 'to the front')
  const rows = [{ k: 'x', label: 'X', cells: ['job'] }, { k: 'y', label: 'Y', cells: [] }]
  const over = (...steps) => Scenes.trackState({ rows, steps: steps.map((actions) => ({ do: actions })) }, 9)
  const pointers = ['x', 'y'].map((k) => ({ k, label: k, row: k, at: 0 })),
    stands = Scenes.trackState({ rows, pointers, steps: [{ do: [{ add: 'x', text: 'z', at: 0 }] }] }, 0).pointers
  assert.deepEqual(stands.map(({ at }) => at), [1, 0], 'only the pointers of that row go along') // prettier-ignore
  assert.deepEqual(ids(over([{ take: 'x' }, { add: 'y', text: 'job' }])), [0], 'from one row to the other')
  assert.deepEqual(ids(over([{ take: 'x' }], [{ add: 'y', text: 'job' }])), [1], 'but not a step later')

  // A mark stays until the cell gets another one or a new text. Without "as" a cell only lights up.
  const marks = (...actions) => after(abc, null, ...actions).rows[0].cells.map((cell) => cell.as)
  const good = { mark: 'r', at: [0, 1], as: 'good' }
  assert.deepEqual(marks(good), ['good', 'good', 'plain'])
  assert.deepEqual(marks(good, { mark: 'r', at: [0] }, { mark: 'r', at: 1, as: 'old' }), ['good', 'old', 'plain'])
  assert.deepEqual(marks(good, { mark: 'r', at: [0], as: 'great' }), ['plain', 'good', 'plain'])
  assert.deepEqual(marks(good, { swap: 'r', at: [1, 2] }), ['good', 'plain', 'good'])
  assert.deepEqual(marks(good, { write: 'r', at: 0, text: 'x' }), ['plain', 'good', 'plain'])
  assert.deepEqual(after(abc, null, good, { mark: 'r', at: [2] }).touched, ['cell 0', 'cell 1', 'cell 2'])

  // A new record with the number and the text of one in another log is a copy of it.
  const twice = [{ k: 'x', label: 'X', cells: ['a', 'b'], numbered: true }, { k: 'y', label: 'Y', cells: ['a'], numbered: true }] // prettier-ignore
  const copies = (text, rows = twice) => Scenes.trackState({ rows, steps: [{ do: [{ add: 'y', text }] }] }, 0).copies
  assert.deepEqual([copies('b'), copies('c')], [[{ id: 3, of: 1 }], []])
  assert.deepEqual(copies('b', twice.map((row) => ({ ...row, numbered: row.k === 'x' }))), [])
  const again = { rows: [{ ...twice[0], cells: ['b', 'a'] }, twice[1]], steps: [{ do: [{ take: 'y' }, { add: 'y', text: 'a' }] }] } // prettier-ignore
  assert.deepEqual(Scenes.trackState(again, 0).copies, [], 'what only went to the end is no copy')

  // What is not shown yet has no place. A number stands under each cell, and behind the last one only for a
  // pointer. Pointers at the same place stand side by side.
  const scene = { rows: [{ k: 'r', label: 'R', ...log }, { k: 's', label: 'S', cells: ['x'] }], pointers: ['p', 'q'].map((k) => ({ k, label: k, row: 'r', at: 43 })) } // prettier-ignore
  const plan = Scenes.trackLayout(scene),
    places = (...on) => Scenes.trackPlaces(plan, Scenes.trackState(scene, -1), new Set(on)),
    keys = (...on) => [...places(...on).keys()].join(', ')
  assert.equal(keys('r'), 'cell 0, cell 1, cell 2, number r 40, number r 41, number r 42')
  assert.equal(keys('r', 'p'), keys('r') + ', number r 43, pointer p')
  assert.equal(keys('s', 'p'), 'cell 3')
  const both = places('r', 'p', 'q')
  assert.ok(both.get('pointer q').at.x - both.get('pointer p').at.x > 20)
}
console.log('PASS a row of cells does what each action says, and a cell stays the same one when it moves')

// ---- track: everything has its place on the stage, also in the largest picture
const STAGE = { x: 0, y: 0, w: Scenes.width, h: Scenes.height }
const inside = (one, { x, y, w, h }) => one.x >= x && one.y >= y && one.x + one.w <= x + w && one.y + one.h <= y + h
const apart = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y
/** All boxes are on the stage, and no two of them meet. Half a unit is no fault. */
function checkBoxes(boxes, name) {
  const all = boxes.map(({ x, y, w, h }) => ({ x: x + 0.5, y: y + 0.5, w: w - 1, h: h - 1 }))
  all.forEach((one, i) => {
    assert.ok(inside(one, STAGE), name + ': on the stage, ' + JSON.stringify(one))
    for (const other of all.slice(i + 1))
      assert.ok(apart(one, other), name + ': apart, ' + JSON.stringify([one, other]))
  })
}
const READER = 'Consumer group B' // as long as the name of a pointer may be
let layouts = 0
for (const count of range(1, 4))
  for (const cells of [1, 5, 16])
    for (const pointers of range(0, 4))
      for (const numbered of [false, true]) {
        const row = { label: 'Row number 1', cells: Array(cells).fill('abc'), numbered, start: 1200 }
        const scene = {
          rows: range(1, count).map((n) => ({ ...row, k: 'r' + n })),
          // All of them at the end of the last row, where the room is smallest.
          pointers: range(1, pointers).map((n) => ({ k: 'p' + n, label: READER, row: 'r' + count, at: 2000 })),
          steps: [{ do: [{ take: 'r1' }, { swap: 'r1', at: [1202, 1203] }] }],
        }
        const name = 'track ' + [count, cells, pointers, numbered].join(' '),
          on = new Set([...scene.rows, ...scene.pointers].map((one) => one.k)),
          plan = Scenes.trackLayout(scene),
          wide = (words) => 1.12 * 24 * plan.u * Scenes.kit.widthOf(words)
        for (const n of [0, -1]) {
          const places = [...Scenes.trackPlaces(plan, Scenes.trackState(scene, n), on)]
          const of = (kind) => places.filter(([key]) => key.startsWith(kind)).map(([, place]) => place)
          const names = plan.beside ? [] : [...plan.rows.values()].map((one) => ({ x: one.x, y: one.name })),
            flags = of('pointer').map(({ at, w }) => ({ x: at.flag, y: at.y + plan.stem, w, h: 36 * plan.u }))
          const boxes = [
            ...names.map((at) => ({ ...at, w: 300, h: 34 * plan.u })),
            ...of('cell').map(({ at }) => ({ ...at, w: plan.w, h: plan.h })),
            ...of('number').map(({ at }) => ({ ...at, w: plan.w, h: 28 * plan.u })),
            ...flags,
          ]
          checkBoxes(boxes, name)
          // Names and numbers can be read in full.
          for (const { w } of flags) assert.ok(w >= wide(READER) + 20, name + ': the name of a pointer')
          of('number').forEach(({ at, row }, i, all) => {
            const before = all[i - 1]
            if (before?.row !== row) return
            assert.ok(at.x - before.at.x > wide('1200') + 5, name + ': numbers stand apart')
          })
          if (n === 0) continue
          // The whole picture stands in the middle of the stage.
          const [{ x }] = plan.rows.values(),
            [first] = boxes,
            last = Math.max(...boxes.map((box) => box.y + box.h))
          assert.ok(Math.abs(plan.left + x + plan.slots * plan.pitch - 1200) < 1, name + ': sideways')
          assert.ok(Math.abs(first.y + last - 620) < 60, name + ': from top to bottom')
        }
        assert.ok(plan.size >= 24 && plan.u >= 1, name + ': every letter can be read')
        assert.ok(plan.h >= 40, name + ': a cell is high enough for its text')
        layouts++
      }
{
  // How wide a cell is. tests/python/test_scene_data.py expects that a text fits into the same widths.
  const pitch = (count, cells) => {
    const rows = range(1, count).map((n) => ({ k: 'r' + n, label: 'R', cells: Array(cells).fill('a') }))
    return Math.round(Scenes.trackLayout({ rows }).pitch)
  }
  assert.deepEqual([pitch(1, 1), pitch(1, 4), pitch(1, 5), pitch(2, 4), pitch(1, 16)], [240, 240, 200, 200, 69])

  // A name beside its row has two lines, which fit into the 100 units that it has from top to bottom.
  const LONG = 'Account file, one page each',
    lines = [LONG.slice(0, 13), LONG.slice(14)]
  for (const count of [3, 4])
    for (const cells of [1, 2, 3, 6, 16]) {
      const rows = range(1, count).map((n) => ({ k: 'r' + n, label: n < 2 ? LONG : 'Log', cells: Array(cells).fill('a') })),
        plan = Scenes.trackLayout({ rows })
      const width = Math.max(...lines.map(Scenes.kit.widthOf)) * 1.12 * plan.name
      assert.ok(width <= plan.names - 29 && 2 * 1.15 * plan.name <= 100, [count, cells, plan.name].join(' '))
      assert.ok(plan.name >= 20 && plan.left >= 39, [count, cells, plan.name, plan.left].join(' '))
    } // prettier-ignore
}
console.log('PASS ' + layouts + ' tracks fit on the stage with one to four rows, up to 16 cells and four pointers')

// ---- grid: what a step writes, marks and lights up
{
  const grid = {
    rows: ['one', 'two'],
    columns: ['x', 'y', 'z'],
    cells: [[1, 2, 3], [4, null, '70 %']], // prettier-ignore
  }
  const after = (...steps) => Scenes.gridState({ ...grid, steps }, steps.length - 1),
    texts = (state) => state.cells.map((row) => row.map((cell) => cell.text || '.').join(' ')).join(' | ')
  assert.equal(texts(after()), '1 2 3 | 4 . 70 %')
  const written = after({ do: [{ write: [2, 2], value: 5 }, { write: [1, 1], value: null }] }) // prettier-ignore
  assert.equal(texts(written), '. 2 3 | 4 5 70 %')
  assert.deepEqual(written.wrote, [{ r: 1, c: 1, was: '' }, { r: 0, c: 0, was: '1' }]) // prettier-ignore
  assert.equal(texts(after({ do: [{ write: [3, 1], value: 9 }, { write: [1, 4], value: 9 }] })), '1 2 3 | 4 . 70 %')

  const marked = after({ do: [{ mark: [[1, 2], [2, 3]], as: 'bad' }] }, { do: [{ mark: [[1, 2]] }] }) // prettier-ignore
  assert.deepEqual(marked.cells.flat().map((cell) => cell.as), ['plain', 'bad', 'plain', 'plain', 'plain', 'bad']) // prettier-ignore
  assert.deepEqual(marked.spots, [[0, 1]], 'only what this step is about lights up')
  const again = after({ do: [{ mark: [[1, 2]], as: 'bad' }] }, { show: ['r1c2'], do: [{ write: [1, 2], value: 7 }] }) // prettier-ignore
  assert.deepEqual([again.cells[0][1].as, again.spots], ['plain', [[0, 1]]], 'a new value is not wrong any more')

  const lit = (...show) => {
    const { lit: of, spots } = after({ show })
    return [of.rows, of.columns, spots]
  }
  assert.deepEqual(lit('r2'), [[1], [], []])
  assert.deepEqual(lit('c3', 'c1'), [[], [2, 0], []])
  assert.deepEqual(lit('r2c3'), [[], [], [[1, 2]]])
  assert.deepEqual(lit('r2', 'c3'), [[1], [2], [[1, 2]]], 'a row and a column are about the cell where they meet')
  assert.deepEqual(lit('r3', 'c4', 'r0c1', 'r1c9', 'total'), [[], [], []], 'what is not there')

  // The bands over the table: over each lit row, over neighbours together, and to a single cell from both sides.
  const plan = Scenes.gridLayout(grid)
  const bands = (show, actions) =>
    [...Scenes.gridBands(plan, after({ show, do: actions }))].map(([key, { box, soft }]) => {
      const lines = key.startsWith('row') ? box.h / plan.h : box.w / plan.w
      return key + ' over ' + Math.round(10 * lines) / 10 + (soft ? ', soft' : '')
    })
  assert.deepEqual(bands(['r1']), ['row 0 over 1'])
  assert.deepEqual(bands(['c1', 'c2']), ['column 0 over 2'])
  assert.deepEqual(bands(['c1', 'c3']), ['column 0 over 1', 'column 1 over 1'])
  assert.deepEqual(bands(['r1', 'r2']), [], 'a band over everything would single out nothing')
  assert.deepEqual(bands(['r2c2']), ['row 0 over 1, soft', 'column 0 over 1, soft'])
  assert.deepEqual(bands(['r1'], [{ write: [2, 2], value: 1 }]), ['row 0 over 1'])
  assert.deepEqual(bands(['r2', 'c2'], [{ write: [2, 2], value: 1 }]), ['row 0 over 1', 'column 0 over 1'])
  const sources = bands(['r2', 'c2', 'r1c1'], [{ write: [2, 2], value: 1 }])
  assert.deepEqual(sources, ['row 0 over 1, soft', 'column 0 over 1, soft'], 'they step back behind the sources')
  assert.deepEqual(bands(['r1', 'r2c2']), ['row 0 over 1'], 'where nothing is written there are no sources')
  const cross = Scenes.gridBands(plan, after({ show: ['r2c2'] })),
    { box: across } = cross.get('row 0'),
    { box: down } = cross.get('column 0'),
    near = (a, b) => assert.ok(Math.abs(a - b) < 1, a + ' is ' + b)
  near(across.x + across.w, plan.x + 2 * plan.w) // both end with the cell
  near(down.y + down.h, plan.y + 2 * plan.h)
  near(across.y, plan.y + plan.h)
  near(down.x, plan.x + plan.w)

  // The colours start at zero, unless all values lie close together. Values below zero have their own.
  const shade = (values, value) => {
    const { scale } = Scenes.gridLayout({ rows: ['r'], columns: values.map(String), cells: [values], shade: true })
    const { below, strength } = Scenes.gridShade(scale, value)
    return [below, Math.round(strength * 100)]
  }
  assert.deepEqual([shade([0.2, 0.8], 0.2), shade([0.2, 0.8], 0.8)], [[false, 25], [false, 100]]) // prettier-ignore
  assert.deepEqual([shade([90, 95, 100], 90), shade([90, 95, 100], 95)], [[false, 0], [false, 50]]) // prettier-ignore
  assert.deepEqual([shade([-4, 2], -4), shade([-4, 2], 2)], [[true, 100], [false, 50]]) // prettier-ignore
  assert.deepEqual(shade(['10 %', '20 %'], 10), [false, 50])
  assert.equal(Scenes.gridLayout({ rows: ['r'], columns: ['a', 'b'], cells: [['x', 5]], shade: true }).shade, false)
  // A comma before three digits separates thousands, and the largest number has the strongest colour.
  assert.deepEqual(shade([800, '1,200', 300, '12,500'], 12500), [false, 100])
  assert.deepEqual(shade(['1,000,000', 500000], 500000), [false, 50])
  assert.equal(Scenes.gridLayout({ rows: ['r'], columns: ['a', 'b'], cells: [['1,5', '0,500']], shade: true }).shade, false)
}
console.log('PASS a table holds what its steps wrote, and a step lights up rows, columns and where they meet')

// ---- grid: its place on the stage, and the same room as in pipeline/scene_data.py
{
  const room = (scene) => [Scenes.gridLayout(scene).w, Scenes.gridLayout(scene).h].map(Math.round)
  // Long words take all the room there is. tests/python/test_scene_data.py expects that room, because the
  // checker cuts texts to it. Short values leave the cells narrower.
  assert.deepEqual(room(sample('Which word')), [136, 58])
  const four = { rows: ['one', 'two', 'three'], columns: ['a', 'b', 'c', 'd'], cells: [[1, 2, 3, 4]], shade: true }
  assert.deepEqual(room(four), [173, 140])
  assert.deepEqual(room(sample('Two yellow peas')), [211, 170])
  let count = 0
  for (const r of range(1, 8))
    for (const c of range(1, 8))
      for (const shade of [false, true])
        for (const corner of ['', 'place on the shelf ↓ by each order →']) {
          const name = (n) => 'quite a long name ' + n,
            cells = Array(r).fill(Array(c).fill(0.123)),
            scene = { rows: range(1, r).map(name), columns: range(1, c).map(name), cells, shade, corner },
            { x, y, w, h, headW, headH, size, head } = Scenes.gridLayout(scene),
            legend = shade && r * c > 1 ? 54 : 0
          const box = { x: x - headW, y: y - headH, w: headW + c * w, h: headH + r * h + legend }
          assert.ok(inside(box, STAGE), r + ' × ' + c + ' ' + JSON.stringify(box))
          assert.ok(Math.abs(2 * box.x + box.w - 1200) < 1, r + ' × ' + c + ': in the middle')
          assert.ok(Math.abs(2 * box.y + box.h - 620) < 12, r + ' × ' + c + ': from top to bottom, too')
          assert.ok(size >= 24 && head >= 24, r + ' × ' + c + ': every letter can be read')
          assert.ok(h >= 50 && w >= 90, r + ' × ' + c + ': a cell has room for its text')
          count++
        }
  // In a low row there is no space for a name in two lines, so the names get a wider column.
  const low = { rows: Array(8).fill('two words'), columns: ['a'], cells: [[1]] }
  assert.ok(Scenes.gridLayout(low).headW >= 1.12 * 28 * Scenes.kit.widthOf('two words') + 14)
  // In a high row it has, but a short name stands in one line all the same, if the cells leave the room.
  const high = { rows: ['n = 1', 'n = 39', 'n = 40'], columns: ['n × n + n + 41', 'prime?'], cells: [[43, 'yes']] },
    { headW, head, w } = Scenes.gridLayout(high)
  assert.ok(headW >= 1.12 * 28 * Scenes.kit.widthOf('n = 39') + 14, 'a name such as n = 39 is not divided')
  assert.ok(w >= 1.12 * head * Scenes.kit.widthOf(high.columns[0]) + 20, 'two headings do not touch')
  // A Chinese or Japanese sign is about as wide as two Latin letters, and a long name can break between two.
  const table = (name) => Scenes.gridLayout({ rows: ['a', 'b'], columns: [name, ...'cdefgh'], cells: [[1]] })
  const chinese = '消息队列的长度和时间', // invented: “length and time of a queue”
    wide = table(chinese)
  assert.ok(wide.headH > table('c').headH, 'there is room for two lines above the column')
  assert.ok(wide.head * chinese.length <= 2 * wide.w, 'and the name fits into them')
  // Beside eight low rows a name stands on one line, and a sign is about as wide as its letters are high.
  const eight = Array.from({ length: 8 }, () => '消息队列长度')
  assert.ok(Scenes.gridLayout({ rows: eight, columns: ['a'], cells: [[1]] }).headW >= 28 * 6)
  console.log('PASS ' + count + ' tables from 1 × 1 to 8 × 8 fit on the stage')
}

// ---- trace: the line that runs, what the variables hold, what was printed
{
  const scene = frozen({
    code: ['a = 1', 'a = a + 1', 'print(a)'],
    vars: ['a', 'b'],
    steps: [
      { line: 1, set: { a: '1' } },
      { line: 2, set: { a: '2', c: '9' }, ask: true },
      { line: 3, out: '2' },
      { set: { b: '0', a: '2' } },
      { line: 7, out: '' },
    ],
  })
  const after = (n) => {
    const { line, last, vars, out, printed } = Scenes.traceState(scene, n)
    const held = vars.map((one) => one.name + '=' + [one.value, ...one.before].join('<') + (one.changed ? '!' : ''))
    return [line, last, held.join(' '), out.join(' '), printed, vars.some((one) => one.asked)]
  }
  assert.deepEqual(after(-1), [-1, -1, 'a= b=', '', false, false])
  assert.deepEqual(after(0), [0, -1, 'a=1! b=', '', false, false])
  assert.deepEqual(after(1), [1, 0, 'a=2<1! b=', '', false, true])
  assert.deepEqual(after(2), [2, 1, 'a=2<1 b=', '2', true, false])
  assert.deepEqual(after(3), [2, 2, 'a=2<1! b=0!', '2', false, false], 'the same value again is not an earlier one')
  assert.deepEqual(after(4), [2, 2, 'a=2<1 b=0', '2', false, false], 'there is no line 7')
  const names = Scenes.traceState({ vars: ['a', 'a', null, 'b', 'c', 'd', 'e', 'f', 'g'] }, 0).vars
  assert.equal(names.map((one) => one.name).join(''), 'abcdef', 'six at most, and each only once')

  // What all lines are set in by is left out, and a line that is too long goes on below, without a loss.
  const long = '        result = combine(first_part_of_the_answer, second_part_of_the_answer, "and a longer text")',
    code = ['\tdef f(self):', '', long, '        return result'],
    plan = Scenes.traceLayout({ ...scene, code })
  assert.deepEqual([...plan.lines.slice(0, 2), plan.lines[3]], ['def f(self):', '', '    return result'])
  const own = plan.rows.filter((row) => row.line === 2)
  assert.ok(own.length > 1)
  assert.equal(own.map((row, i) => (i ? row.words.trimStart() : row.words)).join(''), plan.lines[2])
  for (const { words, at } of own) {
    const indent = words.search(/\S/)
    assert.ok(plan.lines[2].startsWith(words.slice(indent), at + indent), '`at` is where these words begin')
  }

  // Long values take much room, but not so much that a line of the code breaks which could stand whole.
  const list = '[tea, bread, milk]',
    order = ['order = ["tea", "bread", "milk"]', 'trial = order', 'trial.remove("milk")'],
    shared = Scenes.traceLayout({ code: order, vars: ['order', 'trial'], steps: [{ line: 1, set: { order: list } }, { line: 3, set: { order: '[tea, bread]' }, out: '2' }] }) // prettier-ignore
  assert.equal(shared.rows.length, 3)
  assert.ok(shared.size > 24)
  assert.ok(shared.past[0].w >= 24 + list.length * 0.602 * 24, 'the value before is there from end to end')

  let count = 0
  for (const lines of [1, 8, 16])
    for (const vars of range(1, 6))
      for (const letters of [1, 24])
        for (const width of [10, 80])
          for (const more of [{}, { file: 0, start: 1200 }]) {
            const names = range(1, vars).map((n) => 'variable_number_' + n),
              set = Object.fromEntries(names.map((name) => [name, '7'.repeat(letters)])),
              steps = [{ line: 1, set, out: 'x'.repeat(40) }]
            const odd = { code: Array(lines).fill('x'.repeat(width)), vars: names, steps, ...more },
              { x, y, w, h, size, big, lead, rows, boxes, out } = Scenes.traceLayout(odd),
              name = 'trace ' + [lines, vars, letters, width, JSON.stringify(more)].join(' ')
            checkBoxes([{ x, y, w, h }, ...boxes, out], name)
            assert.ok(size >= 24 && big >= 24, name + ': every letter can be read')
            assert.ok(boxes.every((box) => box.w >= letters * 0.602 * big), name + ': a value fits into its box')
            assert.ok(rows.every(({ words }) => words.length * 0.602 * size < w - 60), name + ': no line is cut')
            const fits = more.file === 0 ? 14 : 16
            if (rows.length <= fits) assert.ok(rows.length * lead + 28 <= h, name + ': all lines are in view')
            if (more.file === 0) assert.ok(y >= 80, name + ': the button has its place above the code')
            count++
          }
  console.log('PASS ' + count + ' programs fit on the stage, and a long line goes on below')
}

// ---- On the page
const problems = []
console.error = (error) => problems.push(error)
/** The scene on a fresh stage. */
function draw(scene, options = {}) {
  const host = document.createElement('div')
  page.body.replaceChildren(host)
  const view = Scenes.draw(host, scene, options)
  const heard = () => host.querySelectorAll('.sc-hidden').map((words) => words.textContent).join()
  return { ...view, host, heard, all: (selector) => host.querySelectorAll(selector) }
}
/** Everything that can be seen, sorted, because the order on the page says nothing about the picture. */
function picture({ host }) {
  const seen = []
  const visit = (one) => {
    const { zIndex, ...style } = one.style
    if (style.opacity !== undefined && Number(style.opacity) === 0) return
    seen.push(JSON.stringify([one.tagName, [...one.classes].sort(), one.words, one.attributes, style]))
    one.children.forEach(visit)
  }
  host.querySelector('.sc-stage').children.forEach(visit)
  seen.push(host.querySelector('.sc-hidden').textContent)
  return seen.sort()
}

/** The largest and busiest that a lesson may hold: every step does four things. */
const busy = frozen([
  {
    kind: 'track',
    title: 'Busy',
    rows: range(1, 4).map((n) => ({
      ...{ k: 'r' + n, label: 'Row ' + n, cells: range(1, 12).map((i) => String(i)), numbered: n < 3, start: 9 * n },
    })),
    pointers: range(1, 4).map((n) => ({ k: 'p' + n, label: 'Reader ' + n, row: 'r' + n, at: 9 * n })),
    steps: range(0, 7).map((n) => ({
      say: String(n),
      show: n ? [] : ['r1', 'r2', 'r3', 'r4', 'p1', 'p2', 'p3', 'p4'],
      do: [
        ...[{ take: 'r4' }, { add: 'r3', text: String(n + 1) }, { swap: 'r4', at: [n, 9 - n] }],
        ...[{ move: 'p' + ((n % 4) + 1), to: 40 - n, row: 'r' + (((n + 1) % 4) + 1) }],
      ],
    })),
  },
  {
    kind: 'grid',
    title: 'Busy',
    shade: true,
    rows: range(1, 8).map(String),
    columns: range(1, 8).map(String),
    cells: range(1, 8).map((r) => range(1, 8).map((c) => r * c)),
    steps: range(1, 8).map((n) => ({
      say: String(n),
      show: n % 2 ? ['r' + n, 'c' + n] : ['r' + n + 'c1'],
      do: range(1, 4).map((c) => (c === 4 ? { mark: [[n, n]], as: 'bad' } : { write: [n, c], value: -n })),
    })),
  },
  {
    kind: 'trace',
    title: 'Busy',
    code: range(1, 16).map((n) => 'a' + (n % 6) + ' = step(' + 'argument, '.repeat(6) + n + ')'),
    vars: range(0, 5).map((n) => 'a' + n),
    steps: range(1, 8).map((n) => ({
      ...{ say: String(n), line: ((n * 7) % 16) + 1, out: 'line ' + n, ask: n === 4 },
      set: Object.fromEntries(range(0, 5).map((i) => ['a' + i, String(n * i).repeat(8)])),
    })),
  },
  // Everything that stays from step to step: a new name, a key, and a line between two boxes.
  {
    kind: 'track',
    title: 'Names and meanings',
    rows: [{ k: 'r', label: 'Kept', cells: ['a', 'b'] }],
    steps: [
      { show: ['r'], do: [{ mark: 'r', at: [0], as: 'bad', means: 'lost' }] },
      { do: [{ name: 'r', text: 'Rebuilt' }] },
      { do: [{ mark: 'r', at: [1], as: 'old', means: 'before' }, { write: 'r', at: 0, text: 'c' }] },
    ],
  },
  {
    kind: 'trace',
    title: 'One object',
    code: ['a = []', 'b = a', 'b = [1]'],
    vars: ['a', 'x', 'b'],
    steps: [
      { line: 1, set: { a: '[0]', x: '2' } },
      { line: 2, set: { b: '[0]' }, same: ['a', 'b'] },
      { line: 3, set: { b: '[1]' } },
    ],
  },
])

// ---- Whichever way one came to a step, the picture is the same
for (const scene of [...samples, ...busy]) {
  const steps = range(-1, scene.steps.length - 1),
    expected = steps.map((n) => {
      const jumped = draw(scene)
      jumped.apply(n, true)
      assert.equal(page.waiting, 0)
      return picture(jumped)
    })
  const played = draw(scene),
    check = (n, way) => assert.deepEqual(picture(played), expected[n + 1], `“${scene.title}”, step ${n} ${way}`)
  const go = (n, ms, way) => {
    played.apply(n)
    page.later(ms)
    if (ms > 2000) check(n, way)
  }
  played.apply(-1, true)
  for (const n of steps.slice(1)) go(n, 2400, 'forwards')
  for (const n of steps.toReversed()) go(n, 2400, 'backwards')
  // Faster than things can move, and back again in the middle of a movement.
  for (const ms of [0, 90, 250, 700]) for (const n of steps) go(n, ms)
  go(1, 130)
  go(0, 2400, 'after turning round on the way')
  page.calm = true
  for (const n of steps) go(n, 0), check(n, 'without motion')
  assert.equal(page.waiting, 0)
  page.calm = false
}
assert.deepEqual(problems.splice(0), [])
console.log('PASS forwards, backwards, by a jump, in a hurry and without motion one sees the same')

// ---- On the way: what a learner sees moving
{
  const at = (element) => element.style.transform.match(/-?[\d.]+/g).map(Number),
    textOf = (one) => one.querySelector('.sc-track-text').textContent,
    cell = (view, text) => view.all('.sc-track-cell').filter((one) => textOf(one) === text),
    place = (view, text) => at(cell(view, text)[0])
  const row = { k: 'r', label: 'R', cells: ['a', 'b', 'c'] }
  /** A track with everything on it. Its own steps begin with the third, apply(2). */
  const start = (scene) => {
    const view = draw({ kind: 'track', title: 't', ...scene, steps: [{ show: ['r', 's', 'p'] }, {}, ...scene.steps] })
    view.apply(1, true)
    return view
  }
  /** What a step left behind, until the next one: the number of lines and of their heads, and texts. */
  const left = (view) => {
    const [lines, heads, texts] = ['trace', 'head', 'gone'].map((name) =>
      view.all('.sc-data-' + name).filter((one) => Number(one.style.opacity ?? 1)),
    )
    return [lines.length, heads.length, texts.map((one) => one.textContent).join()]
  }

  // Two cells change places: each goes its own way, one above and one below, and neither jumps.
  const swapped = start({ rows: [row], steps: [{ do: [{ swap: 'r', at: [0, 2] }] }] }),
    [[first, y], [third]] = ['a', 'c'].map((text) => place(swapped, text)) // prettier-ignore
  swapped.apply(2)
  page.later(250)
  const [a, c] = ['a', 'c'].map((text) => place(swapped, text))
  assert.ok((a[1] - y) * (c[1] - y) < -100, 'one above and one below')
  assert.ok(a[0] > first + 20 && c[0] < third - 20, 'both are on their way')
  assert.deepEqual(left(swapped), [0, 0, ''], 'no trace before they have arrived')
  page.later(2000)
  assert.deepEqual([place(swapped, 'a'), place(swapped, 'c')], [[third, y], [first, y]]) // prettier-ignore
  assert.deepEqual(left(swapped), [1, 2, ''], 'an arc with two heads shows that they changed places')

  // The front of a queue leaves, and only then the others move up.
  const queue = start({ rows: [row], steps: [{ do: [{ take: 'r' }] }] }),
    [front, second] = ['a', 'b'].map((text) => place(queue, text)[0])
  queue.apply(2)
  page.later(112)
  assert.ok(place(queue, 'a')[1] < y && cell(queue, 'a')[0].style.opacity < 1, 'the front is leaving')
  assert.ok(place(queue, 'a')[0] < front, 'to the left')
  assert.equal(place(queue, 'b')[0], second, 'the others still wait')
  page.later(2000)
  assert.equal(cell(queue, 'a').length, 0)
  assert.equal(place(queue, 'b')[0], front, 'the second is the front now')
  assert.deepEqual(left(queue), [0, 0, '↖\uFE0E a'])
  const other = start({ rows: [row], steps: [{ do: [{ pop: 'r' }, { write: 'r', at: 0, text: 'z' }] }, {}] })
  other.apply(2)
  page.later(112)
  assert.ok(place(other, 'c')[0] > third, 'the end leaves to the right')
  page.later(2400)
  assert.deepEqual(left(other), [0, 0, 'a,c ↗\uFE0E'], 'a text that was written over, and one that is gone')
  other.apply(3)
  assert.deepEqual(left(other), [0, 0, ''], 'the next step clears them away')

  // From the middle to the front: over the others, which make room, and an arc shows where it was.
  const used = start({ rows: [row], steps: [{ do: [{ take: 'r', at: 1 }, { add: 'r', text: 'b', at: 0 }] }] })
  used.apply(2)
  page.later(200)
  assert.ok(place(used, 'b')[1] < y - 40 && place(used, 'a')[0] > front + 20)
  page.later(2000)
  assert.deepEqual(['b', 'a', 'c'].map((text) => place(used, text)[0]), [front, second, place(other, 'z')[0] + 2 * (second - front)]) // prettier-ignore
  assert.deepEqual(left(used), [1, 1, ''])
  // A cell that only had to make room has no arc, also when the step is about it.
  const pushed = start({ rows: [row], steps: [{ do: [{ add: 'r', text: 'x', at: 0 }, { mark: 'r', at: [2] }] }, { do: [{ take: 'r' }] }] }) // prettier-ignore
  pushed.apply(2)
  page.later(2400)
  assert.ok(place(pushed, 'b')[0] > second && left(pushed)[0] === 0)
  // One that leaves from the middle goes straight up, and a new one comes from above.
  const middle = start({ rows: [row], steps: [{ do: [{ take: 'r', at: 1 }] }, { do: [{ add: 'r', text: 'x', at: 1 }] }] }) // prettier-ignore
  middle.apply(2)
  page.later(112)
  assert.ok(place(middle, 'b')[0] === second && place(middle, 'b')[1] < y)
  page.later(2000)
  assert.deepEqual(left(middle), [0, 0, '↑\uFE0E b'])
  const gone = Number(middle.all('.sc-data-gone').at(-1).getAttribute('x'))
  assert.ok(gone > second && gone < second + (second - front), 'it is named where it was')
  middle.apply(3)
  page.later(112)
  assert.ok(place(middle, 'x')[0] === second && place(middle, 'x')[1] < y && place(middle, 'c')[0] > second)

  // There is room for one kind of trace above a row, and what is gone can be seen nowhere else.
  const both = start({ rows: [row], steps: [{ do: [{ swap: 'r', at: [0, 1] }, { write: 'r', at: 2, text: 'y' }] }] })
  both.apply(2)
  page.later(2400)
  assert.deepEqual(left(both), [0, 0, 'c'])

  // What goes from one row to another flies there, as one and the same cell.
  const rows = [row, { k: 's', label: 'S', cells: ['x'] }],
    moved = start({ rows, steps: [{ do: [{ take: 'r' }, { add: 's', text: 'a' }] }] }),
    [from] = cell(moved, 'a'),
    above = at(from)[1]
  moved.apply(2)
  page.later(200)
  assert.deepEqual(cell(moved, 'a'), [from], 'there is only one, and it is still the same')
  assert.equal(from.style.opacity, 1, 'which can be seen all the way')
  page.later(2000)
  assert.ok(at(from)[1] > above + 100 && at(from)[0] > place(moved, 'x')[0], 'it stands behind x in the other row')
  const forward = start({ rows, steps: [{ do: [{ take: 'r', at: 1 }, { add: 'r', text: 'b', at: 0 }] }] })
  forward.apply(2)
  page.later(2400)
  assert.deepEqual(left(forward), [1, 1, ''], 'only the row it moved in has an arc')

  // A copy comes out of its original in the other log.
  const logs = [{ ...row, numbered: true }, { k: 's', label: 'S', cells: ['a', 'b'], numbered: true }],
    copied = start({ rows: logs, steps: [{ do: [{ add: 's', text: 'c' }] }] }),
    original = place(copied, 'c')
  copied.apply(2)
  page.later(32)
  const [, copy] = cell(copied, 'c').map(at)
  assert.ok(Math.hypot(copy[0] - original[0], copy[1] - original[1]) < 30)
  page.later(2000)
  assert.ok(at(cell(copied, 'c')[1])[1] > original[1] + 100)

  // A step that does two things does one after the other.
  const walk = draw(sample('One walk'))
  walk.apply(2, true)
  const [hand] = walk.all('.sc-track-flag'),
    [x63, x28] = ['63', '28'].map((text) => place(walk, text)[0]),
    stood = at(hand)[0]
  walk.apply(3)
  page.later(320)
  assert.ok(at(hand)[0] > stood + 100, 'first the hand goes on')
  assert.deepEqual([place(walk, '63')[0], place(walk, '28')[0]], [x63, x28], 'and the books still stand')
  page.later(2400)
  assert.deepEqual([place(walk, '63')[0], place(walk, '28')[0]], [x28, x63])

  // A record is added at the end, and a pointer glides there.
  const log = start({
    rows: [{ ...row, numbered: true }, { k: 's', label: 'S', cells: ['x'] }],
    pointers: [{ k: 'p', label: 'P', row: 'r', at: 0 }],
    steps: [{ do: [{ add: 'r', text: 'd' }] }, { do: [{ move: 'p', to: 3 }] }, { do: [{ move: 'p', to: 3 }] }, { do: [{ move: 'p', to: 0, row: 's' }] }], // prettier-ignore
  })
  log.apply(2)
  page.later(120)
  const flying = place(log, 'd')
  page.later(2000)
  const [end] = place(log, 'd')
  assert.ok(flying[0] > end + 20, 'it comes from the right')
  const centre = (selector) => {
    const element = log.all(selector).at(-1)
    return Math.round(at(element)[0] + parseFloat(element.style.width) / 2)
  }
  const before = centre('.sc-track-flag')
  log.apply(3)
  page.later(200)
  const between = centre('.sc-track-flag')
  page.later(2000)
  const record = Math.round(place(log, 'd')[0] + parseFloat(cell(log, 'd')[0].style.width) / 2)
  assert.equal(centre('.sc-track-flag'), record, 'it stands below the new record')
  assert.ok(between > before + 20 && between < record - 20, 'and it went there')
  assert.deepEqual(log.all('.sc-track-number').filter((n) => n.classes.has('sc-hit')).map((n) => n.textContent), ['3']) // prettier-ignore
  assert.deepEqual(left(log), [2, 0, ''], 'where it was, and the way that it took')
  for (const [n, why] of [[4, 'it stays where it is'], [5, 'it goes to another row']]) {
    log.apply(n)
    page.later(2400)
    assert.deepEqual(left(log), [0, 0, ''], why)
  }

  // Nothing that can be seen ever jumps, also when Next comes in the middle of a movement.
  for (const scene of [...busy, ...samples].filter((one) => one.kind === 'track')) {
    const view = draw(scene)
    let was = new Map()
    view.apply(0, true)
    for (const ms of [2400, 300, 120, 480])
      for (const n of range(1, scene.steps.length - 1).concat(0)) {
        view.apply(n)
        for (let time = 0; time < ms; time += 16) {
          const is = new Map()
          for (const one of [...view.all('.sc-track-cell'), ...view.all('.sc-track-flag')])
            if (one.style.opacity > 0.1) is.set(one, at(one))
          for (const [one, [x, y]] of is) {
            const [fromX, fromY] = was.get(one) || [x, y]
            assert.ok(Math.hypot(x - fromX, y - fromY) < 75, `${scene.title} ${n}: ${one.textContent} jumps`)
          }
          was = is
          page.later(16)
        }
      }
  }

  // First one sees which row and column a new value belongs to, and then it arrives.
  const grid = draw({ ...sample('Two yellow peas'), steps: [{}, { do: [{ write: [2, 2], value: 'yy' }] }] })
  const last = () => grid.all('.sc-grid-cell').at(-1).textContent
  grid.apply(0, true)
  grid.apply(1)
  page.later(112)
  assert.equal(last(), '')
  assert.equal(grid.all('.sc-grid-name').filter((name) => name.classes.has('sc-hit')).length, 2)
  page.later(1500)
  assert.equal(last(), 'yy')
  // Two new values come one after the other, and a band that was away comes up where it belongs.
  const two = draw({
    ...sample('Two yellow peas'),
    steps: [{ show: ['r1'] }, {}, { show: ['r2'] }, { do: [1, 2].map((r) => ({ write: [r, r], value: r })) }],
  })
  const bandTop = () => two.all('.sc-grid-band').at(0).style.top
  two.apply(0, true)
  two.apply(1)
  page.later(1000)
  two.apply(2)
  page.later(48)
  const top = bandTop()
  page.later(1000)
  assert.equal(bandTop(), top)
  two.apply(3)
  const arrived = [0, 0]
  for (const ms of range(1, 125).map((n) => 16 * n)) {
    page.later(16)
    for (const i of [0, 1]) if (two.all('.sc-grid-text')[3 * i].textContent) arrived[i] ||= ms
  }
  assert.ok(arrived[0] > 200 && arrived[1] - arrived[0] > 100, String(arrived))

  // The arrow goes to the line, and the new value comes after it.
  const program = draw(sample('The largest number'))
  const value = () => program.all('.sc-trace-value')[0].textContent
  program.apply(1, true)
  program.apply(2)
  page.later(112)
  assert.equal(value(), '48')
  page.later(1500)
  assert.equal(value(), '18')
  assert.deepEqual(program.all('.sc-trace-past')[0].textContent, '←48')
  const output = () => program.all('.sc-trace-out')[0].textContent
  program.apply(5, true)
  program.apply(6)
  page.later(112)
  assert.equal(output(), 'Output')
  page.later(1500)
  assert.equal(output(), 'Output6')
}
assert.deepEqual(problems.splice(0), [])
console.log('PASS cells pass each other, a queue moves up, a record flies in, and a value comes last')

// ---- What a step singles out, and how it looks
{
  // A cell in short: its text, then * for what the step is about, + for what a value comes from, - for what
  // has stepped back, < for the colour below zero, and # for dark letters on a light colour.
  const signs = { 'sc-hit': '*', 'sc-grid-source': '+', 'sc-grid-dim': '-', 'sc-grid-below': '<', 'sc-grid-dark': '#' }
  const table = (view) =>
    view.all('.sc-grid-cell').map((cell) => {
      const marks = Object.keys(signs).filter((name) => cell.classes.has(name))
      return (cell.querySelector('.sc-grid-text').textContent || '.') + marks.map((name) => signs[name]).join('')
    })
  const lit = (view, selector) => view.all(selector).filter((one) => one.classes.has('sc-hit')).map((one) => one.textContent).join() // prettier-ignore
  const seen = (view, selector) => view.all(selector).filter((one) => Number(one.style.opacity))

  const grid = draw({
    ...{ kind: 'grid', title: 't', shade: true, corner: 'from ↓ to →', rows: ['one', 'two'], columns: ['x', 'y', 'z'] },
    cells: [[10, -20, 5], [null, 1, 20]], // prettier-ignore
    steps: [{ show: ['r1'] }, { show: ['r1c1', 'r1c2'], do: [{ write: [2, 1], value: 8 }, { write: [1, 3], value: 6 }] }, { show: ['r2', 'c3'] }], // prettier-ignore
  })
  grid.apply(-1, true)
  assert.equal(grid.all('.sc-on').length, 0, 'an empty stage before the first step')
  grid.apply(0, true)
  assert.deepEqual(table(grid), ['10#', '-20<#', '5', '.-', '1-', '20-#'])
  assert.equal(lit(grid, '.sc-grid-name'), 'one')
  assert.equal(grid.all('.sc-grid-cell')[0].style['--sc-strength'], '52%', 'half of the highest value')
  assert.ok(grid.all('.sc-grid-cell')[3].classes.has('sc-grid-empty'))
  assert.equal(grid.all('.sc-grid-corner')[0].textContent, 'from ↓ to →')
  assert.deepEqual(grid.all('.sc-grid-legend')[0].children.map((one) => one.textContent), ['-20', '', '20']) // prettier-ignore
  const ends = (...cells) => {
    const { all } = draw({ kind: 'grid', title: 't', shade: true, rows: ['one'], columns: ['x', 'y'], cells: [cells], steps: [{}] }) // prettier-ignore
    return all('.sc-grid-legend')[0].children.map((one) => one.textContent).filter(Boolean)
  }
  assert.deepEqual(ends('2,800', '18,200'), ['0', '18,200'], 'its numbers are written as in the cells')
  assert.deepEqual(ends('70 %', '90 %'), ['70 %', '90 %'])
  grid.apply(1, true)
  assert.deepEqual(table(grid), ['10+#', '-20+<#', '6*', '8*', '1-', '20-#'])
  assert.equal(grid.all('.sc-grid-was').map((one) => one.textContent).join(), ',,5,,,', 'it was 5 before') // prettier-ignore
  assert.equal(seen(grid, '.sc-grid-band').length, 0, 'four cells have no lines to follow')
  grid.apply(2, true)
  assert.deepEqual(table(grid), ['10-#', '-20-<#', '6', '8', '1', '20*#'])
  assert.equal(lit(grid, '.sc-grid-name'), 'two,z')
  assert.equal(seen(grid, '.sc-grid-band').length, 2)

  // Headings have the colours of the lesson, as long as these are few enough to mean something.
  const coloured = (count) => {
    const columns = range(1, count).map((n) => 'name ' + n),
      tones = new Map(columns.map((name, i) => [name, i + 1]))
    const table = draw({ kind: 'grid', title: 't', rows: ['r'], columns, cells: [columns], steps: [{}] }, { tones })
    return table.all('.sc-grid-name').filter((name) => /sc-tone/.test(name.className)).length
  }
  assert.deepEqual([coloured(4), coloured(5)], [4, 0])

  // A program: the line that runs, the way to it, and a line from there to everything that changes.
  const opened = [],
    job = draw(sample('A failed job'), { open: (place) => opened.push(place) }),
    wires = () => job.all('.sc-trace-wires')[0].querySelectorAll('.sc-data-trace').length,
    trail = () => job.all('.sc-trace-trail')[0].querySelectorAll('.sc-data-trace').length,
    unset = () => job.all('.sc-trace-box').map((box) => box.classes.has('sc-trace-unset'))
  const number = () => job.all('.sc-trace-row').filter((one) => one.classes.has('sc-hit')).map((one) => one.children[0].textContent).join('') // prettier-ignore
  job.apply(0, true)
  assert.deepEqual([number(), wires(), trail(), unset()], ['42', 1, 0, [false, true, true]])
  job.apply(1, true)
  assert.deepEqual([number(), wires(), trail(), unset()], ['46', 1, 2, [false, false, true]])
  job.apply(4, true)
  assert.deepEqual([number(), wires(), lit(job, '.sc-trace-out')], ['47', 1, 'Outputjob 7 failed, again in 4 s'])
  job.apply(5, true)
  assert.deepEqual([number(), wires(), lit(job, '.sc-trace-out')], ['49', 1, ''])
  job.all('.sc-trace-open')[0].fire('click')
  assert.deepEqual(opened, [{ file: 0, line: 41 }])
  const role = (view) => view.host.querySelector('.sc-stage').getAttribute('role')
  assert.deepEqual([role(grid), role(draw(sample('The largest number')))].map((one) => one === 'img'), [true, false])

  // Long code slides, so that the line that runs is always in view, with all of its rows.
  const long = draw(busy[2])
  const { h, lead, rows } = Scenes.traceLayout(busy[2])
  assert.ok(rows.length * lead > h, 'this code does not fit')
  const lowest = h - 28 - rows.length * lead // where the block stands when its last line is in view
  for (const n of range(0, 7)) {
    long.apply(n, true)
    const slid = Number(long.all('.sc-trace-block')[0].style.transform.match(/-?[\d.]+/)[0]),
      band = long.all('.sc-trace-band')[0].style,
      own = rows.filter((row) => row.line === busy[2].steps[n].line - 1).length
    assert.equal(parseFloat(band.height), own * lead)
    assert.ok(slid % lead === 0 && (h - 28) % lead === 0, 'no half lines at the edges')
    assert.ok(slid <= 0 && slid >= lowest, 'no empty lines above or below the code')
    assert.ok(slid + parseFloat(band.top) >= -1, 'not above the frame')
    assert.ok(slid + parseFloat(band.top) + own * lead <= h - 27, 'not below it')
  }
  assert.equal(long.all('.sc-trace-out')[0].textContent, 'Outputline 7line 8', 'the last two that were printed')
  // Of the earlier values as many as there is room for, and the newest one always.
  const values = range(1, 5).map((n) => String(n).repeat(24))
  const past = draw({ kind: 'trace', title: 't', code: ['x'], vars: ['x'], steps: values.map((x) => ({ line: 1, set: { x } })) }) // prettier-ignore
  past.apply(4, true)
  assert.equal(past.all('.sc-trace-past')[0].textContent, '←' + values[3])
}
console.log('PASS a step singles out what it is about, and shows where a value comes from')

// ---- A question: the answer is nowhere before the learner asks for it
{
  const scene = sample('The largest number'),
    view = draw(scene),
    values = () => view.all('.sc-trace-value').map((value) => value.textContent)
  view.apply(3, true)
  assert.deepEqual(values(), ['?', '?'])
  assert.equal(view.heard(), 'Line 3: a, b = b, a % b. a is asked for, before 18. b is asked for, before 12')
  const [first] = view.all('.sc-trace-ask')
  assert.equal(first.getAttribute('aria-label'), 'Show the value of a')
  first.fire('click')
  page.later(1000)
  assert.deepEqual(values(), ['12', '?'], 'one at a time')
  assert.equal(view.heard(), 'Line 3: a, b = b, a % b. a is 12, before 18. b is asked for, before 12')
  view.apply(4)
  page.later(2400)
  assert.deepEqual(values(), ['6', '0'])
  view.apply(3)
  page.later(2400)
  assert.deepEqual(values(), ['12', '?'], 'it stays answered')
  // A click while the value is still on its way.
  const hasty = draw(scene)
  hasty.apply(2, true)
  hasty.apply(3)
  page.later(800)
  hasty.all('.sc-trace-ask')[0].fire('click')
  page.later(2400)
  assert.equal(hasty.all('.sc-trace-value')[0].textContent, '12')
  assert.equal(page.waiting, 0)

  // The lesson asks how much is still hidden, and can show it. It hears of every value that was shown.
  const left = []
  const lesson = draw(scene, { revealed: () => left.push(lesson.hidden()) })
  for (const [step, hidden] of [[-1, 0], [2, 0], [3, 2], [4, 0], [3, 2]]) {
    lesson.apply(step, true)
    assert.equal(lesson.hidden(), hidden, 'step ' + step)
  }
  lesson.all('.sc-trace-ask')[1].fire('click')
  assert.deepEqual(left, [1])
  lesson.reveal()
  page.later(1000)
  assert.deepEqual(left, [1, 0])
  assert.deepEqual(lesson.all('.sc-trace-value').map((value) => value.textContent), ['12', '6'])
  lesson.reveal()
  assert.deepEqual(left, [1, 0], 'nothing was left')
  assert.equal(page.waiting, 0)
}
console.log('PASS a value that is asked for is neither shown nor read out before its button was pressed')

// ---- For people who hear the picture. Written down from the lessons, not from what the page said.
{
  const heard = (title, n) => {
    const view = draw(sample(title))
    view.apply(n, true)
    return view.heard()
  }
  assert.equal(heard('Two readers', 0), 'Partition 0: pen, cup, desk, book')
  assert.equal(heard('Two readers', 3), 'Partition 0: pen, cup, desk, book, lamp. Billing at 3. Search at 4')
  assert.equal(heard('Two readers', 4), 'Partition 0: desk, book, lamp. Billing at 3. Search at 4')
  assert.equal(heard('One walk', 4), 'Shelf: 17, 42, 28, 51, 63, right. hand at 51')
  const it = 'Row it: Mia 0.12, fed 0.03, the 0.02, cat 0.62, because 0.05, it 0.14, cried 0.02'
  assert.equal(heard('Which word', 1), '7 rows and 7 columns. ' + it)
  const cat = 'Column cat: Mia 0.02, fed 0.1, the 0.3, cat 0.35, because 0.1, it 0.62, cried 0.3'
  assert.equal(heard('Which word', 2), `7 rows and 7 columns. ${it}. ${cat}. it, cat: 0.62`)
  const all = 'Row Y: Y empty, y empty. Row y: Y empty, y empty'
  assert.equal(heard('Two yellow peas', 0), '2 rows and 2 columns. ' + all, 'each cell is said once')
  assert.equal(heard('The largest number', 6), 'Line 4: print(a). a is 6. b is 0. It prints 6')
  const failed = 'self.log.warning("%s failed, again in %s s", job, delay)'
  const printed = 'It prints job 7 failed, again in 4 s'
  assert.equal(heard('A failed job', 4), `Line 47: ${failed}. attempt is 2. delay is 4. ${printed}`)
  const dead = 'self.dead.append(job). attempt is 2. delay is 4. self.dead is [job 7]'
  assert.equal(heard('A failed job', 5), 'Line 49: ' + dead)
  assert.equal(heard('A failed job', -1), '', 'nothing before the first step')
  const words = (scene) => {
    const view = draw({ title: 't', ...scene })
    view.apply(0, true)
    return view.heard()
  }
  const rows = [{ k: 'r', label: 'Queue', cells: [] }, { k: 's', label: 'Log', cells: ['a'], numbered: true, start: 7 }], // prettier-ignore
    pointers = [{ k: 'p', label: 'Reader', row: 's', at: 8 }, { k: 'q', label: 'Front', row: 'r', at: 0 }], // prettier-ignore
    queue = { kind: 'track', rows, pointers, steps: [{ show: ['r', 's', 'p', 'q'] }] }
  assert.equal(words(queue), 'Queue: empty. Front at the end. Log: a. Reader at 8')
  const later = { ...queue, steps: [{ show: ['s'] }, { show: ['r', 'p', 'q'] }] }
  assert.equal(words(later), 'Log: a', 'only what is there so far')
  assert.equal(words({ kind: 'trace', code: ['x = 1'], vars: ['x'], steps: [{ set: { x: '1' } }] }), 'x is 1')

  // What is read out is what stands on the page, at every step.
  for (const scene of samples.filter((one) => one.kind === 'track')) {
    const view = draw(scene)
    for (const n of range(0, scene.steps.length - 1)) {
      view.apply(n)
      page.later(2400)
      const left = (one) => Number(one.style.transform.match(/-?[\d.]+/)[0]),
        cells = view.all('.sc-track-cell').sort((a, b) => left(a) - left(b)),
        shown = cells.map((one) => one.querySelector('.sc-track-text').textContent + (one.classes.has('sc-as-good') ? ', right' : '')) // prettier-ignore
      assert.ok(view.heard().startsWith(scene.rows[0].label + ': ' + shown.join(', ')), scene.title + ' ' + n)
    }
  }
}
console.log('PASS the picture can be heard, and says what it shows')

// ---- trace: a name has the colour of its variable only where it is that variable
{
  const code = ['größe = 0  # the größe', 'print("größe", größe)', 'self.x[$i] = self + subgröße'],
    vars = ['größe', 'self', 'self.x', '$i']
  const view = draw({ kind: 'trace', title: 't', lang: 'python', code, vars, steps: [{ line: 1 }] })
  const marked = view.all('.sc-trace-code').map((line) => line.children.map((part) => (part.tagName === 'b' ? '[' + part.textContent + ']' : part.textContent)).join('')) // prettier-ignore
  assert.deepEqual(marked, ['[größe] = 0  # the größe', 'print("größe", [größe])', '[self.x][[$i]] = [self] + subgröße']) // prettier-ignore
  assert.equal(view.all('.sc-comment').map((part) => part.textContent).join(''), '# the größe') // prettier-ignore
}
console.log('PASS a name inside a text or a comment is not taken for a variable')

// ---- The key: once a lesson says what a mark stands for, the picture says it too
{
  const key = (view) =>
    view.all('.sc-data-key').flatMap((one) => one.children.filter((entry) => !entry.classes.has('sc-off')).map((entry) => entry.className.split(' ')[0] + ' ' + entry.textContent)) // prettier-ignore
  const rows = [{ k: 'r', label: 'Chain', cells: ['S', 'S', 'N'] }]
  const mark = (at, as, means) => ({ do: [{ mark: 'r', at: [at], as, means }] })
  const scene = { kind: 'track', title: 't', rows, steps: [{ show: ['r'] }, mark(0, 'bad', 'sticks'), mark(1, 'bad', 'sticks to the next'), mark(2, 'good'), { do: [{ write: 'r', at: 0, text: 'N' }, { write: 'r', at: 1, text: 'N' }] }] } // prettier-ignore
  const view = draw(scene)
  const after = (n) => (view.apply(n, true), key(view))
  assert.deepEqual([0, 1, 2, 3, 4].map(after), [[], ['sc-as-bad sticks'], ['sc-as-bad sticks to the next'], ['sc-as-bad sticks to the next'], []]) // prettier-ignore
  assert.deepEqual(after(1), ['sc-as-bad sticks'], 'also on the way back')
  view.apply(3, true)
  assert.equal(view.heard(), 'Chain: S, sticks to the next, S, sticks to the next, N, right')

  // Room for the key is there from the beginning, so nothing jumps when it appears.
  const without = { ...scene, steps: scene.steps.map(() => ({ show: ['r'] })) }
  assert.ok(Scenes.trackLayout(scene).rows.get('r').top < Scenes.trackLayout(without).rows.get('r').top)
  assert.deepEqual(Scenes.trackLayout(without).key.entries, [])

  const full = { kind: 'grid', title: 't', rows: range(1, 8).map(String), columns: ['a'], cells: range(1, 8).map((n) => [n]), shade: true, steps: [{}, { do: [{ mark: [[1, 1]], as: 'old', means: 'before' }, { mark: [[2, 1]], as: 'good', means: 'kept' }] }] } // prettier-ignore
  const grid = draw(full)
  grid.apply(0, true)
  assert.deepEqual(key(grid), [])
  grid.apply(1, true)
  assert.deepEqual(key(grid), ['sc-as-good kept', 'sc-as-old before'], 'one for each mark, in a fixed order')
  assert.match(grid.heard(), /rows/)
  const plan = Scenes.gridLayout(full)
  assert.ok(plan.key.y >= plan.y + 8 * plan.h + 54 && plan.key.y + plan.key.h - 16 <= 620, 'below the scale')
}
console.log('PASS a mark that is explained has a key under the picture, as long as it can be seen')
{
  const key = (view) => view.all('.sc-data-key').flatMap((one) => one.children.filter((entry) => !entry.classes.has('sc-off')).map((entry) => entry.textContent)) // prettier-ignore
  const row = (k, label) => ({ k, label, cells: ['a', 'b'] })
  const mark = (row, at, means) => ({ do: [{ mark: row, at, as: 'good', means }] })
  const steps = [{ show: ['one', 'two'] }, mark('one', [0], 'history kept'), mark('two', [0], 'wood kept'), mark('two', [1]), mark('one', [1], 'papers kept')] // prettier-ignore
  const scene = { kind: 'track', title: 't', rows: [row('one', 'Repaired'), row('two', 'Rebuilt')], steps }
  const view = draw(scene)
  const after = (n) => (view.apply(n, true), key(view))
  const both = ['Repaired: history kept · Rebuilt: wood kept']
  assert.deepEqual([1, 2, 3].map(after), [['history kept'], both, both])
  assert.equal(view.heard(), 'Repaired: a, history kept, b. Rebuilt: a, wood kept, b, wood kept')
  assert.deepEqual(after(4), ['Repaired: papers kept · Rebuilt: wood kept'], 'in one row the last one counts')
  // A table can also tell them apart by its columns.
  const table = { kind: 'grid', title: 't', rows: ['Mon', 'Tue'], columns: ['Ann', 'Ben'], cells: [[1, 2], [3, 4]] } // prettier-ignore
  const spot = (mark, means) => ({ mark, as: 'bad', means })
  const grid = draw({ ...table, steps: [{ do: [spot([[1, 1], [2, 1]], 'late'), spot([[1, 2], [2, 2]], 'ill')] }, { do: [spot([[1, 2]], 'away')] }] }) // prettier-ignore
  grid.apply(0, true)
  assert.deepEqual(key(grid), ['Ann: late · Ben: ill'])
  grid.apply(1, true)
  assert.deepEqual(key(grid), ['away'], 'when neither the rows nor the columns do, the last one counts')
  // What is too long for one line gets a second one, and there is room for it from the beginning.
  const long = structuredClone(scene)
  long.rows.forEach((one) => (one.label = one.label.padEnd(28, 'm')))
  assert.deepEqual([scene, long].map((one) => Scenes.trackLayout(one).key.h), [56, 96])
}
console.log('PASS one sign with two meanings says in which row it means what')

// ---- A row can get another name
{
  const rows = [{ k: 'r', label: 'Kept planks', cells: ['old'] }]
  const rename = { do: [{ name: 'r', text: 'Rebuilt ship' }] }
  const scene = { kind: 'track', title: 't', rows, steps: [{ show: ['r'] }, rename] }
  const view = draw(scene),
    name = () => view.all('.sc-track-name')[0].textContent,
    tone = () => view.all('.sc-track-row')[0].className.match(/sc-tone\d/)[0]
  view.apply(0, true)
  const before = tone()
  view.apply(1)
  assert.equal(name(), 'Kept planks', 'the old one goes first')
  page.later(2400)
  assert.deepEqual([name(), tone(), view.heard()], ['Rebuilt ship', before, 'Rebuilt ship: old'])
  view.apply(0, true)
  assert.equal(name(), 'Kept planks')
  view.apply(1)
  page.later(48)
  view.apply(0)
  page.later(2400)
  assert.equal(name(), 'Kept planks', 'also when Back comes in the middle')
  // Beside the rows, the longest name that a row ever has sets the room.
  const three = range(1, 3).map((n) => ({ k: 'r' + n, label: 'A', cells: ['x'] })),
    names = (text) => Scenes.trackLayout({ rows: three, steps: [{ do: [{ name: 'r1', text }] }] }).names
  assert.ok(names('A much longer name') > names('B'))
}
console.log('PASS a row of a track takes its new name, forwards and back')

// ---- What stood in a cell is shown small beside the new text, unless that still has it
{
  const scene = { kind: 'grid', title: 't', rows: ['r'], columns: ['a', 'b', 'c'], cells: [['●', 1, 'old tea']], steps: [{}, { do: [{ write: [1, 1], value: '● 3' }, { write: [1, 2], value: 12 }, { write: [1, 3], value: 'tea' }] }] } // prettier-ignore
  const view = draw(scene)
  view.apply(1, true)
  assert.deepEqual(view.all('.sc-grid-was').map((one) => one.textContent), ['', '1', 'old tea']) // prettier-ignore
}
console.log('PASS a cell shows what it held before, but not twice')

// ---- A grid of signs or short numbers is square, and a grid of words keeps its width
{
  const dots = { rows: ['1', '2', '3', '4'], columns: ['1', '2', '3', '4'], cells: [['●']] }
  const { w, h } = Scenes.gridLayout(dots)
  assert.ok((w - 6) / (h - 6) <= 1.2501 && w >= h * 1.1, w + ' × ' + h)
  const words = { rows: ['Ana', 'Ben'], columns: ['Bowls', 'Baskets', '1 basket costs'], cells: [[12, 6, 'two whole bowls'], [4, 4, 'one bowl']] } // prettier-ignore
  const plan = Scenes.gridLayout(words),
    longest = 1.12 * Scenes.kit.widthOf('two whole bowls') * plan.size
  assert.ok(plan.w - 26 >= longest && plan.w > 1.25 * plan.h, 'the words stand in one line, as large as before')
}
console.log('PASS a cell is hardly wider than high, unless a text needs it')

// ---- trace: two variables that hold one object
{
  const list = '[tea, milk]',
    shorter = '[tea]'
  const step = (line, set, more) => ({ line, set, ...more })
  const scene = { kind: 'trace', title: 't', code: ['a', 'b', 'c', 'd'], vars: ['order', 'count', 'trial'], steps: [step(1, { order: list, count: '2' }), step(2, { trial: list }, { same: ['trial', 'order'] }), step(3, { order: shorter, trial: shorter }, { ask: true }), step(4, { trial: '[]' })] } // prettier-ignore
  const same = (n) => Scenes.traceState(scene, n).same
  assert.deepEqual([0, 1, 2, 3].map(same), [[], ['order', 'trial'], ['order', 'trial'], []])
  const apart = { ...scene, steps: [step(1, { order: list, trial: list }), step(2, {}, { same: ['order', 'count'] })] }
  assert.deepEqual(Scenes.traceState(apart, 1).same, [], 'equal values alone, or different ones, join nothing')

  // The object is drawn once. A name that holds it too has an arrow to its box, and no box of its own.
  const picture = (view) => {
    const boxes = view.all('.sc-trace-box').filter((box) => !box.classes.has('sc-trace-tied'))
    return [boxes.length + ' boxes', view.all('.sc-trace-ties').flatMap((one) => one.children).length / 2 + ' arrows']
  }
  const view = draw(scene),
    after = (n) => (view.apply(n, true), picture(view).join(', '))
  assert.deepEqual([0, 1, 3, 1].map(after), ['3 boxes, 0 arrows', '2 boxes, 1 arrows', '3 boxes, 0 arrows', '2 boxes, 1 arrows']) // prettier-ignore
  assert.match(view.heard(), /order and trial are one object/)
  // The two stand together, so the arrow crosses no other box.
  const { boxes } = Scenes.traceLayout(scene),
    [order, count, trial] = boxes
  assert.ok(order.y < trial.y && trial.y < count.y)
  const starts = (view) =>
    view.all('.sc-trace-ties')[0].children.map((path) => path.getAttribute('d').split(' ').slice(1, 3).map(Number).map(Math.round)) // prettier-ignore
  const at = (x, y) => [Math.round(x), Math.round(y)]
  assert.deepEqual(starts(view), [at(order.x + 32, trial.y - 18), at(order.x + 18, order.y + order.h + 5)], 'from the name to the box above it') // prettier-ignore

  // Whoever had the object first keeps the box, also when the other name stands above it.
  const taken = { kind: 'trace', title: 't', code: ['b', 'a = b'], vars: ['a', 'b'], steps: [step(1, { b: list }), step(2, { a: list }, { same: ['a', 'b'] }), step(2, { a: '1' })] } // prettier-ignore
  assert.deepEqual([0, 1, 2].map((n) => Scenes.traceState(taken, n).holder), ['', 'b', '']) // prettier-ignore
  const down = draw(taken)
  down.apply(1, true)
  const [a, b] = Scenes.traceLayout(taken).boxes
  assert.deepEqual(starts(down)[1], at(a.x + 18, b.y - 5))
  assert.deepEqual(
    down.all('.sc-trace-name').map((name) => Math.round(parseFloat(name.style.left) - a.x)),
    [36, 36],
    'the arrow passes beside the name of the box',
  )

  // While a value is asked for, its "?" has a box, and the arrow stays: both would give the answer away.
  const split = { ...scene, steps: [...scene.steps.slice(0, 2), step(3, { trial: '[]' }, { ask: true })] }
  const asked = draw(split)
  asked.apply(2, true)
  assert.deepEqual(picture(asked), ['3 boxes', '1 arrows'])
  asked.all('.sc-trace-ask')[0].fire('click')
  page.later(1000)
  assert.deepEqual(picture(asked), ['3 boxes', '0 arrows'])
  const changed = draw(scene)
  changed.apply(2, true)
  assert.deepEqual(picture(changed), ['3 boxes', '1 arrows'])
  for (const _ of [1, 2]) {
    changed.all('.sc-trace-ask')[0].fire('click')
    page.later(1000)
  }
  assert.deepEqual(picture(changed), ['2 boxes', '1 arrows'])

  // In step by step play, the box goes when the arrow comes.
  const played = draw(scene)
  played.apply(0, true)
  played.apply(1)
  page.later(48)
  assert.deepEqual(picture(played), ['3 boxes', '0 arrows'])
  page.later(3000)
  assert.deepEqual(picture(played), ['2 boxes', '1 arrows'])
}
console.log('PASS variables that hold one object share its box until one of them is set to something else')

// ---- Odd lessons: whatever a field holds, the page does not break
{
  const odd = [undefined, null, true, -1, 1e30, NaN, '', 'x'.repeat(300), [], [null], [[]], {}, { k: {} }, [{ k: [] }]]
  /** The way to everything inside a scene, such as ["steps", 2, "do", 0, "at"]. */
  const places = (value, before = []) =>
    value && typeof value === 'object'
      ? Object.keys(value).flatMap((key) => [[...before, key], ...places(value[key], [...before, key])])
      : []
  let tried = 0
  for (const scene of samples)
    for (const place of places(scene).filter(([first]) => first !== 'kind' && first !== 'ref'))
      for (const value of odd) {
        const changed = structuredClone(scene)
        place.slice(0, -1).reduce((part, key) => part[key], changed)[place.at(-1)] = value
        try {
          const view = draw(changed),
            last = view.length - 1
          for (const n of [last, 0, -1]) view.apply(n, true)
        } catch (error) {
          problems.push(error)
        }
        assert.deepEqual(problems.splice(0).map(String), [], JSON.stringify([scene.title, place, value]))
        tried++
      }
  for (const scene of [null, undefined, {}, { rows: 5, columns: 'x', code: {}, vars: 3, steps: 'x' }])
    for (const state of [Scenes.trackState, Scenes.gridState, Scenes.traceState]) assert.ok(state(scene, 3))
  assert.ok(tried > 3000)
  for (const kind of ['track', 'grid', 'trace'])
    assert.match(draw({ kind, title: 't', steps: [{ say: 'x' }] }).host.textContent, /There is no/, kind + ' says so')
  console.log('PASS ' + tried + ' odd fields break nothing')
}

// ---- The file keeps to itself: it adds kinds to Scenes, and no text becomes code or HTML
{
  const source = fs.readFileSync(path.join(root, 'reader', 'scenes-data.js'), 'utf8')
  assert.doesNotMatch(source, /\beval\b|\bFunction\b|innerHTML|outerHTML|insertAdjacentHTML|document\.write/)
  const vm = require('node:vm'),
    context = vm.createContext({ Scenes: { ...Scenes, add() {} } })
  vm.runInContext(source, context)
  assert.deepEqual(Object.keys(context), ['Scenes'], 'no global name is added')
}
console.log('PASS scenes-data.js adds only to Scenes and never turns text into code or HTML')
