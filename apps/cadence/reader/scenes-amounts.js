'use strict'
// Adds pictures of amounts: a system that runs over time (sim), sizes from tiny to huge (scale) and a
// crowd of single cases (dist). Loads after scenes.js, which explains how a kind of scene is added.
//
// Every kind has the same three parts, in this order:
//   1. what the lesson has done after step n, always worked out from its start (Scenes.simState …)
//   2. where everything stands, worked out once for all steps (Scenes.simLayout …)
//   3. the drawing, which moves from what is on the screen to that state
// The first two are plain functions, so tests/js/scenes-amounts.test.js can check them without a page.
// pipeline/scene_amounts.py checks these scenes before they are saved.
;(() => {
  const { list, text, isKey, limit, round, make, shape, place, axis, plain, compact, decimalsOf } = Scenes.kit
  const { widthOf, motion, glide, still, sliderText } = Scenes.kit
  const W = Scenes.width,
    H = Scenes.height,
    EDGE = 48 // nothing but a background comes closer to the edge of the stage

  // ---- What all three kinds need

  /** A number from the scene, which a hand or a model wrote: it may be missing, or a text like "12". */
  function number(value, otherwise) {
    const n = typeof value === 'string' && value.trim() ? Number(value) : value
    return typeof n === 'number' && Number.isFinite(n) ? n : otherwise
  }

  /** An amount that is moving: every digit as long as there is room for them, 36,119, and then 125K. */
  const brief = (n, digits = 0) => (Math.abs(n) < 1e5 ? plain(n, digits) : compact(n))
  /** Whether a unit stands in front of its number, as in $5. */
  const isMoney = (unit) => /^[$€£¥₹]$/.test(unit)

  /** On how many lines a text will stand. Node has no page to measure it on, so this is a close guess. */
  function linesOf(words, size, width) {
    let lines = 1,
      used = 0
    for (const word of text(words).split(/\s+/).filter(Boolean)) {
      const wide = widthOf(word) * size
      if (used && used + wide > width) {
        lines++
        used = 0
      }
      lines += Math.floor(Math.max(0, wide - 1) / width)
      used += wide + 0.27 * size
    }
    return lines
  }

  /**
   * The outline of ● ■ ▲ ◆ around 0 0, all of about the same size. Things that differ in colour differ in
   * shape as well, for people who do not see the colours.
   */
  function mark(i, r) {
    const n = (x) => round(x * r)
    return [
      `M${-r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`,
      `M${n(-0.88)} ${n(-0.88)}H${n(0.88)}V${n(0.88)}H${n(-0.88)}Z`,
      `M0 ${n(-1.22)}L${n(1.16)} ${n(0.8)}H${n(-1.16)}Z`,
      `M0 ${n(-1.26)}L${n(1.26)} 0L0 ${n(1.26)}L${n(-1.26)} 0Z`,
    ][i % 4]
  }
  const CROSS = 'M-10 -10L10 10M10 -10L-10 10'

  /** A thin arrow. It tells a learner who asked for less motion from where a thing has come. */
  function arrow(x1, y1, x2, y2) {
    const angle = Math.atan2(y2 - y1, x2 - x1),
      barb = (turn) =>
        round(x2 - 14 * Math.cos(angle + turn)) + ' ' + round(y2 - 14 * Math.sin(angle + turn)),
      tip = round(x2) + ' ' + round(y2)
    return `M${round(x1)} ${round(y1)}L${tip}M${barb(0.5)}L${tip}L${barb(-0.5)}`
  }

  /**
   * Which of these outlines each thing has: the one that goes with its colour, so that a thing which the
   * lesson comes back to keeps both. Where two would be the same, the second takes the next one.
   */
  function outlinesOf(view, things) {
    const outlines = []
    things.forEach(({ label }, i) => {
      const own = Number(view.tone(label, i).slice(-1)) - 1 // the class ends with the number of the colour
      outlines.push([0, 1, 2, 3].map((n) => (own + n) % 4).find((n) => !outlines.includes(n)) ?? i)
    })
    return outlines
  }

  /** A mark beside a name, as an element of the page. */
  function badge(i, size) {
    const svg = shape('svg', { class: 'sc-badge', viewBox: '-15 -15 30 30', width: size, height: size })
    svg.append(shape('path', { d: mark(i, 11) }))
    return svg
  }

  /** Set attributes only where they change, because a run paints sixty times a second. */
  function set(element, attributes) {
    for (const [name, value] of Object.entries(attributes))
      if (element.getAttribute(name) !== String(value)) element.setAttribute(name, value)
  }
  const say = (element, words) => {
    if (element.textContent !== words) element.textContent = words
  }

  /**
   * Words for people who hear the page. They are read out only after something that the learner did,
   * because while the lesson speaks a second voice would talk over it.
   */
  function listener(view) {
    const spoken = make('div', 'sc-hidden')
    spoken.setAttribute('role', 'status')
    view.stage.append(spoken)
    return (words, aloud) => say(spoken, aloud ? words : '')
  }

  /**
   * A movement in several parts. paint gets the milliseconds since the start, and on a jump, or without
   * movement, only the end. `progress` turns them into how far one part of it is, from 0 to 1.
   *
   * view.finish() goes to the end at once: a learner who takes hold of something does not have to wait.
   */
  function film(view, ms, instant, paint) {
    cancelAnimationFrame(view.frame)
    view.finish = () => {}
    if (instant || still() || !(ms > 0)) return paint(ms)
    view.finish = () => film(view, ms, true, paint)
    let start
    const tick = (moment) => {
      start ??= moment
      if (moment - start >= ms) return view.finish()
      view.frame = requestAnimationFrame(tick)
      paint(moment - start)
    }
    view.frame = requestAnimationFrame(tick)
  }
  const progress = (passed, from, ms) => (ms > 0 ? limit((passed - from) / ms, 0, 1) : Number(passed >= from))
  /** Between a and b, and exactly b at the end, so that a played step ends where a jump goes. */
  const mix = (a, b, part) => a * (1 - part) + b * part

  /** A slider with its name and value above it. It looks like the sliders of a lab. */
  function slider(name, { min, max, step }, onInput) {
    const control = make('label', 'sc-control sc-amount-control'),
      head = make('div', 'sc-control-head'),
      value = make('b'),
      input = make('input')
    head.append(make('span', '', name), value)
    input.type = 'range'
    input.min = min
    input.max = max
    input.step = step
    input.setAttribute('aria-label', name)
    input.addEventListener('input', () => onInput(Number(input.value)))
    control.append(head, input)
    return { control, value, input }
  }

  // ---- sim: what happens

  const MOST_TICKS = 400, // one run has to be worked out between two frames while a slider moves
    TOO_LARGE = 1e12 // a level beyond this is no amount any more, but a run that explodes

  /** The parts of a sim that can be used, with every number in place. */
  function system(scene) {
    const time = scene?.time && typeof scene.time === 'object' ? scene.time : {},
      until = number(time.until, 0) > 0 ? number(time.until) : 1,
      wanted = number(time.step, 0) > 0 ? number(time.step) : until / 100,
      step = until / wanted > MOST_TICKS ? until / MOST_TICKS : wanted,
      ticks = Math.max(1, Math.round(until / step))
    const stocks = list(scene?.stocks)
      .filter((stock) => stock && isKey(stock.k))
      .slice(0, 3)
      .map((stock) => {
        const min = number(stock.min, -Infinity),
          max = Math.max(min, number(stock.max, Infinity))
        return {
          k: String(stock.k),
          label: text(stock.label) || String(stock.k),
          unit: text(stock.unit),
          change: text(stock.change),
          start: number(stock.start) ?? text(stock.start),
          min,
          max,
        }
      })
    const vars = list(scene?.vars)
      .filter((v) => v && isKey(v.k) && number(v.max, 0) > number(v.min, 0))
      .slice(0, 3)
      .map((v) => {
        const min = number(v.min, 0),
          max = number(v.max),
          step = number(v.step, 0) > 0 ? number(v.step) : (max - min) / 100
        return {
          k: String(v.k),
          label: text(v.label) || String(v.k),
          value: limit(number(v.value, min), min, max),
          min,
          max,
          step,
        }
      })
    return { time: { label: text(time.label), step, ticks }, stocks, vars }
  }

  /** The value of a formula of the scene, or NaN when it has none there or cannot be read. */
  function valueOf(expr, names) {
    try {
      return Scenes.evaluate(expr, names)
    } catch {
      return NaN
    }
  }

  /**
   * Run a sim once with these slider values. `levels` holds the level of each stock at every tick, from
   * its start. In one tick a stock gains its `change` times the length of the tick, and all stocks look at
   * the same moment: every change is worked out before any level moves. A start may be a formula as well,
   * of the sliders, so that the learner can choose how much there is at first.
   *
   * A run that cannot go on stops, and `stopped` says at which tick and why: "novalue" when a formula gives
   * no number there, "explodes" when a level grows out of all bounds. pipeline/scene_amounts.py runs the
   * same system in Python, and tests/lessons/simulations.json keeps the two in step.
   */
  function simulate(scene, values = {}) {
    const { time, stocks } = system(scene),
      levels = [],
      stop = (at, why, k) => ({ levels, ticks: time.ticks, stopped: { at, why, k } })
    let lost = null
    for (const { k, start, min, max } of stocks) {
      const wanted = typeof start === 'number' ? start : start ? valueOf(start, values) : 0,
        level = limit(wanted, min, max),
        why = !Number.isFinite(wanted) ? 'novalue' : Math.abs(level) > TOO_LARGE ? 'explodes' : ''
      levels.push([why ? 0 : level])
      if (why) lost ??= stop(0, why, k)
    }
    if (lost) return lost
    for (let i = 0; i < time.ticks; i++) {
      const names = { t: i * time.step, ...values },
        next = []
      stocks.forEach((stock, j) => (names[stock.k] = levels[j][i]))
      for (const stock of stocks) {
        const change = stock.change ? valueOf(stock.change, names) : 0,
          level = limit(names[stock.k] + change * time.step, stock.min, stock.max)
        if (!Number.isFinite(change)) return stop(i, 'novalue', stock.k)
        if (Math.abs(level) > TOO_LARGE) return stop(i, 'explodes', stock.k)
        next.push(level)
      }
      next.forEach((level, j) => levels[j].push(level))
    }
    return { levels, ticks: time.ticks, stopped: null }
  }

  /**
   * What the lesson has set up after step n: the slider values, how many ticks its clock has run (`at`),
   * from where the run of this step starts (`from`), and the run that the last change left behind
   * (`before`), so that the learner can see what the change did.
   */
  function simState(scene, n) {
    const { time, vars } = system(scene)
    let values = Object.fromEntries(vars.map((v) => [v.k, v.value])),
      at = 0,
      from = 0,
      before = null
    for (const step of list(scene?.steps).slice(0, Math.max(0, n + 1))) {
      const wanted = { ...values }
      for (const v of vars) wanted[v.k] = limit(number(step?.set?.[v.k], values[v.k]), v.min, v.max)
      const changed = vars.some((v) => wanted[v.k] !== values[v.k])
      if (changed && at > 0) before = { values, at }
      values = wanted
      from = at
      if (step?.run) {
        const goal = step.run === true ? time.ticks : Math.round(number(step.run, 0) / time.step)
        // Other settings are another run, and a run that is already past the goal has to start again.
        if (changed || at >= goal) from = 0
        at = limit(goal, 0, time.ticks)
      }
    }
    return { values, at, from, before }
  }

  // ---- sim: where everything stands

  /** "12.5 minutes", "1 minute", "1 ms". The label of the time is in the plural. */
  function spanOf(n, digits, label) {
    // One of “thousand years” or of “100 million years” is still years.
    const many = /^(\d[\d.,]* |(ten|dozen|hundred|thousand|million|billion)\b)/i.test(label),
      one = many ? label : label.replace(/ies$/, 'y').replace(/(\w\w[^\Ws])s$/, '$1')
    return (plain(n, Number.isInteger(n) ? 0 : digits) + ' ' + (n === 1 ? one : label)).trim()
  }

  /**
   * Stocks with the same unit share one chart and one scale. From left to right each chart has its curves,
   * its tanks, and the names and numbers. The curve and the tank stand side by side, so that the surface in
   * the tank and the head of the curve are always at the same height: the curve is what the tank draws.
   */
  function simLayout(scene) {
    const { stocks, vars } = system(scene),
      ask = text(scene?.ask),
      charts = []
    stocks.forEach((stock, i) => {
      const same = charts.find((chart) => stocks[chart.stocks[0]].unit === stock.unit)
      if (same) same.stocks.push(i)
      else charts.push({ stocks: [i] })
    })
    const inner = W - 2 * EDGE,
      // The line for the question also says what went wrong with a run, which a slider can cause.
      askLines = ask ? Math.min(2, linesOf(ask, 29, inner)) : vars.length || simulate(scene).stopped ? 1 : 0,
      panelTop = askLines ? 26 + askLines * 36 + 24 : EDGE
    const gap = vars.length > 2 ? 56 : 104,
      sliderWidth = vars.length ? Math.min(500, (inner - (vars.length - 1) * gap) / vars.length) : 0,
      nameLines = Math.max(0, ...vars.map((v) => Math.min(2, linesOf(v.label, 26, sliderWidth - 104)))),
      sliderHeight = nameLines ? nameLines * 30 + 40 : 0,
      sliderTop = H - 26 - sliderHeight,
      floor = (vars.length ? sliderTop - 16 : H - 26) - 76

    const alone = stocks.length < 2,
      most = Math.max(1, ...charts.map((chart) => chart.stocks.length)),
      tankWidth = alone ? 130 : most < 2 ? 96 : most < 3 ? 84 : 66,
      tanksWidth = most * tankWidth + (most - 1) * 16,
      rowGap = 34,
      rowHeight = (floor - panelTop - (charts.length - 1) * rowGap) / Math.max(1, stocks.length),
      // A low row has room for its name on one line, which then needs more width.
      oneLine = rowHeight < 104,
      needed = stocks.map((stock) =>
        Math.max(
          widthOf(stock.label) * 27 * (oneLine ? 1 : 0.62) + 40,
          6 * 25 + (stock.unit ? widthOf(stock.unit) * 24 + 10 : 0),
        ),
      ),
      // The number of a single stock is large, and money has one more sign.
      large = isMoney(stocks[0]?.unit) ? 326 : 262,
      readoutWidth = alone ? large : limit(Math.max(...needed), 200, oneLine ? 380 : 330),
      readoutLeft = W - EDGE - readoutWidth,
      tankLeft = readoutLeft - 24 - tanksWidth,
      left = 128,
      width = tankLeft - 26 - left
    const tanks = [],
      readouts = []
    let y = panelTop
    for (const chart of charts) {
      const h = rowHeight * chart.stocks.length
      Object.assign(chart, { x: left, y, w: width, h })
      chart.stocks.forEach((i, j) => {
        tanks[i] = { x: tankLeft + j * (tankWidth + 16), y, w: tankWidth, h }
        readouts[i] = { x: readoutLeft, y: y + j * rowHeight, w: readoutWidth, h: rowHeight }
      })
      y += h + rowGap
    }
    return {
      ask: askLines ? { x: EDGE, y: 26, w: inner, h: askLines * 36 } : null,
      charts,
      tanks,
      readouts,
      floor,
      // The thumb of the time slider stands exactly below the heads of the curves.
      track: { x: left - 14, y: floor + 10, w: width + 28, h: 28 },
      play: { x: EDGE, y: floor + 16, w: 56, h: 56 },
      clock: { x: tankLeft, y: floor + 16, w: W - EDGE - tankLeft, h: 40 },
      sliders: vars.map((_, i) => ({
        x: EDGE + i * (sliderWidth + gap),
        y: sliderTop,
        w: sliderWidth,
        h: sliderHeight,
      })),
    }
  }

  /** The axis of one chart, long enough for all of these runs. */
  function simScale(chart, stocks, runs) {
    const members = chart.stocks.map((i) => stocks[i])
    let low = Infinity,
      high = -Infinity
    for (const run of runs)
      for (const i of chart.stocks)
        for (const level of run.levels[i]) {
          if (level < low) low = level
          if (level > high) high = level
        }
    // The brim of a tank belongs in the picture as soon as the level comes near it. Before that, it would only
    // squash the curve.
    for (const { max } of members) if (Number.isFinite(max) && high > max / 2) high = Math.max(high, max)
    // A tank starts at zero, or its height would lie. Only a lowest level above zero, as for the warmth of
    // a body, is a start of its own. The same holds upside down for what is always below zero.
    const least = Math.min(...members.map((stock) => stock.min)),
      most = Math.max(...members.map((stock) => stock.max))
    low = Math.min(least > 0 && least < Infinity ? least : 0, low)
    high = Math.max(most < 0 && most > -Infinity ? most : 0, high)
    return axis(low, high, chart.h < 110 ? 2 : chart.h < 190 ? 3 : 5)
  }

  /** The ticks that have room for their numbers on an axis of this height: zero and the ends come first. */
  function apart({ low, high, ticks }, height) {
    const first = (tick) => (tick === 0 ? 0 : tick === high ? 1 : tick === low ? 2 : 3),
      kept = []
    for (const tick of [...ticks].sort((a, b) => first(a) - first(b)))
      if (kept.every((other) => (Math.abs(tick - other) / (high - low)) * height >= 30)) kept.push(tick)
    return kept
  }

  // ---- sim: the drawing

  function drawSim(view, scene) {
    const { time, stocks, vars } = system(scene),
      steps = list(scene.steps),
      at = simLayout(scene),
      digitsOfTime = decimalsOf(time.step)
    if (!stocks.length) {
      view.stage.append(make('div', 'sc-empty', 'This run has nothing that changes.'))
      return
    }

    // Runs that were worked out already. The same few come back with every frame.
    const known = new Map()
    function runOf(values) {
      const name = vars.map((v) => values[v.k]).join()
      if (!known.has(name)) {
        if (known.size > 60) known.clear()
        known.set(name, simulate(scene, values))
      }
      return known.get(name)
    }
    const settings = [simState(scene, -1), ...steps.map((_, i) => simState(scene, i))].map((s) => s.values)
    const lessonRuns = settings.map(runOf)

    // What is on the screen: the slider values, the clock in ticks, and the run from before the change.
    const first = simState(scene, -1)
    let values = { ...first.values },
      clock = 0,
      ghost = null,
      playing = false,
      trouble = '', // why the run stopped, if it has
      moved = new Set(), // the sliders that the current step has moved
      shown = -1

    // ---- Everything that stays, drawn once

    const svg = shape('svg', { class: 'sc-sim', viewBox: `0 0 ${W} ${H}`, role: 'img' })
    const grid = shape('g'),
      marks = shape('g')
    svg.append(grid, marks)
    const top = at.charts[0].y,
      now = shape('path', { class: 'sc-sim-now' })
    marks.append(now)

    const outlines = outlinesOf(view, stocks)
    const parts = stocks.map((stock, i) => {
      const tank = at.tanks[i],
        group = shape('g', { class: 'sc-sim-stock' + view.tone(stock.label, i) }),
        put = (tag, name, attributes = {}) => {
          const element = shape(tag, { class: 'sc-sim-' + name, ...attributes })
          group.append(element)
          return element
        }
      const part = {
        area: put('path', 'area'),
        ghost: put('path', 'ghost'),
        link: put('path', 'link'),
        curve: put('path', 'curve'),
        tank: put('path', 'tank'),
        liquid: put('path', 'liquid'),
        surface: put('path', 'surface'),
        was: put('path', 'was'),
        trace: put('path', 'trace'),
        wall: put('path', 'wall'),
        word: put('text', 'word', { x: tank.x + tank.w / 2, 'text-anchor': 'middle' }),
        head: put('path', 'head'),
      }
      marks.append(group)
      const box = place(
        make(
          'div',
          'sc-sim-readout' + view.tone(stock.label, i) + (stocks.length < 2 ? ' sc-sim-alone' : ''),
        ),
        at.readouts[i],
      )
      const name = make('div', 'sc-sim-name')
      if (stocks.length > 1) name.append(badge(outlines[i], 26))
      name.append(make('span', '', stock.label))
      // "%" or "kg" stands beside the number, also where a longer unit has a line of its own.
      const line = make('div', 'sc-sim-number' + ([...stock.unit].length < 3 ? ' sc-sim-short' : ''))
      part.number = make('b')
      line.append(part.number, make('span', '', isMoney(stock.unit) ? '' : stock.unit))
      part.before = make('div', 'sc-sim-before')
      part.since = make('div', 'sc-sim-before')
      box.append(name, line)
      if (stocks.length < 2) box.append(part.before, part.since)
      view.stage.append(box)
      return part
    })
    view.stage.prepend(svg)

    const chart = at.charts.at(-1),
      xOf = (tick) => chart.x + (tick / time.ticks) * chart.w,
      across = axis(0, time.ticks * time.step, chart.w < 560 ? 3 : 5)
    for (const tick of across.ticks) {
      const x = xOf(tick / time.step)
      if (x < chart.x + chart.w + 1)
        svg.append(
          shape(
            'text',
            { x: round(x), y: at.floor + 67, class: 'sc-amount-tick', 'text-anchor': 'middle' },
            compact(tick, across.step),
          ),
        )
    }

    const question = at.ask && place(make('div', 'sc-ask sc-amount-ask', text(scene.ask)), at.ask)
    if (question) view.stage.append(question)
    const clockText = make('span'),
      clockRow = place(make('div', 'sc-sim-clock'), at.clock),
      key = make('span', 'sc-sim-key', 'before')
    clockRow.append(clockText, key)
    view.stage.append(clockRow)
    const speak = listener(view)

    // ---- Controls

    const play = place(make('button', 'sc-sim-play'), at.play)
    play.type = 'button'
    const icon = shape('svg', { viewBox: '-28 -28 56 56', 'aria-hidden': 'true' }),
      sign = shape('path')
    icon.append(sign)
    play.append(icon)
    play.addEventListener('click', () => {
      if (playing) return rest(true)
      view.finish()
      if (clock >= time.ticks) clock = 0
      // Without movement the button takes the learner through the run in ten still pictures.
      const from = clock,
        goal = still() ? Math.min(time.ticks, clock + Math.ceil(time.ticks / 10)) : time.ticks,
        ms = (4000 * (goal - from)) / time.ticks
      film(view, ms, false, (passed) => {
        clock = from + (goal - from) * progress(passed, 0, ms)
        playing = passed < ms
        if (playing) paint()
        else rest(true)
      })
    })
    const track = place(make('input', 'sc-sim-track'), at.track)
    track.type = 'range'
    track.min = 0
    track.max = time.ticks
    track.step = 1
    track.setAttribute('aria-label', 'Time')
    track.addEventListener('input', () => {
      const wanted = Number(track.value)
      view.finish()
      clock = wanted
      rest(true)
    })
    view.stage.append(play, track)

    const written = vars.map((v) => sliderText(v, steps))
    const sliders = vars.map((v, i) => {
      const made = slider(v.label, v, (value) => {
        view.finish()
        values = { ...values, [v.k]: limit(value, v.min, v.max) }
        rest(true)
      })
      // What was there before the hand moved stays as a shadow. Nothing has run yet: show whole runs.
      const remember = () => {
        view.finish()
        ghost = { values: { ...values }, at: clock || time.ticks }
        clock ||= time.ticks
        rest()
      }
      made.input.addEventListener('pointerdown', remember)
      // Many presses of a key are one movement of the hand, as long as they follow each other.
      let pressed = -Infinity
      made.input.addEventListener('keydown', (event) => {
        if (!/^(Arrow|Page|Home|End)/.test(event.key)) return
        if (event.timeStamp - pressed > 1500) remember()
        pressed = event.timeStamp
      })
      place(made.control, at.sliders[i])
      view.stage.append(made.control)
      return made
    })
    view.interactive = true

    // ---- One picture

    let scales = [],
      drawnScales = ''
    /** Lines and numbers of the vertical axes. They change only when a learner's run is off the chart. */
    function drawScales(runs) {
      scales = at.charts.map((chart) => simScale(chart, stocks, runs))
      const name = scales.map((scale) => [scale.low, scale.high, scale.step].join()).join()
      if (name === drawnScales) return
      drawnScales = name
      grid.replaceChildren()
      at.charts.forEach((chart, c) => {
        const scale = scales[c],
          end = at.tanks[chart.stocks.at(-1)]
        for (const tick of apart(scale, chart.h)) {
          const y = round(yOf(c, tick))
          grid.append(
            shape('path', {
              d: `M${chart.x} ${y}H${end.x + end.w}`,
              class: tick === 0 ? 'sc-zero' : 'sc-grid',
            }),
            shape(
              'text',
              { x: chart.x - 14, y: y + 8, class: 'sc-amount-tick', 'text-anchor': 'end' },
              compact(tick, scale.step),
            ),
          )
        }
      })
    }
    const yOf = (c, level) => {
      const { y, h } = at.charts[c],
        { low, high } = scales[c]
      return y + h - ((limit(level, low, high) - low) / (high - low)) * h
    }

    /** The level of stock i between two ticks. A run that stopped stays where it was. */
    function levelAt(run, i, tick) {
      const levels = run.levels[i],
        before = Math.min(Math.floor(tick), levels.length - 1),
        after = Math.min(before + 1, levels.length - 1)
      return (
        levels[before] +
        (levels[after] - levels[before]) * Math.max(0, Math.min(tick, levels.length - 1) - before)
      )
    }
    /** The points of a curve up to a tick, and where it ends. */
    function curveOf(run, i, c, until) {
      const end = Math.min(until, run.levels[i].length - 1)
      let d = ''
      for (let tick = 0; tick < end; tick++)
        d += (tick ? 'L' : 'M') + round(xOf(tick)) + ' ' + round(yOf(c, run.levels[i][tick]))
      const x = round(xOf(end)),
        y = round(yOf(c, levelAt(run, i, end)))
      return { d: d + (d ? 'L' : 'M') + x + ' ' + y, x, y }
    }

    function paint() {
      const run = runOf(values),
        old = ghost && runOf(ghost.values),
        end = Math.min(clock, run.levels[0].length - 1),
        broken = run.stopped && clock >= run.stopped.at
      trouble = broken ? whyStopped(run.stopped) : ''
      drawScales([...lessonRuns, run, ...(old ? [old] : [])])
      set(now, { d: `M${round(xOf(end))} ${top}V${at.floor + 24}` })
      stocks.forEach((stock, i) => {
        const part = parts[i],
          c = at.charts.findIndex((chart) => chart.stocks.includes(i)),
          chart = at.charts[c],
          tank = at.tanks[i],
          right = tank.x + tank.w,
          bottom = tank.y + tank.h,
          scale = scales[c],
          level = levelAt(run, i, end),
          curve = curveOf(run, i, c, end),
          zero = yOf(c, limit(0, scale.low, scale.high)),
          // Small numbers keep decimals, unless this amount only comes in wholes.
          most = Math.max(-scale.low, scale.high),
          // An axis up to 0.004 needs the digits of that, or its amounts read as nothing.
          small = most > 0 && most < 0.1 ? Math.min(12, 1 - Math.floor(Math.log10(most))) : 2,
          digits = run.levels[i].every(Number.isInteger) || most >= 100 ? 0 : most >= 10 ? 1 : small,
          written = (n) =>
            brief(n, digits).replace(/^-?/, (sign) => sign + (isMoney(stock.unit) ? stock.unit : ''))
        set(part.curve, { d: curve.d })
        // Under a single curve the history has the colour of the liquid. Three of them would only be mud.
        set(part.area, {
          d: chart.stocks.length < 2 && end > 0 ? `${curve.d}V${round(zero)}H${chart.x}Z` : '',
        })
        set(part.head, {
          d: broken ? CROSS : mark(stocks.length > 1 ? outlines[i] : 0, 12),
          transform: `translate(${curve.x} ${curve.y})`,
          class: 'sc-sim-head' + (broken ? ' sc-sim-broken' : ''),
        })
        set(part.link, { d: `M${curve.x} ${curve.y}H${tank.x}` })
        // The liquid stands on zero. Only when it stands on the floor of the tank are its corners round.
        const low = Math.max(curve.y, zero),
          high = Math.min(curve.y, zero),
          r = scale.low === 0 ? Math.min(14, low - high) : 0
        set(part.liquid, {
          d: `M${tank.x} ${round(high)}V${round(low - r)}Q${tank.x} ${low} ${tank.x + r} ${low}H${right - r}Q${right} ${low} ${right} ${round(low - r)}V${round(high)}Z`,
        })
        set(part.surface, { d: `M${tank.x} ${curve.y}H${right}` })
        const brim = Number.isFinite(stock.max) && stock.max <= scale.high ? yOf(c, stock.max) : tank.y
        const walls = `M${tank.x} ${round(brim)}V${bottom - 14}Q${tank.x} ${bottom} ${tank.x + 14} ${bottom}H${right - 14}Q${right} ${bottom} ${right} ${bottom - 14}V${round(brim)}`
        set(part.tank, { d: walls + 'Z' })
        set(part.wall, { d: walls })

        const past = old && levelAt(old, i, Math.min(clock, ghost.at))
        set(part.ghost, { d: old ? curveOf(old, i, c, ghost.at).d : '' })
        set(part.was, { d: old ? `M${tank.x - 7} ${round(yOf(c, past))}H${right + 7}` : '' })
        say(part.number, written(level))
        say(part.before, old ? 'before: ' + written(past) : '')

        const sofar = run.levels[i].slice(0, Math.floor(end) + 1),
          filled = level >= stock.max ? sofar.findIndex((v) => v >= stock.max) : -1,
          emptied =
            level <= stock.min && sofar.some((v) => v > stock.min)
              ? sofar.findLastIndex((v) => v > stock.min) + 1
              : -1,
          word = filled >= 0 ? 'full' : emptied >= 0 ? 'empty' : ''
        set(part.word, { y: round(filled >= 0 ? Math.min(curve.y + 31, bottom - 8) : low - 14) })
        say(part.word, word)
        // Without movement an arrow says from where the level has come, if there is room beside the word.
        const began = yOf(c, run.levels[i][0]),
          x = tank.x + (word ? 22 : tank.w / 2),
          moves = still() && Math.abs(curve.y - began) > 30 && (!word || tank.w > 120)
        set(part.trace, {
          d: moves
            ? `M${x - 12} ${round(began)}h24` + arrow(x, began, x, curve.y + 5 * Math.sign(began - curve.y))
            : '',
        })
        say(
          part.since,
          word
            ? word + ' after ' + spanOf(Math.max(filled, emptied) * time.step, digitsOfTime, time.label)
            : '',
        )
      })
      vars.forEach((v, i) => {
        const { control, value, input } = sliders[i],
          shownValue = written[i](values[v.k])
        if (Number(input.value) !== values[v.k]) input.value = values[v.k]
        input.setAttribute('aria-valuetext', shownValue)
        say(value, shownValue)
        control.classList.toggle('sc-now', moved.has(v.k))
      })
      const passed = spanOf(Number((Math.round(end) * time.step).toPrecision(12)), digitsOfTime, time.label)
      track.value = Math.round(clock)
      track.setAttribute('aria-valuetext', passed)
      track.style.setProperty('--sc-part', round((end / time.ticks) * 100) + '%')
      say(clockText, 'after ' + passed)
      key.classList.toggle('sc-sim-has', !!old)
      if (question) {
        say(question, trouble || text(scene.ask))
        question.classList.toggle('sc-amount-trouble', !!trouble)
      }
      set(sign, { d: playing ? 'M-9 -11V11M9 -11V11' : 'M-7 -12L13 0L-7 12Z' })
      play.setAttribute('aria-label', playing ? 'Pause' : still() ? 'Next moment' : 'Play')
    }
    function whyStopped({ at, why, k }) {
      // The curve ends at the last level that there is. The one after it is beyond a trillion.
      const name = stocks.find((stock) => stock.k === k).label,
        ticks = why === 'explodes' ? at + 1 : at,
        when = spanOf(Number((ticks * time.step).toPrecision(12)), digitsOfTime, time.label)
      if (why === 'explodes')
        return `“${name}” explodes: after ${when} it is beyond a trillion. The run stops here.`
      return at
        ? `After ${when} the formula for “${name}” has no value. The run stops here.`
        : `With these settings the formula for “${name}” has no value.`
    }

    // ---- Moving

    /** Stop where the clock stands, and say what there is to see: aloud if the learner has done this. */
    function rest(aloud) {
      cancelAnimationFrame(view.frame)
      view.finish = () => {} // a run that was stopped by hand stays where it is
      playing = false
      paint()
      const levels = stocks.map((stock, i) =>
          [
            stock.label,
            parts[i].number.textContent,
            isMoney(stock.unit) ? '' : stock.unit,
            parts[i].before.textContent,
          ]
            .filter(Boolean)
            .join(' '),
        ),
        words = [clockText.textContent + ': ' + levels.join(', '), trouble].filter(Boolean).join('. ')
      set(svg, { 'aria-label': words })
      speak(words, aloud)
    }

    view.after = (_, instant, step) => {
      const wanted = simState(scene, step),
        // A step that is told plays its run. One that is skipped over, or returned to, shows how it ended.
        plays = !instant && !still() && steps[step]?.run && (step === shown + 1 || step === shown),
        old = values,
        left = clock,
        start = plays ? wanted.from : wanted.at
      shown = step
      ghost = wanted.before
      moved = new Set(vars.map((v) => v.k).filter((k) => number(steps[step]?.set?.[k]) !== undefined))
      // First the sliders move and the clock goes back, then the time runs. Both together take 2.5 seconds.
      // The time runs evenly, whatever the number of ticks.
      const settled = left === start && vars.every((v) => old[v.k] === wanted.values[v.k]),
        lead = settled ? 0 : plays ? 400 : 600,
        told = plays ? 2050 : 0
      film(view, lead + told, instant, (passed) => {
        const moved = glide(progress(passed, 0, lead)),
          ran = progress(passed, lead, told)
        clock = moved < 1 ? mix(left, start, moved) : mix(start, wanted.at, ran)
        values = { ...wanted.values }
        if (moved < 1) for (const v of vars) values[v.k] = mix(old[v.k], wanted.values[v.k], moved)
        playing = passed >= lead && passed < lead + told
        if (passed < lead + told) paint()
        else rest()
      })
    }
    view.finish = () => {}
    rest()
  }

  // ---- scale: numbers with their units

  const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹'
  const powerOf = (n) =>
    '10' + (n < 0 ? '⁻' : '') + [...String(Math.abs(n))].map((digit) => SUPERSCRIPT[digit]).join('')
  const PREFIXES = [
    [-15, 'f'],
    [-12, 'p'],
    [-9, 'n'],
    [-6, 'µ'],
    [-3, 'm'],
    [0, ''],
    [3, 'k'],
    [6, 'M'],
    [9, 'G'],
    [12, 'T'],
    [15, 'P'],
  ]
  // For some units, which prefixes people use, as the lowest and the highest power of ten.
  const UNITS = {
    s: [-15, 0],
    m: [-15, 3],
    g: [-9, 3],
    B: [0, 15],
    L: [-6, 0],
    W: [-9, 12],
    Hz: [0, 12],
    J: [-9, 15],
    V: [-9, 6],
  }
  // Beyond the prefixes, people count in other units: nobody says 30 megaseconds for a year.
  const LARGER = {
    s: [
      [31557600, 'year'],
      [86400, 'day'],
      [3600, 'hour'],
      [60, 'minute'],
    ],
    m: [[9.4607e15, 'light-year']],
    g: [[1e6, 'tonne']],
  }

  const THREE = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 })
  /** Three figures are enough to compare: 1,240, 0.35, 2.5 million. */
  function figures(n) {
    const short = Number(n.toPrecision(3))
    for (const [by, word] of [
      [1e12, 'trillion'],
      [1e9, 'billion'],
      [1e6, 'million'],
    ])
      if (short >= by && short < 1e15) return Number((short / by).toPrecision(3)) + ' ' + word
    if (short >= 1e15 || short < 1e-3) {
      const power = Math.floor(Math.log10(short) + 1e-9),
        first = Number((short / Math.pow(10, power)).toPrecision(2))
      return (first === 1 ? '' : first + ' × ') + powerOf(power)
    }
    return THREE.format(short)
  }

  /** A value with its unit, the way people say it: 100 ns, 1.5 hours, 12 km, $3 million. */
  function amount(value, unit) {
    if (isMoney(unit)) return unit + figures(value)
    if (unit === '%') return figures(value) + '%'
    for (const [size, name] of LARGER[unit] || []) {
      const n = value / size
      // 100 seconds are not 1.67 minutes, but 90 seconds may be a minute and a half.
      if (n >= 1.995 || (n > 0.995 && Math.abs(n - Math.round(n * 2) / 2) < 0.005))
        return figures(n) + ' ' + name + (figures(n) === '1' ? '' : 's')
    }
    if (unit === 'm' && value >= 0.00995 && value < 0.995) return figures(value * 100) + ' cm'
    const [low, high] = UNITS[unit] || [0, 0],
      fitting = PREFIXES.filter(([power]) => power >= low && power <= high),
      // Rounded first, so that 999.9 ns becomes 1 µs.
      [power, prefix] =
        fitting.findLast(([power]) => Number(value.toPrecision(3)) >= Math.pow(10, power)) || fitting[0],
      n = value / Math.pow(10, power),
      // No prefix reaches as far as the mass of an electron: 9.1 × 10⁻²⁸ g.
      beyond = n < 1e-3 || n >= 1e15
    return [figures(beyond ? value : n), beyond ? unit : prefix + unit].filter(Boolean).join(' ')
  }

  /** The name of a power of ten on the ruler: 1 ns, 100 ns, 10 km, 10⁶ people. */
  function powerName(n, unit) {
    const [low, high] = UNITS[unit] || [0, 0]
    if (UNITS[unit] && n >= low && n < high + 3) {
      const [power, prefix] = PREFIXES.findLast(([power]) => power <= n && power <= high)
      return Math.pow(10, n - power) + ' ' + prefix + unit
    }
    const size = n >= 0 && n < 4 ? plain(Math.pow(10, n), 0) : powerOf(n)
    return isMoney(unit) ? unit + size : unit.length < 3 ? [size, unit].filter(Boolean).join(' ') : size
  }

  /** How many times as large: × 2.5, × 1,300, ÷ 2 million. */
  function times(ratio) {
    // Rounded twice, because 250 / 4 may come out as 62.49999999999999.
    const n = Number((ratio < 1 ? 1 / ratio : ratio).toPrecision(12))
    if (n < 1.005) return 'the same'
    return (
      (ratio < 1 ? '÷ ' : '× ') + figures(Number(n.toPrecision(n < 1.1 || (n < 1000 && n >= 100) ? 3 : 2)))
    )
  }

  // ---- scale: what happens, and where everything stands

  // Sizes that are further apart than this have no ratio that a computer could hold.
  const isSize = (value) => value > 1e-150 && value < 1e150
  const itemsOf = (scene) =>
    list(scene?.items)
      .filter((item) => item && isKey(item.k) && isSize(number(item.value)))
      .slice(0, 8)
      .map((item) => ({
        k: String(item.k),
        label: text(item.label) || String(item.k),
        value: number(item.value),
        text: text(item.text),
      }))

  /**
   * After step n: the keys of the items that are on the ruler, and the pair that is compared, from the one
   * that was shown before to the one that is shown now. An item that is shown again is compared again.
   */
  function scaleState(scene, n) {
    const known = new Set(itemsOf(scene).map((item) => item.k)),
      on = [...Scenes.state(scene, n).on].filter((k) => known.has(k))
    let pair = [null, null]
    for (const step of list(scene?.steps).slice(0, Math.max(0, n + 1)))
      for (const k of list(step?.show).map(String)) if (known.has(k) && k !== pair[1]) pair = [pair[1], k]
    if (!pair[1] && on.length) pair = [on.at(-2) ?? null, on.at(-1)]
    return { on, pair }
  }

  /**
   * Move boxes sideways, as little as possible and without changing their order, until none overlaps.
   * Boxes that push each other form a group, which stands where it suits all its members best.
   */
  function sideBySide(centres, widths, gap, low, high) {
    const groups = []
    centres.forEach((centre, i) => {
      groups.push({ members: [i], width: widths[i], wish: centre - widths[i] / 2, count: 1 })
      for (;;) {
        const last = groups.at(-1),
          before = groups.at(-2)
        for (const group of [before, last])
          if (group) group.left = limit(group.wish, low, Math.max(low, high - group.width))
        if (!before || before.left + before.width + gap <= last.left) break
        // What each member wishes for the left edge of the whole group, on average.
        const shift = before.width + gap
        before.wish =
          (before.wish * before.count + (last.wish - shift) * last.count) / (before.count + last.count)
        before.count += last.count
        before.width = shift + last.width
        before.members.push(...last.members)
        groups.pop()
      }
    })
    const lefts = []
    for (const group of groups) {
      let x = group.left
      for (const i of group.members) {
        lefts[i] = x
        x += widths[i] + gap
      }
    }
    return lefts
  }

  // The bars start at the left edge. The one that is talked about is exactly `full` long.
  const BARS = { left: EDGE, full: W - 2 * EDGE, rows: [76, 276], name: 42, height: 54 },
    RULER = { names: 42, line: 56 },
    AXIS = { y: 474, left: 76, right: W - 76, names: 507 }

  /** The ruler with all powers of ten: where each item and each name stands. It never changes. */
  function scaleLayout(scene) {
    const items = itemsOf(scene),
      unit = text(scene?.unit),
      logs = items.map((item) => Math.log10(item.value))
    let low = Math.floor(Math.min(...logs) + 1e-9),
      high = Math.ceil(Math.max(...logs) - 1e-9)
    if (high - low < 1) high = low + 1
    const xOf = (log) => AXIS.left + ((log - low) / (high - low)) * (AXIS.right - AXIS.left),
      // So many powers of ten that their names would touch: only every second, third, fifth … has one.
      every = [1, 2, 3, 5, 6, 10, 15, 20, 30].find((n) => xOf(low + n) - xOf(low) >= 104) || high - low
    const powers = []
    for (let n = low; n <= high; n++)
      powers.push({ x: round(xOf(n)), name: n % every === 0 ? powerName(n, unit) : '' })

    const order = items.map((_, i) => i).sort((a, b) => logs[a] - logs[b]),
      most = Math.min(216, (W - 48 - (items.length - 1) * 12) / Math.max(1, items.length)),
      widths = order.map((i) => {
        // Measured for the larger letters that a small window gets.
        for (const lines of [1, 2])
          for (let width = 60; width <= most; width += 6)
            if (linesOf(items[i].label, 28, width - 8) <= lines && (lines > 1 || width < 140)) return width
        return most
      }),
      lefts = sideBySide(
        order.map((i) => xOf(logs[i])),
        widths,
        12,
        24,
        W - 24,
      ),
      names = []
    order.forEach((i, n) => (names[i] = { x: lefts[n], y: AXIS.names, w: widths[n], h: 84 }))
    return { low, high, powers, marks: logs.map((log) => round(xOf(log))), names }
  }

  // ---- scale: the drawing

  function drawScale(view, scene) {
    const items = itemsOf(scene),
      unit = text(scene.unit)
    if (!items.length) {
      view.stage.append(make('div', 'sc-empty', 'There is nothing to compare yet.'))
      return
    }
    const at = scaleLayout(scene),
      byKey = new Map(items.map((item, i) => [item.k, i])),
      svg = shape('svg', { class: 'sc-scale', viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' }),
      put = (tag, name, attributes = {}) => {
        const element = shape(tag, { class: 'sc-scale-' + name, ...attributes })
        svg.append(element)
        return element
      }
    view.stage.append(svg)

    // ---- The ruler that zooms. It is long enough for the bar that is talked about.

    const fine = put('path', 'fine'),
      ticks = put('path', 'ticks'),
      powers = [0, 1, 2].map(() => put('text', 'power', { y: RULER.names, 'text-anchor': 'middle' }))
    put('path', 'line', { d: `M${BARS.left} ${RULER.line}H${W}` })

    // ---- One bar and one name for each item. At most two of them are seen at a time.

    const bars = items.map((item, i) => {
      const tone = view.tone(item.label, i),
        tag = place(make('div', 'sc-scale-tag'), { x: BARS.left, y: 0 })
      tag.append(make('span', '', item.label), make('b', '', amount(item.value, unit)))
      const bar = {
        tag,
        bar: put('path', 'bar' + tone),
        aside: put('text', 'aside'),
      }
      view.stage.append(tag)
      return bar
    })
    const trace = put('path', 'trace'),
      ratio = place(make('div', 'sc-scale-ratio'), { x: BARS.left, y: 181, w: BARS.full, h: 84 }),
      down = shape('svg', { viewBox: '0 0 40 70', width: 40, height: 70, 'aria-hidden': 'true' }),
      ratioText = make('span')
    down.append(shape('path', { d: 'M20 5V62M7 48L20 63L33 48' }))
    ratio.append(down, ratioText)
    const note = place(make('div', 'sc-scale-note'), { x: BARS.left, y: 0, w: BARS.full, h: 40 })
    view.stage.append(ratio, note)

    // ---- The ruler with all powers of ten, where nothing moves but the gold way between the two

    put('path', 'axis', { d: `M${AXIS.left - 20} ${AXIS.y}H${AXIS.right + 20}` })
    for (const { x, name } of at.powers) {
      put('path', 'tenth', { d: `M${x} ${AXIS.y - (name ? 13 : 8)}V${AXIS.y}` })
      if (name) put('text', 'power', { x, y: AXIS.y - 24, 'text-anchor': 'middle' }).textContent = name
    }
    const way = put('path', 'way')
    const names = items.map((item, i) => {
      const box = at.names[i],
        middle = box.x + box.w / 2,
        tone = view.tone(item.label, i),
        line = put('path', 'lead' + tone, {
          d: `M${at.marks[i]} ${AXIS.y + 12}L${round(middle)} ${box.y - 2}`,
        }),
        dot = put('circle', 'dot' + tone, { cx: at.marks[i], cy: AXIS.y, r: 11 }),
        button = place(make('button', 'sc-scale-name' + tone, item.label), box)
      button.type = 'button'
      button.setAttribute('aria-label', item.label + ', ' + amount(item.value, unit))
      button.addEventListener('click', () => pick(i))
      view.stage.append(button)
      for (const element of [line, dot, button]) view.add(item.k, element)
      return { line, dot, button }
    })
    const hint = place(make('div', 'sc-scale-hint', 'choose any two to compare'), {
      x: EDGE,
      y: 388,
      w: BARS.full,
      h: 30,
    })
    view.stage.append(hint)
    view.interactive = true

    // ---- One picture

    // What is on the screen: in which row each bar stands (null: nowhere), and the value that fills the
    // ruler, as a power of ten.
    const rows = items.map(() => null),
      speak = listener(view)
    let span = null,
      pair = [null, null],
      before = null // the span before the last change
    view.finish = () => {}

    /** `done` when nothing moves any more, and `travelled` is how far the gold way has come. */
    function paint(done, travelled) {
      const log = span ?? 0,
        unitLength = BARS.full / Math.pow(10, log),
        xOf = (value) => BARS.left + value * unitLength,
        first = Math.floor(log + Math.log10((W - BARS.left) / BARS.full))
      // Beside a bar that is too thin to see stand words, and no mark of the ruler may cross them.
      const clear = BARS.rows.map((y) => {
        const i = rows.findIndex((top) => top != null && Math.abs(top - y) < BARS.height)
        return i >= 0 && items[i].value * unitLength < 14 ? BARS.left + 310 : 0
      })
      let thin = '',
        thick = ''
      for (let power = first; power > first - 3; power--)
        for (let n = 1; n < 10; n++) {
          const x = round(xOf(n * Math.pow(10, power)))
          if (x > W || x < BARS.left + 3) continue
          // A power of ten is marked in both rows of bars as well, but never behind a name or a number.
          if (n === 1) {
            thick += `M${x} ${RULER.line}v18`
            BARS.rows.forEach((y, row) => {
              if (x > clear[row]) thick += `M${x} ${y + BARS.name - 5}v${BARS.height + 10}`
            })
          }
          // Near the left edge the fine lines would run together into a surface.
          else if (x - BARS.left > 24) thin += `M${x} ${RULER.line}v11`
        }
      set(fine, { d: thin })
      set(ticks, { d: thick })
      powers.forEach((element, n) => {
        const x = xOf(Math.pow(10, first - n)),
          name = powerName(first - n, unit),
          half = (widthOf(name) * 24) / 2
        const seen = x - half > BARS.left + 8 && x + half < W - 8
        set(element, { x: round(x), opacity: seen ? 1 : 0 })
        say(element, name)
      })
      bars.forEach(({ bar, tag, aside }, i) => {
        const y = rows[i],
          visible = y != null
        bar.classList.toggle('sc-scale-seen', visible)
        tag.classList.toggle('sc-scale-seen', visible)
        aside.classList.toggle('sc-scale-seen', visible && done)
        if (!visible) return
        const wide = items[i].value * unitLength,
          right = Math.min(BARS.left + Math.max(3, wide), W + 30),
          top = round(y + BARS.name),
          bottom = round(y + BARS.name + BARS.height),
          r = Math.min(12, (right - BARS.left) / 2)
        set(bar, {
          d: `M${BARS.left} ${top}H${round(right - r)}Q${round(right)} ${top} ${round(right)} ${round(top + r)}V${round(bottom - r)}Q${round(right)} ${bottom} ${round(right - r)} ${bottom}H${BARS.left}Z`,
        })
        tag.style.transform = `translateY(${round(y)}px)`
        // What the eye cannot see has to be said: this one is too thin, or its end is far away.
        const words =
          right > W
            ? `its end is ${times(wide / BARS.full).slice(2)} screens to the right →`
            : wide < 1
              ? '← thinner than this line'
              : wide < 14
                ? '← here'
                : ''
        set(aside, {
          x: right > W ? W - 22 : BARS.left + 16,
          y: top + BARS.height / 2 + 9,
          'text-anchor': right > W ? 'end' : 'start',
        })
        say(aside, words)
      })
      const [a, b] = pair.map((i) => (i == null ? null : at.marks[i]))
      set(way, { d: a == null ? '' : `M${a} ${AXIS.y}H${round(a + (b - a) * travelled)}` })
      ratio.classList.toggle('sc-scale-seen', done && a != null)
      note.classList.toggle('sc-scale-seen', done)
      if (!done) set(trace, { d: '' })
    }

    /**
     * Without movement: a dotted outline of how long the first bar was before the ruler zoomed, and a thin
     * arrow to its new end. When the ruler zoomed in, the arrow shows how the second bar grew.
     */
    function leaveTrace(from, [a, b]) {
      const grown = from > span,
        i = grown ? b : a
      if (from == null || i == null || Math.abs(from - span) < 0.05) return set(trace, { d: '' })
      const ends = [from, span].map((log) => BARS.left + (BARS.full * items[i].value) / Math.pow(10, log)),
        y = rows[i] + BARS.name,
        middle = y + BARS.height / 2,
        start = Math.min(ends[0], W - EDGE),
        // The words beside a bar that is too thin to see come first.
        tip = grown ? ends[1] - 12 : Math.max(ends[1] + 14, BARS.left + 330)
      if (Math.abs(tip - start) < 40) return set(trace, { d: '' })
      set(trace, {
        d:
          (grown ? '' : `M${BARS.left} ${y}H${start}v${BARS.height}H${BARS.left}`) +
          arrow(start + (grown ? 12 : -12), middle, tip, middle),
      })
    }

    /**
     * Move to another pair. The second one fills the ruler, unless the learner has picked the two: then
     * both bars are shown in full.
     */
    function compare([a, b], picked, instant) {
      const from = [...rows],
        start = span,
        [one, other] = [a, b].map((i) => (i == null ? null : items[i].value)),
        end = b == null ? span : Math.log10(picked ? Math.max(one, other) : other),
        wanted = items.map((_, i) => (i === a ? BARS.rows[0] : i === b ? BARS.rows[a == null ? 0 : 1] : null))
      pair = [a, b]
      // First the old bar makes room, then the ruler zooms, and then the number says how far that was.
      const glides = wanted.some((y, i) => y != null && from[i] != null && y !== from[i]),
        room = start == null ? 0 : glides ? 420 : 180,
        far = start == null ? 0 : Math.abs(end - start),
        zoom = far < 0.001 ? 0 : limit(650 + 200 * far, 800, 1650)
      film(view, room + zoom, instant, (passed) => {
        const moved = glide(progress(passed, 0, room)),
          zoomed = glide(progress(passed, room, zoom)),
          done = passed >= room + zoom
        wanted.forEach((y, i) => {
          // What leaves does so at once. What arrives waits until there is room for it.
          const arrives = passed >= room ? y : null
          rows[i] = y == null ? null : from[i] == null ? arrives : mix(from[i], y, moved)
        })
        span = start == null ? end : mix(start, end, zoomed)
        paint(done, zoom ? zoomed : moved)
        if (!done || b == null) return
        const ratio = a == null ? '' : times(other / one),
          [first, second] = [a, b].map((i) =>
            i == null ? '' : items[i].label + ', ' + amount(items[i].value, unit),
          )
        say(ratioText, ratio)
        say(note, items[b].text)
        note.style.top = rows[b] + 'px'
        speak(a == null ? second : `${second}, compared with ${first}: ${ratio}`, picked)
      })
      if (still()) leaveTrace(before, pair)
      names.forEach(({ button, dot, line }, i) => {
        const chosen = i === a || i === b
        button.setAttribute('aria-pressed', chosen)
        for (const element of [button, dot, line]) element.classList.toggle('sc-scale-chosen', chosen)
      })
    }

    /** The learner chooses an item: it is compared with the one that was chosen last. */
    function pick(i) {
      view.finish()
      before = span
      compare(i === pair[1] ? [i, pair[0] ?? i] : [pair[1], i], true, false)
    }

    view.after = (_, instant, step) => {
      const { on, pair } = scaleState(scene, step),
        last = scaleState(scene, step - 1).pair[1]
      before = last && Math.log10(items[byKey.get(last)].value)
      hint.classList.toggle('sc-scale-seen', on.length > 2)
      const places = pair.map((k) => (k == null ? null : byKey.get(k)))
      compare(places, false, instant)
    }
  }

  // ---- dist: what happens

  const MOST_DOTS = 400,
    ARRANGEMENTS = ['crowd', 'groups', 'histogram']

  /**
   * The crowd of a dist: its groups with their counts, and the axis if the dots have values. `bins` of a
   * group says how many of its dots lie in each part of the axis. scene_amounts.py has made these numbers
   * fit together. A scene written by hand is made to fit here as well as it goes.
   */
  function crowdOf(scene) {
    let groups = list(scene?.groups)
      .filter((group) => group && isKey(group.k) && number(group.count, 0) >= 1)
      .slice(0, 4)
      .map((group) => ({
        k: String(group.k),
        label: text(group.label) || String(group.k),
        count: Math.round(Math.min(1e6, number(group.count))),
        bins: list(group.bins).map((n) => Math.max(0, Math.round(number(n, 0)))),
      }))
    if (!groups.length)
      groups = [
        { k: '', label: '', count: Math.round(limit(number(scene?.units, 100), 1, MOST_DOTS)), bins: [] },
      ]
    const total = groups.reduce((sum, group) => sum + group.count, 0)
    if (total > MOST_DOTS)
      for (const group of groups) group.count = Math.max(1, Math.floor((group.count * MOST_DOTS) / total) - 1)

    const raw = scene?.axis && typeof scene.axis === 'object' ? scene.axis : {},
      low = number(raw.min),
      high = number(raw.max),
      longest = Math.max(...groups.map((group) => group.bins.length)),
      line =
        low > -1e15 && high > low && high < 1e15 && longest > 1
          ? {
              label: text(raw.label),
              min: low,
              max: high,
              bins: limit(Math.round(number(raw.bins, longest)), 2, 20),
            }
          : null
    for (const group of groups) {
      // The part of the axis in which each dot lies, in rising order.
      group.at = []
      if (!line) continue
      group.bins.slice(0, line.bins).forEach((n, bin) => {
        for (let i = 0; i < n && group.at.length < group.count; i++) group.at.push(bin)
      })
      while (group.at.length < group.count) group.at.push(group.at.at(-1) ?? 0)
    }
    // The line looks for a group where it lies: for a high fever on its right, for a light loaf on its left.
    const caught = groups.length === 2 ? groups.findIndex((group) => group.k === text(scene?.catch)) : -1,
      middle = (group) => group.at.reduce((sum, bin) => sum + bin, 0) / group.at.length,
      left = Boolean(line) && caught >= 0 && middle(groups[caught]) < middle(groups[1 - caught])
    const worth = number(scene?.worth, 1)
    return { groups, line, caught: line ? caught : -1, left, worth: worth > 0 && worth <= 1e9 ? worth : 1 }
  }

  /**
   * What so many dots stand for, as it is written on the picture: a dot may stand for five people. From ten
   * thousand on it is 65K, because the heads of four groups have no room for more figures.
   */
  function standsFor(dots, worth) {
    const n = Number((dots * worth).toPrecision(12))
    return n < 1e4 ? plain(n, Math.min(2, decimalsOf(n))) : compact(n)
  }

  /**
   * After step n: how the dots are arranged, which groups have been shown, where the line stands (counted
   * in parts of the axis from its start, or null), whether the mean and the median are marked, and of which
   * group the share is asked for. The line and the marks belong to the histogram. They are gone when the
   * dots walk into another order, and so is a share that the same step does not ask for.
   */
  function distState(scene, n) {
    const { groups, line } = crowdOf(scene),
      { on, now } = Scenes.state(scene, n)
    let arrange = 'crowd',
      cut = null,
      marks = [],
      share = null
    for (const step of list(scene?.steps).slice(0, Math.max(0, n + 1))) {
      const before = arrange
      if (ARRANGEMENTS.includes(step?.arrange) && (line || step.arrange !== 'histogram'))
        arrange = step.arrange
      if (arrange !== before) share = null
      if (step?.share !== undefined)
        share = groups.find((group) => group.k && group.k === String(step.share))?.k ?? null
      if (arrange !== 'histogram') {
        cut = null
        marks = []
        continue
      }
      const value = number(step?.cut)
      if (value !== undefined)
        cut = limit(Math.round(((value - line.min) / (line.max - line.min)) * line.bins), 0, line.bins)
      marks = ['mean', 'median'].filter((name) => marks.includes(name) || [step?.mark].flat().includes(name))
    }
    return { arrange, cut, marks, on: [...on], now: [...now], share }
  }

  /** The mean and the median of all dots, as if those in one part of the axis were spread evenly. */
  function middles({ groups, line }) {
    const bins = Array(line.bins).fill(0),
      wide = (line.max - line.min) / line.bins
    for (const group of groups) for (const bin of group.at) bins[bin]++
    const all = bins.reduce((sum, n) => sum + n, 0),
      mean = bins.reduce((sum, n, i) => sum + n * (line.min + (i + 0.5) * wide), 0) / all
    // Where half of the dots lie below, counted in parts of the axis. Between two piles of the same size
    // that holds for the whole gap, so the median is found from both ends and lies in the middle.
    const half = (counts) => {
      let before = 0,
        i = 0
      while (before + counts[i] < all / 2) before += counts[i++]
      return i + (all / 2 - before) / counts[i]
    }
    return { mean, median: line.min + ((half(bins) + line.bins - half([...bins].reverse())) / 2) * wide }
  }

  // ---- dist: where everything stands

  /** Numbers that look random and are the same every time, so that a crowd never changes its looks. */
  function dice(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0
      let n = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n
      return ((n ^ (n >>> 14)) >>> 0) / 4294967296
    }
  }

  /**
   * A place for every dot in every arrangement, and for everything around them. The dots of a group are
   * always in order from left to right, so that hardly any two of them cross when the crowd walks.
   */
  function distLayout(scene) {
    const { groups, line, caught, worth } = crowdOf(scene),
      n = groups.length,
      inner = W - 2 * EDGE,
      total = groups.reduce((sum, group) => sum + group.count, 0)

    // One head for each group: its mark, its count and its name. They stand in a row, in columns that are
    // wide enough for what the line counts, or each above its own block of dots. With one group, or two of
    // which the line has to find one, a big number with the answer stands at the right.
    const many = n > 3,
      between = 16,
      column = Math.min(346, (inner - (n - 1) * between) / n),
      heads = groups.map((group) => {
        const taken = (many ? 42 : 54) + standsFor(group.count, worth).length * (many ? 30 : 36)
        for (const lines of [1, 2])
          for (let width = 90; width <= column - taken; width += 8)
            if (linesOf(group.label, many ? 25 : 28, width) <= lines && (lines > 1 || width < 200))
              return taken + width
        return column
      }),
      result = line && (n < 2 || caught >= 0) ? { x: W - EDGE - 384, y: 26, w: 384, h: 110 } : null,
      // What the line counts of the group that it should find is the longest line under a head. Where it is
      // wider than the column, the next head stands further to the right.
      widest = groups.map((group, i) =>
        i === caught ? widthOf(`✓ ${standsFor(group.count, worth)} found  ✗ ${standsFor(group.count, worth)} missed`) * 28 : 0, // prettier-ignore
      ),
      starts = groups.map((_, i) =>
        widest.slice(0, i).reduce((x, wide) => x + Math.max(column, wide) + between, EDGE),
      )
    const headTop = 28,
      headHeight = 86,
      underHead = line ? 36 : 0, // for what the line counts
      // A strip for the share, from the beginning, so that no dot has to move when it comes.
      asked = list(scene?.steps).some((step) => groups.some((g) => g.k && g.k === String(step?.share))),
      shareAt = asked ? { x: EDGE, y: headTop + headHeight + underHead, w: inner, h: 64 } : null,
      top = headTop + headHeight + underHead + (asked ? shareAt.h : 0) + 14,
      field = { x: EDGE, y: top, w: inner, h: 560 - top }

    // The crowd: more places than dots, in a loose grid, so that it has gaps but no two dots touch.
    const roll = dice(7),
      across = Math.ceil(Math.sqrt((total * 1.2 * field.w) / field.h)),
      down = Math.ceil((total * 1.2) / across),
      cell = { w: field.w / across, h: field.h / down },
      loose = Math.min(cell.w, cell.h),
      crowdSize = Math.min(20, loose * 0.3),
      places = []
    for (let i = 0; i < across * down; i++)
      places.push({
        x: field.x + ((i % across) + 0.5) * cell.w + (roll() - 0.5) * 0.38 * loose,
        y: field.y + (Math.floor(i / across) + 0.5) * cell.h + (roll() - 0.5) * 0.38 * loose,
      })
    for (let i = places.length - 1; i > 0; i--) {
      const j = Math.floor(roll() * (i + 1))
      ;[places[i], places[j]] = [places[j], places[i]]
    }
    const crowd = groups.flatMap((group) =>
      places.splice(0, group.count).sort((a, b) => a.x - b.x || a.y - b.y),
    )

    // The groups: blocks side by side, filled column by column. A full column has 5, 10 or 20 dots, which
    // makes them easy to count. Large dots are better than small ones, and a square better than a strip.
    const largest = Math.max(...groups.map((group) => group.count)),
      { rows, pitch, widths } = [5, 10, 20]
        .map((rows) => {
          const wide = (pitch) =>
              groups.map((group, i) => Math.max(heads[i], Math.ceil(group.count / rows) * pitch)),
            fits = (widths) => widths.reduce((sum, width) => sum + width, (n - 1) * between) <= inner + 0.01
          let pitch = Math.min(46, field.h / rows)
          while (pitch > 6 && !fits(wide(pitch))) pitch -= 0.5
          const strip = Math.abs(Math.log(Math.ceil(largest / rows) / rows))
          return { rows, pitch, widths: wide(pitch), score: Math.log(pitch) - strip / 2 }
        })
        .reduce((best, other) => (other.score > best.score ? other : best))
    const used = widths.reduce((sum, width) => sum + width, 0),
      gap = n > 1 ? Math.min(130, (inner - used) / (n - 1)) : 0,
      lefts = widths.map(
        (_, i) =>
          (W - used - gap * (n - 1)) / 2 + widths.slice(0, i).reduce((sum, width) => sum + width + gap, 0),
      ),
      blocks = groups.flatMap((group, i) =>
        Array.from({ length: group.count }, (_, j) => ({
          x: lefts[i] + (Math.floor(j / rows) + 0.5) * pitch,
          y: field.y + ((j % rows) + 0.5) * pitch,
        })),
      )

    // The histogram: every part of the axis is a pile of dots, the first group at the bottom.
    let axisAt = null,
      piles = null,
      pileSize = 0
    if (line) {
      const floor = 494,
        ceiling = field.y + 46, // above it stand the names of the line, the mean and the median
        left = EDGE + 14,
        width = inner - 28,
        part = width / line.bins,
        counts = Array(line.bins).fill(0)
      for (const group of groups) for (const bin of group.at) counts[bin]++
      const highest = Math.max(...counts),
        sideways = (pitch) => Math.max(1, Math.floor((part * 0.9) / pitch))
      let pitch = 40
      while (pitch > 3 && Math.ceil(highest / sideways(pitch)) * pitch > floor - 8 - ceiling) pitch -= 0.25
      pileSize = pitch * 0.43
      const columns = sideways(pitch),
        piled = Array(line.bins).fill(0)
      piles = groups.flatMap((group) =>
        group.at.map((bin) => {
          const i = piled[bin]++,
            // The top row of a pile is often not full. It is still centred, like the rest.
            inRow = Math.min(columns, counts[bin])
          return {
            x: left + (bin + 0.5) * part + ((i % columns) - (inRow - 1) / 2) * pitch,
            y: floor - 8 - (Math.floor(i / columns) + 0.5) * pitch,
          }
        }),
      )
      axisAt = { x: left, y: floor, w: width, ceiling, part }
    }
    return {
      heads: groups.map((_, i) => ({
        y: headTop,
        w: column,
        taken: heads[i], // by the mark, the count and the name, which is all there is above a block
        h: headHeight + underHead,
        row: starts[i],
        groups: lefts[i],
      })),
      result,
      share: shareAt,
      field,
      axis: axisAt,
      crowd: { dots: crowd, size: crowdSize },
      groups: { dots: blocks, size: pitch * 0.42 },
      histogram: piles && { dots: piles, size: pileSize },
      caption: { x: EDGE, y: 572, w: line ? 640 : inner, h: 34 },
      axisName: { x: W - EDGE - 440, y: 572, w: 440, h: 34 },
    }
  }

  // ---- dist: the drawing

  const share = (part, all) => {
    const percent = (100 * part) / all,
      // 199 of 200 are not all of them.
      finer = (percent < 10 && percent % 1 > 0.05) || (part < all && Math.round(percent) === 100)
    return (finer ? percent.toFixed(1) : Math.round(percent)) + '%'
  }

  function drawDist(view, scene) {
    const crowd = crowdOf(scene),
      { groups, line, caught, left, worth } = crowd,
      of = (dots) => standsFor(dots, worth),
      side = left ? 'left' : 'right',
      rest = line && !left ? line.bins : 0, // where the line waits: nothing is on the side that it counts
      steps = list(scene.steps),
      at = distLayout(scene),
      bins = groups.flatMap((group) => group.at),
      svg = shape('svg', { class: 'sc-dist', viewBox: `0 0 ${W} ${H}`, role: 'img' })
    view.stage.append(svg)

    // ---- The axis with its slider, and the line that the learner can drag

    const scale = shape('g', { class: 'sc-dist-axis' }),
      lines = shape('g', { class: 'sc-dist-axis' }), // above the dots
      middle = line && middles(crowd),
      wide = line && (line.max - line.min) / line.bins,
      xOf = (n) => at.axis.x + n * at.axis.part, // n counts the parts of the axis
      // A number beside a line: 770 and not 770.0, 0 and not -0.
      written = (n, digits) => {
        const shown = Number(n.toFixed(digits)) || 0
        return brief(shown, decimalsOf(shown))
      },
      // The line stands where a part of the axis begins, such as 1.96.
      inFigures = (n, most) => decimalsOf(Number(n.toPrecision(most))),
      digits = line ? Math.max(inFigures(line.min, 4), inFigures(wide, 3)) : 0,
      onLine = (n) => written(line.min + n * wide, digits),
      // Nobody knows where in its part a dot lies, so a mean is right to about a fifth of a part.
      about = (n) => written(n, limit(-Math.floor(Math.log10(wide / 5)), 0, 6))
    svg.append(scale)
    const flags = {}
    let track = null
    if (line) {
      const { x, y, w } = at.axis
      scale.append(shape('path', { d: `M${x} ${y}H${x + w}`, class: 'sc-dist-floor' }))
      const ticks = axis(line.min, line.max, 6)
      for (const tick of ticks.ticks) {
        const n = (tick - line.min) / wide
        if (n < -0.001 || n > line.bins + 0.001) continue
        scale.append(
          shape(
            'text',
            { x: round(xOf(n)), y: y + 64, class: 'sc-amount-tick', 'text-anchor': 'middle' },
            compact(tick, ticks.step),
          ),
        )
      }
      for (const name of ['median', 'mean', 'cut']) {
        flags[name] = {
          line: shape('path', { class: 'sc-dist-line sc-dist-' + name }),
          text: shape('text', { class: 'sc-dist-flag', y: at.axis.ceiling - 20, 'text-anchor': 'middle' }),
        }
        lines.append(flags[name].line, flags[name].text)
      }
      track = place(make('input', 'sc-sim-track sc-dist-track'), { x: x - 14, y: y + 9, w: w + 28, h: 28 })
      track.type = 'range'
      track.min = 0
      track.max = line.bins
      track.step = 1
      track.setAttribute('aria-label', 'Move the line')
      track.addEventListener('input', () => {
        const wanted = Number(track.value)
        view.finish()
        cut = wanted
        withCut = true
        paint()
        tell(true)
      })
      view.stage.append(track, place(make('div', 'sc-dist-name', line.label), at.axisName))
      view.interactive = true
    }

    // ---- The dots, and a head for each group

    const outlines = outlinesOf(view, groups)
    const layers = groups.map((group, i) => {
        const layer = shape('g', { class: 'sc-dist-group' + view.tone(group.label, i) })
        svg.append(layer)
        return layer
      }),
      dots = groups.flatMap((group, i) =>
        Array.from({ length: group.count }, () => {
          const dot = shape('path')
          layers[i].append(dot)
          return dot
        }),
      ),
      groupOf = groups.flatMap((group, i) => Array(group.count).fill(i)),
      // A dark edge keeps the arrows apart from the dots that they cross.
      traces = ['sc-dist-edge', 'sc-dist-trace'].map((name) => shape('path', { class: name }))
    svg.append(lines, ...traces)
    const heads = groups.map((group, i) => {
      const head = place(make('div', 'sc-dist-head' + view.tone(group.label, i)), { ...at.heads[i], x: 0 }),
        first = make('div', 'sc-dist-count'),
        counted = make('div', 'sc-dist-counted')
      first.style.width = at.heads[i].taken + 'px'
      first.append(badge(outlines[i], 30), make('b', '', of(group.count)), make('span', '', group.label))
      if (groups.length > 3) head.classList.add('sc-dist-many')
      head.append(first, counted)
      if (group.label) view.stage.append(head)
      return { head, counted }
    })
    const result = at.result && place(make('div', 'sc-dist-result'), at.result),
      resultNumber = make('b'),
      resultText = make('span')
    if (result) {
      result.append(resultNumber, resultText)
      view.stage.append(result)
    }
    // The key has one sign for each shape that the dots have at the time.
    const each = text(scene.each) || (worth === 1 ? '' : of(1)),
      signs = [0, 1, 2, 3].map((shape) => badge(shape, 22))
    if (each) {
      const caption = place(make('div', 'sc-dist-each'), at.caption),
        row = make('span', 'sc-dist-signs')
      row.append(...signs)
      caption.append(row, make('span', '', '= ' + each))
      view.stage.append(caption)
    }
    // "9 of 59 = 15%": the part in the colour of its group, then the whole, then the share in large.
    let shareBox = null,
      sharePart,
      shareWhole,
      sharePercent,
      shareWords = ''
    if (at.share) {
      shareBox = place(make('div', 'sc-dist-share'), at.share)
      sharePart = make('b')
      shareWhole = make('span')
      sharePercent = make('b', 'sc-dist-percent')
      shareBox.append(sharePart, shareWhole, sharePercent)
      view.stage.append(shareBox)
    }
    const speak = listener(view)

    // ---- One picture

    // What is on the screen: the place and size of every dot, where the heads stand, and the line.
    let now = at.crowd.dots.map(({ x, y }) => ({ x, y })),
      size = at.crowd.size,
      headsAt = at.heads.map((head) => head.row),
      cut = rest,
      withCut = false,
      shown = -1,
      state = distState(scene, -1)

    function paintDots() {
      const scale = round(size * 10) / 100
      for (let i = 0; i < dots.length; i++)
        dots[i].setAttribute('transform', `translate(${round(now[i].x)} ${round(now[i].y)})scale(${scale})`)
      heads.forEach(({ head }, i) => (head.style.transform = `translateX(${round(headsAt[i])}px)`))
    }

    const counts = (bin) => (left ? bin + 0.5 < cut : bin + 0.5 > cut)

    /** The share of one group among the dots of the groups shown so far: with a line, among those it counts. */
    function paintShare() {
      if (!shareBox) return
      const i = groups.findIndex((group) => group.k === state.share),
        seen = groups.map((group) =>
          !state.on.includes(group.k) ? 0 : withCut ? group.at.filter(counts).length : group.count,
        ),
        all = seen.reduce((sum, n) => sum + n, 0),
        has = i >= 0 && state.on.includes(state.share) && all > 0
      shareBox.classList.toggle('sc-dist-seen', has)
      shareWords = has ? `${of(seen[i])} of ${of(all)} are “${groups[i].label}”: ${share(seen[i], all)}` : ''
      if (!has) return
      set(sharePart, { class: view.tone(groups[i].label, i).trim() })
      say(sharePart, of(seen[i]))
      say(shareWhole, ` of ${of(all)} = `)
      say(sharePercent, share(seen[i], all))
    }

    /** The line, and everything that is counted on its side. */
    function paint() {
      paintShare()
      if (!line) return
      const counted = groups.map((group) => group.at.filter(counts).length)
      bins.forEach((bin, i) => dots[i].classList.toggle('sc-dist-out', withCut && !counts(bin)))
      // Names that would touch are pushed apart. Each keeps its line, which ends at the place it means.
      const places = {
          cut,
          mean: (middle.mean - line.min) / wide,
          median: (middle.median - line.min) / wide,
        },
        words = {
          cut: withCut ? onLine(Math.round(cut)) : 'drag to count',
          mean: 'mean ' + about(middle.mean),
          median: 'median ' + about(middle.median),
        },
        // The line is there from the beginning, at an end of the axis, and waits to be used.
        seen = ['median', 'mean', 'cut']
          .filter((name) => name === 'cut' || state.marks.includes(name))
          .sort((a, b) => places[a] - places[b]),
        widths = seen.map((name) => widthOf(words[name]) * 29 + 8),
        lefts = sideBySide(
          seen.map((name) => xOf(places[name])),
          widths,
          12,
          EDGE,
          W - EDGE,
        )
      for (const name of ['median', 'mean', 'cut']) {
        const { line: path, text: flag } = flags[name],
          i = seen.indexOf(name),
          x = round(xOf(places[name]))
        for (const element of [path, flag]) {
          element.classList.toggle('sc-dist-seen', i >= 0)
          element.classList.toggle('sc-dist-idle', name === 'cut' && !withCut)
        }
        if (i < 0) continue
        const middle = round(lefts[i] + widths[i] / 2)
        set(path, {
          d: `M${middle} ${at.axis.ceiling - 11}L${x} ${at.axis.ceiling + 8}V${at.axis.y + (name === 'cut' ? 23 : 0)}`,
        })
        set(flag, { x: middle })
        say(flag, words[name])
      }
      groups.forEach((group, i) => {
        const n = counted[i]
        let words = of(n) + ' right of the line' + (groups.length < 4 ? ', ' + share(n, group.count) : '')
        if (caught === i) words = `✓ ${of(n)} found  ✗ ${of(group.count - n)} missed`
        else if (caught >= 0) words = `✗ ${of(n)} false ${of(n) === '1' ? 'alarm' : 'alarms'}`
        say(heads[i].counted, withCut && groups.length + (caught >= 0) > 1 ? words : '')
      })
      if (result) {
        const all = counted.reduce((sum, n) => sum + n, 0)
        // The share of what the line should find is the same number. It stands there once.
        result.classList.toggle('sc-dist-seen', withCut && !(shareWords && groups[caught]?.k === state.share))
        if (caught >= 0) {
          say(resultNumber, all ? share(counted[caught], all) : '–')
          say(
            resultText,
            all
              ? `of the ${of(all)} ${side} of the line are “${groups[caught].label}”`
              : `nothing is ${side} of the line`,
          )
        } else {
          say(resultNumber, share(all, dots.length))
          say(resultText, `are right of the line: ${of(all)} of ${of(dots.length)}`)
        }
      }
      // While the lesson moves the line, the thumb may stand between two parts of the axis.
      track.step = Number.isInteger(cut) ? 1 : 'any'
      track.value = cut
      track.setAttribute('aria-valuetext', words.cut)
    }

    /**
     * Without movement: one dot of each group leaves a ring at its old place, with an arrow to its new one.
     * They say that these are the same dots. Another arrow says from where the line has come.
     */
    function leaveTrace(before, after) {
      let d = ''
      if (before.arrange !== after.arrange)
        groups.forEach((_, i) => {
          // The one from the middle of its group, where the ring does not touch anything else.
          const members = at[before.arrange].dots.filter((_, j) => groupOf[j] === i),
            x = members.reduce((sum, dot) => sum + dot.x, 0) / members.length,
            y = at.field.y + 0.45 * at.field.h,
            off = members.map((dot) => Math.hypot(dot.x - x, dot.y - y)),
            one = groupOf.indexOf(i) + off.indexOf(Math.min(...off)),
            [a, b] = [before, after].map(({ arrange }) => at[arrange].dots[one]),
            far = Math.hypot(b.x - a.x, b.y - a.y),
            r = at[before.arrange].size + 5,
            away = (place, by) => [place.x + ((b.x - a.x) / far) * by, place.y + ((b.y - a.y) / far) * by]
          if (far < 60) return
          d += `M${round(a.x - r)} ${round(a.y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
          d += arrow(...away(a, r), ...away(b, -r))
        })
      const [from, to] = [before, after].map(({ cut }) => line && xOf(cut ?? rest))
      if (after.cut != null && Math.abs(from - to) > 40)
        d += arrow(from, at.axis.ceiling + 26, to + (from > to ? 7 : -7), at.axis.ceiling + 26)
      for (const path of traces) set(path, { d })
    }

    /** The picture in words, for those who listen: aloud if the learner has done this. */
    function tell(aloud) {
      const words = [dots.length + ' dots' + (text(scene.each) ? ', each ' + text(scene.each) : '')]
      groups.forEach((group, i) => {
        if (state.on.includes(group.k))
          words.push(
            [of(group.count) + ' ' + group.label, heads[i].counted.textContent].filter(Boolean).join(': '),
          )
      })
      if (shareWords) words.push(shareWords)
      if (withCut && result) words.push(resultNumber.textContent + ' ' + resultText.textContent)
      set(svg, { 'aria-label': words.join('. ') })
      speak(words.join('. '), aloud)
      // A crowd without an axis has nothing to hold, so scenes.js announces it as one picture.
      if (view.words) say(view.words, words.join('. '))
    }

    view.after = (_, instant, step) => {
      const wanted = distState(scene, step),
        to = at[wanted.arrange],
        // A crowd that was not there yet does not walk in. It appears where it belongs.
        moves = shown >= 0 && now.some((dot, i) => dot.x !== to.dots[i].x || dot.y !== to.dots[i].y),
        from = now.map(({ x, y }) => ({ x, y })),
        fromSize = size,
        fromHeads = [...headsAt],
        toHeads = at.heads.map((head) => (wanted.arrange === 'groups' ? head.groups : head.row)),
        piled = wanted.arrange === 'histogram',
        toCut = wanted.cut ?? rest,
        fromCut = piled ? cut : toCut,
        said = steps[step]
      state = wanted
      shown = step
      svg.classList.toggle('sc-dist-seen', step >= 0)
      view.stage.classList.toggle('sc-dist-piled', piled)
      for (const name of ['mean', 'median'])
        flags[name]?.line.classList.toggle('sc-now', [said?.mark].flat().includes(name))
      flags.cut?.line.classList.toggle('sc-now', number(said?.cut) !== undefined)
      groups.forEach((group, i) => {
        const on = !group.label || wanted.on.includes(group.k),
          quiet = on && wanted.now.length > 0 && !wanted.now.includes(group.k)
        layers[i].classList.toggle('sc-dist-known', on)
        layers[i].classList.toggle('sc-dist-quiet', quiet)
        heads[i].head.classList.toggle('sc-dist-seen', on)
        heads[i].head.classList.toggle('sc-now', wanted.now.includes(group.k))
      })
      const shapeOf = groups.map((_, i) => (layers[i].classList.contains('sc-dist-known') ? outlines[i] : 0))
      dots.forEach((dot, i) => set(dot, { d: mark(shapeOf[groupOf[i]], 10) }))
      signs.forEach((sign, shape) => sign.classList.toggle('sc-dist-unused', !shapeOf.includes(shape)))
      withCut = piled && (withCut || wanted.cut != null)

      // First the dots walk, then the line comes in from its end and counts what it passes.
      const walk = moves ? motion.morph : 0,
        slide = withCut && fromCut !== toCut ? 1100 : 0
      film(view, walk + slide, instant, (passed) => {
        const walked = glide(progress(passed, 0, walk)),
          slid = glide(progress(passed, walk, slide))
        now = from.map((place, i) => ({
          x: mix(place.x, to.dots[i].x, walked),
          y: mix(place.y, to.dots[i].y, walked),
        }))
        size = mix(fromSize, to.size, walked)
        headsAt = fromHeads.map((x, i) => mix(x, toHeads[i], walked))
        cut = mix(fromCut, toCut, slid)
        if (passed >= walk + slide) withCut = wanted.cut != null
        paintDots()
        paint()
        if (passed >= walk + slide) tell()
      })
      if (still()) leaveTrace(distState(scene, step - 1), wanted)
    }
    view.finish = () => {}
    paintDots()
    paint()
  }

  Scenes.add('sim', { draw: drawSim, sliders: true })
  Scenes.add('scale', { elements: ['items'], draw: drawScale })
  Scenes.add('dist', { elements: ['groups'], draw: drawDist })
  Object.assign(Scenes, {
    simulate,
    simState,
    simLayout,
    scaleState,
    scaleLayout,
    amount,
    times,
    distState,
    distLayout,
  })
})()
