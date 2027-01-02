'use strict'
// Draws pictures of ideas in time and in argument: a timeline, an argument with its reasons and objections,
// a passage of the book that is read closely, and levels inside levels (`nest`).
//
// Loads after scenes.js, which explains how a kind of scene is added. pipeline/scene_ideas.py checks what a
// tutor wrote for these kinds and has the words that explain them to a tutor.
//
// Every kind has the same three parts, in this order:
//   1. `…State(scene, step)` replays the steps from the first one and says what is there after a step. Going
//      forwards, going back and jumping therefore always end in the same picture.
//   2. `…Layout(scene)` works out once where things stand, from everything the scene will ever hold. So
//      nothing moves aside when a step adds something.
//   3. The drawing takes what is on the screen to that state.
// The first two need no page, so tests/js/scenes-ideas.test.js can check them in Node.
;(() => {
  const { list, text, isKey, limit, round, make, shape, place, arrowHead, axis, plain, decimalsOf } = Scenes.kit
  const { still, motion, animate } = Scenes.kit
  const W = Scenes.width,
    H = Scenes.height,
    EDGE = 48, // nothing but a background comes closer to the edge of the stage
    SMALLEST = 24 // no letter on the stage is smaller

  // ---- What all four kinds need

  const most = (numbers, otherwise = 0) => (numbers.length ? Math.max(...numbers) : otherwise)
  const sum = (numbers) => numbers.reduce((total, n) => total + n, 0)
  const mix = (a, b, t) => a + (b - a) * t

  /** A number from the scene, which a hand or a model wrote: it may be missing, or a text like "12". */
  function number(value, otherwise) {
    const n = typeof value === 'string' && value.trim() ? Number(value) : value
    return typeof n === 'number' && Number.isFinite(n) ? n : otherwise
  }

  // How wide letters are at size 1, in semibold. Measured in WebKit, and a little too much rather than too
  // little. kit.widthOf is coarser, and here up to ten labels share one stage.
  const LETTERS = [
    [/[\s.,:;'’|!ijlI]/, 0.26],
    [/[()[\]/“”"frt-]/, 0.38],
    [/[\d–]/, 0.64],
    [/[mM%…]/, 0.86],
    [/[wW@→—]/, 0.95],
    [/[A-Z&]/, 0.71],
    [/[\u1100-\u11ff\u2e80-\uffff]|[^\0-\uffff]/u, 1.05], // Chinese, Japanese, Korean and emoji
    [/./su, 0.58],
  ]
  const known = new Map()
  const widthOf = (letter) => {
    if (!known.has(letter)) known.set(letter, LETTERS.find(([these]) => these.test(letter))[1])
    return known.get(letter)
  }
  /** The width of a line in letters of size 1. */
  const ems = (line) => [...line].reduce((total, letter) => total + widthOf(letter), 0)
  const widest = (lines) => most(lines.map(ems))

  /**
   * `words` on lines that are at most `room` wide. Only a word that is longer than a line is cut in two. The
   * first line can begin with something else, which takes `taken` of its room.
   */
  function wrap(words, room, taken = 0) {
    const lines = []
    let line = '',
      used = taken
    for (let word of text(words).split(/[ \t\r\n]+/).filter(Boolean)) {
      const space = line ? widthOf(' ') : 0
      let w = ems(word)
      if (used + space + w <= room) {
        line += (line && ' ') + word
        used += space + w
        continue
      }
      if (line || taken) lines.push(line)
      taken = 0
      while (w > room && [...word].length > 1) {
        const letters = [...word]
        let n = letters.length - 1
        while (n > 1 && ems(letters.slice(0, n).join('')) > room) n--
        lines.push(letters.slice(0, n).join(''))
        word = letters.slice(n).join('')
        w = ems(word)
      }
      line = word
      used = w
    }
    if (line) lines.push(line)
    return lines
  }
  /** The same number of lines, but about equally long, so that no word stands alone on the last one. */
  function even(words, room) {
    let lines = wrap(words, room)
    for (let less = room - 0.5; lines.length > 1 && less > room / 2; less -= 0.5) {
      const next = wrap(words, less)
      if (next.length > lines.length) break
      lines = next
    }
    return lines
  }

  /**
   * What is on the stage after each step, and what belongs to that step: [{on, now}, …]. The first entry is
   * the empty stage before step 0. `keys` are the things of the scene, `needs(key)` names what a thing cannot
   * stand without, such as the two ends of a link, and `shows(step)` what a step names.
   */
  function storyOf(scene, keys, needs = () => [], shows = (step) => step?.show) {
    const steps = list(scene?.steps),
      real = new Set(keys),
      named = new Set(),
      story = [{ on: new Set(), now: new Set() }]
    // A scene without steps has nothing to wait for, so it shows everything at once.
    if (!steps.length) story.push({ on: real, now: new Set() })
    steps.forEach((step, i) => {
      const on = new Set(story[i].on),
        now = new Set()
      const show = (key) => {
        if (!real.has(key)) return
        now.add(key)
        if (on.has(key)) return
        on.add(key)
        for (const other of needs(key)) if (!on.has(other)) show(other)
      }
      for (const key of list(shows(step)).map(String)) {
        named.add(key)
        show(key)
      }
      // Nothing may stay hidden for good, as in Scenes.state.
      if (i === steps.length - 1) for (const key of keys) if (!on.has(key) && !named.has(key)) show(key)
      story.push({ on, now })
    })
    return story
  }
  /** Where step n stands in a story. Before the first step nothing is there, and after the last all stays. */
  const placeIn = (story, n) => limit((Number.isInteger(n) ? n : -1) + 1, 0, story.length - 1)

  /** The entries of a field that have a key of their own, each once. */
  function keyed(entries) {
    const taken = new Set()
    return list(entries).filter((entry) => {
      if (!entry || typeof entry !== 'object' || !isKey(entry.k) || taken.has(String(entry.k))) return false
      return taken.add(String(entry.k))
    })
  }

  /** The layer for lines, which lies under the words. */
  function lineLayer(view) {
    const lines = shape('svg', { class: 'sc-lines', viewBox: '0 0 ' + W + ' ' + H, 'aria-hidden': 'true' })
    view.stage.append(lines)
    return lines
  }
  /** Words that were put on lines beforehand, so that the page cannot break them in another way. */
  const block = (className, lines) => make('div', className, lines.join('\n'))

  /** The picture in words, for someone who cannot see it. It comes from the same state as the drawing. */
  function describe(view, scene, words) {
    const all = [text(scene.title), ...words].filter(Boolean).join('. ')
    view.stage.setAttribute('aria-label', all)
  }

  // ---- timeline: what happened when, true to scale

  /** What can be used of a timeline. Its scale always reaches over all that is on it. */
  function timelineParts(scene) {
    const lanes = list(scene?.lanes).map(text),
      events = []
    for (const raw of keyed(scene?.events)) {
      const at = number(raw.at)
      if (at === undefined) continue
      events.push({
        k: String(raw.k),
        at,
        end: Math.max(at, number(raw.until, at)),
        label: text(raw.label),
        note: text(raw.note),
        lane: Number.isInteger(raw.lane) && lanes[raw.lane] ? raw.lane : 0,
      })
    }
    const links = list(scene?.links)
      .filter((link) => link && typeof link === 'object')
      .map((link) => ({
        k: isKey(link.k) ? String(link.k) : text(link.from) + '>' + text(link.to),
        from: String(link.from),
        to: String(link.to),
        label: text(link.label),
      }))
      .filter(({ from, to }) => from !== to && [from, to].every((k) => events.some((event) => event.k === k)))
    for (const link of links) {
      const [cause, effect] = [link.from, link.to].map((k) => events.find((event) => event.k === k))
      // A cause acts when it is over, or while it lasts if the effect starts before that. Something that began
      // earlier and still goes on, such as a client that waits, is reached when the cause is over.
      link.back = effect.at < cause.at && effect.end >= cause.end
      link.leaves = link.back || effect.at >= cause.end ? cause.end : Math.max(cause.at, effect.at)
      link.arrives = link.back ? cause.end : effect.at
    }
    const moments = events.flatMap((event) => [event.at, event.end]),
      from = Math.min(number(scene?.from, Infinity), ...moments),
      to = Math.max(number(scene?.to, -Infinity), ...moments),
      low = Number.isFinite(from) ? from : 0
    return { lanes, events, links: keyed(links), from: low, to: to > low ? to : low + 1, unit: text(scene?.unit) }
  }

  /**
   * How moments and lengths are written. A year before our era is a negative number. `moment` and `stretch`
   * give [before, number, after], because a large number may have a small word beside it: "Day" 14, 44 "BCE".
   */
  function clockOf({ unit, from, to, events }) {
    unit = unit.trim() || 'year'
    const plural = (word) => (/s$/i.test(word) ? word : word.replace(/([^aeiou])y$/i, '$1ie') + 's'),
      digits = Math.min(2, most(events.flatMap((event) => [event.at, event.end]).map((n) => decimalsOf(n)))),
      // Years from 0 or 1 to a small number are years of something, such as a plan or a life.
      calendar = /^years?$/i.test(unit) && !(from >= 0 && from <= 1 && to <= 120),
      deep = /^(thousand|million|billion)s? years?$/i.test(unit),
      // "Day 14", but "14 ms".
      named = !calendar && /^\p{L}{3,}$/u.test(unit) && !/^(sec|secs|min|mins|hrs|mya)$/i.test(unit)
    const write = (n) => plain(n, Number.isInteger(n) ? 0 : digits)

    function moment(value) {
      if (calendar) {
        // There is no year 0. The year after 1 BCE is 1 CE.
        const year = Math.trunc(value) || 1
        return ['', String(Math.abs(year)), year < 0 ? 'BCE' : from < 0 || to < 1000 ? 'CE' : '']
      }
      if (deep) return value ? ['', write(Math.abs(value)), unit + (value < 0 ? ' ago' : ' from now')] : ['', 'Now', '']
      if (named) return [unit[0].toUpperCase() + unit.slice(1).replace(/s$/i, ''), write(value), '']
      return ['', write(value), unit]
    }
    function stretch(a, b) {
      const first = moment(a),
        last = moment(b)
      if (first.join() === last.join()) return last
      const own = first[2] && first[2] !== last[2] ? ' ' + first[2] : ''
      return [last[0], first[1] + own + ' – ' + last[1], last[2]]
    }
    /** How long it is from a to b, in words, or nothing when both are in the same year. */
    function length(a, b) {
      let n = Math.abs(b - a)
      if (calendar) n = Math.abs(Math.trunc(b) - Math.trunc(a)) - (Math.min(a, b) < 0 && Math.max(a, b) > 0 ? 1 : 0)
      if (!n) return ''
      const word = deep || !/^\p{L}{3,}/u.test(unit) ? unit : n === 1 ? unit.replace(/s$/i, '') : plural(unit)
      return write(Number(n.toFixed(digits))) + ' ' + word
    }
    return {
      digits: calendar ? 0 : digits,
      moment,
      stretch,
      length,
      /** The same in a few letters, for a flag. What all of them have in common stands at the axis. */
      short: (a, b) => (deep ? stretch(a, b).slice(0, 2) : stretch(a, b)).filter(Boolean).join(' '),
      tick: (value) => (calendar ? moment(value).filter(Boolean).join(' ') : write(deep ? Math.abs(value) : value)),
      // The name of the scale stands beside its last number, or beside the first when it counts back from now.
      name: calendar ? '' : deep ? unit + ' ago' : named ? plural(unit) : unit,
      back: deep,
    }
  }

  /**
   * What a timeline shows after step n: the visible things, those of this step, the stretch of time the step
   * is about, and `since`, the moment before it from which the learner comes.
   */
  function timelineState(scene, n) {
    const { events, links } = timelineParts(scene),
      keys = [...events, ...links].map(({ k }) => k),
      ends = new Map(links.map((link) => [link.k, [link.from, link.to]])),
      story = storyOf(scene, keys, (key) => ends.get(key) || []),
      at = placeIn(story, n)
    const stretchOf = ({ now }) => {
      const moments = events.filter(({ k }) => now.has(k)).flatMap((event) => [event.at, event.end])
      // A step that only draws a link is about the time from the cause to the effect.
      if (!moments.length) moments.push(...links.filter(({ k }) => now.has(k)).flatMap((link) => [link.leaves, link.arrives]))
      return moments.length ? [Math.min(...moments), Math.max(...moments)] : null
    }
    const stretch = stretchOf(story[at]),
      before = story.slice(0, at).map(stretchOf).findLast(Boolean)
    let since = null
    if (stretch && before && stretch[0] > before[1]) since = before[1]
    if (stretch && before && stretch[1] < before[0]) since = before[0]
    return {
      on: keys.filter((k) => story[at].on.has(k)),
      now: keys.filter((k) => story[at].now.has(k)),
      stretch,
      since,
    }
  }

  // Two ways to draw a timeline. With a few moments it is one line, and each of them has a flag on a pole above
  // or below it. With lanes, or with many things at the same time, every thing has a row and a bar of its
  // true length. In both, the lowest part of the stage says in large letters what the step is about.
  const TIME_TOP = 30,
    TIME_BOTTOM = 474, // the caption begins below
    BAR = 14, // how thick a stretch of time is on the line
    LEVEL = 20, // from one stretch to another that lies over it
    NUMBERS = 32 // the height of the numbers under the line

  // How large flags are, from a few with much room to ten in three close years. `room` is the longest line in
  // letters, `gap` stands between two rows, `pole` between the line and the first row, and `arcs` is the
  // height that is kept free of words for the links. A `flat` flag has its date beside its name.
  const FLAGS = [
    { date: 32, label: 36, room: 9.5, gap: 28, pole: 50, arcs: 78 },
    { date: 30, label: 32, room: 10, gap: 22, pole: 40, arcs: 74 },
    { date: 28, label: 30, room: 10.5, gap: 18, pole: 34, arcs: 74 },
    { date: 26, label: 28, room: 11, gap: 14, pole: 26, arcs: 70 },
    { date: 26, label: 26, room: Infinity, gap: 10, pole: 18, arcs: 56, flat: true },
    { date: 24, label: 24, room: Infinity, gap: 3, pole: 10, arcs: 50, flat: true },
  ]

  /** Marks on the line with their numbers, as many as have room. */
  function ticksOf(parts, clock, x) {
    const { from, to } = parts,
      size = 24 * most([from, to].map((v) => ems(clock.tick(v)))) + 46,
      wanted = limit(Math.floor((x(to) - x(from)) / size), 1, 8),
      inside = axis(from, to, wanted).ticks.filter((v) => v >= from && v <= to),
      values = inside.length > 1 ? inside : [from, to],
      named = clock.back ? 0 : values.length - 1
    const ticks = values.map((value, i) => {
      const bare = clock.tick(value),
        label = i === named && clock.name ? bare + ' ' + clock.name : bare,
        w = ems(label) * 24
      // The number stands under its mark, and the name of the scale follows it without moving it.
      return { x: x(value), left: limit(x(value) - (ems(bare) * 24) / 2, 12, W - 12 - w), w, label }
    })
    const kept = []
    for (const tick of [ticks[named], ...ticks]) {
      const free = kept.every((other) => tick.left + tick.w + 14 < other.left || other.left + other.w + 14 < tick.left)
      if (free) kept.push(tick)
    }
    return ticks.map((tick) => (kept.includes(tick) ? tick : { ...tick, label: '' }))
  }

  /** The level of each stretch that lies on the line, so that two at the same time lie over each other. */
  function levelsOf(stretches) {
    const ends = []
    return stretches.map(({ x, x2 }) => {
      let level = ends.findIndex((end) => end + 6 < x)
      if (level < 0) level = ends.length
      ends[level] = x2
      return level
    })
  }

  /** The timeline as one line with flags, or null when there is too much on it at the same time. */
  function flagLayout(parts, clock) {
    const { from, to, links } = parts,
      x0 = 84,
      x1 = W - 84,
      x = (value) => mix(x0, x1, (value - from) / (to - from)),
      events = [...parts.events].sort((a, b) => a.at - b.at || a.end - b.end),
      ticks = ticksOf(parts, clock, x)
    if (!events.length) return null

    /** The words of one flag, to the right or to the left of its pole. */
    function flagOf(event, style, right) {
      const at = x(event.at),
        space = (right ? W - 24 - at : at - 24) - 14,
        date = clock.short(event.at, event.end),
        dateWidth = ems(date) * style.date,
        beside = style.flat ? dateWidth + 12 : 0,
        room = Math.min(style.room, (space - beside) / style.label),
        lines = style.flat ? wrap(event.label, room) : even(event.label, room),
        words = widest(lines) * style.label,
        w = 14 + (style.flat ? beside + words : Math.max(dateWidth, words)),
        h = Math.max(1, lines.length) * Math.round(style.label * 1.2) + (style.flat ? 0 : Math.round(style.date * 1.25)),
        long = event.end > event.at && { x: at, x2: x(event.end) }
      return { event, right, at, left: right ? at : at - w, w, h, date, lines, long }
    }

    let best = null
    FLAGS.forEach((style, n) => {
      // Smaller letters have to be worth it.
      if (best && best.cost <= n * 70) return
      // Words stand to the right of their pole where they fit, or else all of them point to the middle.
      const ways = [
        events.map((event) => {
          const flag = flagOf(event, style, true)
          return flag.left + flag.w <= W - 24 && flag.lines.length < 3 ? flag : flagOf(event, style, flag.at < W / 2)
        }),
        events.map((event) => flagOf(event, style, x(event.at) <= W / 2)),
      ]
      for (const flags of ways) {
        // A pole must not run through the words of another flag. So a flag whose words reach over a pole stands
        // higher than the flag of that pole.
        const over = flags.map(({ right, left, w }) => flags.map(({ at }) => at > left + (right ? 9 : -5) && at < left + w - (right ? -5 : 9))),
          meets = flags.map((one) => flags.map((other) => other.left < one.left + one.w + 14 && one.left < other.left + other.w + 14))
        // The first flag is above the line. The same picture upside down is no other choice.
        for (let mask = 0; mask < 1 << (flags.length - 1); mask++) {
          const plan = weigh(flags, over, meets, (i) => (i ? (mask >> (i - 1)) & 1 : 0), style)
          if (plan && (!best || plan.cost + n * 70 < best.cost)) best = { ...plan, style, cost: plan.cost + n * 70 }
        }
      }
    })
    return best && finish(best)

    /** The rows of the flags on one side, counted from the line, or null when two reach over each other's poles. */
    function rowsOf(members, over, meets) {
      const row = new Map()
      while (row.size < members.length) {
        const next = members.find((i) => !row.has(i) && members.every((j) => row.has(j) || !over[i][j]))
        if (next === undefined) return null
        let n = 0
        for (const [j, at] of row) if (over[next][j]) n = Math.max(n, at + 1)
        while ([...row].some(([j, at]) => at === n && meets[next][j])) n++
        row.set(next, n)
      }
      return row
    }

    /** How good it is to have these flags on these sides, or null when they do not fit. */
    function weigh(flags, over, meets, sideOf, style) {
      const halves = []
      for (const side of [0, 1]) {
        const members = [...flags.keys()].filter((i) => sideOf(i) === side),
          rows = rowsOf(members, over, meets)
        if (!rows) return null
        const levels = 1 + most(levelsOf(members.flatMap((i) => flags[i].long || [])), -1)
        if (levels > 2) return null
        const heights = Array.from({ length: most([...rows.values()], -1) + 1 }, () => 0)
        for (const [i, n] of rows) heights[n] = Math.max(heights[n], flags[i].h)
        const words = heights.length ? sum(heights) + (heights.length - 1) * style.gap + style.pole : 0
        halves.push({ members, rows, heights, words, bars: levels ? levels * LEVEL + 6 : 0 })
      }
      const [up, down] = halves,
        arcs = links.length ? style.arcs : 0,
        height = up.words + arcs + up.bars + 8 + down.bars + NUMBERS + down.words
      if (height > TIME_BOTTOM - TIME_TOP) return null
      const hit = ({ left, w }) => down.members.some((i) => flags[i].at > left - 7 && flags[i].at < left + w + 7),
        numbers = ticks.filter((tick) => tick.label),
        left = numbers.filter((tick) => !hit(tick))
      // Flags look best in few rows, as high above the line as below it, and neighbours on different sides.
      // A number that a pole runs through is left out, but a scale needs two of them to be read at all.
      const alike = flags.filter((_, i) => i && sideOf(i) === sideOf(i - 1)).length,
        cost =
          0.5 * Math.abs(up.words - down.words) +
          40 * (up.heights.length + down.heights.length) +
          20 * alike +
          20 * (numbers.length - left.length) +
          (left.length < 2 ? 400 : 0)
      return { flags, halves, height, arcs, cost, ticks: ticks.map((tick) => (left.includes(tick) ? tick : { ...tick, label: '' })) }
    }

    function finish({ flags, halves, height, arcs, ticks, style }) {
      // What is left over makes the poles longer, and the rest stays free above and below.
      const sides = halves.filter((half) => half.members.length).length,
        spare = TIME_BOTTOM - TIME_TOP - height,
        longer = Math.min(60, (spare * 0.7) / sides),
        [up, down] = halves,
        y = Math.round(TIME_TOP + (spare - longer * sides) / 2 + up.words + (up.members.length ? longer : 0) + arcs + up.bars + 4),
        placed = new Map()
      halves.forEach((half, side) => {
        const way = side ? 1 : -1, // down or up
          stretches = half.members.filter((i) => flags[i].long),
          levels = levelsOf(stretches.map((i) => flags[i].long)),
          first = 4 + half.bars + (side ? NUMBERS : arcs) + style.pole + longer
        for (const [i, row] of half.rows) {
          const flag = flags[i],
            near = y + way * (first + sum(half.heights.slice(0, row)) + row * style.gap),
            level = stretches.indexOf(i),
            at = level < 0 ? y : y + way * (14 + BAR / 2 + levels[level] * LEVEL)
          placed.set(flag.event.k, {
            ...{ x: flag.at, x2: x(flag.event.end), y: at, h: BAR, side, style },
            flag: { ...flag, x: flag.right ? flag.at + 14 : flag.left, y: side ? near : near - flag.h, w: flag.w - 14 },
            pole: [at + way * (level < 0 ? 8 : BAR / 2), side ? near + flag.h - 4 : near - flag.h + 4],
          })
        }
      })
      return { kind: 'flags', x, x0, x1, y, ticks: { y: y + 10 + down.bars, marks: ticks }, events: placed, lanes: [], arcs }
    }
  }

  /**
   * The timeline in rows: a bar for each thing that lasts, with its name above it, and a dot for each moment,
   * with its name beside it. This always finds room for ten.
   */
  function rowLayout(parts, clock) {
    const { from, to, events } = parts,
      used = parts.lanes.map((_, i) => i).filter((i) => events.some((event) => event.lane === i)),
      lanes = used.length ? used : [0],
      names = lanes.map((i) => parts.lanes[i] || ''),
      top = 28,
      bottom = 440,
      between = lanes.length > 1 ? 10 : 0
    for (const size of [32, 30, 28, 26, SMALLEST]) {
      const column = widest(names) * size + (widest(names) ? 40 : 0),
        x0 = EDGE + column + 10,
        x1 = W - EDGE - 14,
        x = (value) => mix(x0, x1, (value - from) / (to - from)),
        line = Math.round(size * 1.2),
        thick = size > 30 ? 20 : size > 26 ? 14 : size > SMALLEST ? 11 : 8
      const packed = lanes.map((lane) => {
        const rows = [],
          order = events.filter((event) => event.lane === lane || !used.length)
        return order
          .sort((a, b) => a.at - b.at || b.end - a.end)
          .map((event) => {
            const w = Math.min(ems(event.label) * size, W - EDGE - x0),
              [left, right] = [x(event.at), x(event.end)],
              lasts = event.end > event.at,
              // A name starts where its bar starts, unless it would leave the stage.
              words = lasts ? Math.min(left, W - EDGE - w) : left + 22 + w > W - EDGE ? left - 22 - w : left + 22
            let row = rows.findIndex((end) => end + 22 < Math.min(left, words))
            if (row < 0) row = rows.length
            rows[row] = Math.max(right, words + w)
            return { event, row, left, right, words, w, lasts }
          })
      })
      const counts = packed.map((all) => 1 + most(all.map(({ row }) => row))),
        need = line + thick + (size > SMALLEST ? 16 : 4),
        room = (bottom - top - (lanes.length - 1) * between) / sum(counts)
      if (room < need && size > SMALLEST) continue
      const pitch = Math.min(room, need + 38),
        height = sum(counts) * pitch + (lanes.length - 1) * between
      let y = top + (bottom - top - height) / 2
      const placed = new Map(),
        bands = packed.map((all, i) => {
          const band = { lane: lanes[i], label: names[i], y, h: counts[i] * pitch }
          for (const { event, row, left, right, words, w, lasts } of all) {
            const head = y + row * pitch + (pitch - line - (lasts ? thick + 4 : 0)) / 2,
              middle = lasts ? head + line + 4 + thick / 2 : head + line / 2 + 1
            placed.set(event.k, { x: left, x2: right, y: middle, h: thick, name: { x: words, y: head, w, h: line } })
          }
          y += band.h + between
          return band
        })
      const ruler = y - between + 8
      return {
        ...{ kind: 'rows', x, x0, x1, y: ruler, ticks: { y: ruler + 8, marks: ticksOf(parts, clock, x) } },
        ...{ events: placed, lanes: bands, size, top: bands[0].y, arcs: 0 },
      }
    }
  }

  const curve = (...points) => {
    const [from, ...rest] = points.map(({ x, y }) => round(x) + ' ' + round(y))
    return 'M' + from + 'C' + rest.join(' ')
  }

  /** The way of a link from cause to effect. On a line with flags it is an arc, and `name` is where its name stands. */
  function linkPath(link, plan, high) {
    const a = plan.events.get(link.from),
      b = plan.events.get(link.to),
      end = plan.x(link.arrives)
    if (plan.kind === 'rows') {
      const down = b.y >= a.y ? 1 : -1,
        // A little before the effect starts, so that the arrow can turn towards it.
        start = link.back || link.leaves < link.arrives ? plan.x(link.leaves) : Math.max(a.x, end - 12),
        from = { x: start, y: a.y + (down * a.h) / 2 }
      if (link.back) {
        const to = { x: end, y: b.y - down * (b.h / 2 + 3) }
        return { d: curve(from, from, to, to), tip: { ...to, angle: (down * Math.PI) / 2 } }
      }
      const to = { x: end - 4, y: b.y }
      return {
        d: curve(from, { x: start, y: mix(from.y, to.y, 0.7) }, { x: to.x - limit((to.x - start) * 0.6, 34, 90), y: to.y }, to),
        tip: { ...to, angle: 0 },
      }
    }
    // From the top of one thing over to the top of the other.
    const start = plan.x(link.leaves),
      top = (thing) => (thing.y < plan.y ? thing.y - thing.h / 2 - 2 : plan.y - 10),
      far = Math.abs(end - start),
      near = far < 40,
      way = end >= start ? 1 : -1,
      bend = way * (near ? -26 : Math.min(70, far * 0.3)),
      from = { x: start + way * (near ? -4 : 5), y: top(a) },
      to = { x: end - way * (near ? -7 : 8), y: top(b) - 1 },
      c1 = { x: from.x + bend, y: from.y - high },
      c2 = { x: to.x - bend, y: to.y - high }
    return { d: curve(from, c1, c2, to), tip: { ...to, angle: Math.atan2(to.y - c2.y, to.x - c2.x) }, name: nameOf() }

    /** A place on the arc where the name covers no pole, or null: then the caption says it. */
    function nameOf() {
      const half = (ems(link.label) * 24) / 2 + 12,
        poles = [...plan.events.values()].filter((thing) => !thing.side).map((thing) => thing.x)
      for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]) {
        const u = 1 - t,
          at = (axis) => u ** 3 * from[axis] + 3 * u * u * t * c1[axis] + 3 * u * t * t * c2[axis] + t ** 3 * to[axis],
          x = at('x')
        if (link.label && x - half > 16 && x + half < W - 16 && poles.every((pole) => Math.abs(pole - x) > half + 5))
          return { x, y: at('y'), w: half * 2 }
      }
      return null
    }
  }

  function timelineLayout(scene) {
    const parts = timelineParts(scene),
      clock = clockOf(parts),
      plan = (!parts.lanes.some(Boolean) && flagLayout(parts, clock)) || rowLayout(parts, clock)
    // Of two links over the same time, the longer one goes higher.
    const order = [...parts.links].sort((a, b) => Math.abs(a.arrives - a.leaves) - Math.abs(b.arrives - b.leaves)),
      highest = plan.arcs * 1.1,
      links = new Map(order.map((link, i) => [link.k, linkPath(link, plan, mix(highest * 0.55, highest, (i + 1) / order.length))]))
    return { ...plan, parts, clock, links }
  }

  /** What the lowest part of the stage says: a date, how long after the last one, and the notes. */
  function timelineCaption({ parts, clock, links }, state) {
    const current = parts.events.filter(({ k }) => state.now.includes(k)),
      // The name of a link stands at the link if there is room for it, or else here.
      names = parts.links.filter(({ k, label }) => label && state.now.includes(k) && !links.get(k).name).map(({ label }) => label)
    if (!state.stretch) {
      const first = Math.min(...parts.events.map((event) => event.at)),
        last = most(parts.events.map((event) => event.end))
      if (!state.on.length) return { date: ['', '', ''], since: '', notes: [] }
      return { date: clock.stretch(first, last), since: clock.length(first, last) + ' in all', notes: [] }
    }
    const [start, end] = state.stretch,
      lasts = clock.length(start, end),
      gap = state.since == null ? '' : clock.length(state.since, state.since < start ? start : end),
      since = gap && gap + (state.since < start ? ' later' : ' earlier'),
      how = current.length === 1 ? 'for ' : current.length ? 'within ' : ''
    return {
      date: clock.stretch(start, end),
      since: !lasts ? since : current.length ? [since, how + lasts].filter(Boolean).join(', ') : lasts + ' apart',
      notes: [...names, ...current.filter(({ note }) => note).map(({ label, note }) => (current.length > 1 ? label + ': ' + note : note))],
    }
  }

  function drawTimeline(view, scene) {
    const plan = timelineLayout(scene),
      { parts, clock, x } = plan,
      lines = lineLayer(view),
      things = new Map([...parts.events, ...parts.links].map(({ k }) => [k, []])),
      flags = plan.kind === 'flags',
      tones = parts.lanes.map((lane, i) => view.tone(lane, i))
    const line = (className, x1, y1, x2, y2) =>
      shape('path', { class: className, d: 'M' + round(x1) + ' ' + round(y1) + 'L' + round(x2) + ' ' + round(y2) })
    const add = (k, element, layer = lines) => {
      layer.append(element)
      things.get(k).push(element)
    }

    // What is always there: the lanes, the line and its numbers.
    for (const { lane, label, y, h } of plan.lanes) {
      if (!label) continue
      lines.append(shape('rect', { class: 'sc-time-lane', x: EDGE - 16, y: round(y), width: W - 2 * EDGE + 32, height: round(h), rx: 12 }))
      const name = make('div', 'sc-time-lane-name' + tones[lane], label)
      name.style.fontSize = plan.size + 'px'
      view.stage.append(place(name, { x: EDGE, y, h }))
    }
    const wash = shape('rect', { class: 'sc-time-wash', y: round(plan.top || 0), height: round(plan.y - (plan.top || 0)) })
    if (!flags) lines.append(wash)
    for (const { x: at, left, label } of plan.ticks.marks) {
      if (!flags) lines.append(line('sc-time-grid', at, plan.top, at, plan.y))
      lines.append(line('sc-time-tick', at, plan.y - 7, at, plan.y + 7))
      if (label) view.stage.append(place(make('div', 'sc-time-number', label), { x: left, y: plan.ticks.y }))
    }
    lines.append(line('sc-time-axis', plan.x0 - (flags ? 24 : 10), plan.y, plan.x1 + 20, plan.y))
    lines.append(arrowHead({ x: plan.x1 + 36, y: plan.y, angle: 0 }))
    lines.lastChild.classList.add('sc-time-end')
    const passed = shape('path', { class: 'sc-time-passed' }),
      stretch = shape('path', { class: 'sc-time-stretch' })
    lines.append(passed, stretch)

    for (const { k, label } of parts.links) {
      const { d, tip, name } = plan.links.get(k),
        group = shape('g', { class: 'sc-time-link' })
      group.append(shape('path', { class: 'sc-time-way', d, pathLength: 1 }), arrowHead(tip))
      add(k, group)
      if (name) add(k, place(make('div', 'sc-time-link-name', label), { x: name.x, y: name.y }), view.stage)
    }
    const bars = new Map()
    for (const event of parts.events) {
      const at = plan.events.get(event.k),
        tone = parts.lanes.some(Boolean) ? tones[event.lane] : view.tone(event.label),
        group = shape('g', { class: 'sc-time-event' + tone })
      if (at.pole) group.append(line('sc-time-pole', at.x, at.pole[0], at.x, at.pole[1]))
      if (event.end > event.at) {
        const box = { x: round(at.x), y: round(at.y - at.h / 2), height: at.h, rx: 4 },
          // A very short stretch still has to be seen.
          w = Math.max(5, at.x2 - at.x),
          bar = shape('rect', { class: 'sc-time-bar', ...box, width: round(w) }),
          rim = at.h > 8 ? 5 : 3.5, // in narrow rows the ring has less room
          around = { x: box.x - rim, y: box.y - rim, width: round(w) + 2 * rim, height: at.h + 2 * rim, rx: 4 + rim }
        group.append(shape('rect', { class: 'sc-time-ring', ...around }), bar)
        bars.set(event.k, { bar, w })
      } else {
        const r = flags ? 9 : 8,
          spot = { cx: round(at.x), cy: round(at.y) }
        group.append(shape('circle', { class: 'sc-time-ring', ...spot, r: r + 5.5 }), shape('circle', { class: 'sc-time-dot', ...spot, r }))
      }
      add(event.k, group)
      if (at.flag) {
        const { style, flag } = at,
          words = make('div', 'sc-time-flag' + (style.flat ? ' sc-time-flat' : '') + (flag.right ? '' : ' sc-time-left') + tone),
          date = make('span', 'sc-time-date', flag.date)
        date.style.fontSize = style.date + 'px'
        words.style.fontSize = style.label + 'px'
        words.append(date, block('sc-time-label', flag.lines))
        add(event.k, place(words, { x: flag.x, y: flag.y, w: flag.w, h: flag.h }), view.stage)
      } else {
        const name = make('div', 'sc-time-name', event.label)
        name.style.fontSize = plan.size + 'px'
        add(event.k, place(name, at.name), view.stage)
      }
    }
    const playhead = flags
      ? shape('circle', { class: 'sc-time-head', r: 15, cy: plan.y })
      : shape('path', { class: 'sc-time-head', d: 'M0 ' + (plan.y - 2) + 'l-12 -18h24z' })
    lines.append(playhead)

    // The caption. Its notes begin behind the widest date of the scene, so they never move sideways.
    const caption = make('div', 'sc-time-caption'),
      [before, large, after] = ['small', 'span', 'small'].map((tag) => make(tag)),
      date = make('div', 'sc-time-when'),
      since = make('div', 'sc-time-since'),
      notes = make('div', 'sc-time-notes')
    date.append(before, large, after)
    caption.append(date, since, notes)
    view.stage.append(caption)
    const captions = [-1, ...list(scene.steps).keys()].map((n) => timelineCaption(plan, timelineState(scene, n))),
      wide = ({ date: [a, b, c], since }) => Math.max(ems(b) * 64 + (ems(a) + ems(c)) * 32 + 30, ems(since) * 28),
      column = limit(most(captions.filter((one) => one.notes.length).map(wide)) + 60, 260, 660)
    place(notes, { x: column, y: 0, w: W - 2 * EDGE - column })
    /** The largest letters with which these notes stay inside the caption. */
    const sizeOf = (all) =>
      [32, 28, SMALLEST].find((size) => {
        const rows = sum(all.map((note) => wrap(note, (W - 2 * EDGE - column) / size).length))
        return rows * size * 1.25 + (all.length - 1) * 4 <= 106
      }) || SMALLEST
    const write = ([a, b, c]) => {
      before.textContent = a
      large.textContent = b
      after.textContent = c
    }

    const shown = new Set()
    let cursor = null // the moment at which the playhead stands on the screen
    view.after = (now, instant, step) => {
      const state = timelineState(scene, step),
        told = timelineCaption(plan, state),
        about = state.stretch,
        [start, end] = about || [parts.from, parts.to],
        fresh = state.now.filter((k) => !shown.has(k))
      const reveal = (k) => {
        shown.add(k)
        for (const part of things.get(k)) part.classList.add('sc-time-on')
      }
      // What leaves does so at once. What is new waits until the playhead comes to it.
      for (const [k, parts] of things) {
        for (const part of parts) part.classList.toggle('sc-time-now', state.now.includes(k))
        if (!state.on.includes(k)) {
          shown.delete(k)
          for (const part of parts) part.classList.remove('sc-time-on')
        } else if (!fresh.includes(k)) {
          reveal(k)
          bars.get(k)?.bar.setAttribute('width', round(bars.get(k).w))
        } else bars.get(k)?.bar.setAttribute('width', 0)
      }
      view.stage.classList.toggle('sc-time-told', !!about)
      caption.classList.toggle('sc-time-quiet', !state.on.length)
      if (!instant && !still()) caption.classList.add('sc-time-wait')
      describe(view, scene, [told.date.filter(Boolean).join(' '), told.since, ...told.notes])

      const from = cursor ?? parts.from,
        // Nobody travels to something that happens at the same time.
        way = about && (state.since != null || cursor == null) ? Math.abs(x(start) - x(from)) : 0,
        travel = way > 1 ? Math.min(700, motion.travel(way)) : 0,
        sweep = about && end > start ? limit(x(end) - x(start), 300, 600) : 0,
        total = travel + sweep || motion.enter,
        segment = (a, b) => 'M' + round(x(a)) + ' ' + plan.y + 'H' + round(x(b)),
        turn = (value) => Number(value.toFixed(clock.digits))
      animate(view, total, instant, (p) => {
        const time = p * total,
          done = p === 1,
          arrived = done || time >= travel
        cursor = arrived ? mix(start, end, sweep && !done ? (time - travel) / sweep : 1) : mix(from, start, time / travel)
        for (const k of fresh) {
          const event = parts.events.find((one) => one.k === k),
            moment = event ? event.at : parts.links.find((one) => one.k === k).arrives
          if (!done && !(arrived && moment <= cursor)) continue
          reveal(k)
          if (bars.has(k)) {
            const { bar, w } = bars.get(k)
            bar.setAttribute('width', round(w * (done ? 1 : limit((cursor - event.at) / (event.end - event.at), 0, 1))))
          }
        }
        // At the end of a stretch the stretch itself is marked, so the playhead has done its work.
        playhead.classList.toggle('sc-time-on', !!about && (!done || (flags && !sweep)))
        playhead.setAttribute('transform', 'translate(' + round(x(cursor)) + ' 0)')
        passed.setAttribute('d', state.since == null ? '' : segment(state.since, arrived ? start : cursor))
        stretch.setAttribute('d', about && arrived ? segment(start, cursor) : '')
        wash.setAttribute('x', round(x(start)))
        wash.setAttribute('width', about && arrived ? round(x(cursor) - x(start)) : 0)
        write(done || !about ? told.date : arrived ? clock.stretch(start, turn(cursor)) : clock.moment(turn(cursor)))
        if (!arrived) return
        since.textContent = told.since
        const said = told.notes.slice(0, 3)
        notes.replaceChildren(...said.map((note) => make('div', '', note)))
        notes.style.fontSize = sizeOf(said) + 'px'
        caption.classList.remove('sc-time-wait')
      })
      if (!about) cursor = null
    }
  }

  Scenes.add('timeline', { elements: ['events', 'links'], draw: drawTimeline })
  Object.assign(Scenes, { timelineState, timelineLayout })
})()
