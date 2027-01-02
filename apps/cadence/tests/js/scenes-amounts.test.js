// Checks the pictures of amounts in reader/scenes-amounts.js on a small stand-in for a page (fake-page.js):
//   - a run is worked out as pipeline/scene_amounts.py has worked it out before
//   - a step looks the same whichever way the learner came to it
//   - the largest scenes that the checker lets through fit on the stage
//   - a damaged scene shows what it still has
//   - a learner can take hold of something at any moment, also while it moves
// Whether it is beautiful has to be judged in a browser, with tests/lessons/demo.html.
//   node tests/js/scenes-amounts.test.js
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { fakePage } = require('./fake-page')
const page = fakePage()
const root = path.join(__dirname, '../..')
globalThis.Scenes = require(path.join(root, 'reader/scenes.js'))
require(path.join(root, 'reader/scenes-amounts.js'))
const { width: W, height: H } = Scenes

const problems = []
console.error = (error) => problems.push(error)
const read = (name) => JSON.parse(fs.readFileSync(path.join(root, 'tests/lessons', name), 'utf8'))
const copy = (value) => JSON.parse(JSON.stringify(value))

/** The scene on a fresh stage. Anything that goes wrong in it stops the test. */
function draw(scene, options = {}) {
  const host = document.createElement('div')
  page.body.replaceChildren(host)
  const view = Scenes.draw(host, scene, options)
  const find = (selector) => host.querySelectorAll(selector)
  const scenePlayer = {
    ...view,
    host,
    find,
    words: (selector) => find(selector).map((element) => element.textContent),
    control: (name) => find('input').find((input) => input.getAttribute('aria-label') === name),
    /** What the page says aloud by itself. */
    aloud: () => find('.sc-hidden').find((element) => element.getAttribute('role') === 'status').textContent,
    go(n, instant) {
      view.apply(n, instant)
      page.later(4000)
      assert.equal(page.waiting, 0, `“${scene.title}” comes to rest after step ${n}`)
      assert.deepEqual(problems.splice(0).map(String), [], `“${scene.title}”, step ${n}`)
    },
    /** Move a slider like a hand does: take hold of it, and pull. */
    pull(name, value) {
      const input = scenePlayer.control(name)
      input.fire('pointerdown')
      input.value = String(value)
      input.fire('input')
    },
  }
  assert.deepEqual(problems.splice(0).map(String), [], `“${scene.title}” can be drawn`)
  return scenePlayer
}
/**
 * What the learner sees, one line for each element: its class, its place and its words. An element that
 * waits for its turn is hidden, whatever it still has from before.
 */
function look(element) {
  const name = element.className.split(' ').sort().join(' '),
    waits = /sc-scale-(bar|aside|tag|ratio|note|hint)|sc-dist-(head|result|line|flag|share)/.test(name)
  if (waits && !name.includes('-seen')) return ['hidden']
  const attributes = Object.entries(element.attributes).filter(([, value]) => value !== '')
  return [
    [element.tagName, name, element.words, element.value, JSON.stringify([attributes, element.style])].join(
      ' ',
    ),
    ...element.children.flatMap(look),
  ]
}
/** Two pictures are the same. Otherwise only the first element that differs is of interest. */
function same(picture, wanted, where) {
  const i = picture.findIndex((line, i) => line !== wanted[i])
  if (i >= 0) assert.fail(`${where}:\n  ${picture[i]}\nand not\n  ${wanted[i]}`)
  assert.equal(picture.length, wanted.length, where)
}

// ---- The largest scenes that the checker lets through: the longest names, and as many things as it takes

const steps = (...all) => all.map((step) => ({ say: 'Look.', ...step }))
const LONG = ['Messages waiting in the line', 'Workers who are still awake…', 'Money in all of the accounts'],
  SLIDER = [
    'Requests that arrive each minute',
    'Price that every customer pays…',
    'Minutes until a worker wakes up',
  ],
  ASK =
    'Before you move it: twice as many requests arrive, and only one more worker wakes up. Which amount changes first, and why?'
function largestSim(stocks = 3, vars = 3, units = ['messages', 'workers', 'euros'], ask = ASK) {
  const keys = ['a', 'b', 'c'].slice(0, stocks)
  return {
    kind: 'sim',
    title: `${stocks} stocks, ${vars} sliders, ${units}`,
    time: { label: 'generations', until: 200, step: 0.5 },
    stocks: keys.map((k, i) => ({ k, label: LONG[i], start: 12500, change: `${k} * 0.01 - 90`, unit: units[i] })), // prettier-ignore
    vars: ['u', 'v', 'w']
      .slice(0, vars)
      .map((k, i) => ({ k, label: SLIDER[i], min: 0, max: 2000, value: 600, step: 10 })),
    ask,
    steps: steps({}, { run: true }, vars ? { set: { u: 1200 }, run: true } : {}, { run: 50 }),
  }
}
const largestScale = {
  kind: 'scale',
  title: 'From an atom to a whale',
  unit: 'm',
  items: [1e-10, 2e-9, 1e-7, 7.5e-6, 8e-5, 0.005, 1.7, 27].map((value, i) => ({
    k: 'k' + i,
    label: ['Hydrogen atom', 'Strand of DNA, thickness', 'Virus', 'Red blood cell'][i % 4],
    value,
    text: 'something that is as large as a thing you know',
  })),
  steps: steps(...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ show: ['k' + i] }))),
}
function largestDist(counts = [130, 110, 100, 60], bins = 20) {
  return {
    kind: 'dist',
    title: counts + ' dots',
    units: counts.reduce((sum, count) => sum + count),
    each: 'one of 400 households in the capital',
    groups: counts.map((count, i) => ({
      k: 'g' + i,
      label: [
        'Works in public service today',
        'Self-employed household',
        'Retired',
        'Lives from investments',
      ][i],
      count,
      // Nearly all of a group in one pile, which is then as high as a pile can be.
      bins: Array.from({ length: bins }, (_, n) => (n === i ? count - (bins - 1 - (count % 2)) : n ? 1 : 0)).map((n) => Math.max(0, n)), // prettier-ignore
    })),
    axis: { label: 'income of a household in a year', min: 0, max: 200, bins },
    steps: steps(
      { show: counts.map((_, i) => 'g' + i) },
      { arrange: 'groups' },
      { arrange: 'histogram', mark: ['mean', 'median'] },
      { cut: 100 },
      { arrange: 'crowd' },
    ),
  }
}
const samples = read('amounts.json').scenes
const medical = samples.find((scene) => scene.catch)
const queue = samples[0]
// Here the line should find what is too light, which lies on its left.
const loaves = {
  kind: 'dist',
  title: 'Loaves with a hole',
  units: 40,
  catch: 'hole',
  groups: [
    { k: 'hole', label: 'With a hole', count: 6, bins: [1, 2, 2, 1, 0, 0, 0, 0] },
    { k: 'good', label: 'Good', count: 34, bins: [0, 0, 1, 5, 12, 10, 5, 1] },
  ],
  axis: { label: 'grams', min: 695, max: 895, bins: 8 },
  steps: steps({ show: ['hole', 'good'] }, { arrange: 'histogram' }, { cut: 770 }, { arrange: 'crowd' }),
}

// ---- Runs. Python tests use the same file, so that the page shows what the checker has seen.
{
  const { cases } = read('simulations.json')
  for (const one of cases) {
    const { levels, stopped } = Scenes.simulate(one, one.values),
      last = Math.max(...Object.keys(one.levels).map(Number))
    assert.deepEqual(stopped, one.stopped, one.name)
    assert.deepEqual(new Set(levels.map((level) => level.length)), new Set([last + 1]), one.name)
    for (const [tick, row] of Object.entries(one.levels))
      row.forEach((wanted, i) => {
        const off = Math.abs(levels[i][tick] - wanted)
        assert.ok(off <= 1e-9 * Math.max(1, Math.abs(wanted)), `${one.name}: ${levels[i][tick]} at ${tick}`)
      })
  }
  assert.ok(cases.length > 15)
  const endless = { ...queue, time: { until: 1000, step: 0.001 } }
  assert.equal(Scenes.simulate(endless, {}).ticks, 400, 'a scene that nobody has checked is not worked out for minutes') // prettier-ignore
  console.log(`PASS ${cases.length} runs agree with simulations.json`)
}

// ---- Sizes in words
{
  for (const [value, unit, words] of [
    [3e-10, 's', '300 ps'],
    [0.9999e-6, 's', '1 µs'],
    [90, 's', '1.5 minutes'],
    [100, 's', '100 s'],
    [86400, 's', '1 day'],
    [1.7, 'm', '1.7 m'],
    [0.05, 'm', '5 cm'],
    [65536, 'B', '65.5 kB'],
    [8.1e9, 'people', '8.1 billion people'],
    [2e6, '$', '$2 million'],
    [0.5, '%', '0.5%'],
    [1.6e-35, 'm', '1.6 × 10⁻³⁵ m'],
    [1e120, 'games', '10¹²⁰ games'],
    [1500, '', '1,500'],
  ])
    assert.equal(Scenes.amount(value, unit), words)
  for (const [ratio, words] of [
    [1, 'the same'],
    [1.02, '× 1.02'],
    [1000, '× 1,000'],
    [1 / 333.33, '÷ 333'],
    [5e8, '× 500 million'],
  ])
    assert.equal(Scenes.times(ratio), words)
  console.log('PASS sizes and ratios read the way people say them')
}

// ---- What the lesson has set up after each step
{
  // A run goes on where the last step has left it. Other settings start another run, and so does a goal
  // that already lies behind. The shadow is the run before the last change, for as long as there is no other.
  const run = { ...queue, steps: steps({ run: 10 }, { run: true }, { run: 10 }, { set: { come: 150 }, run: 20 }, {}) }, // prettier-ignore
    states = run.steps.map((_, n) => Scenes.simState(run, n))
  assert.deepEqual(states.map(({ from, at }) => [from, at]), [[0, 20], [20, 60], [0, 20], [0, 40], [40, 40]]) // prettier-ignore
  assert.deepEqual(states.map(({ before }) => before?.values.come), [undefined, undefined, undefined, 120, 120]) // prettier-ignore
  assert.deepEqual(states[4].before, { values: { come: 120, read: 100 }, at: 20 })

  // Two sizes are compared: the one that is shown now, and the one before it. An old one may come back.
  const sizes = { ...samples[3], steps: steps({ show: ['ant'] }, { show: ['cell'] }, {}, { show: ['ant'] }, { show: ['whale', 'person'] }) } // prettier-ignore
  assert.deepEqual(
    sizes.steps.map((_, n) => Scenes.scaleState(sizes, n).pair.join()),
    [',ant', 'ant,cell', 'ant,cell', 'cell,ant', 'whale,person'],
  )

  // The line belongs to the histogram. It is not there again when the dots come back to it.
  const dots = { ...medical, steps: steps({ cut: 60, mark: ['mean'] }, { arrange: 'histogram', cut: 60, mark: ['mean'] }, { arrange: 'crowd' }, { arrange: 'histogram' }) } // prettier-ignore
  assert.deepEqual(
    dots.steps.map((_, n) => Object.values(Scenes.distState(dots, n)).slice(0, 3)),
    [['crowd', null, []], ['histogram', 12, ['mean']], ['crowd', null, []], ['histogram', null, []]], // prettier-ignore
  )
  console.log('PASS runs go on or start again, sizes find their pair, and a line goes with its histogram')
}

// ---- Forwards, backwards and by a jump, a step always looks the same
{
  const scenes = [...samples, loaves, largestSim(), largestScale, largestDist()]
  for (const calm of [false, true]) {
    page.calm = calm
    for (const scene of scenes) {
      const pictures = scene.steps.map((_, n) => {
        const jumped = draw(scene)
        jumped.go(n, true)
        return look(jumped.host)
      })
      const there = (n) => `“${scene.title}” after step ${n}` + (calm ? ', without movement' : '')
      const played = draw(scene)
      played.apply(-1, true)
      for (let n = 0; n < pictures.length; n++) {
        played.go(n)
        same(look(played.host), pictures[n], there(n) + ', played')
      }
      for (let n = pictures.length - 2; n >= 0; n--) {
        played.go(n)
        same(look(played.host), pictures[n], there(n) + ', on the way back')
      }
      for (let n = 1; n < pictures.length; n++) {
        played.apply(n)
        page.later(150) // and Next is pressed before anything has arrived
      }
      played.go(pictures.length - 1)
      same(look(played.host), pictures.at(-1), there(pictures.length - 1) + ', in a hurry')
      assert.notDeepEqual(pictures[0], pictures.at(-1))
    }
  }
  page.calm = false
  console.log(`PASS ${scenes.length} scenes look the same forwards, backwards, by a jump and in a hurry`)
}

// ---- A step is over in two and a half seconds, whatever the number of ticks, items or dots
{
  for (const scene of [...samples, largestSim(), largestScale, largestDist()]) {
    const drawn = draw(scene)
    drawn.apply(-1, true)
    scene.steps.forEach((_, n) => {
      drawn.apply(n)
      page.later(2500)
      assert.equal(page.waiting, 0, `“${scene.title}” has settled after step ${n}`)
    })
  }
  console.log('PASS every step has settled after 2.5 seconds')
}

// ---- The largest scenes fit on the stage
/** These boxes lie on the stage, and no two of them touch. */
function fit(name, boxes) {
  const list = Object.entries(boxes).filter(([, box]) => box)
  for (const [one, a] of list) {
    assert.ok([a.x, a.y, a.w, a.h].every(Number.isFinite) && a.w > 0 && a.h > 0, `${name}: ${one} has a size`)
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= W && a.y + a.h <= H, `${name}: ${one} leaves the stage`)
    for (const [other, b] of list)
      if (one < other && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)
        assert.fail(`${name}: ${one} and ${other} overlap`)
  }
}
{
  let count = 0
  for (const stocks of [1, 2, 3])
    for (const vars of [0, 1, 2, 3])
      for (const units of [
        ['', '', ''],
        ['people', 'people', 'people'],
        ['messages', 'workers', 'messages'],
        ['messages', 'workers', 'euros'],
      ])
        /* prettier-ignore */
        for (const ask of ['', 'How bad can it get?', ASK]) {
          const scene = largestSim(stocks, vars, units, ask),
            at = Scenes.simLayout(scene),
            boxes = { ask: at.ask, play: at.play, track: at.track, clock: at.clock }
          for (const name of ['charts', 'tanks', 'readouts', 'sliders'])
            at[name].forEach((box, i) => (boxes[name + i] = box))
          fit(scene.title, boxes)
          const [chart] = at.charts,
            pictured = at.tanks.at(-1).x + at.tanks.at(-1).w - chart.x
          assert.ok(chart.w >= 360 && pictured > W / 2, `${scene.title}: ${chart.w} of ${pictured} for the curves`)
          // A name, a number and nothing else have to fit beside each other in three low rows.
          assert.ok(at.readouts.every((box) => box.h > 66), `${scene.title}: ${at.readouts[0].h}`)
          count++
        }
  for (let n = 2; n <= 8; n++)
    for (const values of [
      (i) => 10 ** i,
      (i) => 1 + i / 100,
      (i) => (i ? 1e9 + i : 1e-9),
      () => 5,
      (i) => 10 ** (40 * i - 150),
    ]) /* prettier-ignore */ {
      const items = largestScale.items.slice(0, n).map((item, i) => ({ ...item, value: values(i) })),
        at = Scenes.scaleLayout({ ...largestScale, items })
      fit(`${n} sizes`, at.names)
      for (const x of [...at.marks, ...at.powers.map((power) => power.x)]) assert.ok(x >= 48 && x <= W - 48, 'on the ruler') // prettier-ignore
      const named = at.powers.filter((power) => power.name)
      assert.ok(named.length >= 2 || at.high - at.low > 30, `${n} sizes: the ruler has names`)
      assert.ok(named.every((power, i) => !i || power.x - named[i - 1].x >= 90), 'which do not touch')
      count++
    }
  for (const counts of [
    [1],
    [20],
    [400],
    [4, 196],
    [199, 1],
    [133, 133, 134],
    [1, 1, 398],
    [130, 110, 100, 60],
    [397, 1, 1, 1],
    [5, 5, 5, 5],
  ])
    /* prettier-ignore */
    for (const bins of [4, 20]) {
      const scene = largestDist(counts, bins),
        at = Scenes.distLayout(scene),
        heads = Object.fromEntries(at.heads.map((head, i) => ['head' + i, { ...head, x: head.row }]))
      fit(scene.title, { ...heads, field: at.field, caption: at.caption, name: at.axisName })
      // Above its block a group has its mark, its count and its name, and nothing that is as wide as a column.
      at.heads.forEach((head, i) => (heads['head' + i] = { ...head, x: head.groups, w: head.taken }))
      fit(scene.title + ' in groups', heads)
      for (const order of ['crowd', 'groups', 'histogram']) {
        const { dots, size } = at[order]
        assert.equal(dots.length, scene.units, `${scene.title}: every dot has its place among the ${order}`)
        assert.ok(size >= (order === 'histogram' ? 2.4 : 5), `${scene.title}: dots of ${size} in the ${order}`)
        dots.forEach((a, i) => {
          assert.ok(a.x - size >= 40 && a.x + size <= W - 40 && a.y - size >= at.field.y - 1 && a.y + size <= 562, `${scene.title}: a dot leaves the ${order}`) // prettier-ignore
          for (let j = 0; j < i; j++) {
            const apart = Math.hypot(a.x - dots[j].x, a.y - dots[j].y)
            assert.ok(apart >= 1.9 * size, `${scene.title}: two dots of the ${order} lie on each other`)
          }
        })
      }
      count++
    }
  console.log(`PASS ${count} layouts, up to the largest, stay on the stage and nothing in them overlaps`)
}

// ---- A damaged scene shows what it still has
{
  // What a file can hold in place of what belongs there.
  const ODD = [undefined, null, true, -1, 1e308, '', 'x', '12', [], {}, [null], { k: 'constructor', label: 'L', count: 3, value: 2 }] // prettier-ignore
  const spots = (value, before = []) =>
    value && typeof value === 'object'
      ? Object.keys(value).flatMap((key) => [[...before, key], ...spots(value[key], [...before, key])])
      : []
  const small = { ...medical, groups: [{ k: 'a', label: 'A', count: 3, bins: [0, 1, 2] }, { k: 'b', label: 'B', count: 9, bins: [5, 4, 0] }], catch: 'a', axis: { label: 'x', min: 0, max: 3, bins: 3 }, steps: steps({ show: ['a', 'b'] }, { arrange: 'histogram', mark: ['mean'], cut: 2 }) } // prettier-ignore
  let count = 0
  for (const scene of [queue, { ...largestScale, items: largestScale.items.slice(0, 3) }, small])
    for (const spot of spots(scene)) {
      if (['kind', 'title', 'ref', 'say', 'id'].includes(spot.at(-1)) || spot[0] === 'ref') continue
      for (const odd of ODD) {
        const damaged = copy(scene)
        let place = damaged
        for (const key of spot.slice(0, -1)) place = place[key]
        place[spot.at(-1)] = odd
        damaged.title = `${scene.kind} with ${spot.join('.')} = ${JSON.stringify(odd)}`
        const drawn = draw(damaged)
        drawn.go(0, true)
        drawn.apply(1)
        page.later(100) // and on, while this step still moves
        for (const n of [2, 3]) drawn.go(n, true)
        drawn.find('button').forEach((button) => button.fire('click'))
        page.later(100)
        drawn.find('input').forEach((input) => {
          input.fire('pointerdown')
          input.fire('input')
        })
        assert.deepEqual(problems.splice(0).map(String), [], damaged.title)
        assert.doesNotMatch(drawn.host.textContent, /NaN|undefined|Infinity|\[object/, damaged.title)
        for (const element of drawn.find('path').concat(drawn.find('text')))
          assert.doesNotMatch(JSON.stringify(element.attributes), /NaN|undefined|Infinity/, damaged.title)
        count++
      }
    }
  for (const kind of ['sim', 'scale', 'dist']) draw({ kind, title: 'An empty ' + kind }).go(0)
  console.log(`PASS ${count} damaged scenes show what they still have`)
}

// ---- sim: the learner changes a run
{
  const sim = draw(queue),
    number = () => sim.words('.sc-sim-number')[0],
    before = () => sim.words('.sc-sim-before')[0]
  sim.go(0)
  assert.deepEqual([number(), before(), sim.aloud()], ['200', '', ''])
  sim.apply(1)
  page.later(1000)
  const halfway = Number(number())
  assert.ok(halfway > 300 && halfway < 700, `the run is on its way: ${halfway}`)
  assert.ok(sim.find('button').some((button) => button.getAttribute('aria-label') === 'Pause'))

  // The hand comes while the run still moves. It is at its end at once, and then follows the hand.
  sim.pull('Arriving per minute', 110)
  assert.equal(page.waiting, 0)
  assert.deepEqual([number(), before()], ['500', 'before: 800'])
  assert.match(sim.aloud(), /^after 30 minutes: Messages waiting 500 before: 800$/)
  // All of one pull is one change: the shadow stays what it was when the hand came.
  sim.control('Arriving per minute').value = '130'
  sim.control('Arriving per minute').fire('input')
  assert.deepEqual([number(), before()], ['1,000', 'before: 800'])
  assert.deepEqual(sim.words('.sc-sim-before'), ['before: 800', 'full after 27 minutes'])

  // So is a row of keys that follow each other. A key after a pause starts another change.
  const key = (at, value) => {
    sim.control('Read per minute').fire('keydown', { key: 'ArrowRight', timeStamp: at })
    sim.control('Read per minute').value = String(value)
    sim.control('Read per minute').fire('input')
  }
  key(10_000, 110)
  key(10_400, 120)
  assert.deepEqual([number(), before()], ['500', 'before: 1,000'])
  key(20_000, 130)
  assert.deepEqual([number(), before()], ['200', 'before: 500'])

  // Time can be turned back by hand, and Play goes on from there.
  const time = sim.control('Time'),
    play = sim.find('.sc-sim-play')[0]
  sim.go(1)
  assert.equal(sim.aloud(), '', 'the page is silent again when the lesson goes on')
  time.value = '20'
  time.fire('input')
  assert.deepEqual([number(), sim.words('.sc-sim-clock')[0]], ['400', 'after 10 minutesbefore'])
  play.fire('click')
  page.later(500)
  play.fire('click')
  const paused = number()
  assert.equal(page.waiting, 0, 'Pause stops the run')
  assert.ok(Number(paused) > 400 && Number(paused) < 800, paused)
  play.fire('click')
  page.later(100)
  assert.ok(Number(number()) >= Number(paused), 'and Play goes on from there')
  page.later(4000)
  assert.equal(number(), '800')
  play.fire('click')
  page.later(100)
  assert.ok(Number(number()) < 300, 'a run that has ended starts again')
  sim.go(3)
  assert.equal(number(), '0')
  assert.deepEqual(sim.words('.sc-sim-before'), ['before: 1,000', 'empty after 20 minutes'])

  // A tank is drawn up to its brim if the level comes near it. Far below it, the curve would be squashed.
  const axisOf = (change) => {
    const stocks = [{ k: 'x', label: 'Water', start: 0, min: 0, max: 100, change }],
      tank = draw({ ...queue, stocks, vars: [], steps: steps({ run: true }) })
    tank.go(0)
    return Math.max(...tank.words('.sc-amount-tick').map(Number))
  }
  assert.deepEqual([axisOf('0.9'), axisOf('2')], [30, 100], 'levels of 27 and of 60, in a tank for 100')

  // Money stands in front of a number, also of a debt. Other units stand behind it. A debt hangs from zero,
  // and is no more exact than savings are.
  const debt = draw({
    ...queue,
    stocks: [
      { k: 'account', label: 'Account', unit: '$', start: -20000.25, change: '-come' },
      { k: 'letters', label: 'Reminders', unit: 'letters', start: 0, change: '2' },
    ],
    steps: steps({ run: 10 }, { set: { come: 150 }, run: 10 }),
  })
  debt.go(1)
  assert.deepEqual(debt.words('.sc-sim-number'), ['-$21,500', '20letters'])
  assert.equal(debt.find('.sc-zero').length, 2, 'both charts reach zero')
  debt.pull('Arriving per minute', 150)
  assert.match(debt.aloud(), /: Account -\$21,500.*, Reminders 20 letters/)
  console.log('PASS a learner can change a run, and sees what it was before')
}

// ---- sim: a run that cannot go on says so in plain words
{
  const broken = (change, start = 1) =>
    draw({ ...queue, stocks: [{ k: 'x', label: 'Rumour', start, change }], ask: 'How far?', vars: [], steps: steps({ run: true }) }) // prettier-ignore
  for (const [change, words] of [
    ['x * 2', '“Rumour” explodes: after 20 minutes it is beyond a trillion. The run stops here.'],
    ['1 / (3 - t)', 'After 3 minutes the formula for “Rumour” has no value. The run stops here.'],
    ['x / (x - x)', 'With these settings the formula for “Rumour” has no value.'],
  ]) {
    const sim = broken(change)
    sim.go(-1, true)
    if (change !== 'x / (x - x)') assert.equal(sim.words('.sc-ask')[0], 'How far?')
    sim.go(0)
    assert.equal(sim.words('.sc-ask')[0], words)
    assert.ok(sim.find('.sc-sim-broken').length, 'and a cross marks the place')
  }
  console.log('PASS a run that explodes or has no value says so')
}

// ---- A number is not rounded into a statement that is false
{
  // Only all of them are 100%.
  const sick = (well) => {
    const drawn = draw({ kind: 'dist', title: 'T', groups: [{ k: 'well', label: 'Healthy', count: well }, { k: 'ill', label: 'Ill', count: 1 }], steps: steps({ show: ['well', 'ill'], share: 'well' }) }) // prettier-ignore
    drawn.go(0, true)
    return [drawn.words('.sc-dist-share')[0], drawn.host.textContent.match(/are “Healthy”: [\d.]+%/)[0]]
  }
  assert.deepEqual(sick(199), ['199 of 200 = 99.5%', 'are “Healthy”: 99.5%'])
  assert.deepEqual(sick(399), ['399 of 400 = 99.8%', 'are “Healthy”: 99.8%'])
  assert.equal(sick(98)[0], '98 of 99 = 99%')
  // A small amount beside an axis up to 0.004 is not nothing.
  const dose = draw({ ...queue, vars: [], stocks: [{ k: 'd', label: 'Dose', unit: 'g', start: 0.004, change: '-0.01 * d' }], steps: steps({}) }) // prettier-ignore
  dose.go(0, true)
  assert.equal(dose.words('.sc-sim-number')[0], '0.0040g')
  const nothing = draw({ ...queue, vars: [], stocks: [{ k: 'd', label: 'Dose', start: 0, change: '0 * d' }], steps: steps({}) }) // prettier-ignore
  nothing.go(0, true)
  assert.equal(nothing.words('.sc-sim-number')[0], '0')
  console.log('PASS a share and an amount are not rounded to all or to nothing')
}

// ---- A slider shows the number that the run is worked out with
{
  const growth = draw({
    ...queue,
    stocks: [{ k: 's', label: 'Stock', start: 100, change: 'g * s' }],
    vars: [{ k: 'g', label: 'growth', min: 0, max: 1, value: 0.25, step: 0.1 }],
    steps: steps({ run: true }, { set: { g: 0.55 }, run: true }),
  })
  const shown = () => [growth.find('.sc-control-head')[0].children[1].textContent, growth.control('growth').getAttribute('aria-valuetext')] // prettier-ignore
  growth.go(0, true)
  assert.deepEqual(shown(), ['0.25', '0.25'])
  growth.go(1, true)
  assert.deepEqual(shown(), ['0.55', '0.55'])
  growth.pull('growth', 0.3)
  assert.deepEqual(shown(), ['0.3', '0.3'])
  growth.go(0, true)
  growth.apply(1)
  const onItsWay = Array.from({ length: 12 }, () => (page.later(40), shown()[0]))
  assert.ok(onItsWay.some((n) => n > 0.25 && n < 0.55), 'it moves: ' + onItsWay)
  assert.ok(onItsWay.every((n) => n.length <= 4), 'with no more digits than the numbers of the lesson: ' + onItsWay)
  console.log('PASS a slider between two steps shows its number')
}

// ---- A long unit of time keeps its number word
{
  const carbon = draw({ ...queue, time: { label: 'thousand years', until: 30, step: 1 }, steps: steps({ run: 1 }) })
  carbon.go(0, true)
  assert.match(carbon.words('.sc-sim-clock')[0], /^after 1 thousand years/)
  console.log('PASS one thousand years are not one thousand year')
}

// ---- dist: half of an even number of dots lies on each side of the median
{
  const two = (bins) => {
    const drawn = draw({ kind: 'dist', title: 'T', groups: [{ k: 'a', label: 'A', count: bins.reduce((sum, n) => sum + n), bins }], axis: { label: 'age', min: 0, max: 100, bins: bins.length }, steps: steps({ arrange: 'histogram', mark: ['mean', 'median'] }) }) // prettier-ignore
    drawn.go(0, true)
    return drawn.words('.sc-dist-flag').filter((flag) => /^me/.test(flag)).sort()
  }
  assert.deepEqual(two([0, 10, 0, 0, 0, 0, 0, 0, 10, 0]), ['mean 50', 'median 50'])
  assert.deepEqual(two([10, 10, 0, 0, 0, 0, 0, 0, 0, 0]), ['mean 10', 'median 10'])
  assert.deepEqual(two([0, 11, 0, 0, 0, 0, 0, 0, 9, 0]), ['mean 47', 'median 19'])
  console.log('PASS the median of two equal piles is the middle between them')
}

// ---- scale: the learner compares any two
{
  const scale = draw(samples[3]),
    button = (name) => scale.find('button').find((one) => one.textContent === name),
    chosen = () => scale.find('button').filter((one) => one.getAttribute('aria-pressed') === 'true').map((one) => one.textContent) // prettier-ignore
  scale.go(4)
  assert.equal(scale.words('.sc-scale-ratio')[0], '÷ 67')
  assert.deepEqual([chosen(), scale.aloud()], [['Grain of sand', 'Red blood cell'], ''])
  button('Blue whale').fire('click')
  button('Person').fire('click') // before the first movement has ended
  page.later(3000)
  assert.deepEqual(chosen(), ['Blue whale', 'Person'])
  assert.equal(scale.words('.sc-scale-ratio')[0], '÷ 16')
  assert.equal(scale.aloud(), 'Person, 1.7 m, compared with Blue whale, 27 m: ÷ 16')
  button('Person').fire('click')
  page.later(3000)
  assert.equal(scale.words('.sc-scale-ratio')[0], '× 16', 'the same one again turns the question round')
  console.log('PASS a learner can compare any two sizes')
}

// ---- dist: the learner moves the line
{
  const dist = draw(medical),
    line = dist.control('Move the line'),
    counted = () => dist.words('.sc-dist-counted')
  dist.go(2)
  assert.deepEqual(counted(), ['', ''])
  assert.ok(dist.words('.sc-dist-flag').includes('drag to count'))
  for (const [cut, found, alarms, answer] of [
    [0, 4, 196, '2%'],
    [30, 4, 153, '2.5%'],
    [60, 4, 12, '25%'],
    [70, 2, 2, '50%'],
    [75, 1, 1, '50%'],
    [100, 0, 0, '–'],
  ]) {
    line.value = String(cut / 5)
    line.fire('input')
    assert.deepEqual(counted(), [
      `✓ ${found} found  ✗ ${4 - found} missed`,
      `✗ ${alarms} false ${alarms === 1 ? 'alarm' : 'alarms'}`,
    ])
    const right = found + alarms,
      words = right ? `of the ${right} right of the line are “Sick”` : 'nothing is right of the line'
    assert.equal(dist.words('.sc-dist-result')[0], answer + words)
    assert.ok(dist.aloud().includes(`4 Sick: ✓ ${found} found`), dist.aloud())
    assert.equal(dist.find('.sc-dist-out').length, 200 - right, 'dots on the left of the line are hollow')
  }

  // The hand comes while the dots still walk: they are there at once, and the line is where the hand is.
  dist.go(1)
  const places = () =>
    dist
      .find('path')
      .map((dot) => dot.getAttribute('transform'))
      .filter(Boolean)
  dist.apply(3)
  page.later(200)
  const walking = places()
  line.value = '14'
  line.fire('input')
  assert.equal(page.waiting, 0)
  const arrived = places()
  assert.notDeepEqual(walking, arrived)
  assert.equal(counted()[0], '✓ 2 found  ✗ 2 missed')
  dist.go(3)
  assert.deepEqual(places(), arrived)
  assert.equal(counted()[0], '✓ 4 found  ✗ 0 missed', 'and the lesson takes the line back to where it talks about it') // prettier-ignore
  assert.equal(dist.aloud(), '')

  // What the line should find may lie on its left. Then it waits at the left end, and counts there.
  const light = draw(loaves),
    left = light.control('Move the line')
  light.go(1)
  assert.equal(Number(left.value), 0)
  light.go(2)
  assert.deepEqual(light.words('.sc-dist-counted'), ['✓ 5 found  ✗ 1 missed', '✗ 1 false alarm'])
  assert.equal(light.words('.sc-dist-result')[0], '83%of the 6 left of the line are “With a hole”')
  assert.equal(light.find('.sc-dist-out').length, 34)
  left.value = '0'
  left.fire('input')
  assert.equal(light.words('.sc-dist-result')[0], '–nothing is left of the line')
  left.value = '8'
  left.fire('input')
  assert.deepEqual(light.words('.sc-dist-counted'), ['✓ 6 found  ✗ 0 missed', '✗ 34 false alarms'])

  // The number on the line is the one that the voice says: as exact as it has to be, and no more.
  for (const [min, max, bins, part, words] of [
    [-4.04, 4.46, 17, 12, '1.96'],
    [645, 895, 20, 10, '770'],
    [645, 895, 20, 11, '782.5'],
    [63.3333333333, 896.666666667, 10, 8, '730'],
    [0, 1, 3, 1, '0.333'],
    [0, 2e6, 20, 7, '700K'],
  ]) {
    const scene = { ...loaves, axis: { label: '', min, max, bins } },
      drawn = draw(scene)
    drawn.go(1)
    drawn.control('Move the line').value = String(part)
    drawn.control('Move the line').fire('input')
    assert.ok(drawn.words('.sc-dist-flag').includes(words), `${words}: ${drawn.words('.sc-dist-flag')}`)
  }

  // A mean is not known any better than the parts of the axis are wide. It may be zero, or less.
  const even = [3, 13, 34, 34, 13, 3]
  for (const [min, max, bins, mean] of [
    [-4, 4, [5, 20, 44, 62, 43, 20, 6], '0'],
    [-60, 0, even, '-30'],
    [0, 6, even, '3'],
    [0, 6, [3, 13, 34, 28, 13, 9], '3.1'],
    [0, 0.6, even, '0.3'],
    [0, 6e6, even, '3M'],
  ]) {
    const all = [{ k: 'a', label: 'A', count: bins.reduce((sum, n) => sum + n), bins }],
      drawn = draw({ kind: 'dist', title: 'T', groups: all, axis: { label: '', min, max, bins: bins.length }, steps: steps({ arrange: 'histogram', mark: ['mean'] }) }) // prettier-ignore
    drawn.go(0, true)
    assert.ok(
      drawn.words('.sc-dist-flag').includes('mean ' + mean),
      `${mean}: ${drawn.words('.sc-dist-flag')}`,
    )
  }
  console.log('PASS a learner can move the line, and every dot is counted on the right side of it')
}

// ---- dist: a dot may stand for several, and the numbers are those of what the dots stand for
{
  const town = { kind: 'dist', title: 'The town', each: 'five people', worth: 5, units: 200, groups: [{ k: 'well', label: 'Healthy', count: 198 }, { k: 'ill', label: 'Ill', count: 2 }], steps: steps({ show: ['well', 'ill'] }) } // prettier-ignore
  const drawn = draw(town)
  drawn.go(0, true)
  const heads = (scene) => scene.find('.sc-dist-count').map((count) => count.querySelectorAll('b')[0].textContent)
  assert.deepEqual(heads(drawn), ['990', '10'])
  assert.ok(drawn.host.textContent.includes('200 dots, each five people. 990 Healthy. 10 Ill'), drawn.host.textContent)

  // At a line, and in the answer beside it.
  const tested = draw({ ...medical, worth: 5 })
  tested.go(3, true)
  assert.deepEqual(tested.words('.sc-dist-counted'), ['✓ 20 found  ✗ 0 missed', '✗ 60 false alarms'])
  assert.equal(tested.words('.sc-dist-result')[0], '25%of the 80 right of the line are “Sick”')
  // Large numbers are written short, and the line under one head ends before the next head.
  const many = { ...medical, worth: 1000 }
  assert.deepEqual(heads(draw(many)), ['4,000', '196K'])
  const [first, second] = Scenes.distLayout(many).heads
  assert.ok(second.row - first.row >= 400, `${second.row - first.row} pixels for “✓ 2,000 found  ✗ 2,000 missed”`)
  assert.equal(Scenes.distLayout(medical).heads[1].row, 410, 'where short numbers stand as before')
  // Half a person is a number like any other, and a wrong "worth" counts the dots.
  assert.deepEqual(heads(draw({ ...town, worth: 0.5 })), ['99', '1'])
  for (const worth of [0, -2, 'many', null]) assert.deepEqual(heads(draw({ ...town, worth })), ['198', '2'])
  console.log('PASS a dot may stand for several, and every number counts what the dots stand for')
}

// ---- dist: the share that a scene is about stands on the picture
{
  const letters = {
    kind: 'dist', title: 'Letters', each: 'one letter', units: 59,
    groups: [{ k: 'well', label: 'To healthy people', count: 50 }, { k: 'ill', label: 'To ill people', count: 9 }],
    steps: steps({ show: ['well'], share: 'ill' }, { show: ['ill'] }, { share: 'ill' }, { arrange: 'crowd' }, { arrange: 'groups' }, { share: 'ill' }, { share: null }, { share: 'well' }),
  } // prettier-ignore
  assert.deepEqual(letters.steps.map((_, n) => Scenes.distState(letters, n).share), ['ill', 'ill', 'ill', 'ill', null, 'ill', null, 'well']) // prettier-ignore
  const drawn = draw(letters),
    shown = () => drawn.find('.sc-dist-share').filter((share) => share.classList.contains('sc-dist-seen')).map((share) => share.textContent) // prettier-ignore
  drawn.go(0, true)
  assert.deepEqual(shown(), [], 'not before its group is shown')
  drawn.go(2, true)
  assert.deepEqual(shown(), ['9 of 59 = 15%'])
  assert.match(drawn.find('.sc-dist-share')[0].children[0].className, /sc-tone\d/)
  assert.ok(drawn.host.textContent.includes('9 of 59 are “To ill people”: 15%'), drawn.host.textContent)
  drawn.go(4, true)
  assert.deepEqual(shown(), [])
  drawn.go(7, true)
  assert.deepEqual(shown(), ['50 of 59 = 85%'])
  const fives = draw({ ...letters, worth: 5 })
  fives.go(2, true)
  assert.equal(fives.words('.sc-dist-share')[0], '45 of 295 = 15%')

  // With a line it counts what the line counts, also while the learner moves it.
  const tested = { ...medical, steps: steps({ show: ['sick', 'well'], arrange: 'histogram' }, { cut: 60, share: 'sick' }) } // prettier-ignore
  const line = draw(tested)
  line.go(0, true)
  line.go(1, true)
  assert.equal(line.words('.sc-dist-share')[0], '4 of 16 = 25%')
  assert.ok(!line.find('.sc-dist-result')[0].classList.contains('sc-dist-seen'), 'the same share is not there twice')
  line.pull('Move the line', 14)
  assert.equal(line.words('.sc-dist-share')[0], '2 of 4 = 50%')

  // It has room of its own, from the beginning, and only where a step asks for it.
  for (const scene of [letters, { ...largestDist(), steps: tested.steps.concat({ id: 'x', say: '…', share: 'g0' }) }]) {
    const at = Scenes.distLayout(scene)
    fit(scene.title, { share: at.share, field: at.field, ...Object.fromEntries(at.heads.map((head, i) => ['head' + i, { ...head, x: head.row }])) }) // prettier-ignore
  }
  assert.equal(Scenes.distLayout(medical).share, null)
  console.log('PASS the share that a scene is about stands on the picture')
}

// ---- dist: the key shows one sign of each shape that the dots have
{
  const scene = { kind: 'dist', title: 'T', each: 'one person', groups: [{ k: 'a', label: 'A', count: 20 }, { k: 'b', label: 'B', count: 20 }, { k: 'c', label: 'C', count: 20 }], steps: steps({}, { show: ['a'] }, { show: ['b', 'c'] }) } // prettier-ignore
  const drawn = draw(scene),
    signs = () => drawn.find('.sc-dist-each')[0].querySelectorAll('.sc-badge').filter((badge) => !badge.classList.contains('sc-dist-unused')).map((badge) => badge.children[0].getAttribute('d')), // prettier-ignore
    dots = () => new Set(drawn.find('.sc-dist-group').flatMap((group) => group.children.map((dot) => dot.getAttribute('d').replace(/\d+(\.\d+)?/g, '')))) // prettier-ignore
  for (const n of [0, 1, 2]) {
    drawn.go(n, true)
    assert.equal(signs().length, dots().size, `step ${n}`)
    assert.equal(new Set(signs().map((d) => d.replace(/\d+(\.\d+)?/g, ''))).size, signs().length)
  }
  assert.equal(signs().length, 3)
  console.log('PASS the key shows every shape that the dots have')
}

// ---- In every scene of a lesson a thing has one colour and one outline, wherever it stands
{
  const steps = [{ id: 'x', say: '…' }],
    crowd = (...labels) => ({ kind: 'dist', title: 'T', steps, groups: labels.map((label, i) => ({ k: 'g' + i, label, count: 20 })) }),
    tanks = (...labels) => ({ kind: 'sim', title: 'T', steps, vars: [], time: { to: 5, step: 1 }, stocks: labels.map((label, i) => ({ k: 's' + i, label, start: '5', change: '1' })) }), // prettier-ignore
    scenes = [crowd('Healthy', 'Ill'), crowd('Ill', 'Healthy'), crowd('Ill, found', 'Healthy, alarmed'), tanks('Healthy', 'Ill')],
    tones = Scenes.tones({ scenes }),
    outline = (head) => head.querySelectorAll('.sc-badge')[0].children[0].getAttribute('d'),
    looks = (scene) => {
      const heads = draw(scene, { tones }).find(scene.kind === 'sim' ? '.sc-sim-readout' : '.sc-dist-head')
      return Object.fromEntries(
        (scene.groups ?? scene.stocks).map(({ label }, i) => [
          label.split(',')[0],
          heads[i].className.match(/sc-tone\d/)[0] + ' ' + outline(heads[i]),
        ]),
      )
    }
  const wanted = looks(scenes[0])
  assert.notEqual(wanted.Ill, wanted.Healthy)
  for (const scene of scenes) assert.deepEqual(looks(scene), wanted, scene.kind)
  // Without a colour of their own they get different ones, and so do two things whose colours go with one outline.
  const alike = draw(crowd('A', 'B', 'C', 'D'), { tones: new Map([['a', 1], ['b', 5]]) }) // prettier-ignore
  assert.equal(new Set(alike.find('.sc-dist-head').map(outline)).size, 4)
}
console.log('PASS a thing keeps its colour and its outline through a lesson')

// ---- Without movement
{
  page.calm = true
  const sim = draw(queue),
    [play] = sim.find('.sc-sim-play')
  sim.apply(1)
  assert.equal(page.waiting, 0)
  assert.equal(sim.words('.sc-sim-number')[0], '800', 'the end of a run is there at once')
  assert.notEqual(sim.find('.sc-sim-trace')[0].getAttribute('d'), '', 'and an arrow says from where it came')
  assert.equal(play.getAttribute('aria-label'), 'Next moment')
  const seen = []
  for (let i = 0; i < 10; i++) {
    play.fire('click')
    seen.push(sim.words('.sc-sim-number')[0])
  }
  assert.deepEqual(seen, ['260', '320', '380', '440', '500', '560', '620', '680', '740', '800'])
  for (const scene of [samples[2], medical]) {
    const drawn = draw(scene)
    scene.steps.forEach((_, n) => {
      drawn.apply(n)
      assert.equal(page.waiting, 0, `“${scene.title}” stands still after step ${n}`)
    })
  }
  page.calm = false
  console.log('PASS without movement every step is there at once, and a run goes on in still pictures')
}

// ---- A lesson comes from a model, and it must stay a lesson
{
  const source = fs.readFileSync(path.join(root, 'reader/scenes-amounts.js'), 'utf8')
  assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|\beval\(|new Function|Math\.random/)
  console.log('PASS text stays text')
}
