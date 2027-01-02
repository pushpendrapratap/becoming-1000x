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
  const { motion, animate } = Scenes.kit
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
    const least = Math.max(room / 2, widest(text(words).split(/[ \t\r\n]+/)))
    for (let less = room - 0.5; lines.length > 1 && less > least; less -= 0.5) {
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

  /** The picture in words, for people who hear it. They come from the same state as the drawing. */
  function say(view, words) {
    if (view.words) view.words.textContent = words.filter(Boolean).join('. ')
  }

  // ---- timeline: what happened when, true to scale

  /** The last moment of an event that is known. Of one that is still going on, that is its beginning. */
  const lastOf = (event) => (event.open ? event.at : event.end)

  // "million years ago" counts backwards from today, and so does "mya". scene_ideas.py has the same rule.
  const AGO = /\s+ago$/i

  /**
   * What can be used of a timeline. Its scale always reaches over all that is on it. An event with "until":
   * "open" goes on beyond it, so its `end` is the end of the scale, which leaves it room to be seen.
   */
  function timelineParts(scene) {
    const lanes = list(scene?.lanes).map(text),
      events = [],
      unit = text(scene?.unit).trim().replace(/^mya$/i, 'million years ago'),
      // Where time counts backwards, 252 lies before 66, with or without a minus.
      signed = (n) => (AGO.test(unit) ? -Math.abs(n) : n)
    for (const raw of keyed(scene?.events)) {
      if (number(raw.at) === undefined) continue
      const at = signed(number(raw.at)),
        until = signed(number(raw.until, at))
      events.push({
        k: String(raw.k),
        at: AGO.test(unit) ? Math.min(at, until) : at,
        end: Math.max(at, until),
        open: raw.until === 'open',
        label: text(raw.label),
        note: text(raw.note),
        lane: Number.isInteger(raw.lane) && lanes[raw.lane] ? raw.lane : 0,
      })
    }
    const moments = events.flatMap((event) => [event.at, event.end]),
      scale = [scene?.from, scene?.to].filter((end) => number(end) !== undefined).map((end) => signed(number(end))),
      from = Math.min(...scale, ...moments),
      low = Number.isFinite(from) ? from : 0
    let to = Math.max(...scale, ...moments)
    if (!(to > low)) to = low + 1
    const begun = events.filter((event) => event.open)
    if (begun.length) to = Math.max(to, most(begun.map(({ at }) => at)) + (to - low) * 0.18)
    for (const event of begun) event.end = to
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
    return { lanes, events, links: keyed(links), from: low, to, unit, title: text(scene?.title) }
  }

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  // On a scale of years a date is a part of its year (_date in scene_ideas.py). A month without a day is at
  // its middle. A computer stores 2/12 as a little less than that, so a trace is added before it is cut off.
  const monthsInto = (value) => (value - Math.floor(value)) * 12 + 1e-6
  /** The month of a moment, from 0 to 11, or -1 for a whole year. */
  const monthOf = (value) => (Number.isInteger(value) ? -1 : Math.floor(monthsInto(value)) % 12)
  /** Its day, or 0 where only the month is known. */
  const dayOf = (value) => {
    const part = monthsInto(value) % 1
    return Math.abs(part - 0.5) < 0.0015 ? 0 : Math.round(part * 31 + 0.4)
  }
  /** Days between two dates. A month has its true length here. */
  const daysBetween = (a, b) => {
    const [first, last] = [a, b].map((value) => new Date(0).setUTCFullYear(Math.floor(value), monthOf(value), dayOf(value)))
    return Math.round(Math.abs(last - first) / 864e5)
  }

  /**
   * How moments and lengths are written. A year before our era is a negative number. `moment` and `stretch`
   * give [before, number, after], because a large number may have a small word beside it: "Day" 14, 44 "BCE".
   */
  function clockOf({ unit, from, to, events, title }) {
    const ago = AGO.test(unit)
    unit = unit.replace(AGO, '') || 'year'
    const plural = (word) => (/s$/i.test(word) ? word : word.replace(/([^aeiou])y$/i, '$1ie') + 's'),
      digits = Math.min(2, most(events.flatMap((event) => [event.at, lastOf(event)]).map((n) => decimalsOf(n)))),
      // Small numbers are years of something, such as a plan or a life, unless something says they are dates.
      dated =
        /\b(CE|AD) ?\d|\d ?(BCE?|CE|AD)\b|[Cc]entur/.test([title, ...events.map(({ label }) => label)].join(' ')) ||
        events.some(({ at }) => decimalsOf(at) > 2), // a month or a day
      calendar = !ago && /^years?$/i.test(unit) && !(from >= 0 && to <= 120 && !dated),
      deep = ago || /^(thousand|million|billion)s? years?$/i.test(unit),
      // "Day 14", but "14 ms".
      named = !calendar && /^\p{L}{3,}$/u.test(unit) && !/^(sec|secs|min|mins|hrs)$/i.test(unit),
      dates = calendar ? events.flatMap((event) => [event.at, lastOf(event)]).filter((value) => monthOf(value) >= 0) : [],
      monthly = dates.length > 0,
      daily = dates.some(dayOf)
    /** The decimals of a number: below 1 as many as it needs, for at most two digits that are not zero. */
    function places(n) {
      if (Number.isInteger(n)) return 0
      let own = 0
      while (Math.abs(n) < 1 && own < 20 && Number(n.toFixed(own)) !== Number(n.toPrecision(2))) own++
      return Math.max(digits, own)
    }
    const write = (n) => plain(n, places(n))
    /** "1 year ago" and "3 days ago". */
    const counted = (n) =>
      ago && /^(second|minute|hour|day|week|month|year)s?$/i.test(unit)
        ? unit.replace(/s$/i, '') + (n === 1 ? '' : 's')
        : unit

    function moment(value) {
      if (calendar) {
        // There is no year 0. The year after 1 BCE is 1 CE.
        const year = Math.floor(value) || 1,
          month = MONTHS[monthOf(value)] ?? '',
          day = month && daily && dayOf(value)
        return [(day ? day + ' ' : '') + month, String(Math.abs(year)), year < 0 ? 'BCE' : from < 0 || to < 1000 ? 'CE' : '']
      }
      const size = Math.abs(value)
      if (deep) return value ? ['', write(size), counted(size) + (value < 0 ? ' ago' : ' from now')] : ['', 'Now', '']
      if (named) return [unit[0].toUpperCase() + unit.slice(1).replace(/s$/i, ''), write(value), '']
      return ['', write(value), unit]
    }
    function stretch(a, b) {
      const first = moment(a),
        last = moment(b)
      if (first.join() === last.join()) return last
      // "3 – 1 days ago" says the unit once, as the older end has it.
      const own = !ago && first[2] && first[2] !== last[2] ? ' ' + first[2] : ''
      if (monthly && (first[0] || last[0])) {
        const inOne = first[0] && last[0] && Math.floor(a) === Math.floor(b), // "Jun – Oct 1816", "28 Jun – 4 Aug 1914"
          start = inOne ? first[0] : [first[0], first[1] + own].filter(Boolean).join(' ')
        return ['', start + ' – ' + [last[0], last[1]].filter(Boolean).join(' '), last[2]]
      }
      return [last[0], first[1] + own + ' – ' + last[1], (ago ? first : last)[2]]
    }
    /** What began at a and goes on: "since 1948", and "from 20 ms" where no calendar says when now is. */
    function onward(a) {
      const [before, number, after] = moment(a)
      return [[calendar || deep ? 'since' : 'from', before].filter(Boolean).join(' '), number, after]
    }
    /** How long it is from a to b, in words, or nothing when both have the same date. */
    function length(a, b) {
      let n = Math.abs(b - a)
      if (calendar) {
        const inMonths = monthOf(a) >= 0 && monthOf(b) >= 0,
          days = inMonths && dayOf(a) && dayOf(b) ? daysBetween(a, b) : 0,
          months = inMonths ? Math.round(n * 12) : 0
        if (days && days < 60) return days + (days === 1 ? ' day' : ' days')
        if (months && months < 24) return months + (months === 1 ? ' month' : ' months')
        n = months ? Math.round(n) : Math.abs(Math.floor(b) - Math.floor(a))
        if (Math.min(a, b) < 0 && Math.max(a, b) > 0) n--
      }
      if (!n) return ''
      const word = deep || !/^\p{L}{3,}/u.test(unit) ? counted(n) : n === 1 ? unit.replace(/s$/i, '') : plural(unit)
      return write(Number(n.toFixed(places(n)))) + ' ' + word
    }
    /**
     * Where numbers may stand on the line. A year has its number where it begins. Between the years of a
     * short time there are months, if an event has one.
     */
    function marks(wanted) {
      // A mark at 1.5 would be written as 2 where every event is a whole number.
      if (!calendar)
        return axis(from, to, wanted).ticks.filter(
          (tick) => Number(tick.toFixed(to - from < 1 ? places(tick) : digits)) === tick,
        )
      const step = monthly && [1, 2, 3, 6].find((step) => ((to - from) * 12) / step <= wanted)
      if (!step) return axis(from, to, Math.min(wanted, Math.max(1, to - from))).ticks.filter(Number.isInteger)
      const first = Math.ceil((from * 12) / step - 1e-6)
      return Array.from({ length: Math.floor((to * 12) / step + 1e-6) - first + 1 }, (_, i) => ((first + i) * step) / 12)
    }
    return {
      /** A moment on the way from one date to another, no finer than a date is written. */
      turn: (value) => Number(value.toFixed(monthly ? 4 : calendar ? 0 : places(value))),
      marks,
      moment,
      stretch,
      onward,
      length,
      /** The same in a few letters, for a flag. What all of them have in common stands at the axis. */
      short(event) {
        const words = event.open ? onward(event.at) : stretch(event.at, event.end)
        return (deep ? words.slice(0, 2) : words).filter(Boolean).join(' ')
      },
      // A month stands without its year, unless no year is near.
      tick: (value, alone) =>
        !calendar ? write(deep ? Math.abs(value) : value) : (!alone && moment(value)[0]) || moment(value).filter(Boolean).join(' '), // prettier-ignore
      // The name of the scale stands beside its last number, or beside the first when it counts back from now.
      name: calendar ? '' : deep ? unit + ' ago' : named ? plural(unit) : unit,
      back: deep,
    }
  }

  /**
   * What a timeline shows after step n: the visible things, those of this step, the stretch of time the step
   * is about, `since`, the moment before it from which the learner comes, and `from`, the event at that moment.
   */
  function timelineState(scene, n) {
    const { events, links } = timelineParts(scene),
      keys = [...events, ...links].map(({ k }) => k),
      ends = new Map(links.map((link) => [link.k, [link.from, link.to]])),
      story = storyOf(scene, keys, (key) => ends.get(key) || []),
      at = placeIn(story, n)
    const stretchOf = ({ now }) => {
      const moments = events.filter(({ k }) => now.has(k)).flatMap((event) => [event.at, lastOf(event)])
      // A step that only draws a link is about the time from the cause to the effect.
      if (!moments.length) moments.push(...links.filter(({ k }) => now.has(k)).flatMap((link) => [link.leaves, link.arrives]))
      return moments.length ? [Math.min(...moments), Math.max(...moments)] : null
    }
    const stretch = stretchOf(story[at]),
      earlier = story.slice(0, at).findLast(stretchOf),
      before = earlier && stretchOf(earlier)
    let since = null
    if (stretch && before && stretch[0] > before[1]) since = before[1]
    if (stretch && before && stretch[1] < before[0]) since = before[0]
    // The event of the step before it that stands at that moment, or else any that does.
    const there = events.filter((event) => story[at].on.has(event.k) && (event.at === since || lastOf(event) === since)),
      from = since == null ? null : (there.find((event) => earlier.now.has(event.k)) || there[0])?.k
    return {
      on: keys.filter((k) => story[at].on.has(k)),
      now: keys.filter((k) => story[at].now.has(k)),
      stretch,
      since,
      ...(from && { from }),
      // The step is about something that still goes on, and so its stretch has no end.
      ...(events.some((event) => event.open && story[at].now.has(event.k)) && { open: true }),
    }
  }

  // Two ways to draw a timeline. With a few moments it is one line, and each of them has a flag on a pole above
  // or below it. With lanes, or with many things at the same time, every thing has a row and a bar of its
  // true length. In both, the lowest part of the stage says in large letters what the step is about.
  const POINT = 14, // how far the point of an open bar reaches
    TIME_TOP = 30,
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
      inside = clock.marks(wanted).filter((v) => v >= from && v <= to),
      values = inside.length > 1 ? inside : [from, to],
      named = clock.back ? 0 : values.length - 1,
      whole = values.map(Number.isInteger)
    const ticks = values.map((value, i) => {
      const bare = clock.tick(value, !i && !whole.includes(true)),
        label = i === named && clock.name ? bare + ' ' + clock.name : bare,
        w = ems(label) * 24
      // The number stands under its mark, and the name of the scale follows it without moving it.
      return { x: x(value), left: limit(x(value) - (ems(bare) * 24) / 2, 12, W - 12 - w), w, label }
    })
    const kept = []
    for (const tick of [ticks[named], ...ticks.filter((_, i) => whole[i]), ...ticks]) {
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
    // More than ten have no room here, and the ways to put them above and below double with each of them.
    if (!events.length || events.length > 10) return null

    /** The words of one flag, to the right or to the left of its pole. */
    function flagOf(event, style, right) {
      const at = x(event.at),
        space = (right ? W - 24 - at : at - 24) - 14,
        date = clock.short(event),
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
        edge = a.y + (down * a.h) / 2
      if (link.back) return wayOf([[end, edge], [end, b.y - down * (b.h / 2 + 3)]])
      // Down to the row of the effect and into its bar from the left. It leaves a little early, because the arrow
      // needs room for the turn. A cause that starts only then is left at its own left end.
      const at = Math.min(plan.x(link.leaves), end - 28)
      return wayOf([...(at < a.x ? [[a.x - 4, a.y], [at, a.y]] : [[at, edge]]), [at, b.y], [end - 4, b.y]])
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
    // The captions of the empty stage and of every step. Their notes begin behind the widest date of them all, so
    // they never move sideways.
    const said = [-1, ...Array(Math.max(1, list(scene?.steps).length)).keys()].map((n) => timelineCaption({ parts, clock, links, kind: plan.kind }, timelineState(scene, n))),
      wide = ({ date: [a, b, c], since }) => Math.max(ems(b) * 64 + (ems(a) + ems(c)) * 32 + 30, ems(since) * 28),
      column = limit(most(said.filter((one) => !one.bare && one.notes.length + one.names.length).map(wide)) + 60, 260, 720),
      // Where no date stands, the notes have the whole row.
      captions = said.map((one) => ({ ...one, beside: notesBeside(one, W - 2 * EDGE - (one.bare ? 0 : column)) }))
    return { ...plan, parts, clock, links, column, captions }
  }

  const SINCE = 660, // the widest line under the date, in letters of 28
    SMALL_WORDS = /^(a|an|and|as|at|by|for|from|in|is|its|of|on|or|the|to|with)$/i

  /** The first words of a name that are at most `room` wide, so that it can stand in a sentence. */
  function shortened(name, room) {
    if (ems(name) * 28 <= room) return name
    const words = name.split(/\s+/)
    let n = 1
    while (n < words.length && ems(words.slice(0, n + 1).join(' ') + '…') * 28 <= room) n++
    while (n > 1 && SMALL_WORDS.test(words[n - 1])) n--
    return words.slice(0, n).join(' ') + '…'
  }

  // From few notes in large letters to as many lines as there is room for under the picture.
  const NOTES = [
    { size: 32, rows: 2 },
    { size: 28, rows: 3 },
    { size: SMALLEST, rows: 4 },
  ]
  /**
   * The notes of a step in lines that have room beside its date. If there are too many, the names of links go first
   * and then the last notes. The things themselves are named in the picture.
   */
  function notesBeside({ notes, names }, room) {
    for (let all = [...notes, ...names.map((name) => '→ ' + name)]; all.length; all = all.slice(0, -1))
      for (const { size, rows } of NOTES) {
        const lines = all.map((note) => even(note, room / size)),
          last = all.length < 2 && size === SMALLEST
        if (last || sum(lines.map(({ length }) => length)) <= rows) return { size, notes: lines.map((one) => one.slice(0, rows)) }
      }
    return { size: SMALLEST, notes: [] }
  }

  /**
   * What the lowest part of the stage says: a date, how far it is from what, the notes and the names of links.
   * A large date that measures nothing is `bare`: on a line with flags it stands at its event already.
   */
  function timelineCaption({ parts, clock, links, kind }, state) {
    const current = parts.events.filter(({ k }) => state.now.includes(k)),
      // The name of a link stands at the link if there is room for it, or else here.
      names = parts.links.filter(({ k, label }) => label && state.now.includes(k) && !links.get(k).name).map(({ label }) => label),
      flags = kind === 'flags'
    if (!state.stretch) {
      const first = Math.min(...parts.events.map((event) => event.at)),
        last = most(parts.events.map(lastOf)),
        goesOn = parts.events.some((event) => event.open),
        all = goesOn ? '' : clock.length(first, last)
      if (!state.on.length) return { date: ['', '', ''], since: '', notes: [], names: [] }
      return { date: goesOn ? clock.onward(first) : clock.stretch(first, last), since: all && all + ' in all', bare: flags && !all, notes: [], names: [] }
    }
    const [start, end] = state.stretch,
      lasts = state.open ? '' : clock.length(start, end),
      gap = state.since == null ? '' : clock.length(state.since, state.since < start ? start : end),
      how = current.length === 1 ? 'for ' : current.length ? 'within ' : '',
      duration = lasts && (current.length ? how + lasts : lasts + ' apart'),
      // A distance names what it is measured from. Without that, nobody knows what "4 weeks earlier" is about.
      other = parts.events.find(({ k }) => k === state.from),
      side = state.since < start ? 'after' : 'before',
      tail = current.length && duration ? ', ' + duration : ''
    let since = duration
    if (gap && other) since = gap + ' ' + side + ' ' + shortened(other.label, SINCE - ems(gap + ' ' + side + ' ' + tail) * 28) + tail
    else if (gap) since = [gap + (side === 'after' ? ' later' : ' earlier'), current.length && duration].filter(Boolean).join(', ')
    // In rows no date stands at an event, so the date stays and says whose it is.
    if (!since && !flags && current.length === 1) since = shortened(current[0].label, SINCE)
    return {
      date: state.open ? clock.onward(start) : clock.stretch(start, end),
      since,
      bare: flags && !since,
      notes: current.filter(({ note }) => note).map(({ label, note }) => (current.length > 1 ? label + ': ' + note : note)),
      names,
    }
  }

  /** A timeline in words: everything that is on it, in order of time, and then what this step adds. */
  function heardTimeline({ parts, clock }, state, told) {
    const { events, links, lanes } = parts,
      on = (k) => state.on.includes(k),
      dated = (event) => (event.open ? clock.onward(event.at) : clock.stretch(event.at, event.end)).filter(Boolean).join(' '),
      name = (k) => events.find((event) => event.k === k).label
    return [
      ...[...events]
        .sort((a, b) => a.at - b.at)
        .filter(({ k }) => on(k))
        .map((event) => [dated(event), event.label, lanes[event.lane]].filter(Boolean).join(', ')),
      ...links.filter(({ k }) => on(k)).map(({ from, to, label }) => name(from) + ' leads to ' + name(to) + (label && ': ' + label)),
      ...(state.stretch ? ['Now: ' + told.date.filter(Boolean).join(' '), told.since, ...told.notes] : [told.since]),
    ]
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
          point = event.open ? POINT : 0,
          around = { x: box.x - rim, y: box.y - rim, width: round(w + point) + 2 * rim, height: at.h + 2 * rim, rx: 4 + rim }
        group.append(shape('rect', { class: 'sc-time-ring', ...around }), bar)
        // What goes on ends in a point, which leads off the scale, and not in a flat end.
        let tip = null
        if (event.open) {
          const half = at.h / 2 + 5,
            d = 'M' + round(at.x + w) + ' ' + round(at.y - half) + 'l' + POINT + ' ' + half + 'l-' + POINT + ' ' + half + 'z'
          group.append((tip = shape('path', { class: 'sc-time-bar sc-time-onward', d, opacity: 1 })))
        }
        bars.set(event.k, { bar, w, tip })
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
        words.append(date, block('', flag.lines))
        add(event.k, place(words, { x: flag.x, y: flag.y, w: flag.w, h: flag.h }), view.stage)
      } else {
        const name = make('div', 'sc-time-name', event.label)
        name.style.fontSize = plan.size + 'px'
        add(event.k, place(name, at.name), view.stage)
      }
    }
    /** So much of the bar of a stretch. Its point comes when all of it is there. */
    function fill(k, share) {
      const thing = bars.get(k)
      if (!thing) return
      thing.bar.setAttribute('width', round(thing.w * share))
      thing.tip?.setAttribute('opacity', share < 1 ? 0 : 1)
    }
    const playhead = flags
      ? shape('circle', { class: 'sc-time-head', r: 15, cy: plan.y })
      : shape('path', { class: 'sc-time-head', d: 'M0 ' + (plan.y - 2) + 'l-12 -18h24z' })
    lines.append(playhead)

    const caption = make('div', 'sc-time-caption'),
      [before, large, after] = ['small', 'span', 'small'].map((tag) => make(tag)),
      date = make('div', 'sc-time-when'),
      since = make('div', 'sc-time-since'),
      notes = make('div', 'sc-time-notes')
    date.append(before, large, after)
    caption.append(date, since, notes)
    view.stage.append(caption)
    const write = ([a, b, c]) => {
      before.textContent = a
      large.textContent = b
      after.textContent = c
    }

    const shown = new Set()
    let cursor = null // the moment at which the playhead stands on the screen
    view.after = (now, instant, step) => {
      const state = timelineState(scene, step),
        told = plan.captions[limit(step + 1, 0, plan.captions.length - 1)],
        about = state.stretch,
        [start, end] = about ? [about[0], state.open ? parts.to : about[1]] : [parts.from, parts.to],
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
          fill(k, 1)
        } else fill(k, 0)
      }
      view.stage.classList.toggle('sc-time-told', !!about)
      caption.classList.toggle('sc-time-quiet', !state.on.length)
      caption.classList.add('sc-time-wait') // until the playhead is there, which is at once when nothing moves
      say(view, heardTimeline(plan, state, told))

      const from = cursor ?? parts.from,
        // Nobody travels to something that happens at the same time.
        way = about && (state.since != null || cursor == null) ? Math.abs(x(start) - x(from)) : 0,
        travel = way > 1 ? Math.min(700, motion.travel(way)) : 0,
        sweep = about && end > start ? limit(x(end) - x(start), 300, 600) : 0,
        total = travel + sweep || motion.enter,
        segment = (a, b) => 'M' + round(x(a)) + ' ' + plan.y + 'H' + round(x(b))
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
          if (bars.has(k)) fill(k, done ? 1 : limit((cursor - event.at) / (event.end - event.at), 0, 1))
        }
        // At the end of a stretch the stretch itself is marked, so the playhead has done its work.
        playhead.classList.toggle('sc-time-on', !!about && (!done || (flags && !sweep)))
        playhead.setAttribute('transform', 'translate(' + round(x(cursor)) + ' 0)')
        passed.setAttribute('d', state.since == null ? '' : segment(state.since, arrived ? start : cursor))
        stretch.setAttribute('d', about && arrived ? segment(start, cursor) : '')
        wash.setAttribute('x', round(x(start)))
        wash.setAttribute('width', about && arrived ? round(x(cursor) - x(start)) : 0)
        write(told.bare ? ['', '', ''] : done || !about || (arrived && state.open) ? told.date : arrived ? clock.stretch(start, clock.turn(cursor)) : clock.moment(clock.turn(cursor)))
        if (!arrived) return
        since.textContent = told.since
        place(notes, { x: told.bare ? 0 : plan.column, y: 0 })
        notes.replaceChildren(...told.beside.notes.map((lines) => block('', lines)))
        notes.style.fontSize = told.beside.size + 'px'
        caption.classList.remove('sc-time-wait')
      })
      if (!about) cursor = null
    }
  }

  // ---- argument: what is claimed, what holds it up and what attacks it

  // What a part does for the one it belongs to. The first three hold it up. The last two speak against it: an
  // objection to a reason, or a reply to an objection. It weakens what it is of, which goes on holding. Only one
  // with "strikes": true refutes, and then the link of what it is of is cut. Most objections that a book
  // discusses are left open, and a cross would say that they were settled.
  const ROLES = {
    reason: { word: 'Reason', tone: 1, icon: 'M4 4h16M12 21V9.5M6.5 15L12 9.5L17.5 15' }, // something that holds up
    evidence: { word: 'Evidence', tone: 3, icon: 'M15.5 15.5L21 21M17 10.5a6.5 6.5 0 1 1-13 0a6.5 6.5 0 0 1 13 0z' }, // a magnifier
    assumption: { word: 'Assumption', tone: 4, icon: 'M7 19a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18 9.6A4.8 4.8 0 0 1 17.4 19z' }, // a cloud
    objection: { word: 'Objection', tone: 2, icon: 'M13.5 2L5 13.5h6L10 22l9-12h-6.5z', against: true }, // a flash
    reply: { word: 'Reply', tone: 5, icon: 'M12 2.5l8 3v6c0 5-3.4 8.4-8 10c-4.6-1.6-8-5-8-10v-6z', against: true }, // a shield
  }
  const CLAIM_ICON = 'M6 22V3M6 4h13l-3.5 4.5L19 13H6' // a flag
  const VERDICTS = { holds: '✓ holds', weak: '~ weak', open: '? open' }

  /** What can be used of an argument: the claim and, in the order of the scene, the parts that belong to it. */
  function argumentParts(scene) {
    const claim = { k: isKey(scene?.claim?.k) ? String(scene.claim.k) : 'claim', text: text(scene?.claim?.text ?? scene?.claim) }
    const parts = keyed(scene?.parts)
      .filter((part) => String(part.k) !== claim.k && Object.hasOwn(ROLES, part.role))
      .slice(0, 7)
      .map(({ k, role, of, text: words, by, strikes }) => ({ k: String(k), role, of: String(of), text: text(words), by: text(by), strikes: !!ROLES[role].against && strikes === true }))
    // Everything leads to the claim. A part of something that is not there, or of itself by a detour, belongs
    // to the claim directly.
    const leads = (part, seen = new Set()) => {
      if (part.of === claim.k) return true
      const next = parts.find(({ k }) => k === part.of)
      return !!next && !seen.has(next) && leads(next, seen.add(next))
    }
    for (const part of parts) if (!leads(part)) part.of = claim.k
    return { claim, parts }
  }

  /**
   * How a part stands when only `on` is there and `off` was taken away. `whole`: it does its work. `cut`: a
   * strike that nobody answered has cut it off. `bare`: what held it up is gone. An assumption is needed in
   * any case, while of the reasons and the evidence one is enough. scene_ideas.py has the same rule.
   */
  function standing(parts, k, on, off = new Set()) {
    if (off.has(k)) return 'off'
    const under = parts.filter((part) => part.of === k && on.has(part.k)),
      whole = (part) => standing(parts, part.k, on, off) === 'whole'
    if (under.some((part) => part.strikes && whole(part))) return 'cut'
    const props = under.filter(({ role }) => role === 'reason' || role === 'evidence')
    if (under.some((part) => part.role === 'assumption' && !whole(part))) return 'bare'
    return props.length && !props.some(whole) ? 'bare' : 'whole'
  }

  /** What an argument shows after step n: what is there, what this step is about, how each part stands, and the verdicts. */
  function argumentState(scene, n) {
    const { claim, parts } = argumentParts(scene),
      keys = [claim.k, ...parts.map(({ k }) => k)],
      of = new Map(parts.map((part) => [part.k, [part.of]])),
      steps = list(scene?.steps),
      story = storyOf(scene, keys, (k) => of.get(k) || [], (step) => [...list(step?.show), ...(isKey(step?.weigh) ? [step.weigh] : [])]),
      at = placeIn(story, n),
      verdicts = {}
    for (const step of steps.slice(0, at))
      if (keys.includes(String(step?.weigh)) && Object.hasOwn(VERDICTS, step.as)) verdicts[step.weigh] = step.as
    const { on, now } = story[at]
    // What has since been struck, or lost its support, does not go on to hold. It may still be open or weak.
    for (const [k, verdict] of Object.entries(verdicts))
      if (verdict === 'holds' && standing(parts, k, on) !== 'whole') delete verdicts[k]
    return {
      on: keys.filter((k) => on.has(k)),
      now: keys.filter((k) => now.has(k)),
      stands: Object.fromEntries(keys.filter((k) => on.has(k)).map((k) => [k, standing(parts, k, on)])),
      verdicts,
    }
  }

  // The claim lies on top like a slab, and everything that belongs to it stands below. A part has its own
  // parts under it in one or more columns, or in one column beside it. What holds something up is tied to it
  // from below, along the left side of a pile, or from the side. What speaks against a part runs up on the right
  // and across above it, to where the link of that part is. So the two never meet. In the layout, "strikes"
  // means every such part, whether it refutes or only weakens: both need the same room.
  const SHIFT = 40, // the room beside a pile for the links that run along it
    GUTTER = 62, // between a part and a column beside it
    BETWEEN = 30, // columns under a part
    STRIKE = 44, // above a part that is attacked: room for the mark
    TIE = 26 // how far below the top of a part a link begins at its side

  // From large letters to small ones. In the small ones the role stands in front of the words, on the same line.
  const CARDS = [
    { size: 32, head: 36, rim: 28 },
    { size: 30, head: 34, rim: 26 },
    { size: 28, head: 32, rim: 26 },
    { size: 28, head: 0, rim: 24 },
    { size: 26, head: 0, rim: 22 },
    { size: SMALLEST, head: 0, rim: 20 },
    { size: SMALLEST, head: 0, rim: 16, line: 1.15 },
  ]

  /** Every way to put `n` things into columns, in order: [[3], [1, 2], …]. The last column holds at least `last`. */
  const columnsOf = (n, last = 1) => {
    if (!n) return [[]]
    const ways = []
    for (let size = 1; size <= n; size++) for (const rest of columnsOf(n - size)) ways.push([size, ...rest])
    return ways.filter((way) => way.at(-1) >= last)
  }

  /** Where the claim and its parts stand, for the whole scene. */
  function argumentLayout(scene) {
    const { claim, parts } = argumentParts(scene),
      weighed = new Set(list(scene?.steps).map((step) => String(step?.weigh))),
      strikes = (part) => !!ROLES[part.role].against,
      kids = new Map([claim, ...parts].map(({ k }) => [k, parts.filter((part) => part.of === k)])),
      attacked = (k) => kids.get(k).some(strikes)
    let plan = null
    // Where many parts hang on each other, the longest texts are too long even in the smallest letters. Then they
    // are cut, no more than needed, and the page keeps them whole as a hint.
    for (const longest of [Infinity, 60, 52, 44, 37, 30, 16])
      for (const style of CARDS)
        // Cards with only a few letters on a line read badly, so they are taken only when nothing else fits.
        for (const thin of [16, 0]) if ((plan ??= arrange(style, longest, thin))) return { ...plan, claim, parts, style, weighed }

    function arrange(style, longest, thin) {
      const { size } = style,
        line = Math.round(size * (style.line || 1.22)),
        top = 26,
        bottom = H - 52, // under it stands what the learner can do
        slab = slabOf(),
        room = bottom - top - slab.h - 40 // at least so much is between the claim and what belongs to it
      // Words that are too many for these letters need no further search.
      const area = sum(parts.map((part) => (leadOf(part) + ems(saidBy(part))) * size * line + 200 * style.rim))
      if (area > room * (W - 2 * EDGE)) return null
      const seen = new Map(),
        made = grow(claim.k, W - 2 * EDGE),
        // Where a part right under the claim is attacked, the mark and the head of the arrow need room there.
        zone = made.boxes.some((box) => box.gap === 0 && attacked(box.k)) ? 54 : 40
      if (made.h + zone - 40 > room) return null

      // What is left over goes between the claim and what holds it up first, and the rest around both.
      const spare = room + 40 - zone - made.h,
        more = parts.length ? Math.min(44, spare * 0.35) : 0,
        y = top + (spare - more) / 2,
        boxes = new Map([[claim.k, { ...slab, x: EDGE, y, w: W - 2 * EDGE }]])
      for (const box of made.boxes) {
        const part = parts.find(({ k }) => k === box.k)
        const lines = filled(part.text, linesOf(part, box.w).length, (words) => linesOf({ ...part, text: words }, box.w, Infinity))
        boxes.set(box.k, { ...box, lines, lead: leadOf(part), x: box.x + EDGE, y: box.y + y + slab.h + zone + more, gap: box.gap || zone + more })
      }
      return { boxes, links: linksOf(boxes) }

      /** A text that is not longer than `most`, and ends with a whole word. */
      function cut(words, most = longest) {
        return words.length > most ? words.slice(0, most).replace(/\s+\S*$/, '') + '…' : words
      }
      /** The lines of a text with as many of its words as `rows` lines have room for. `written` breaks it into lines. */
      function filled(words, rows, written) {
        const whole = written(words)
        if (whole.length <= rows) return whole
        let fits = 0,
          over = words.length
        while (over - fits > 1) {
          const middle = Math.floor((fits + over) / 2)
          if (written(cut(words, middle)).length <= rows) fits = middle
          else over = middle
        }
        return written(cut(words, fits))
      }
      /** The claim: its name on the left, its words in the largest letters that need two lines, and a place for the verdict. */
      function slabOf() {
        const judged = weighed.has(claim.k)
        for (const large of [42, 38, 34, 32, 30, 28]) {
          // The claim is larger than what belongs to it, but never so large that there is no room for that.
          if (large > size + 10 && large > 32) continue
          const written = (words) => even(words, (W - 2 * EDGE - 250) / large),
            whole = written(claim.text).length,
            // The verdict stands under the name, or at the end when there is only one line.
            beside = whole < 2 && ems(claim.text) * large < W - 2 * EDGE - 250 - (judged ? 150 : 0)
          if (large > 28 && (whole > 2 || (whole < 2 && !beside))) continue
          // A claim that needs more than two lines in the smallest letters loses its end only if that gives room.
          const lines = filled(claim.text, longest < Infinity ? 2 : 4, written),
            words = Math.max(1, lines.length) * Math.round(large * 1.2)
          return { k: claim.k, lines, size: large, beside, h: Math.max(words, judged && !beside ? 70 : 0) + 28 }
        }
      }
      /** What a part says and who says it. The name stays on one line if it can. */
      function saidBy(part, room = Infinity, most = longest) {
        // A name stays in one piece if a line has room for it, and its dash stays with it in any case.
        const by = part.by && '—\u00a0' + part.by.replaceAll(' ', '\u00a0')
        return [cut(part.text, most), ems(by) > room ? '—\u00a0' + part.by : by].filter(Boolean).join(' ')
      }
      /** How much of the first line the role takes where it has no line of its own: its icon and its word. */
      function leadOf(part) {
        return style.head ? 0 : ems(ROLES[part.role].word) * 1.03 + 1.45
      }
      function linesOf(part, w, most) {
        const room = (w - 38) / size
        return wrap(saidBy(part, room, most), room, leadOf(part))
      }
      /** How high a part is at this width. Where its name would touch the edge of the card, it cannot stand. */
      function highOf(part, w) {
        if (style.head && w < (1.26 + ems(ROLES[part.role].word) * 1.06) * size + 38) return Infinity
        return Math.max(1, linesOf(part, w).length) * line + style.head + style.rim + (weighed.has(part.k) ? 34 : 0)
      }
      /** How much narrower a part is than its column, because strikes run up on its right. */
      function narrower(k) {
        return k === claim.k ? 0 : sum(kids.get(k).filter(strikes).map((part) => SHIFT + narrower(part.k)))
      }

      /**
       * A part with everything that belongs to it, in the arrangement that is the least high. `boxes` are counted
       * from its own corner, and `lift` says that a strike needs room above it.
       */
      function grow(k, w, isBeside) {
        w = Math.floor(w / 6) * 6
        const id = [k, w, isBeside].join(' ')
        if (!seen.has(id)) seen.set(id, grown(k, w, isBeside))
        return seen.get(id)
      }
      function grown(k, w, isBeside) {
        const part = parts.find((one) => one.k === k),
          // What strikes stands last, so that it can stand in the last column. Only the claim takes it in any.
          own = part ? [...kids.get(k).filter((one) => !strikes(one)), ...kids.get(k).filter(strikes)] : kids.get(k),
          least = part ? kids.get(k).filter(strikes).length : 0
        const card = (x, width) => (part ? [{ k, x, y: 0, w: width, h: highOf(part, width) }] : []),
          narrow = (width) => (part ? thin * limit(10 - (width - 38) / size, 0, 9) : 0)
        let best = { h: Infinity, cost: Infinity, boxes: [] }
        const offer = (plan) => {
          if (plan.cost < best.cost) best = plan
        }

        // Under it, in one or more columns.
        const width = w - (part ? narrower(k) : 0)
        if (width >= 190) {
          const boxes = card(0, width),
            head = most(boxes.map((box) => box.h))
          if (!own.length) return { h: head, cost: head + narrow(width), boxes }
          for (const way of columnsOf(own.length, least)) {
            let from = 0
            const columns = share(way.map((n) => own.slice(from, (from += n))), w, !part)
            if (!columns) continue
            const h = head + Math.max(...columns.map((column) => column.h)),
              // The parts of a claim are easiest to compare side by side.
              piled = part ? 0 : 30 * (own.length - way.length),
              cost = narrow(width) + piled + most(columns.map((column) => column.cost - column.h))
            let x = 0
            const all = [...boxes]
            for (const column of columns) {
              for (const box of column.boxes) all.push({ ...box, x: box.x + x, y: box.y + head })
              x += column.w + BETWEEN
            }
            offer({ h, cost: h + cost, boxes: all })
          }
        }
        // Beside it, in one column. What strikes is on top there, where it has a free way up.
        if (part && own.length)
          for (const share of [0.34, 0.4, 0.46, 0.52, 0.6]) {
            const first = Math.round((w - GUTTER) * share),
              second = w - GUTTER - first
            if (first < 190 || second < 190) continue
            const pile = beside([...own].reverse().sort((a, b) => !!strikes(b) - !!strikes(a)), second)
            if (pile.h === Infinity) continue
            const [box] = card(0, first),
              h = Math.max(box.h, pile.h)
            // The link of a part that strikes runs up on its right, so there the column stands on the left.
            const turned = strikes(part) && part.of !== claim.k && !isBeside
            if (turned) box.x = w - first
            const around = pile.boxes.map((one) => (turned ? { ...one, x: second - one.x - one.w, turned: !one.turned } : { ...one, x: one.x + first + GUTTER }))
            offer({ h, cost: h + 12 + Math.max(narrow(first), pile.cost), boxes: [box, ...around], lift: pile.lift })
          }
        return best
      }
      /** Parts under each other in a column beside the part that they belong to. */
      function beside(group, w) {
        const boxes = []
        let y = 0,
          cost = 0,
          lift = false
        group.forEach((part, i) => {
          const made = grow(part.k, w, true),
            gap = attacked(part.k) || made.lift ? STRIKE : 16
          cost = Math.max(cost, made.cost - made.h)
          if (i) y += gap
          else lift = gap === STRIKE
          for (const box of made.boxes) boxes.push({ ...box, y: box.y + y, ...(box.k === part.k && { by: 'beside', gap }) })
          y += made.h
        })
        return { h: y, cost, boxes, lift }
      }
      /** Columns that are about equally high: who has more to say gets more of the width. */
      function share(groups, w, first) {
        const width = w - (groups.length - 1) * BETWEEN,
          least = Math.min(200, width / groups.length),
          words = (part) => part.text.length + part.by.length + 24 + sum(kids.get(part.k).map(words))
        if (least < 190) return null
        let weights = groups.map((group) => sum(group.map(words))),
          best = null
        for (let round = 0; round < (groups.length > 1 ? 4 : 1); round++) {
          const total = sum(weights),
            wide = weights.map((weight) => Math.max(least, (width * weight) / total)),
            over = sum(wide) - width,
            loose = sum(wide.map((w) => w - least)) || 1,
            columns = groups.map((group, i) => pile(group, wide[i] - (over * (wide[i] - least)) / loose, first)),
            cost = Math.max(...columns.map((column) => column.cost))
          if (cost < Infinity && (!best || cost < best.cost)) best = { cost, columns }
          const middle = sum(columns.map((column) => Math.min(column.h, 2000))) / columns.length
          weights = columns.map((column) => column.w * Math.sqrt(Math.min(column.h, 2000) / middle))
        }
        return best?.columns
      }
      /** One column under a part: its parts under each other, with room for their links. `first` is right under the claim. */
      function pile(group, w, first) {
        // What strikes stands last, so that it has a free way up. Alone under the claim it needs none. Links along
        // the left side share a line. Only the last one has a piece for itself, where a strike can cut it alone.
        const isAlone = first && group.length < 2,
          isHold = (part) => isAlone || !strikes(part),
          rank = (part) => (!isHold(part) ? 2 : attacked(part.k) ? 1 : 0),
          ordered = [...group].sort((a, b) => rank(a) - rank(b)),
          holds = ordered.filter(isHold),
          along = holds.length > 1, // their links run along the left side, or else one comes from the top
          rooms = new Map(),
          boxes = []
        // From the last one up, because every strike needs a way up on the right of all that stands above it.
        let right = w
        for (const part of ordered.toReversed())
          if (!isHold(part)) {
            rooms.set(part, right)
            right -= narrower(part.k) + SHIFT
          }
        let y = 0,
          // A strike that cuts the line of others as well says too much, so that is the last resort.
          cost = 200 * Math.max(0, holds.filter((part) => attacked(part.k)).length - 1)
        ordered.forEach((part, i) => {
          const held = isHold(part),
            x = held && along ? SHIFT : 0,
            made = grow(part.k, (rooms.get(part) ?? right) - x)
          cost = Math.max(cost, made.cost - made.h)
          // Right under the claim all columns begin at the same height, with the room that the claim leaves.
          const gap = first && !i ? 0 : attacked(part.k) || made.lift ? STRIKE : held && !along ? 32 : 16
          y += gap
          for (const box of made.boxes) boxes.push({ ...box, x: box.x + x, y: box.y + y, ...(box.k === part.k && { gap, by: !held ? 'right' : along ? 'left' : 'top' }) })
          y += made.h
        })
        return { w, h: y, cost: y + cost, boxes }
      }
    }

    /**
     * The link of every part, as the corners of its way, and the place where a strike cuts it. What holds ends
     * at the part that it holds, and what strikes ends at the place where it cuts.
     */
    function linksOf(boxes) {
      const links = new Map(),
        // Counted from the left of a box, or from its right when its column is turned around.
        from = (box, x) => (box.turned ? box.x + box.w - x : box.x + x),
        foot = (box) => box.y + box.h
      for (const part of parts) {
        const box = boxes.get(part.k),
          goal = boxes.get(part.of),
          above = box.y - box.gap * 0.45,
          tie = box.y + TIE
        let points, cut
        if (box.by === 'beside') {
          const at = limit(tie, goal.y + TIE, foot(goal) - 18)
          points = [[from(box, 0), tie], [from(box, -38), tie], [from(box, -38), at], [from(box, -GUTTER), at]]
          cut = [from(box, -19), tie]
        } else if (box.by === 'left') {
          const x = from(box, -SHIFT / 2)
          points = [[from(box, 0), tie], [x, tie], [x, foot(goal)]]
          cut = [x, above]
        } else {
          const x = from(box, box.by === 'top' ? Math.min(box.w / 2, 220) : box.w - SHIFT / 2)
          points = [[x, box.y], [x, foot(goal)]]
          cut = [x, above]
        }
        links.set(part.k, { points, cut, above })
      }
      for (const part of parts) {
        if (!strikes(part)) continue
        const box = boxes.get(part.k),
          link = links.get(part.k),
          [start, next] = link.points
        if (part.of === claim.k) {
          // The claim has no link, so the mark stands at its lower edge.
          link.points = [start, [start[0], foot(boxes.get(claim.k)) + 17]]
          continue
        }
        const goal = boxes.get(part.of),
          { cut, above } = links.get(part.of)
        if (goal.by === 'beside' && box.by === 'beside' && box.turned !== goal.turned)
          // Both stand at the gap in which the link of the goal begins.
          link.points = [start, next, [next[0], cut[1]], cut]
        else if (goal.by === 'beside' && box.by !== 'beside' && Math.abs(from(goal, 0) - (goal.turned ? box.x + box.w : box.x)) < 1) {
          // Right under the goal: along its side, where its link begins.
          const side = goal.turned ? box.x + box.w : box.x
          link.points = [[side, box.y + TIE], [cut[0], box.y + TIE], cut]
          link.cut = [cut[0], box.y - box.gap * 0.45]
        } else {
          // Up to the height above the part that is attacked, across, and down if the link of that leaves from its side.
          const x = next[0]
          link.points = [start, ...(box.by === 'beside' ? [next] : []), [x, above], [cut[0], above], ...(cut[1] === above ? [] : [cut])]
        }
      }
      // A weakened objection keeps its sign, and so does the reply that ends right beside it. The sign of the
      // reply then stands a little back on its own line.
      for (const part of parts) {
        const goal = strikes(part) && parts.find(({ k }) => k === part.of)
        if (goal && strikes(goal)) links.get(part.k).mark = apartFrom(links.get(goal.k).points.at(-1), links.get(part.k).points)
      }
      return links
    }
  }

  /** A way along these corners, with the corners rounded: what an SVG path needs, and about how long it is. */
  function wayOf(points) {
    const far = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]),
      toward = (a, b, by) => [mix(a[0], b[0], by / far(a, b)), mix(a[1], b[1], by / far(a, b))],
      at = ([x, y]) => round(x) + ' ' + round(y)
    points = points.filter((point, i) => !i || far(point, points[i - 1]) > 0.5)
    let d = 'M' + at(points[0])
    for (let i = 1; i < points.length; i++) {
      const [last, here, next] = [points[i - 1], points[i], points[i + 1]],
        r = next && Math.min(14, far(last, here) / 2, far(here, next) / 2)
      d += next ? 'L' + at(toward(here, last, r)) + 'Q' + at(here) + ' ' + at(toward(here, next, r)) : 'L' + at(here)
    }
    const [before, end] = points.slice(-2)
    return { d, length: sum(points.slice(1).map((point, i) => far(points[i], point))), tip: { x: end[0], y: end[1], angle: Math.atan2(end[1] - before[1], end[0] - before[0]) } }
  }
  /** The place nearest to the end of a way, going back along it, where a sign does not touch one at `other`. */
  function apartFrom([ox, oy], points) {
    for (let i = points.length - 1; i > 0; i--) {
      const [[x, y], [a, b]] = [points[i], points[i - 1]],
        long = Math.hypot(a - x, b - y)
      for (let gone = 0; gone <= long; gone += 2) {
        const spot = [mix(x, a, gone / (long || 1)), mix(y, b, gone / (long || 1))]
        if (Math.hypot(spot[0] - ox, spot[1] - oy) >= 34) return spot
      }
    }
    return points.at(-1)
  }
  /** The corners of a way up to a place on it, and from there on. */
  function partedAt([x, y], points) {
    const between = (v, a, b) => v >= Math.min(a, b) - 0.5 && v <= Math.max(a, b) + 0.5,
      i = points.findIndex((a, n) => points[n + 1] && between(x, a[0], points[n + 1][0]) && between(y, a[1], points[n + 1][1]))
    return i < 0 ? [points] : [[...points.slice(0, i + 1), [x, y]], [[x, y], ...points.slice(i + 1)]]
  }
  /** The dashes of a line of which so much is drawn. */
  const dashes = (length, drawn) => {
    const all = []
    for (let at = 0; at < drawn - 0.5; at += 20) all.push(round(Math.min(12, drawn - at)), 8)
    return [...(all.length ? all.slice(0, -1) : [0]), Math.ceil(length) + 20].join(' ')
  }

  function icon(d) {
    const svg = shape('svg', { class: 'sc-argue-icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' })
    svg.append(shape('path', { d }))
    return svg
  }

  /** What is left of the claim after the learner took something away, in one sentence. */
  function verdictWithout({ claim, parts }, on, off) {
    const stands = (k) => standing(parts, k, on, off),
      own = parts.filter((part) => part.of === claim.k && on.has(part.k)),
      props = own.filter(({ role }) => role === 'reason' || role === 'evidence'),
      holding = props.filter((part) => stands(part.k) === 'whole')
    if (stands(claim.k) === 'cut') return 'An objection stands against the claim, and nobody answers it.'
    if (own.some((part) => part.role === 'assumption' && stands(part.k) !== 'whole')) return 'The claim needs what it assumes. Without that it does not hold.'
    if (!holding.length) return props.length ? 'Nothing holds the claim up now.' : 'The claim stands alone here.'
    const what = props.every(({ role }) => role === 'reason') ? 'reason' : 'support',
      all = holding.length === props.length
    if (props.length === 1) return 'The claim still stands on its only ' + what + '.'
    return 'The claim still stands on ' + (!all ? holding.length + ' of ' + props.length : props.length === 2 ? 'both' : 'all ' + props.length) + ' ' + what + 's.'
  }

  function drawArgument(view, scene) {
    const plan = argumentLayout(scene),
      { claim, parts, style } = plan,
      lines = lineLayer(view),
      line = Math.round(style.size * (style.line || 1.22)),
      off = new Set(), // what the learner took away, until the next step
      things = new Map()
    view.interactive = true
    view.stage.setAttribute('role', 'group')
    view.stage.setAttribute('aria-label', text(scene.title) || 'An argument')

    // The claim.
    const slab = plan.boxes.get(claim.k),
      top = place(make('div', 'sc-argue-claim'), slab),
      name = make('div', 'sc-argue-head'),
      words = block('sc-argue-words', slab.lines),
      judged = make('div', 'sc-argue-verdict')
    words.style.fontSize = slab.size + 'px'
    words.style.lineHeight = Math.round(slab.size * 1.2) + 'px'
    if (slab.lines.join(' ').includes('…')) top.title = claim.text
    name.append(icon(CLAIM_ICON), make('span', '', 'Claim'))
    const left = make('div', 'sc-argue-left')
    left.append(name)
    ;(slab.beside ? top : left).append(judged)
    top.prepend(left, words)
    view.stage.append(top)
    things.set(claim.k, { card: top, judged })

    // The parts, in the order in which the argument reads: each one before what belongs to it.
    const inOrder = (k) => parts.filter((part) => part.of === k).flatMap((part) => [part, ...inOrder(part.k)])
    for (const part of inOrder(claim.k)) {
      const { word, tone, against } = ROLES[part.role],
        box = plan.boxes.get(part.k),
        link = plan.links.get(part.k),
        card = place(make('button', 'sc-argue-part sc-tone' + tone + (style.head ? '' : ' sc-argue-run')), box),
        head = make('span', 'sc-argue-head'),
        words = block('sc-argue-words', box.lines),
        judged = make('span', 'sc-argue-verdict'),
        group = shape('g', { class: 'sc-argue-link sc-tone' + tone + (against ? ' sc-argue-against' : '') })
      card.type = 'button'
      card.style.fontSize = style.size + 'px'
      card.style.lineHeight = line + 'px'
      if (style.head) head.style.height = style.head + 'px'
      else words.style.textIndent = round(box.lead) + 'em'
      if (box.lines.join(' ').includes('…')) card.title = part.text
      head.append(icon(ROLES[part.role].icon), make('span', '', word))
      card.append(...(style.head ? [head, words] : [words]), ...(plan.weighed.has(part.k) ? [judged] : []))
      if (!style.head) words.append(head)
      card.addEventListener('click', () => take(part.k))
      view.stage.append(card)

      // A link is drawn in two pieces when something can cut it, so that only what lies behind the cut breaks.
      const struck = parts.some((other) => other.of === part.k && other.strikes),
        pieces = (struck ? partedAt(link.cut, link.points) : [link.points]).map(wayOf).map(({ d, length, tip }, i) => {
          const path = shape('path', { class: i || !struck ? 'sc-argue-far' : 'sc-argue-near', d, pathLength: round(length) })
          group.append(path)
          return { path, length, tip }
        })
      const [x, y] = link.mark || [pieces.at(-1).tip.x, pieces.at(-1).tip.y]
      const badge = 'sc-argue-mark' + (part.strikes ? '' : ' sc-argue-weakens'),
        end = against ? shape('g', { class: badge, transform: 'translate(' + round(x) + ' ' + round(y) + ')' }) : arrowHead(pieces.at(-1).tip)
      // A cross says "refuted", and a "~" says "weakened", as in the verdict "~ weak".
      if (against) end.append(shape('circle', { r: 15 }), shape('path', { d: part.strikes ? 'M-6 -6L6 6M6 -6L-6 6' : 'M-8 2C-5 -4 -2 -4 0 0S5 4 8 -2' }))
      group.append(end)
      things.set(part.k, { card, judged, group, pieces, end, length: sum(pieces.map((piece) => piece.length)), against, strikes: part.strikes })
    }
    // Marks lie on top of the lines that they meet. Where a cross and a "~" share a place, the cross is seen.
    const layer = ({ against, strikes }) => (strikes ? 2 : against ? 1 : 0)
    for (const { group } of [...things.values()].filter(({ group }) => group).sort((a, b) => layer(a) - layer(b))) lines.append(group)

    const told = make('p', 'sc-argue-told')
    told.setAttribute('aria-live', 'polite')
    view.stage.append(told)

    /** Draw so much of a link: 0 is nothing and 1 is all of it. */
    function trace({ pieces, length, against, group, end }, share) {
      let left = share * length
      for (const { path, length } of pieces) {
        const drawn = limit(left, 0, length)
        path.setAttribute('stroke-dasharray', against ? dashes(length, drawn) : round(drawn) + ' ' + Math.ceil(length + 9))
        path.setAttribute('opacity', drawn > 0.5 ? 1 : 0)
        left -= length
      }
      for (const element of [group, end]) element.classList.toggle('sc-argue-on', share >= 1)
    }

    let state = argumentState(scene, -1)
    /** How every part stands, as the classes that the styles know. */
    function settle() {
      const on = new Set(state.on)
      for (const [k, thing] of things) {
        const how = on.has(k) ? standing(parts, k, on, off) : 'whole',
          part = parts.find((one) => one.k === k)
        for (const element of [thing.card, thing.group])
          for (const name of ['off', 'cut', 'bare']) element?.classList.toggle('sc-argue-' + name, how === name)
        // A link to something that was taken away leads nowhere.
        thing.group?.classList.toggle('sc-argue-loose', off.has(part?.of))
        if (part) thing.card.setAttribute('aria-label', heard(part, how, on))
      }
      told.textContent = off.size ? verdictWithout(plan, on, off) : state.on.length > 1 ? 'Click a part to see what stands without it.' : ''
      told.classList.toggle('sc-argue-hint', !off.size)
      // The lesson judged the whole argument, and not what the learner left of it.
      view.stage.classList.toggle('sc-argue-tried', off.size > 0)
    }
    function heard(part, how, on) {
      const goal = parts.find(({ k }) => k === part.of),
        { word, against } = ROLES[part.role],
        about = goal ? 'the ' + ROLES[goal.role].word.toLowerCase() + ' “' + goal.text + '”' : 'the claim',
        weakened = parts.some((other) => other.of === part.k && ROLES[other.role].against && !other.strikes && on.has(other.k) && standing(parts, other.k, on, off) === 'whole'),
        fate = { off: 'Taken away', cut: against ? 'Answered' : 'Cut off by an objection', bare: 'Has lost its support' }[how] || (weakened && 'Weakened, but it still stands'),
        does = against ? (part.strikes ? ' that refutes ' : ' that weakens ') : ' for '
      return [word + does + about + ': ' + part.text, part.by && 'From ' + part.by, fate].filter(Boolean).join('. ')
    }
    function take(k) {
      if (!off.delete(k)) off.add(k)
      settle()
    }

    const shown = new Set()
    view.after = (now, instant, step) => {
      off.clear()
      state = argumentState(scene, step)
      const fresh = [claim.k, ...inOrder(claim.k).map(({ k }) => k)].filter((k) => state.on.includes(k) && !shown.has(k))
      for (const [k, thing] of things) {
        const here = state.on.includes(k) && !fresh.includes(k)
        if (!here) shown.delete(k)
        thing.card.classList.toggle('sc-argue-on', here)
        thing.card.classList.toggle('sc-argue-now', state.now.includes(k))
        thing.group?.classList.toggle('sc-argue-now', state.now.includes(k))
        if (thing.pieces) trace(thing, here ? 1 : 0)
        const verdict = state.verdicts[k]
        thing.judged.textContent = verdict ? VERDICTS[verdict] : ''
        thing.judged.classList.toggle('sc-argue-on', !!verdict)
      }
      // Each new part comes up, and then its link grows toward what it belongs to. What a strike does is seen when
      // it has arrived.
      let clock = 0
      const turns = fresh.map((k) => {
        const thing = things.get(k),
          from = clock,
          draws = thing.pieces ? limit(thing.length * 1.6, 260, 520) : 0
        clock += fresh.length > 2 ? 240 : draws + 200
        return { k, thing, from, draws, to: from + 180 + draws }
      })
      const total = Math.min(1500, most(turns.map(({ to }) => to)))
      const scale = total ? most(turns.map(({ to }) => to)) / total : 1
      if (!fresh.length) settle()
      animate(view, total, instant, (p) => {
        const time = p * total * scale
        for (const { k, thing, from, draws } of turns) {
          if (p < 1 && time < from) continue
          shown.add(k)
          thing.card.classList.add('sc-argue-on')
          if (thing.pieces) trace(thing, p === 1 ? 1 : limit((time - from - 180) / draws, 0, 1))
        }
        if (p === 1) settle()
      })
    }
  }

  // ---- passage: a few sentences of the book, read closely

  // The sheet of paper, the words of the book on it, and the margin for the notes.
  const SHEET = { x: 40, y: 18, w: 1120, h: 584 },
    PRINT = { x: 118, w: 616, top: 54, bottom: 566 },
    MARGIN = { x: 806, w: 316, top: 50, bottom: 570 },
    NOTE_NUMBER = 34 // the room for the number of a note, on its left (the same in scenes-ideas.css)

  /** What can be used of a passage. A mark knows from where to where it goes in the quotation, or -1 if it is not there. */
  function passageParts(scene) {
    const quote = text(scene?.quote)
    const marks = keyed(scene?.marks).slice(0, 5).map((mark) => {
      const words = text(mark.words),
        at = !words ? -1 : Number.isInteger(mark.at) && quote.startsWith(words, mark.at) ? mark.at : quote.indexOf(words)
      return { k: String(mark.k), words, at, end: at < 0 ? -1 : at + words.length, note: text(mark.note) }
    })
    // Two marks or more are told apart by a number, in the order in which their words end.
    if (marks.length > 1) marks.filter(({ at }) => at >= 0).sort((a, b) => a.end - b.end || a.at - b.at).forEach((mark, i) => (mark.n = i + 1))
    return { quote, marks, by: text(scene?.by), page: number(scene?.ref?.p, 0) }
  }

  /** What is marked after step n, and which marks the step is about. */
  function passageState(scene, n) {
    const keys = passageParts(scene).marks.map(({ k }) => k),
      story = storyOf(scene, keys),
      { on, now } = story[placeIn(story, n)]
    return { on: keys.filter((k) => on.has(k)), now: keys.filter((k) => now.has(k)) }
  }

  /**
   * The notes in the margin: each as near to its words as the others allow. `spots` says for every mark where its
   * words end, {x, y}, if they are in the quotation. Returns {together, place}. When there are too many words
   * for all notes at once, `together` is false, and each step shows only its own. `place` takes the marks whose
   * notes are there at the same time and gives a map of {lines, size, y, h}.
   */
  function passageLayout(marks, spots, bottom = MARGIN.bottom) {
    const GAP = 18,
      GUTTER = marks.length > 1 ? NOTE_NUMBER : 0,
      room = bottom - MARGIN.top,
      written = (size, some) =>
        some.map((mark) => {
          const lines = even(mark.note, (MARGIN.w - 4 - GUTTER) / size)
          return { ...mark, size, lines, h: Math.max(1, lines.length) * Math.round(size * 1.26) }
        }),
      fits = (notes) => sum(notes.map(({ h }) => h)) + GAP * (notes.length - 1) <= room,
      size = [28, 26, SMALLEST].find((size) => fits(written(size, marks)))
    if (size) return { together: true, place: () => stack(written(size, marks)) }
    const sizeFor = (some) => [28, 26].find((size) => fits(written(size, some))) || SMALLEST
    return { together: false, place: (some) => stack(written(sizeFor(some), some)) }

    function stack(notes) {
      // In the order of the words, as far as there is room.
      const order = notes.sort((a, b) => (spots.get(a.k)?.y ?? 0) - (spots.get(b.k)?.y ?? 0) || (spots.get(a.k)?.x ?? 0) - (spots.get(b.k)?.x ?? 0))
      while (!fits(order)) order.pop()
      let y = MARGIN.top
      for (const note of order) {
        const wanted = spots.get(note.k) ? spots.get(note.k).y - note.h / 2 : y
        note.y = Math.max(y, wanted)
        y = note.y + note.h + GAP
      }
      // What went too far down comes back up and pushes the others.
      let end = bottom
      for (const note of [...order].reverse()) {
        note.y = Math.min(note.y, end - note.h)
        end = note.y - GAP
      }
      return new Map(order.map((note) => [note.k, note]))
    }
  }

  /** One stroke of a pen under a line of words. It is never quite straight, but the same each time. */
  function penStroke({ x0, x1, y }, seed) {
    const w = x1 - x0,
      bend = [1.9, -1.4, 1.2, -2.1, 1.6][seed % 5],
      rise = [-1.6, 0.8, -0.9][seed % 3],
      at = (share, off) => round(x0 - 3 + (w + 7) * share) + ' ' + round(y + off)
    return {
      d: 'M' + at(0, 1) + 'C' + at(0.16, 1 + bend) + ' ' + at(0.34, -bend) + ' ' + at(0.52, rise * 0.4) + 'S' + at(0.86, bend) + ' ' + at(1, rise),
      length: w + 8,
      end: { x: x1 + 4, y: y + rise },
    }
  }
  /** The thin line from the end of a stroke to its note: below the words that still follow, and then across the margin. */
  function penLeader(from, band, note) {
    const edge = PRINT.x + PRINT.w + 12,
      to = MARGIN.x - 16,
      goal = limit(band, note.y + 10, note.y + note.h - 10),
      turn = Math.min(from.x + 26, edge),
      at = (x, y) => round(x) + ' ' + round(y)
    return {
      d: 'M' + at(from.x, from.y) + 'Q' + at(from.x + 9, band) + ' ' + at(turn, band) + 'L' + at(edge, band) + 'C' + at(mix(edge, to, 0.5), band) + ' ' + at(mix(edge, to, 0.45), goal) + ' ' + at(to, goal),
      length: to - from.x + Math.abs(goal - band) * 0.7 + 6,
    }
  }

  /** A passage in words: the quotation itself, and then what was marked in it and why. */
  const heardPassage = ({ quote, by, marks }, state) => [
    '“' + quote.replace(/\s+/g, ' ') + '”' + (by && ', ' + by),
    ...marks.filter(({ k }) => state.on.includes(k)).map(({ words, note }) => 'Marked: “' + words.replace(/\s+/g, ' ') + '”' + (note && ': ' + note)),
  ]

  function drawPassage(view, scene) {
    const parts = passageParts(scene),
      { quote, marks } = parts
    view.stage.append(place(make('div', 'sc-read-sheet'), SHEET))
    const lines = lineLayer(view),
      print = place(make('div', 'sc-read-print'), PRINT),
      pieces = [],
      signs = new Map() // the number at the end of the words of each mark
    // The quotation is cut where a mark begins or ends, so that each piece can have a look of its own.
    const edges = [...new Set(marks.flatMap(({ at, end }) => (at < 0 ? [] : [at, end])))].sort((a, b) => a - b)
    let start = 0
    for (const paragraph of quote.split('\n')) {
      const line = make('p', 'sc-read-paragraph'),
        end = start + paragraph.length,
        cuts = [start, ...edges.filter((edge) => edge > start && edge < end), end]
      for (let i = 1; i < cuts.length; i++) {
        const [from, to] = [cuts[i - 1], cuts[i]],
          element = make('span', 'sc-read-piece', quote.slice(from, to))
        pieces.push({ element, keys: marks.filter((mark) => mark.at <= from && mark.end >= to && to > from).map(({ k }) => k) })
        line.append(element)
        // The style writes the number, so the words of the paragraph stay the words of the book.
        for (const mark of marks.filter((one) => one.n && one.end === to && to > from)) {
          const sign = make('span', 'sc-read-num')
          sign.setAttribute('data-n', mark.n)
          sign.setAttribute('aria-hidden', 'true')
          signs.set(mark.k, sign)
          line.append(sign)
        }
      }
      print.append(line)
      start = end + 1
    }
    if (parts.by) print.append(make('p', 'sc-read-by', '— ' + parts.by))
    view.stage.append(print)
    if (parts.page > 0) view.stage.append(make('div', 'sc-read-folio', 'page ' + parts.page))

    const things = new Map()
    for (const { k } of marks) {
      const note = make('div', 'sc-read-note'),
        group = shape('g', { class: 'sc-read-pen' })
      const n = marks.find((mark) => mark.k === k).n
      if (n) {
        note.setAttribute('data-n', n)
        note.classList.add('sc-read-numbered')
      }
      view.stage.append(note)
      lines.append(group)
      things.set(k, { note, group, strokes: [], leader: null, end: null })
    }

    let plan = passageLayout(marks, new Map()),
      size = 32,
      state = null
    // The words are set in the largest letters that leave them on the sheet. Only the page knows where its lines
    // break, so the strokes are made when that is settled.
    view.fit.push(() => {
      for (size of [44, 40, 37, 34, 32, 30, 28, 26]) {
        print.style.fontSize = size + 'px'
        if (print.offsetHeight <= PRINT.bottom - PRINT.top) break
      }
      print.style.top = round(limit((SHEET.y * 2 + SHEET.h - print.offsetHeight) / 2, PRINT.top, 190)) + 'px'
      const stage = view.stage.getBoundingClientRect(),
        scale = stage.width / W || 1,
        spots = new Map()
      marks.forEach(({ k }, i) => {
        const rows = []
        for (const { element, keys } of pieces) {
          if (!keys.includes(k)) continue
          for (const box of element.getClientRects?.() || []) {
            const row = { x0: (box.left - stage.left) / scale, x1: (box.right - stage.left) / scale, y: (box.bottom - stage.top) / scale - size * 0.1 }
            if (row.x1 - row.x0 < 2) continue
            const same = rows.find((other) => Math.abs(other.y - row.y) < size / 2)
            if (same) Object.assign(same, { x0: Math.min(same.x0, row.x0), x1: Math.max(same.x1, row.x1) })
            else rows.push(row)
          }
        }
        const thing = things.get(k)
        thing.strokes = rows.map((row, n) => {
          const { d, length, end } = penStroke(row, i * 2 + n)
          const path = shape('path', { class: 'sc-read-stroke', d, pathLength: round(length) })
          thing.group.append(path)
          thing.end = { ...end, line: row.y }
          return { path, length }
        })
        if (thing.end) spots.set(k, thing.end)
      })
      plan = passageLayout(marks, spots, parts.page > 0 ? MARGIN.bottom - 34 : MARGIN.bottom)
      if (state) show(state, true)
    })

    /** Draw so much of some lines, one after the other: 0 is nothing and 1 is all of them. */
    function trace(strokes, share) {
      let left = share * sum(strokes.map(({ length }) => length))
      for (const { path, length } of strokes) {
        const drawn = limit(left, 0, length)
        path.setAttribute('stroke-dasharray', round(drawn) + ' ' + Math.ceil(length + 9))
        path.setAttribute('opacity', drawn > 0.5 ? 1 : 0)
        left -= length
      }
    }

    const shown = new Set()
    function show(next, instant) {
      state = next
      const about = (k) => state.now.includes(k),
        fresh = state.on.filter((k) => !shown.has(k)),
        // Where there is no room for all notes, only those of this step stand in the margin.
        noted = marks.filter(({ k }) => state.on.includes(k) && (plan.together || about(k))),
        notes = plan.place(plan.together ? marks : noted)
      for (const { element, keys } of pieces)
        element.classList.toggle('sc-read-now', keys.some(about) && !fresh.some((k) => keys.includes(k)))
      print.classList.toggle('sc-read-dim', state.now.length > 0)
      for (const [k, thing] of things) {
        const here = state.on.includes(k) && !fresh.includes(k),
          note = notes.get(k),
          stands = !!note && noted.some((mark) => mark.k === k)
        if (!here) shown.delete(k)
        thing.leader?.path.remove()
        thing.leader = null
        // A line to every note would run over the others. Only the marks of this step have one.
        if (stands && thing.end && about(k)) {
          // Two leaders on the same line of print run side by side.
          const same = marks.filter((mark) => about(mark.k) && Math.abs((things.get(mark.k).end?.line ?? -99) - thing.end.line) < size / 2),
            order = same.sort((a, b) => things.get(a.k).end.x - things.get(b.k).end.x).findIndex((mark) => mark.k === k),
            { d, length } = penLeader(thing.end, thing.end.line + size * 0.24 + (order - (same.length - 1) / 2) * 4, note)
          thing.leader = { path: shape('path', { class: 'sc-read-leader', d, pathLength: round(length) }), length }
          thing.group.append(thing.leader.path)
          trace([thing.leader], here ? 1 : 0)
        }
        trace(thing.strokes, here ? 1 : 0)
        if (stands) {
          thing.note.textContent = note.lines.join('\n')
          thing.note.style.fontSize = note.size + 'px'
          place(thing.note, { x: MARGIN.x, y: note.y, w: MARGIN.w, h: note.h })
        }
        for (const element of [thing.note, thing.group]) element.classList.toggle('sc-read-now', about(k))
        thing.note.classList.toggle('sc-read-on', here && stands)
        signs.get(k)?.classList.toggle('sc-read-on', here)
        signs.get(k)?.classList.toggle('sc-read-now', about(k))
      }
      say(view, heardPassage(parts, state))

      // First the pen runs under the words, then out to the margin, and then the note is there.
      let clock = 0
      const turns = fresh.map((k) => {
        const thing = things.get(k),
          under = thing.strokes.length ? limit(sum(thing.strokes.map(({ length }) => length)) * 0.9, 260, 700) : 0,
          out = thing.leader ? 280 : 0,
          from = clock
        clock += under + out + 80
        return { k, thing, from, under, out }
      })
      const total = Math.min(clock, 1700)
      animate(view, total, instant, (p) => {
        const time = p * clock
        for (const { k, thing, from, under, out } of turns) {
          const share = (start, lasts) => (p === 1 ? 1 : limit((time - start) / (lasts || 1), 0, 1))
          if (p < 1 && time < from) continue
          trace(thing.strokes, share(from, under))
          if (thing.leader) trace([thing.leader], share(from + under, out))
          for (const { element, keys } of pieces) if (keys.includes(k)) element.classList.toggle('sc-read-now', about(k))
          if (share(from + under + out * 0.6, 1) < 1) continue
          shown.add(k)
          thing.note.classList.toggle('sc-read-on', notes.has(k) && noted.some((mark) => mark.k === k))
          signs.get(k)?.classList.add('sc-read-on')
        }
      })
    }
    view.after = (now, instant, step) => show(passageState(scene, step), instant)
  }

  // ---- nest: levels inside levels, and a camera that goes into them

  const STRIP = 42, // the edge of an outer level that stays visible above the inner one: its name stands there
    CRUMB = 26, // the size of that name
    PAD = 24

  function nestParts(scene) {
    return keyed(scene?.levels)
      .slice(0, 5)
      .map(({ k, label, note, also }) => ({ k: String(k), label: text(label), note: text(note), also: list(also).map(text).filter(Boolean).slice(0, 3) }))
  }

  /**
   * Which levels were visited until step n, and in which one the camera is: the one that the step names last. A
   * step that names an outer level goes back out to it. `focus` is -1 before the first step.
   */
  function nestState(scene, n) {
    const keys = nestParts(scene).map(({ k }) => k),
      steps = list(scene?.steps),
      // Nobody gets into an inner level without passing the outer ones.
      story = storyOf(scene, keys, (k) => keys.slice(0, keys.indexOf(k))),
      at = placeIn(story, n)
    let focus = -1
    story.slice(1, at + 1).forEach(({ on }, i) => {
      const named = list(steps[i]?.show).map(String).filter((k) => keys.includes(k))
      focus = named.length ? keys.indexOf(named.at(-1)) : Math.max(focus, 0)
      // Levels that no step named come with the last one, and the camera goes in to them.
      if (i >= steps.length - 1) focus = Math.max(focus, keys.findLastIndex((k) => on.has(k) && !story[i].on.has(k)))
    })
    const { on, now } = story[at]
    return { on: keys.filter((k) => on.has(k)), now: keys.filter((k) => now.has(k)), focus }
  }

  /**
   * Where everything stands. Every level has a `frame`, which it fills while the camera is in it or deeper, and
   * inside the frame of the level around it a `slot`, where it is seen from outside. Both have the same shape, so
   * the camera only has to enlarge. The rest is counted from the corner of the frame that it stands in.
   */
  function nestLayout(scene) {
    const levels = nestParts(scene).map((level, j, all) => {
      const frame = { x: 36 + 14 * j, y: 24 + STRIP * j, w: W - 2 * (36 + 14 * j), h: H - 48 - (STRIP + 12) * j },
        room = frame.w - 2 * PAD,
        last = j === all.length - 1,
        size = Math.min(last ? 60 : 52, room / Math.max(1, ems(level.label) * 1.02)),
        noteSize = [last ? 34 : 30, 28, 26].find((size) => wrap(level.note, room / size).length < 2) || 26,
        lines = even(level.note, room / noteSize),
        words = lines.length * Math.round(noteSize * 1.3),
        high = size * 1.2 + words
      // In the innermost level nothing else follows, so its words stand in the middle.
      return {
        ...level,
        frame,
        title: { size, x: last ? 0 : PAD, y: last ? (frame.h - high) / 2 - 8 : 12 },
        words: { lines, size: noteSize, y: (last ? (frame.h - high) / 2 - 8 : 12) + size * 1.2, h: words, centred: last },
      }
    })
    levels.slice(1).forEach((inner, j) => {
      const outer = levels[j],
        top = outer.words.y + outer.words.h + 18,
        free = outer.frame.h - PAD - top,
        share = Math.min(inner.also.length ? 0.45 : 0.54, free / inner.frame.h),
        w = inner.frame.w * share,
        h = inner.frame.h * share,
        x = (outer.frame.w - w) / 2,
        y = top + (free - h) / 2,
        beside = x - 2 * PAD
      inner.slot = { x, y, w, h }
      inner.door = fitted(inner.label, w - 2 * PAD, h - 20, [40, 36, 32, 28, SMALLEST])
      // What else is there: one on the left, as in a list of them, and one or two on the right. Two are as high
      // together as the level beside them, or higher if their names need it. One alone stands on the right.
      const named = (label, high) => ({ label, ...fitted(label, beside - 24, high - 8, [28, 26, SMALLEST]) }),
        left = inner.also.length > 1 ? 1 : 0,
        right = inner.also.slice(left),
        fits = (high) => right.map((label) => named(label, high)).every(({ size, lines }) => lines.length * size * 1.2 <= high - 8),
        half = [h, free].map((all) => (all - 16) / 2).find(fits) || (free - 16) / 2
      outer.others = inner.also.map((label, i) => {
        const row = i - left, // -1 is the one on the left
          two = row >= 0 && right.length > 1,
          high = two ? half : h,
          middle = y + h / 2 + (two ? (row ? 1 : -1) * (half / 2 + 8) : 0)
        return { ...named(label, high), x: row < 0 ? PAD : x + w + PAD, y: middle - high / 2, w: beside, h: high }
      })
    })
    return { levels }

    /** A label in the largest of these letters with which it stays in its box. */
    function fitted(label, w, h, sizes) {
      const size = sizes.find((size) => ems(longestWord(label)) * size <= w && wrap(label, w / size).length * size * 1.2 <= h) || sizes.at(-1)
      return { size, lines: even(label, w / size) }
    }
    function longestWord(label) {
      return label.split(/\s+/).reduce((a, b) => (ems(b) > ems(a) ? b : a), '')
    }
  }

  /**
   * What the camera sees at `at`: 1 is inside level 1, and 1.5 is half way from there into level 2. Returns the
   * frame of each level as it is then on the stage.
   */
  function nestCamera({ levels }, at) {
    const seen = []
    levels.forEach(({ frame, slot }, j) => {
      if (at >= j) return seen.push({ ...frame, zoom: 1 })
      // Inside its outer level, which may itself still be seen from outside. Going in, each moment enlarges by the
      // same factor, so the way feels even.
      const outer = seen[j - 1],
        grow = frame.w / slot.w,
        zoom = at > j - 1 ? grow ** (at - j + 1) : 1,
        fixed = (axis) => {
          const from = levels[j - 1].frame[axis] + slot[axis]
          return grow > 1.001 ? (from * grow - frame[axis]) / (grow - 1) : from
        },
        on = (axis) =>
          at > j - 1
            ? fixed(axis) + (levels[j - 1].frame[axis] + slot[axis] - fixed(axis)) * zoom
            : outer[axis] + slot[axis] * outer.zoom
      const w = at > j - 1 ? slot.w * zoom : slot.w * outer.zoom
      seen.push({ x: on('x'), y: on('y'), w, h: (w * frame.h) / frame.w, zoom: w / frame.w })
    })
    return seen
  }

  function drawNest(view, scene) {
    const plan = nestLayout(scene),
      { levels } = plan,
      RIM = 3, // the border of a frame, from whose inner edge the page counts
      parts = []
    view.interactive = true
    view.stage.setAttribute('role', 'group')
    view.stage.setAttribute('aria-label', text(scene.title) || 'Levels inside each other')
    let around = view.stage
    levels.forEach((level, j) => {
      const tone = j ? view.tone(level.label, j - 1) : '',
        frame = make('div', 'sc-nest-frame' + tone),
        world = make('div', 'sc-nest-world'),
        words = block('sc-nest-words' + (level.words.centred ? ' sc-nest-centred' : ''), level.words.lines),
        title = make('button', 'sc-nest-title'),
        door = make('button', 'sc-nest-door')
      place(world, { x: -RIM, y: -RIM, w: level.frame.w, h: level.frame.h })
      place(words, { x: PAD, y: level.words.y, w: level.frame.w - 2 * PAD })
      words.style.fontSize = level.words.size + 'px'
      world.append(words)
      const others = (level.others || []).map((other) => {
        const box = place(block('sc-nest-other', other.lines), other)
        box.style.fontSize = other.size + 'px'
        world.append(box)
        return box
      })
      title.type = door.type = 'button'
      title.append(make('span', 'sc-nest-back', '‹'), make('span', '', level.label))
      title.style.fontSize = level.title.size + 'px'
      if (level.words.centred) Object.assign(title.style, { width: level.frame.w + 'px', textAlign: 'center' })
      title.addEventListener('click', () => go(j))
      if (level.door) {
        const name = block('sc-nest-name', level.door.lines)
        name.style.fontSize = level.door.size + 'px'
        door.append(name)
        door.addEventListener('click', () => go(j))
      }
      frame.append(world, title, door)
      around.append(frame)
      parts.push({ frame, world, words, others, title, door })
      around = frame
    })

    let at = 0, // where the camera is
      state = nestState(scene, -1)
    const ramp = (t, from, to) => limit((t - from) / (to - from), 0, 1)
    const fade = (element, share) => {
      element.style.opacity = round(share)
      element.style.visibility = share > 0.01 ? '' : 'hidden'
    }

    /** Everything as the camera sees it from there. */
    function look(from) {
      at = from
      const seen = nestCamera(plan, at)
      levels.forEach((level, j) => {
        const { frame, world, words, others, title, door } = parts[j],
          box = seen[j],
          outer = j ? { x: seen[j - 1].x + RIM, y: seen[j - 1].y + RIM } : { x: 0, y: 0 },
          t = at - j // below 0 the level is seen from outside, and above 0 the camera goes on into the next
        place(frame, { x: box.x - outer.x, y: box.y - outer.y, w: box.w, h: box.h })
        fade(frame, state.focus < 0 ? 0 : j ? ramp(t, -1.55, -1) : 1)
        const inner = levels[j + 1]
        let zoom = box.zoom,
          x = 0,
          y = 0
        if (t > 0 && inner) {
          // The world around the next level grows with it and leaves over the edge of the frame.
          zoom = seen[j + 1].w / inner.slot.w
          x = seen[j + 1].x - box.x - inner.slot.x * zoom
          y = seen[j + 1].y - box.y - inner.slot.y * zoom
        }
        world.style.transform = 'translate(' + round(x) + 'px,' + round(y) + 'px) scale(' + zoom.toFixed(4) + ')'
        fade(world, t <= 0 ? ramp(t, -0.5, 0) : 1 - ramp(t, 0.6, 0.98))
        // The words go first, or they would run through the name while both move.
        fade(words, 1 - ramp(t, 0, 0.12))
        for (const other of others) fade(other, 1 - ramp(t, 0.5, 0.95))
        // The name is large while the camera is here. Later it stands small in the strip above the next level.
        const small = t > 0 ? ramp(t, 0, 0.8) : 0,
          size = mix(box.zoom, CRUMB / level.title.size, small),
          spot = { x: mix(level.title.x * box.zoom, 40, small), y: mix(level.title.y * box.zoom, 6, small) }
        title.style.transform = 'translate(' + round(spot.x - RIM) + 'px,' + round(spot.y - RIM) + 'px) scale(' + size.toFixed(4) + ')'
        fade(title, ramp(t, -0.5, 0))
        title.classList.toggle('sc-nest-crumb', t > 0.5)
        fade(door, 1 - ramp(t, -1, -0.6))
        if (level.slot) door.style.transform = 'scale(' + (box.w / level.slot.w).toFixed(4) + ')'
      })
    }
    function travel(to, instant) {
      const from = at,
        far = Math.abs(to - from)
      // A short look at where one is, and then the way. Two levels at once do not take twice as long.
      animate(view, far ? 500 + 450 * far : 0, instant, (p) => look(mix(from, to, p)))
      levels.forEach((level, j) => {
        const { frame, title, door } = parts[j],
          visited = state.on.includes(level.k)
        frame.classList.toggle('sc-nest-now', j === to && j === state.focus && state.now.includes(level.k))
        title.disabled = j === to
        if (j === to) title.setAttribute('aria-current', 'location')
        else title.removeAttribute('aria-current')
        title.setAttribute('aria-label', j < to ? 'Back out to ' + level.label : level.label)
        // Where the lesson has not been yet, there is nothing to see.
        door.disabled = !visited
        door.setAttribute('aria-label', visited ? 'Into ' + level.label : level.label)
      })
    }
    /** The learner goes somewhere. The next step brings the camera back to the lesson. */
    function go(to) {
      if (state.on.includes(levels[to].k)) travel(to)
    }
    view.after = (now, instant, step) => {
      const first = state.focus < 0
      state = nestState(scene, step)
      // On an empty stage there is nowhere to come from.
      if (first || state.focus < 0) look(Math.max(0, first && state.focus > 0 && !instant ? 0 : state.focus))
      travel(Math.max(0, state.focus), instant)
    }
  }

  Scenes.add('timeline', { elements: ['events', 'links'], draw: drawTimeline })
  Scenes.add('argument', { elements: ['parts'], draw: drawArgument })
  Scenes.add('passage', { elements: ['marks'], draw: drawPassage })
  Scenes.add('nest', { elements: ['levels'], draw: drawNest })
  Object.assign(Scenes, { timelineState, timelineLayout, argumentState, argumentLayout, passageState, passageLayout, nestState, nestLayout, nestCamera })
})()
