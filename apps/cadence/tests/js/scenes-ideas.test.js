// Checks the pictures of ideas in reader/scenes-ideas.js, on a small stand-in for a page (fake-page.js):
//   - dates and lengths of time read the way people write them, and a timeline is true to scale
//   - the largest scenes that pipeline/scene_ideas.py lets through stay on the stage, and nothing overlaps
//   - a part of an argument stands or falls by the same rule as in scene_ideas.py
//   - a step looks the same whichever way the learner came to it
//   - what a learner takes away, or where a learner goes, lasts until the next step
//   - a damaged scene shows what it still has
// Whether it is beautiful has to be judged in a browser, with tests/lessons/demo.html.
//   node tests/js/scenes-ideas.test.js
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { fakePage, Element } = require('./fake-page')
const page = fakePage()
const root = path.join(__dirname, '../..')
const globals = new Set(Object.keys(globalThis))
globalThis.Scenes = require(path.join(root, 'reader/scenes.js'))
const before = new Set(Object.keys(Scenes))
require(path.join(root, 'reader/scenes-ideas.js'))
const { width: W, height: H } = Scenes
const SMALLEST = 24 // no letter on the stage may be smaller

const problems = []
console.error = (error) => problems.push(error)
const samples = JSON.parse(fs.readFileSync(path.join(root, 'tests/lessons/ideas.json'), 'utf8'))
const copy = (value) => JSON.parse(JSON.stringify(value))
const sample = (kind, n = 0) => copy(samples.scenes.filter((scene) => scene.kind === kind)[n])
const sum = (numbers) => numbers.reduce((total, n) => total + n, 0)

// The same numbers in every run, so that a failure can be seen again. The parts below that need them begin anew,
// so that one more check in one part does not change the others.
let seed = 11
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const upTo = (n) => Math.floor(random() * (n + 1))
const oneOf = (things) => things[upTo(things.length - 1)]
const WORDS = 'the keeper of a promise loses something small today and wins trust tomorrow because others plan around given words'.split(' ') // prettier-ignore
/** Words with exactly so many characters, as a tutor writes who uses all the room there is. */
function wordsOf(length) {
  let words = ''
  while (words.length < length) words += (words && ' ') + oneOf(WORDS)
  return words.slice(0, length).replace(/ $/, 's')
}

/** Whether two boxes touch, or come nearer to each other than `gap`. */
const meet = (a, b, gap = 0) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
const inside = (box, outer, by = 0) =>
  box.x >= outer.x - by && box.y >= outer.y - by && box.x + box.w <= outer.x + outer.w + by && box.y + box.h <= outer.y + outer.h + by // prettier-ignore
function apart(boxes, gap, what) {
  boxes.forEach((a, i) => {
    for (const b of boxes.slice(i + 1))
      assert.ok(!meet(a, b, gap), `${what}: “${a.name}” and “${b.name}” overlap`)
  })
}

/** The scene on a fresh stage. Anything that goes wrong in it stops the test. */
function draw(scene) {
  const host = document.createElement('div')
  page.body.replaceChildren(host)
  const view = Scenes.draw(host, scene, {})
  const check = (when) => assert.deepEqual(problems.splice(0).map(String), [], `“${scene.title}” ${when}`)
  check('can be drawn')
  return {
    ...view,
    host,
    find: (selector) => host.querySelectorAll(selector),
    button: (words) => host.querySelectorAll('button').find((button) => button.textContent.replaceAll('\n', ' ').includes(words)),
    heard: () => host.querySelector('.sc-hidden').textContent,
    go(step, ms = 2500) {
      view.apply(step)
      page.later(ms)
      check('after step ' + step)
      if (ms >= 2500) assert.equal(page.waiting, 0, `“${scene.title}” comes to rest after step ${step}`)
      return this
    },
    jump(step) {
      view.apply(step, true)
      check('after a jump to step ' + step)
      assert.equal(page.waiting, 0, 'a jump does not move')
      return this
    },
  }
}
/** What the learner sees, one line for each element. What is hidden may still have what it had before. */
function look(element) {
  const names = element.className.split(' ').sort().join(' ')
  if (/sc-read-note/.test(names) && !/sc-read-on/.test(names)) return ['hidden']
  // Every drawing has a number of its own, and it does not matter which attribute was set first.
  const attributes = Object.entries({ ...element.attributes, id: '', 'aria-describedby': '' }).sort()
  const line = [element.tagName, names, element.words, JSON.stringify([attributes, element.style])].join(' ')
  return [line, ...element.children.flatMap(look)]
}

// ---- timeline: dates and lengths as people write them
{
  /** What the lowest part of the stage says about these events together. */
  const told = (unit, ...events) => {
    const scene = { unit, events: events.map(([at, until], i) => ({ k: 'e' + i, at, until, label: 'E' + i })) }
    const { date, since } = Scenes.timelineLayout({ ...scene, steps: [{ show: ['e0'] }] }).captions[1]
    return date.filter(Boolean).join(' ') + (since && ', ' + since)
  }
  for (const [unit, events, words] of [
    ['year', [[1796]], '1796'],
    ['year', [[-44]], '44 BCE'],
    ['year', [[-58, -50]], '58 – 50 BCE, for 8 years'],
    ['year', [[-27, 14]], '27 BCE – 14 CE, for 40 years'], // there was no year 0
    ['year', [[800]], '800 CE'],
    ['year', [[1967, 1977]], '1967 – 1977, for 10 years'],
    ['year', [[1914, 1915]], '1914 – 1915, for 1 year'],
    ['year', [[0, 12]], 'Year 0 – 12, for 12 years'], // of a plan, and not of our era
    // A month is a part of its year. These are the numbers of 1815-04, 1816-06, 1816-10 and -044-03.
    ['year', [[1815.2917]], 'Apr 1815'],
    ['year', [[1815.2917, 1816.4583]], 'Apr 1815 – Jun 1816, for 14 months'],
    ['year', [[1816.4583, 1816.7917]], 'Jun – Oct 1816, for 4 months'],
    ['year', [[1914.4907, 1914.5927]], '28 Jun – 4 Aug 1914, for 37 days'], // 1914-06-28 and 1914-08-04
    ['year', [[1914.4907, 1914.625]], '28 Jun – Aug 1914, for 2 months'],
    ['year', [[1914.4585]], '16 Jun 1914'], // in the middle of a month, and still a day
    ['year', [[1815.9987, 1816.0016]], '31 Dec 1815 – 1 Jan 1816, for 1 day'],
    ['year', [[1815.2917, 1818.0417]], 'Apr 1815 – Jan 1818, for 3 years'],
    ['year', [[1815.2917, 1817]], 'Apr 1815 – 1817, for 2 years'],
    ['year', [[-43.7917]], 'Mar 44 BCE'],
    ['million years', [[-66]], '66 million years ago'],
    ['million years', [[-540, -485]], '540 – 485 million years ago, for 55 million years'],
    ['day', [[3, 14]], 'Day 3 – 14, for 11 days'],
    ['century', [[2, 4]], 'Century 2 – 4, for 2 centuries'],
    ['ms', [[20, 280]], '20 – 280 ms, for 260 ms'],
    ['ms', [[0.25, 2.5]], '0.25 – 2.50 ms, for 2.25 ms'], // as many digits as the others, or they would jump
    [undefined, [[1900]], '1900'],
  ])
    assert.equal(told(unit, ...events), words)
}
{
  /** The numbers under the line. There is none where the pole of a flag goes through. */
  const numbers = (from, to, ...moments) =>
    Scenes.timelineLayout({ unit: 'year', from, to, events: moments.map((at, i) => ({ k: 'e' + i, at, label: 'E' })), steps: [{}] })
      .ticks.marks.map(({ label }) => label || '·')
      .join(' ')
  assert.equal(numbers(1815, 1817, 1815, 1816), '1815 · 1817', 'a year has its number once, where it begins')
  assert.equal(numbers(1815, 1817, 1815.2917, 1816), '1815 Apr Jul Oct · Apr Jul Oct 1817')
  assert.equal(numbers(1914.4583, 1914.875, 1914.4583, 1914.625), 'Jul 1914 Aug Sep Oct Nov', 'one of them names the year')
  assert.equal(numbers(1790, 1990, 1796, 1980.2), '1800 1850 1900 1950')
  assert.equal(numbers(1914.4907, 1914.5927, 1914.55), 'Jul 1914 Aug')
  assert.equal(numbers(1914.5016, 1914.5204, 1914.51), '1 Jul 1914 8 Jul', 'within one month the ends are named')
}
{
  const marks = (unit, ...moments) =>
    Scenes.timelineLayout({ unit, events: moments.map((at, i) => ({ k: 'e' + i, at, label: 'E' })), steps: [{}] })
      .ticks.marks.map(({ label }) => label.split(' ')[0])
      .filter(Boolean)
  // A mark at 0.5 or 1.5 would be written as 1 or 2 where all events are whole numbers.
  for (const [unit, moments] of [['week', [0, 4]], ['ms', [0, 1, 4]], ['day', [1, 2]]]) {
    const written = marks(unit, ...moments)
    assert.equal(new Set(written).size, written.length, `a number stands twice under ${unit}: ${written.join(' ')}`)
  }
}
{
  /** The date of one event, and of the scale of a timeline with this title. */
  const said = (unit, events, title, label = 'E') => {
    const scene = { title, unit, events: events.map(([at, until], i) => ({ k: 'e' + i, at, until, label: label + i })) }
    const steps = [{ show: ['e0'] }, { show: scene.events.map(({ k }) => k) }],
      { date, since } = Scenes.timelineLayout({ ...scene, steps }).captions[1]
    return date.filter(Boolean).join(' ') + (since && ', ' + since)
  }
  // The years of a life or of a loan are no dates, unless the timeline says that they are.
  assert.equal(said('year', [[2], [6], [12]]), 'Year 2')
  assert.equal(said('year', [[5, 30]]), 'Year 5 – 30, for 25 years')
  assert.equal(said('year', [[79], [96]], 'Rome in the 1st century'), '79 CE')
  assert.equal(said('year', [[14]], undefined, 'Died AD '), '14 CE')
  assert.equal(said('year', [[14]], 'The emperor'), 'Year 14')
  assert.equal(said('year', [[14]], 'How AD patients live'), 'Year 14', 'here AD is a disease')
  assert.equal(said('year', [[14]], 'From 30 BCE on'), '14 CE')
  assert.equal(said('year', [[79.6452]]), '23 Aug 79 CE', 'a month or a day is a date')

  // A unit that ends in “ago” counts backwards, whether its numbers have a minus or not.
  for (const sign of [1, -1]) {
    assert.equal(said('million years ago', [[252 * sign], [66 * sign]]), '252 million years ago')
    assert.equal(said('million years ago', [[252 * sign, 201 * sign]]), '252 – 201 million years ago, for 51 million years')
  }
  assert.equal(said('mya', [[66]]), '66 million years ago')
  assert.equal(said('years ago', [[1]]), '1 year ago')
  assert.equal(said('years ago', [[10000], [1]]), '10,000 years ago')
  assert.equal(said('days ago', [[3, 1]]), '3 – 1 days ago, for 2 days')
  const ago = { unit: 'million years ago', from: 0, to: 300, events: [{ k: 'p', at: 252, label: 'Permian extinction' }, { k: 'c', at: 66, label: 'Chalk ends' }], steps: [{ show: ['p'] }, { show: ['c'] }] } // prettier-ignore
  const plan = Scenes.timelineLayout(ago)
  assert.ok(plan.x(plan.parts.events[0].at) < plan.x(plan.parts.events[1].at), 'the older one stands first')
  assert.equal(plan.captions[2].since, '186 million years after Permian extinction')
  const heard = draw({ ...ago, kind: 'timeline', title: 'Ago' }).go(1).heard()
  assert.match(heard, /252 million years ago, Permian extinction.*66 million years ago/)
  assert.doesNotMatch(heard, /agos|from now/)

  // A small number keeps what it needs, and at most two digits that are not zero.
  for (const [at, words] of [[0.004, '0.004 s'], [0.00456, '0.0046 s'], [0.5, '0.5 s']])
    assert.equal(said('s', [[at]]), words)
  assert.equal(said('s', [[0.004, 0.012]]), '0.004 – 0.012 s, for 0.008 s')
  const small = Scenes.timelineLayout({ unit: 's', events: [{ k: 'a', at: 0.004, label: 'A' }, { k: 'b', at: 0.012, label: 'B' }], steps: [{}] }) // prettier-ignore
  const written = small.ticks.marks.map(({ label }) => parseFloat(label)).filter(Number.isFinite)
  assert.ok(written.length > 1 && new Set(written).size === written.length, written.join(' '))
}
console.log('PASS dates and lengths of time read the way people write them')

// ---- timeline: what goes on has no end on the scale
{
  const open = (unit, events, show = ['e0']) => {
    const scene = { unit, events: events.map(([at, until], i) => ({ k: 'e' + i, at, until, label: 'E' + i })), steps: [{ show }, {}] }
    const plan = Scenes.timelineLayout(scene)
    return { scene, plan, said: plan.captions[1].date.filter(Boolean).join(' ') }
  }
  for (const [unit, at, words] of [
    ['year', 1948, 'since 1948'],
    ['year', 1815.2917, 'since Apr 1815'],
    ['million years', -66, 'since 66 million years ago'],
    ['week', 0, 'from Week 0'],
    ['ms', 20, 'from 20 ms'],
  ])
    assert.equal(open(unit, [[at, 'open']]).said, words)
  // The bar runs to the end of the scale, even when it begins at the last moment, and ends in a point.
  for (const events of [[[0, 'open'], [4]], [[0], [4, 'open']]]) {
    const { scene, plan } = open('week', events, ['e0', 'e1']),
      [k, at] = events[0][1] ? ['e0', 0] : ['e1', 4]
    assert.ok(Math.abs(plan.events.get(k).x2 - plan.x(plan.parts.to)) < 0.01 && plan.parts.to > at, 'to the end')
    assert.ok(plan.events.get(k).x2 - plan.events.get(k).x > 40, 'long enough to be seen')
    const drawn = draw({ ...scene, kind: 'timeline', title: 'open' }).go(1)
    assert.equal(drawn.find('.sc-time-onward').length, 1)
    assert.equal(drawn.find('.sc-time-onward')[0].getAttribute('opacity'), '1')
    assert.match(drawn.heard(), new RegExp('from Week ' + at + ', E'))
    assert.doesNotMatch(drawn.heard(), /for \d+ weeks/)
  }
  // Nothing is added to a timeline whose events all end.
  assert.equal(draw(sample('timeline')).go(2).find('.sc-time-onward').length, 0)
}
console.log('PASS what goes on or has no known end runs to the end of the scale and says since when')

// ---- timeline: what a step shows, and what it says
{
  const smallpox = sample('timeline'),
    state = (n) => Scenes.timelineState(smallpox, n)
  assert.deepEqual(state(-1), { on: [], now: [], stretch: null, since: null })
  assert.deepEqual(state(0), { on: ['jenner'], now: ['jenner'], stretch: [1796, 1796], since: null })
  assert.deepEqual(state(1), {
    on: ['jenner', 'law', 'jenner>law'],
    now: ['law', 'jenner>law'],
    stretch: [1853, 1853],
    since: 1796,
    from: 'jenner',
  })
  assert.deepEqual([state(3).stretch, state(3).since], [[1967, 1977], 1959])
  assert.deepEqual([state(5).on.length, state(5).now, state(5).stretch], [7, [], null], 'a step that only looks back')
  assert.deepEqual(state(99), state(5))

  // A link brings its ends along, a step back in time is measured as well, and nothing stays hidden for good.
  const events = [['a', 10], ['b', 20], ['c', 30]].map(([k, at]) => ({ k, at, label: k })) // prettier-ignore
  const links = [{ k: 'a>b', from: 'a', to: 'b', label: 'leads to it' }]
  const made = { unit: 'day', events, links, steps: [{ show: ['a>b'] }, { show: ['b'] }, { show: ['a'] }] }
  assert.deepEqual(Scenes.timelineState(made, 0).on, ['a', 'b', 'a>b'])
  assert.deepEqual(Scenes.timelineState(made, 2).on, ['a', 'b', 'c', 'a>b'])
  const two = Scenes.timelineLayout({ ...made, steps: [{ show: ['c'] }, { show: ['a'] }, { show: ['b'] }] }).captions[2]
  assert.deepEqual([two.date, two.since], [['Day', '10', ''], '20 days before c'])
  assert.equal(Scenes.timelineState({ events }, 0).on.length, 3, 'without steps everything is there')

  const { captions } = Scenes.timelineLayout(smallpox)
  assert.deepEqual([captions[0].date.join(''), captions[2].since, captions[4].since], ['', '57 years after First vaccine', '8 years after The world sets a goal, for 10 years'])
  assert.deepEqual([captions[6].date, captions[6].since], [['', '1796 – 1980', ''], '184 years in all'])
  assert.deepEqual(captions[5].beside.notes.at(-1), ['→ finishes it'], 'a link that is too short for its name is named here')

  const drawn = draw(smallpox).go(1)
  assert.equal(
    drawn.heard(),
    '1796, First vaccine. 1853, England makes it compulsory. First vaccine leads to England makes it compulsory: ' +
      'makes it possible. Now: 1853. 57 years after First vaccine. Parents must have every infant vaccinated.',
  )
  // What is new waits for the playhead, which comes from the last event.
  const flag = () => drawn.find('.sc-time-flag')[2].classes.has('sc-time-on')
  const date = () => drawn.host.querySelector('.sc-time-when').textContent
  drawn.go(2, 300)
  assert.ok(date() > '1853' && date() < '1959', date() + ' is on the way')
  assert.ok(!flag() && drawn.host.querySelector('.sc-time-wait'), 'it is not there before its time')
  page.later(700)
  assert.ok(flag() && date() === '1959' && !drawn.host.querySelector('.sc-time-wait'))
}
console.log('PASS a timeline shows what its steps name, says how far apart things are, and can be heard')

// ---- timeline: the large date says what it measures, or stays away
{
  const moments = { unit: 'ms', events: [{ k: 'a', at: 1, label: 'Your transfer arrives', note: 'too late' }, { k: 'b', at: 10, label: 'All of them are done' }], steps: [{ show: ['a'] }, { show: ['b'] }] } // prettier-ignore
  const plan = Scenes.timelineLayout(moments)
  assert.equal(plan.kind, 'flags')
  assert.deepEqual([plan.captions[1].bare, !!plan.captions[2].bare, plan.captions[2].since], [true, false, '9 ms after Your transfer arrives'])
  const drawn = draw({ ...moments, kind: 'timeline', title: 'bare' }).go(0),
    date = () => drawn.host.querySelector('.sc-time-when').textContent,
    notes = drawn.host.querySelector('.sc-time-notes')
  // The date stands at its flag already. The note then has the whole row.
  assert.deepEqual([date(), notes.style.left, notes.textContent], ['', '0px', 'too late'])
  assert.match(drawn.heard(), /Now: 1 ms\. too late$/)
  drawn.go(1)
  assert.equal(date(), '10ms')
  // In rows no date stands at an event, so it stays, with the name of the event under it.
  const rows = { ...moments, lanes: ['You', 'Disk'], steps: [{ show: ['a'] }, { show: ['b'] }] }
  const [, one] = Scenes.timelineLayout(rows).captions
  assert.deepEqual([!!one.bare, one.date.join(' ').trim(), one.since], [false, '1 ms', 'Your transfer arrives'])
  // A long name is cut after a word, and the notes begin beyond it.
  const long = { ...moments, events: [{ ...moments.events[0], label: 'The first of all the transfers arrives here' }, { ...moments.events[1], note: 'n '.repeat(30) }] } // prettier-ignore
  const far = Scenes.timelineLayout(long),
    { since, beside } = far.captions[2]
  assert.match(since, /^9 ms after The first of( \S+)*…$/)
  assert.ok(long.events[0].label.startsWith(since.slice('9 ms after '.length, -1) + ' '), since)
  assert.ok(far.column > since.length * 12 && beside.notes.length, String(far.column))
}
console.log('PASS the date under a timeline names what it measures from, and stays away when it measures nothing')

// ---- timeline: true to scale, and room for ten
function timeline({ events: count, lanes = 0, links = 0, close = 1, long = 0.4, label = 32 }) {
  const middle = 200 + upTo(600)
  const events = Array.from({ length: count }, (_, i) => {
    // `close` is the share of the scale on which all events lie.
    const at = Math.round(middle + (random() - 0.5) * 1000 * close),
      event = { k: 'e' + i, at, label: wordsOf(i % 3 ? label : 12), note: wordsOf(60) }
    return { ...event, ...(random() < long && { until: at + 1 + upTo(300 * close) }), ...(lanes && { lane: i % lanes }) }
  })
  const pairs = events.flatMap((a) => events.filter((b) => b !== a && b.at >= (a.until ?? a.at)).map((b) => [a.k, b.k]))
  return {
    kind: 'timeline', title: count + ' events', unit: lanes ? 'ms' : 'year', from: middle - 500, to: middle + 500, events,
    ...(lanes && { lanes: Array.from({ length: lanes }, () => wordsOf(20)) }),
    links: pairs.sort(() => random() - 0.5).slice(0, links).map(([from, to]) => ({ k: from + '>' + to, from, to, label: wordsOf(28) })),
    steps: events.map(({ k }, i) => ({ show: i ? [k] : [k, 'e1'] })),
  } // prettier-ignore
}
function checkTimeline(scene) {
  const plan = Scenes.timelineLayout(scene),
    what = `${scene.title} on ${plan.kind}`,
    shown = plan.ticks.marks.filter(({ label }) => label),
    rate = (plan.x(scene.to) - plan.x(scene.from)) / (scene.to - scene.from)
  assert.equal(plan.events.size, scene.events.length)
  const boxes = []
  for (const { k, at, until, label } of scene.events) {
    const thing = plan.events.get(k)
    assert.ok(Math.abs(thing.x - plan.x(at)) < 0.01 && Math.abs(thing.x2 - thing.x - ((until ?? at) - at) * rate) < 0.01, 'true to scale')
    const words = thing.flag || thing.name
    boxes.push({ ...words, name: label })
    assert.ok(inside(words, { x: 10, y: 8, w: W - 20, h: 475 - 8 }), `${what}: “${label}” is on the stage`)
    assert.ok((thing.style?.label ?? plan.size) >= SMALLEST && (thing.style?.date ?? 99) >= SMALLEST)
    if (thing.flag) assert.equal(thing.flag.lines.join(' '), label, 'every word is there')
  }
  apart(boxes, 2, what)
  apart(shown.map((tick) => ({ x: tick.left, w: tick.w, y: 0, h: 1, name: tick.label })), 12, what + ', the scale')
  assert.ok(shown.length >= 2, `${what}: a scale needs two numbers`)
  if (plan.kind === 'flags') {
    for (const { k, label } of scene.events) {
      const { x, pole } = plan.events.get(k),
        line = { x: x - 1, y: Math.min(...pole), w: 2, h: Math.abs(pole[1] - pole[0]) }
      for (const box of boxes) assert.ok(box.name === label || !meet(line, box), `${what}: the pole of “${label}” runs through “${box.name}”`)
      for (const tick of shown)
        assert.ok(pole[1] < plan.y || Math.abs(x - tick.left - tick.w / 2) > tick.w / 2, `${what}: a pole runs through ${tick.label}`)
    }
  } else
    for (const { k, lane = 0, label } of scene.events) {
      const thing = plan.events.get(k),
        band = plan.lanes.find((one) => one.lane === lane)
      assert.ok(thing.name.y >= band.y - 1 && thing.y + thing.h / 2 <= band.y + band.h + 1, `“${label}” is in its lane`)
      // Nobody else's bar lies under these words.
      for (const other of scene.events) {
        const bar = plan.events.get(other.k)
        assert.ok(other.k === k || !meet({ ...thing.name }, { x: bar.x, w: bar.x2 - bar.x, y: bar.y - bar.h / 2, h: bar.h }, -1), `${what}: a bar lies on “${label}”`)
      }
    }
  for (const { date, since, beside } of plan.captions) {
    // The notes stand around the middle of the caption, under the numbers of the scale.
    const rows = sum(beside.notes.map((lines) => lines.length)),
      high = rows * beside.size * 1.22 + 3 * Math.max(0, beside.notes.length - 1)
    assert.ok(beside.size >= SMALLEST && 544 - high / 2 > 480 && 544 + high / 2 < 608, `${what}: ${rows} lines of notes at ${beside.size}`)
    assert.ok(Array.isArray(date) && typeof since === 'string')
  }
  return plan
}
{
  let flags = 0,
    smallest = 99
  const cases = []
  for (let count = 1; count <= 10; count++)
    for (const close of [1, 0.3, 0.003]) for (const links of [0, 6]) cases.push({ events: count, close, links })
  for (const lanes of [1, 2, 3, 4]) for (const events of [lanes, 7, 10]) cases.push({ events, lanes, links: 6, long: 0.8 })
  for (const shape of cases) {
    const plan = checkTimeline(timeline(shape))
    if (plan.kind === 'flags') {
      flags++
      smallest = Math.min(smallest, ...[...plan.events.values()].map((thing) => thing.style.label))
    }
  }
  // The name of a scale stands beside one of its numbers and needs room that the next number would take.
  for (const unit of ['million years', 'generations of bees'])
    checkTimeline({ ...timeline({ events: 4 }), title: unit, unit, from: -900, to: -100, events: [-800, -500, -450, -200].map((at, i) => ({ k: 'e' + i, at, label: 'Event ' + i })) }) // prettier-ignore
  assert.ok(flags > 40, 'a few moments stand on one line: ' + flags)
  assert.equal(smallest, SMALLEST, 'the fullest lines are among them')

  // A few events get large letters, and a link its name.
  const plan = Scenes.timelineLayout(sample('timeline'))
  assert.ok(plan.events.get('law').style.label >= 28)
  const { name } = plan.links.get('jenner>law')
  assert.ok(name.x > plan.x(1796) && name.x < plan.x(1853))
  // What was asked first is asked from the same moment: both links share one way down.
  const { links } = Scenes.timelineLayout(sample('timeline', 1)),
    start = (k) => links.get(k).d.split('L')[0]
  assert.equal(start('build>price'), start('build>orders'))
  // Notes that do not fit together: the name of the link goes first, and then the last note.
  const lanes = { unit: 'ms', lanes: ['A', 'B'], links: [{ k: 'a>b', from: 'a', to: 'b', label: 'asks' }] },
    told = (length, ...show) => {
      const events = ['a', 'b', 'c'].map((k, i) => ({ k, at: i, until: 9, label: 'Name ' + k, note: wordsOf(length), lane: i % 2 }))
      const { beside } = Scenes.timelineLayout({ ...lanes, events, steps: [{ show }, { show: ['c'] }] }).captions[1]
      return [beside.size, beside.notes.map((lines) => lines[0].slice(0, 6)).join()]
    }
  assert.equal(told(20, 'a')[0], 32)
  assert.deepEqual(told(20, 'a', 'b', 'a>b'), [28, 'Name a,Name b,→ asks'])
  assert.deepEqual(told(60, 'a', 'b', 'a>b'), [24, 'Name a,Name b'])
  assert.deepEqual(told(60, 'a', 'b', 'c'), [24, 'Name a,Name b'])
  console.log(`PASS ${cases.length} timelines with up to ten events, four lanes and six links fit, true to scale`)
}

// ---- argument: what stands when something strikes it or is missing
{
  const ROLES = { r: 'reason', s: 'reason', e: 'evidence', f: 'evidence', u: 'assumption', o: 'objection', p: 'objection', a: 'reply', b: 'reply' } // prettier-ignore
  for (const [tree, expected] of samples.standing) {
    const parts = tree.split(' ').map(([k, of, mark]) => ({ k, role: ROLES[k], of, text: k, strikes: mark === '!' }))
    const scene = { claim: { k: 'c', text: 'c' }, parts, steps: [{ show: parts.map(({ k }) => k) }] }
    assert.equal(Scenes.argumentState(scene, 0).stands.c, expected, tree)
  }
  const street = sample('argument', 1),
    stands = (n) => Scenes.argumentState(street, n).stands
  assert.deepEqual(Scenes.argumentState(street, -1), { on: [], now: [], stands: {}, verdicts: {} })
  assert.deepEqual(stands(2), { close: 'whole', safe: 'whole', count: 'whole', shops: 'cut', vans: 'whole' })
  assert.deepEqual(stands(4), { close: 'whole', safe: 'whole', count: 'whole', shops: 'whole', vans: 'cut', early: 'whole' })
  assert.deepEqual([2, 3, 4].map((n) => Scenes.argumentState(street, n).verdicts), [{}, { shops: 'open' }, { shops: 'holds' }])
  // A part that a later step refutes does not go on to hold. What was found weak stays so.
  const refuted = { claim: { k: 'c', text: 'c' }, parts: [{ k: 'r', role: 'reason', of: 'c', text: 'r' }, { k: 'o', role: 'objection', of: 'r', text: 'o', strikes: true }], steps: [{ show: ['r'], weigh: 'r', as: 'holds' }, { weigh: 'c', as: 'weak' }, { show: ['o'] }] } // prettier-ignore
  assert.deepEqual([0, 1, 2, 1].map((n) => Scenes.argumentState(refuted, n).verdicts), [{ r: 'holds' }, { r: 'holds', c: 'weak' }, { c: 'weak' }, { r: 'holds', c: 'weak' }])
  // A part is never there without what it belongs to, and whatever leads nowhere belongs to the claim.
  const loose = { claim: 'So it is.', parts: [{ k: 'a', role: 'reason', of: 'b' }, { k: 'b', role: 'reason', of: 'a' }, { k: 'x', role: 'reply', of: 'a' }, { k: 'y', role: 'chorus', of: 'a' }], steps: [{ show: ['x'] }] } // prettier-ignore
  assert.deepEqual(Scenes.argumentState(loose, 0).on, ['claim', 'a', 'b', 'x'])
}
console.log(`PASS ${samples.standing.length} arguments stand or fall by the same rule as in scene_ideas.py`)

// ---- argument: every shape that a tree of parts can have
seed = 11
/** All shapes of trees with so many parts, each as the list of what the parts belong to. 0 is the claim. */
function shapes(count) {
  const found = new Map()
  ;(function grow(tree) {
    if (tree.length < count) {
      for (let of = 0; of <= tree.length; of++) grow([...tree, of])
      return
    }
    const name = (k) => '(' + tree.flatMap((of, i) => (of === k ? [name(i + 1)] : [])).sort().join('') + ')' // prettier-ignore
    found.set(name(0), tree)
  })([])
  const depth = (tree, k) => (k ? 1 + depth(tree, tree[k - 1]) : 0)
  // The checker notes more than four levels, and nobody gives one part more than three others.
  return [...found.values()].filter((tree) => tree.every((of, i) => depth(tree, i + 1) <= 4 && (!of || tree.filter((other) => other === of).length <= 3))) // prettier-ignore
}
/** An argument of this shape in which every text is as long as it may be. Each part is struck once at most. */
function argument(tree, most = Infinity) {
  const UNDER = { claim: ['reason', 'reason', 'objection', 'assumption', 'evidence'], reason: ['evidence', 'objection', 'assumption'], evidence: ['objection', 'evidence'], assumption: ['objection', 'evidence'], objection: ['reply', 'evidence'], reply: ['evidence', 'objection'] } // prettier-ignore
  const strikes = (role) => role === 'objection' || role === 'reply',
    roles = [],
    limit = Math.min(most, { 5: 80, 6: 60, 7: 50 }[tree.length] || 110)
  tree.forEach((of, i) => {
    const struck = of && tree.slice(0, i).some((other, n) => other === of && strikes(roles[n]))
    roles.push(oneOf(UNDER[of ? roles[of - 1] : 'claim'].filter((role) => !struck || !strikes(role))) || 'evidence')
  })
  const parts = tree.map((of, i) => ({ k: 'p' + (i + 1), role: roles[i], of: of ? 'p' + of : 'c', text: wordsOf(limit), ...(i === 1 && { by: 'Who says so, with thirty signs' }) }))
  return { kind: 'argument', title: roles.join(' '), claim: { k: 'c', text: wordsOf(120) }, parts, steps: [...parts.map(({ k }) => ({ show: [k] })), { weigh: 'c', as: 'holds' }] } // prettier-ignore
}
/** The pieces of a way with these corners, as boxes without a width or without a height. */
const linesOf = (points) =>
  points.slice(1).map(([x, y], i) => ({ x: Math.min(points[i][0], x), y: Math.min(points[i][1], y), w: Math.abs(x - points[i][0]), h: Math.abs(y - points[i][1]) })) // prettier-ignore
function checkArgument(scene) {
  const { boxes, links, style, claim, parts } = Scenes.argumentLayout(scene),
    what = `${parts.length} parts (${scene.title})`,
    cards = [...boxes].map(([k, box]) => ({ ...box, name: k })),
    words = (box) => box.lines.join(' ').trim() // in a narrow card the role has the first line for itself
  assert.equal(boxes.size, parts.length + 1)
  assert.ok(style.size >= SMALLEST && boxes.get(claim.k).size >= 28)
  apart(cards, 10, what)
  for (const box of cards) assert.ok(inside(box, { x: 40, y: 20, w: W - 80, h: H - 66 }), `${what}: ${box.name} is on the stage`)
  for (const box of cards) assert.ok(!box.lines.some((line) => /—$/.test(line.trim())), `${what}: a dash stands before its name`)
  for (const part of parts) {
    const { points } = links.get(part.k),
      near = (box, [x, y]) => inside({ x, y, w: 0, h: 0 }, box, 18)
    assert.ok(near(boxes.get(part.k), points[0]), 'a link begins at its part')
    assert.ok(points.every(([x, y]) => x > 24 && x < W - 24 && y > 20 && y < H - 40), what)
    if (!['objection', 'reply'].includes(part.role)) assert.ok(near(boxes.get(part.of), points.at(-1)), 'and ends at what it holds up')
    // Measured in the page: in letters of 32, “Objection” with its icon is 172 wide, and the card has 16 on each side.
    if (style.head && part.role === 'objection') assert.ok(boxes.get(part.k).w >= (172 / 32) * style.size + 32, `${what}: its name has room`) // prettier-ignore
    for (const line of linesOf(points)) {
      assert.ok(line.w < 1 || line.h < 1, 'links run along or up, never across')
      for (const box of cards) {
        const isEnd = box.name === part.k || box.name === part.of
        assert.ok(!meet(line, box, isEnd ? -2 : 6), `${what}: the link of ${part.k} runs into ${box.name}`)
      }
    }
    const [[x, y], [a, b]] = points,
      far = Math.hypot(a - x, b - y)
    const out = { x: x + ((a - x) * 12) / far, y: y + ((b - y) * 12) / far, w: 0, h: 0 }
    assert.ok(!meet(out, boxes.get(part.k), 8), `${what}: the link of ${part.k} leaves it, and does not run along its side`)
  }
  // What strikes has a way of its own. It meets only the link that it strikes, and its sign covers no other.
  for (const strike of parts.filter(({ role }) => role === 'objection' || role === 'reply'))
    for (const other of parts.filter((one) => one !== strike && one.k !== strike.of && one.of !== strike.k)) {
      const { points, mark = points.at(-1) } = links.get(strike.k),
        lines = linesOf(links.get(other.k).points)
      for (const line of lines) {
        assert.ok(!linesOf(points).some((own) => meet(own, line, 6)), `${what}: the links of ${strike.k} and ${other.k} run into each other`) // prettier-ignore
        assert.ok(!meet({ x: mark[0] - 15, y: mark[1] - 15, w: 30, h: 30 }, line, 2), `${what}: the sign of ${strike.k} lies on the link of ${other.k}`) // prettier-ignore
      }
    }
  // An objection that was only weakened keeps its sign, and so does the reply to it. The two never touch.
  for (const answer of parts.filter(({ role }) => role === 'reply' || role === 'objection')) {
    const attack = parts.find(({ k, role }) => k === answer.of && (role === 'reply' || role === 'objection'))
    if (!attack) continue
    const [a, b] = [attack, answer].map(({ k }) => links.get(k).mark || links.get(k).points.at(-1))
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) >= 33, `${what}: the signs of ${attack.k} and ${answer.k} touch`)
    for (const box of cards) assert.ok(!meet({ x: b[0] - 14, y: b[1] - 14, w: 28, h: 28 }, box, -2), `${what}: the sign of ${answer.k} lies on ${box.name}`)
  }
  const whole = parts.every((part) => [part.text, part.by && '— ' + part.by].filter(Boolean).join(' ') === words(boxes.get(part.k)).replaceAll('\u00a0', ' '))
  return whole && words(boxes.get(claim.k)) === claim.text
}
{
  let count = 0
  const short = []
  for (let parts = 1; parts <= 7; parts++)
    for (const tree of parts < 7 ? shapes(parts) : shapes(7).filter((_, i) => i % 4 === 1)) {
      const scene = argument(tree)
      count++
      if (!checkArgument(scene)) short.push(parts)
    }
  // When every text is as long as it may be, a few crooked trees are too much. They lose the end of some texts,
  // and the page shows the whole text as a hint.
  assert.ok(Math.min(...short) > 4 && short.length <= count / 12, `${short.length} of ${count} trees lose words`)
  // A scene that no checker has seen: far too much text, and still every box has its place.
  const scene = argument([0, 1, 2, 3, 4, 5, 6])
  for (const part of scene.parts) part.text = wordsOf(400)
  scene.claim.text = wordsOf(600)
  assert.equal(checkArgument(scene), false)
  const drawn = draw(scene).jump(0),
    hints = [...drawn.find('.sc-argue-claim'), ...drawn.find('.sc-argue-part')].map(({ title }) => title)
  assert.deepEqual(hints.sort(), [scene.claim, ...scene.parts].map(({ text }) => text).sort(), 'what was cut can be read as a hint')
  // Nothing is cut before its box is full, and never in the middle of a word. The claim is the last to lose any.
  for (const [tree, length] of [[[0, 1, 2, 3, 3, 3, 2], 40], [[0, 1, 2, 3, 3, 3], 75]]) { // prettier-ignore
    const crowded = argument(tree)
    for (const part of crowded.parts) part.text = wordsOf(length)
    crowded.claim.text = wordsOf(108)
    assert.equal(checkArgument(crowded), false)
    const { boxes } = Scenes.argumentLayout(crowded)
    assert.equal(boxes.get('c').lines.join(' '), crowded.claim.text)
    for (const { k, text } of crowded.parts) {
      const shown = boxes.get(k).lines.join(' ').trim().split(' —')[0]
      assert.ok(shown === text || (shown.length > length * 0.6 && (text + ' ').startsWith(shown.replace('…', ' '))), `“${text}” is shown as “${shown}”`) // prettier-ignore
    }
  }
  for (const scene of samples.scenes.filter(({ kind }) => kind === 'argument')) assert.ok(checkArgument(scene))
  // A few words come in larger letters, and then the name above them needs more room than they do.
  for (let parts = 1; parts <= 5; parts++) for (const tree of shapes(parts)) assert.ok(checkArgument(argument(tree, 40)))
  console.log(`PASS ${count} shapes of arguments have room, ${count - short.length} of them for the longest texts, and no link runs through a part`)
}

// ---- argument: the learner takes parts away
{
  const street = draw(sample('argument', 1)).go(4),
    told = () => street.host.querySelector('.sc-argue-told').textContent,
    is = (words, name) => street.button(words).classes.has('sc-argue-' + name),
    claim = (name) => street.host.querySelector('.sc-argue-claim').classes.has('sc-argue-' + name)
  assert.equal(told(), 'Click a part to see what stands without it.')
  assert.match(street.button('Deliveries').getAttribute('aria-label'), /^Objection that refutes the reason “Shops sell more.*From The baker.*Answered$/)
  street.button('Vans may').fire('click')
  assert.ok(is('Vans may', 'off') && is('Shops sell', 'cut') && !is('Deliveries', 'cut'), 'without the reply the objection strikes')
  assert.equal(told(), 'The claim still stands on 1 of 2 reasons.')
  street.button('guard counted').fire('click')
  assert.ok(is('guard counted', 'off') && is('Children cross', 'bare') && claim('bare'), 'nothing holds up the reason, and so nothing the claim')
  assert.equal(told(), 'Nothing holds the claim up now.')
  assert.match(street.button('Children cross').getAttribute('aria-label'), /Has lost its support$/)
  street.button('Vans may').fire('click')
  assert.ok(!is('Vans may', 'off') && !claim('bare'), 'what comes back stands again')
  street.go(3)
  assert.ok(!is('guard counted', 'off') && !is('Children cross', 'bare'), 'and a step brings everything back')

  const without = (roles, ...gone) => {
    const parts = roles.split(' ').map((pair, i) => ({ k: pair[0] + i, role: { r: 'reason', u: 'assumption', o: 'objection', a: 'reply', e: 'evidence' }[pair[0]], of: 'c', text: 'Part ' + i }))
    for (const part of parts) if (part.role === 'reply') part.of = parts.find(({ role }) => role === 'objection').k
    for (const part of parts) if (part.role === 'objection' || part.role === 'reply') part.strikes = true
    const drawn = draw({ kind: 'argument', title: roles, claim: { k: 'c', text: 'It is so.' }, parts, steps: [{ show: parts.map(({ k }) => k) }] }).go(0) // prettier-ignore
    for (const i of gone) drawn.button('Part ' + i).fire('click')
    return drawn.host.querySelector('.sc-argue-told').textContent
  }
  assert.equal(without('r r r', 0), 'The claim still stands on 2 of 3 reasons.')
  assert.equal(without('r e r', 1), 'The claim still stands on 2 of 3 supports.')
  assert.equal(without('r o a', 2), 'An objection stands against the claim, and nobody answers it.')
  assert.equal(without('r o a', 1), 'The claim still stands on its only reason.')
  assert.equal(without('r r o', 2), 'The claim still stands on both reasons.')
  assert.equal(without('r r r o', 3), 'The claim still stands on all 3 reasons.')
  assert.equal(without('r r u', 2), 'The claim needs what it assumes. Without that it does not hold.')
  assert.equal(without('u', 0), 'The claim needs what it assumes. Without that it does not hold.')
  assert.equal(without('o', 0), 'The claim stands alone here.')

  // An objection cuts when its line has arrived, and not before.
  street.go(1).go(2, 100)
  assert.ok(!is('Shops sell', 'cut'))
  page.later(2400)
  assert.ok(is('Shops sell', 'cut'))
}
console.log('PASS a learner can take parts of an argument away, and sees what still stands')

// ---- argument: what only weakens is not drawn as if it refuted
{
  const parts = [
    { k: 'r', role: 'reason', of: 'c', text: 'Costs differ.' },
    { k: 'o', role: 'objection', of: 'r', text: 'Some lose their work.' },
    { k: 'a', role: 'reply', of: 'o', text: 'The sum still grows.' },
    { k: 'q', role: 'objection', of: 'c', text: 'Habit is left out.' },
  ]
  const scene = { kind: 'argument', title: 'Weakened', claim: { k: 'c', text: 'He should bake.' }, parts, steps: [{ show: ['r', 'o', 'q'] }, { show: ['a'], weigh: 'c', as: 'holds' }] } // prettier-ignore
  assert.deepEqual(Scenes.argumentState(scene, 1).stands, { c: 'whole', r: 'whole', o: 'whole', a: 'whole', q: 'whole' })
  const drawn = draw(scene).go(1),
    struck = () => [...drawn.find('.sc-argue-claim'), ...drawn.find('.sc-argue-part'), ...drawn.find('.sc-argue-link')].filter((thing) => thing.classes.has('sc-argue-cut') || thing.classes.has('sc-argue-bare')) // prettier-ignore
  assert.deepEqual(struck(), [], 'nothing is cut, faded or without support')
  const marks = () => drawn.find('.sc-argue-mark').map((mark) => [mark.classes.has('sc-argue-weakens'), mark.querySelector('path').getAttribute('d').includes('C')]) // prettier-ignore
  assert.deepEqual(marks(), [[true, true], [true, true], [true, true]], 'each has the sign “~”, and no cross')
  assert.equal(drawn.find('.sc-argue-near').length, 0, 'no link is parted')
  assert.match(drawn.button('Costs differ').getAttribute('aria-label'), /Weakened, but it still stands$/)
  assert.match(drawn.button('Some lose').getAttribute('aria-label'), /^Objection that weakens the reason “Costs differ\.”/)
  drawn.button('sum still').fire('click')
  assert.deepEqual(struck(), [], 'without the reply the objection still only weakens')
  assert.equal(drawn.host.querySelector('.sc-argue-told').textContent, 'The claim still stands on its only reason.')
  // A strike has its cross. Where both meet the same link, the cross lies on top.
  const both = { ...scene, title: 'Both', parts: [...parts, { k: 's', role: 'objection', of: 'r', text: 'It is false.', strikes: true }], steps: [{ show: ['r', 'o', 'a', 'q', 's'] }] } // prettier-ignore
  const mixed = draw(both).go(0)
  assert.equal(mixed.button('Costs differ').classes.has('sc-argue-cut'), true)
  const order = mixed.find('.sc-argue-mark').map((mark) => mark.classes.has('sc-argue-weakens'))
  assert.equal(order.at(-1), false, order.join())
}
console.log('PASS an objection or a reply that only weakens leaves its target whole and has no cross')

// ---- passage: the notes in the margin
seed = 11
{
  const marks = Array.from({ length: 5 }, (_, i) => ({ k: 'm' + i, note: wordsOf(90) })),
    spots = (...ys) => new Map(ys.map((y, i) => ['m' + i, { x: 300, y }]))
  const check = (notes, size) => {
    const boxes = [...notes.values()].map((note) => ({ name: note.k, x: 0, w: 1, y: note.y, h: note.h }))
    apart(boxes, 12, 'the margin')
    for (const note of notes.values()) {
      assert.ok(note.y >= 49 && note.y + note.h <= 571 && note.size >= size, note.k + ' is in the margin')
      assert.equal(note.lines.join(' '), marks.find(({ k }) => k === note.k).note)
    }
  }
  for (const ys of [[100, 200, 300, 400, 500], [60, 60, 60, 60, 60], [560, 560, 560, 560, 560], [500, 100, 90, 480, 300]]) {
    // Five of the longest notes are too much at once, and so each step shows its own.
    const plan = Scenes.passageLayout(marks, spots(...ys))
    assert.equal(plan.together, false)
    for (const mark of marks) check(plan.place([mark]), 26)
    const three = Scenes.passageLayout(marks.slice(0, 3), spots(...ys)),
      notes = three.place()
    assert.equal(three.together, true)
    check(notes, SMALLEST)
    const order = marks.slice(0, 3).map(({ k }, i) => [ys[i], notes.get(k).y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]) // prettier-ignore
    assert.deepEqual(order.map(([, y]) => y), order.map(([, y]) => y).sort((a, b) => a - b), 'in the order of the words')
  }
  // With room around it, a note stands beside its words.
  const [note] = Scenes.passageLayout(marks.slice(0, 1), spots(300)).place().values()
  assert.ok(Math.abs(note.y + note.h / 2 - 300) < 1)
}

// ---- passage: strokes under the words and lines to the notes
{
  // As if the page broke the quotation after every 40 letters. A letter is 15 wide and a line 50 high.
  Element.prototype.getClientRects = function () {
    if (!this.classes.has('sc-read-piece')) return []
    const pieces = this.parent.parent.querySelectorAll('.sc-read-piece'),
      from = sum(pieces.slice(0, pieces.indexOf(this)).map((piece) => piece.textContent.length)),
      to = from + this.textContent.length,
      scale = 100 / W, // the stage of the stand-in is 100 wide
      boxes = []
    for (let line = Math.floor(from / 40); line * 40 < to; line++) {
      const [a, b] = [Math.max(from - line * 40, 0), Math.min(to - line * 40, 40)]
      boxes.push({ left: (118 + a * 15) * scale, right: (118 + b * 15) * scale, bottom: (100 + line * 50) * scale })
    }
    return boxes
  }
  const ferry = sample('passage'),
    drawn = draw(ferry),
    print = drawn.host.querySelector('.sc-read-print'),
    pens = () => drawn.find('.sc-read-pen').map((pen) => pen.querySelectorAll('.sc-read-stroke').map((stroke) => stroke.getAttribute('opacity'))) // prettier-ignore
  assert.equal(drawn.find('.sc-read-paragraph').map((line) => line.textContent).join('\n'), ferry.quote)
  assert.match(print.textContent, /— The Ferry Year, chapter two$/)
  assert.equal(drawn.host.querySelector('.sc-read-folio').textContent, 'page ' + ferry.ref.p)
  drawn.go(0)
  assert.deepEqual(pens().flat(), ['0', '0', '0', '0', '0'], 'the learner reads first')
  drawn.go(1)
  const [four, nobody, wait] = pens()
  assert.deepEqual([four, nobody, wait.map(Number)], [['1', '1'], ['0'], [0, 0]], 'words over two lines get two strokes')
  const now = () => drawn.find('.sc-read-piece').filter((piece) => piece.classes.has('sc-read-now')).map((piece) => piece.textContent) // prettier-ignore
  assert.deepEqual(now(), ['three, and the table was laid for four'])
  assert.ok(print.classes.has('sc-read-dim'))
  // The pen runs first, and then the note is there.
  drawn.go(2, 150)
  const note = () => drawn.find('.sc-read-note')[1],
    stroke = drawn.find('.sc-read-pen')[1].querySelector('.sc-read-stroke'),
    inked = () => parseFloat(stroke.getAttribute('stroke-dasharray')) / stroke.getAttribute('pathLength')
  assert.ok(inked() > 0 && inked() < 0.9 && !note().classes.has('sc-read-on'), 'the pen is on its way: ' + inked())
  page.later(1500)
  assert.ok(inked() === 1 && note().classes.has('sc-read-on'))
  assert.deepEqual(now(), ['Nobody spoke of it.'])
  assert.match(note().textContent.replaceAll('\n', ' '), /^So they all see it\./)
  // Its line ends at the note.
  const leader = drawn.find('.sc-read-pen')[1].querySelector('.sc-read-leader').getAttribute('d').split(' ').map(Number),
    top = parseFloat(note().style.top)
  assert.ok(leader.at(-2) < parseFloat(note().style.left) && leader.at(-1) >= top && leader.at(-1) <= top + parseFloat(note().style.height))
  // Only the marks of this step have a line to their note. A number ties each of the others to its note.
  const leaders = () => drawn.find('.sc-read-pen').map((pen) => pen.querySelectorAll('.sc-read-leader').length),
    numbers = (selector) => drawn.find(selector).filter((one) => one.classes.has('sc-read-on')).map((one) => one.getAttribute('data-n'))
  assert.deepEqual(leaders(), [0, 1, 0])
  assert.deepEqual(numbers('.sc-read-num'), ['1', '2'], 'at the end of the words')
  assert.deepEqual(numbers('.sc-read-note'), ['1', '2'], 'and at their notes')
  assert.equal(drawn.find('.sc-read-num').length, 3)
  assert.equal(drawn.find('.sc-read-paragraph').map((line) => line.textContent).join('\n'), ferry.quote, 'the numbers are not words of the quotation')
  const one = draw({ ...sample('passage'), marks: ferry.marks.slice(0, 1), steps: [{ show: [ferry.marks[0].k] }] }).go(0)
  assert.equal(one.find('.sc-read-num').length, 0, 'one mark needs no number')
  assert.equal(one.find('.sc-read-note')[0].getAttribute('data-n'), null)
  assert.match(drawn.heard(), /^“We were three.*spoon\.”, The Ferry Year, chapter two\. Marked: “three, and.*ourselves\.\. Marked: “Nobody spoke/s)
  drawn.go(4)
  assert.ok(!print.classes.has('sc-read-dim') && pens().flat().every((seen) => seen === '1'))
  // Words that are not in the quotation cannot be underlined, but their note can still be read.
  const torn = sample('passage', 1)
  Object.assign(torn.marks[0], { words: 'never written', at: 3 })
  const shown = draw(torn).go(1)
  assert.equal(shown.find('.sc-read-pen')[0].children.length, 0)
  assert.ok(shown.find('.sc-read-note')[0].classes.has('sc-read-on'))
}
console.log('PASS a passage is the quotation itself, its words are underlined line by line, and its notes have room')

// ---- nest: where the camera is
{
  const levels = ['a', 'b', 'c', 'd'].map((k) => ({ k, label: k })),
    focus = (...shows) => shows.map((_, n) => Scenes.nestState({ levels, steps: shows.map((show) => ({ show })) }, n).focus)
  assert.equal(Scenes.nestState({ levels, steps: [{ show: ['a'] }] }, -1).focus, -1)
  assert.deepEqual(focus(['a'], ['b'], [], ['c'], ['a'], ['d']), [0, 1, 1, 2, 0, 3])
  assert.deepEqual(focus(['a', 'b'], ['d', 'a'], ['d']), [1, 0, 3], 'the last one that a step names')
  assert.deepEqual(focus(['c'], ['a']), [2, 3], 'nobody skips a level, and in the end every level was seen')
  assert.deepEqual(Scenes.nestState({ levels, steps: [{ show: ['c'] }] }, 0).on, ['a', 'b', 'c', 'd'])
  assert.deepEqual(Scenes.nestState({ levels, steps: [{ show: ['c'] }, { show: ['d'] }] }, 0).on, ['a', 'b', 'c'], 'nobody gets in without passing the outer levels')
}

// ---- nest: levels with the longest names
seed = 11
function nest(count, others, length = 32) {
  const levels = Array.from({ length: count }, (_, j) => ({ k: 'l' + j, label: wordsOf(length), note: wordsOf(60), ...(j && others && { also: Array.from({ length: others }, () => wordsOf(length)) }) })) // prettier-ignore
  return { kind: 'nest', title: count + ' levels', levels, steps: levels.map(({ k }) => ({ show: [k] })) }
}
{
  let count = 0
  for (let levels = 2; levels <= 5; levels++)
    for (const others of [0, 1, 2, 3])
      for (const length of [6, 32]) {
        const scene = nest(levels, others, length),
          plan = Scenes.nestLayout(scene),
          what = `${levels} levels with ${others} others`
        count++
        plan.levels.forEach((level, j) => {
          const { frame, slot, title, words, label } = level,
            room = { x: 0, y: 0, w: frame.w, h: frame.h }
          assert.ok(inside(frame, { x: 30, y: 20, w: W - 60, h: H - 40 }), `${what}: a level is on the stage`)
          if (j) assert.ok(inside(frame, plan.levels[j - 1].frame) && frame.y - plan.levels[j - 1].frame.y >= 40, 'inside the outer one, whose name stays visible')
          assert.ok(title.size >= 28 && words.size >= 26, what)
          assert.equal(words.lines.join(' '), level.note)
          assert.ok(words.y + words.h <= frame.h, 'the note is in its level')
          if (!j) return assert.equal(slot, undefined)
          // Seen from outside it has the same shape, or the camera would bend it on the way in.
          assert.ok(Math.abs(slot.w / slot.h - frame.w / frame.h) < 0.001)
          const outer = plan.levels[j - 1],
            boxes = [{ ...slot, name: label }, ...outer.others.map((other) => ({ ...other, name: other.label }))]
          assert.equal(boxes.length, 1 + others)
          apart(boxes, 12, what)
          apart([boxes[0], { x: 0, y: outer.words.y, w: outer.frame.w, h: outer.words.h, name: 'the note' }], 10, what)
          for (const box of boxes) assert.ok(inside(box, { ...room, w: outer.frame.w, h: outer.frame.h }, -12), `${what}: “${box.name}” is in its level`)
          for (const box of [{ ...level.door, h: slot.h, label }, ...outer.others]) {
            assert.ok(box.size >= SMALLEST && box.lines.length * box.size * 1.2 <= box.h + 1, `${what}: “${box.label}” has room`)
            assert.equal(box.lines.join(' '), box.label)
          }
        })
        // The camera: it stands still where a level begins, and in between every moment enlarges by the same factor.
        const see = (at) => Scenes.nestCamera(plan, at)
        for (let j = 0; j < levels - 1; j++) {
          const { frame } = plan.levels[j + 1],
            [here, there] = [see(j)[j + 1], see(j + 1)[j + 1]],
            seen = [0, 0.25, 0.5, 0.75, 1].map((t) => see(j + t)[j + 1]),
            grown = seen.slice(1).map(({ w }, i) => w / seen[i].w)
          assert.ok(Math.abs(there.x - frame.x) + Math.abs(there.y - frame.y) + Math.abs(there.w - frame.w) < 0.01, 'inside')
          assert.ok(Math.abs(here.w - plan.levels[j + 1].slot.w) < 0.01, 'from outside')
          assert.ok(Math.max(...grown) - Math.min(...grown) < 1e-6 && grown[0] > 1, 'the way in is even')
          for (const box of seen) assert.ok(inside(box, see(j)[j], 1), 'and never leaves the level around it')
        }
      }
  console.log(`PASS ${count} nests with up to five levels and the longest names have room, and the camera goes in evenly`)
}

// ---- nest: the learner goes out and in
{
  const heart = draw(sample('nest')).go(2),
    titles = heart.find('.sc-nest-title'),
    doors = heart.find('.sc-nest-door'),
    here = () => titles.findIndex((title) => title.getAttribute('aria-current') === 'location')
  assert.equal(here(), 2)
  assert.deepEqual(titles.map((title) => !!title.disabled), [false, false, true, false])
  assert.equal(titles[0].getAttribute('aria-label'), 'Back out to Body')
  assert.ok(titles[0].classes.has('sc-nest-crumb') && !titles[2].classes.has('sc-nest-crumb'))
  assert.ok(doors[3].disabled, 'there is no way to what was not shown yet')
  doors[3].fire('click')
  page.later(3000)
  assert.equal(here(), 2)
  titles[0].fire('click')
  page.later(3000)
  assert.equal(here(), 0)
  assert.equal(doors[1].getAttribute('aria-label'), 'Into Heart')
  doors[1].fire('click')
  page.later(3000)
  assert.equal(here(), 1)
  const away = look(heart.host)
  heart.go(3)
  assert.equal(here(), 3, 'the next step goes on from the lesson')
  assert.notDeepEqual(look(heart.host), away)
  heart.go(4)
  assert.equal(here(), 0, 'a step can lead back out')
}
console.log('PASS a learner can leave a level and come back, and the next step goes on where the lesson is')

// ---- Every way leads to the same picture
seed = 11
const largest = [
  timeline({ events: 10, links: 6, close: 0.003 }),
  timeline({ events: 10, links: 6, lanes: 4, long: 0.8 }),
  argument([0, 0, 1, 1, 3, 2, 6]),
  { ...sample('passage'), title: 'five marks', marks: ['three', 'the table', 'Nobody', 'My aunt', 'the soup'].map((words, i) => ({ k: 'm' + i, words, note: wordsOf(90) })), steps: [0, 1, 2, 3, 4].map((i) => ({ show: ['m' + i] })) }, // prettier-ignore
  nest(5, 3),
]
for (const scene of [...samples.scenes, ...largest]) {
  const last = scene.steps.length - 1,
    there = (n) => look(draw(scene).jump(n).host),
    expected = [-1, ...scene.steps.keys()].map(there),
    same = (drawn, n, how) => {
      const [seen, wanted] = [look(drawn.host), expected[n + 1]],
        i = wanted.findIndex((line, i) => line !== seen[i])
      assert.ok(i < 0 && seen.length === wanted.length, `“${scene.title}” (${scene.kind}), step ${n}, ${how}:\n${seen[i]}\n${wanted[i]}`)
    }
  const played = draw(scene).jump(-1)
  for (let n = 0; n <= last; n++) same(played.go(n), n, 'forwards')
  for (let n = last - 1; n >= -1; n--) same(played.go(n), n, 'backwards')
  for (let n = 0; n <= last; n++) played.go(n, 50)
  page.later(3000)
  same(played, last, 'in a hurry')
  same(played.go(0).go(last), last, 'by a jump that moves')
  page.calm = true
  const calm = draw(scene).jump(-1)
  for (const n of [0, last, 0]) {
    calm.apply(n)
    assert.equal(page.waiting, 0, 'nothing moves for people who want less motion')
    same(calm, n, 'without motion')
  }
  page.calm = false
}
console.log(`PASS ${samples.scenes.length + largest.length} scenes look the same forwards, backwards, by a jump, in a hurry and without motion`)

// ---- Damaged scenes
seed = 11
{
  const ODD = () => [undefined, null, true, 0, -1, 7.5, 1e9, 1e300, -1e300, '', ' ', '12', 'claim', 'x'.repeat(300), '<b>x</b>', '→😀', [], {}, [null], [[]], [{}], { k: 'a' }, { label: 'x' }] // prettier-ignore
  /** Every place in a scene where something stands: what holds it and the name by which it does. */
  const places = (value) => Object.keys(value).flatMap((name) => [[value, name], ...(value[name] && typeof value[name] === 'object' ? places(value[name]) : [])]) // prettier-ignore
  let count = 0
  for (const scene of samples.scenes)
    for (let n = 0; n < 40; n++) {
      const damaged = copy(scene)
      for (let i = 0; i <= n % 3; i++) {
        const [holder, name] = oneOf(places(damaged).filter(([, name]) => name !== 'kind'))
        if (random() < 0.8) holder[name] = oneOf(ODD())
        else if (Array.isArray(holder)) holder.splice(name, 1)
        else delete holder[name]
      }
      const shown = JSON.stringify(damaged)
      try {
        const drawn = draw(damaged).jump(-1)
        for (let step = 0; step < 4; step++) drawn.go(step, 700)
        for (const button of drawn.find('button')) button.fire('click')
        page.later(3000)
        assert.equal(drawn.find('.sc-empty').length, 0)
        assert.equal(look(drawn.host).find((line) => /NaN|Infinity|undefined|\[object/.test(line)), undefined)
        drawn.destroy()
      } catch (error) {
        console.log('The damaged scene: ' + shown)
        throw error
      }
      count++
    }
  // Far more than the checker lets through is drawn without a long search.
  const crowd = { kind: 'timeline', unit: 'year', events: Array.from({ length: 28 }, (_, i) => ({ k: 'e' + i, at: 1800 + i, label: wordsOf(32) })), steps: [] } // prettier-ignore
  assert.equal(Scenes.timelineLayout(crowd).kind, 'rows')
  draw(crowd).jump(-1).go(0)
  for (const kind of ['timeline', 'argument', 'passage', 'nest']) for (const scene of [{ kind }, { kind, steps: null }, { kind, steps: [{}, null, 3] }]) draw(scene).jump(-1).go(0).go(7)
  console.log(`PASS ${count} damaged scenes show what they still have`)
}

// ---- What the file adds
{
  const added = Object.keys(Scenes).filter((name) => !before.has(name))
  assert.deepEqual(added.sort(), ['argumentLayout', 'argumentState', 'nestCamera', 'nestLayout', 'nestState', 'passageLayout', 'passageState', 'timelineLayout', 'timelineState']) // prettier-ignore
  assert.deepEqual(Object.keys(globalThis).filter((name) => !globals.has(name) && name !== 'Scenes'), [])
  const source = fs.readFileSync(path.join(root, 'reader/scenes-ideas.js'), 'utf8')
  assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|Math\.random/)
}
console.log('PASS scenes-ideas.js adds only to Scenes and never turns text into code or HTML')
