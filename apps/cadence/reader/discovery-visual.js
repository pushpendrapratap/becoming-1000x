// Interactive exhibits for the exploration step. All lesson content stays text, even in SVG.
'use strict'
const DiscoveryVisual = (() => {
  const clamp = (p) => Math.max(0, Math.min(1, p))
  function round(n) {
    const short = Number(n.toPrecision(12))
    return Number.isFinite(short) ? short : n
  }
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
  const measure = (n, unit = '') => n + (unit && unit !== '%' ? ' ' : '') + unit

  function make(tag, name, text) {
    const el = document.createElement(tag)
    el.className = 'dv-' + name
    if (text != null) el.textContent = text
    return el
  }

  function svg(tag, attrs, text) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value)
    if (text != null) el.textContent = text
    return el
  }

  // `onSeen` is called once the learner has opened the last step of a sequence.
  function mount(host, visual, onChange, initialState, onSeen) {
    const root = make('div', 'stage')
    const board = make('div', 'board')
    const figure = make('div', 'figure')
    const notes = make('div', 'notes')
    const live = make('div', 'live')
    live.setAttribute('aria-live', 'polite')
    live.setAttribute('aria-atomic', 'true')
    notes.append(live)
    board.append(figure, notes)
    root.append(board)
    host.replaceChildren(root)

    const events = new AbortController()
    const listen = (el, type, fn) => el.addEventListener(type, fn, { signal: events.signal })
    function button(label, action, name = 'action') {
      const el = make('button', name, label)
      el.type = 'button'
      listen(el, 'click', action)
      return el
    }
    function slider(label, min, max, step, draw, save) {
      const el = make('input', 'range')
      el.type = 'range'
      el.min = min
      el.max = max
      el.step = step
      el.setAttribute('aria-label', label)
      listen(el, 'input', () => draw(Number(el.value)))
      listen(el, 'change', save)
      return el
    }
    // Capture keeps a horizontal drag working outside the drawing. Leave vertical scrolling to WebKit.
    function drag(el, start, move, end) {
      let pointer
      listen(el, 'pointerdown', (e) => {
        if (!e.isPrimary || e.button !== 0 || pointer != null) return
        pointer = e.pointerId
        el.setPointerCapture(pointer)
        start(e.clientX, el.getBoundingClientRect())
      })
      listen(el, 'pointermove', (e) => {
        if (pointer === e.pointerId) move(e.clientX)
      })
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        listen(el, type, (e) => {
          if (pointer !== e.pointerId) return
          pointer = null
          end(type === 'pointerup' ? e.clientX : null)
        })
      }
    }
    const view = {
      figure, notes, live, button, slider, drag, listen, save: onChange, state: initialState || {}, seen: onSeen,
    }
    let stop
    const count = (items) => Array.isArray(items) && items.length >= 2 && items.length <= 6
    if (visual?.kind === 'tiles') stop = tiles(view)
    else if (visual?.kind === 'lab' || visual?.kind === 'duel') stop = lab(view, visual)
    else if (visual?.kind === 'compare' && count(visual.labels) &&
      Array.isArray(visual.values) && visual.labels.length === visual.values.length &&
      visual.values.every(Number.isFinite)) compare(view, visual)
    else if (['sequence', 'trace'].includes(visual?.kind) && count(visual.steps) &&
      visual.steps.every((s) => s?.label && s.detail)) steps(view, visual)
    else board.replaceChildren(make('div', 'note', 'The lesson has an incomplete diagram.'))

    return () => {
      events.abort()
      stop?.()
    }
  }

  // A single selection drives the highlight, explanation and saved position.
  function choices(view, rows, update, state = index => ({ index })) {
    const { index } = view.state
    let current = Number.isInteger(index) && index >= 0 && index < rows.length ? index : 0
    const buttons = rows.map((row, i) => {
      const button = view.button(null, () => select(i), 'row')
      view.listen(button, 'keydown', (event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        const end = rows.length - 1
        const keys = { ArrowUp: Math.max(0, i - 1), ArrowDown: Math.min(i + 1, end), Home: 0, End: end }
        if (!Object.hasOwn(keys, event.key)) return
        event.preventDefault()
        event.stopPropagation()
        const target = keys[event.key]
        buttons[target].focus()
        select(target)
      })
      button.append(...row)
      view.figure.append(button)
      return button
    })
    function select(index, force = false) {
      const changed = current !== index
      current = index
      buttons.forEach((el, i) => el.setAttribute('aria-pressed', i === index))
      update(index)
      if (changed || force) view.save(state(index))
    }
    select(current)
    return (index, force) => select(index ?? (current + 1) % rows.length, force)
  }

  function steps(view, { kind, steps, fork }) {
    const first = fork ? steps.findIndex((s, i) => s.detail !== fork.steps[i]) : -1
    let changed = first >= 0 && view.state.changed === true
    let current
    const toggle = view.button('', () => {
      changed = !changed
      advance(changed ? first : current, true)
    })
    const trace = kind === 'trace'
    view.figure.className = trace ? 'dv-trace' : 'dv-route'
    const rows = steps.map((s, i) => [
      make('span', 'number', trace ? String(i + 1).padStart(2, '0') : i + 1),
      make('span', 'label', s.label),
    ])
    const next = view.button('', () => advance())
    const advance = choices(view, rows, (i) => {
      current = i
      if (i === steps.length - 1) view.seen?.()
      const counter = (trace ? 'Static trace' : 'Step') + ' · ' + (i + 1) + ' of ' + steps.length
      view.live.replaceChildren(
        make('div', 'caption', counter),
        make('div', trace ? 'code' : 'title', steps[i].label),
        make('div', trace ? 'source' : 'detail', steps[i].detail),
      )
      if (changed) {
        view.live.append(make('div', 'caption', i === first ? 'First change' :
          steps[i].detail === fork.steps[i] ? 'Same step' : 'What changes'),
          make('div', 'counter', fork.steps[i]))
      }
      toggle.textContent = changed ? 'Original only' : 'What if…'
      next.textContent = i === steps.length - 1 ? 'Start again ↺' : trace ? 'Step over →' : 'Next step →'
    }, index => first < 0 ? { index } : { index, changed })
    view.notes.append(next)
    if (first >= 0) {
      const change = make('div', 'note', 'Hypothesis · ' + fork.change)
      view.notes.append(change, toggle)
    }
  }

  // Dots use the observed span. Unlike bar lengths they do not imply a baseline at zero.
  function scale(values) {
    const low = Math.min(...values)
    const high = Math.max(...values)
    if (low === high) return () => 0.5
    if (!Number.isFinite(high - low)) return (v) => (v / 2 - low / 2) / (high / 2 - low / 2)
    return (v) => (v - low) / (high - low)
  }

  function compare(view, { labels, values, unit, condition }) {
    view.figure.className = 'dv-plot'
    const position = scale(values)
    const rows = labels.map((label, i) => {
      const track = make('span', 'track')
      const dot = make('span', 'point')
      dot.style.left = position(values[i]) * 100 + '%'
      track.append(dot)
      return [make('span', 'label', label), make('span', 'value', values[i]), track]
    })
    choices(view, rows, (i) => {
      const delta = round(values[i] - values[0])
      const points = Math.abs(delta) === 1 ? 'percentage point' : 'percentage points'
      const diffUnit = /^(%|percent)$/i.test(unit) ? points : unit
      const change = (delta > 0 ? '+' : '') + measure(delta, diffUnit)
      const reference = i === 0 ? 'Reference measurement' : (Number.isFinite(delta)
        ? change + ' compared with ' + labels[0] : 'Difference outside the numeric range')
      view.live.replaceChildren(
        make('div', 'readout', labels[i]),
        make('div', 'title', measure(values[i], unit)),
        make('div', 'detail', reference),
      )
    })
    const axis = make('div', 'axis')
    axis.append(make('span', 'tick', Math.min(...values)), make('span', 'tick', unit), make('span', 'tick', Math.max(...values)))
    view.figure.append(axis)
    view.notes.append(make('div', 'note', condition))
  }

  function lab(view, { kind, variable, min, max, step, value, expr, unit, condition, labels, exprs }) {
    // Use exactly the points on the slider. Joining them could invent intermediate values.
    const duel = kind === 'duel'
    const count = (max - min) / step
    const n = Math.round(count)
    const error = (reason) => view.figure.append(make('div', 'note', reason))
    const pair = entries => Array.isArray(entries) && entries.length === 2 &&
      entries.every(entry => typeof entry === 'string' && entry.trim())
    if (duel && (!pair(labels) || !pair(exprs))) return error('The comparison needs two labels and two formulas.')
    if (![min, max, step, value, count].every(Number.isFinite) || step <= 0 ||
      n < 1 || count > 200.000001 || value < min || value > max) {
      return error('The formula has an invalid slider range.')
    }
    const xs = Array.from({ length: n + 1 }, (_, i) => round(min + step * i))
    if (xs[0] !== min || xs[n] !== max || !xs.includes(value) || new Set(xs).size !== xs.length) {
      return error('The formula needs distinct slider stops for both endpoints and the starting value.')
    }
    const formulas = duel ? exprs : [expr]
    let series
    try {
      series = formulas.map(formula => xs.map(x => Scenes.evaluate(formula, { x })))
    } catch (err) {
      return error('Cannot plot the formula. ' + err.message)
    }
    const ys = series.flat()
    if (!ys.every(Number.isFinite)) return error('The formula is undefined at part of this range.')
    if (duel && (series.every(row => new Set(row).size === 1) ||
      series[0].every((y, i) => y === series[1][i]))) return error('The formulas need distinct, changing results.')

    // If shortening a value would hide a real gap, keep the full precision of both readings.
    const output = duel && new Set(ys.map(round)).size < new Set(ys).size ? String : round
    const y = scale(ys)
    const plot = svg('svg', { viewBox: '0 0 300 158', role: 'img',
      'aria-label': variable + ' on the horizontal axis, ' + (unit || 'result') + ' on the vertical axis' })
    const left = (i) => 10 + 280 * i / n
    const top = (v) => 146 - 134 * y(v)
    for (let i = 0; i <= 4; i++) {
      const at = 12 + i * 33.5
      plot.append(svg('path', { d: 'M10 ' + at + 'h280', stroke: '#ffffff36', 'stroke-dasharray': '3 4' }))
    }
    // Different shapes keep both series legible in monochrome and at a tie.
    const dots = series.map((row, k) => {
      const fill = k ? '#ffc688' : '#bfead0'
      row.forEach((v, i) => {
        const r = n > 50 ? 1.6 : 3.5
        plot.append(k ? svg('rect', { x: -r, y: -r, width: 2 * r, height: 2 * r, fill,
          transform: 'translate(' + left(i) + ' ' + top(v) + ') rotate(45)' }) :
          svg('circle', { cx: left(i), cy: top(v), r, fill }))
      })
      return svg('g', { 'data-series': k, fill: duel ? fill : '#ffc688', stroke: '#103c36', 'stroke-width': 2 })
    })
    dots[0].append(svg('circle', { r: duel ? 8 : 6 }))
    if (duel) dots[1].append(svg('path', { d: 'M0 -6L6 0L0 6L-6 0Z' }))
    const guide = svg('path', { stroke: '#ffc688', 'stroke-dasharray': '4 3', fill: 'none' })
    plot.append(guide, ...dots)
    const axis = make('div', 'axis')
    axis.append(make('span', 'tick', min), make('span', 'tick', max))
    const readout = make('div', 'readout')
    view.live.append(readout)
    const lines = formulas.map((formula, k) => {
      const result = make('div', 'title')
      const expression = make('div', 'code')
      if (duel) {
        const card = make('div', 'series')
        card.append(make('b', 'name', (k ? '◆ B · ' : '● A · ') + labels[k]), result, expression)
        view.live.append(card)
      } else {
        view.live.append(result)
        view.notes.append(expression)
      }
      return i => {
        const x = xs[i]
        result.textContent = measure(output(series[k][i]), unit)
        expression.textContent = formula.replace(/\bx\b/g, x < 0 ? '(' + x + ')' : String(x))
          .replaceAll('*', ' × ').replaceAll('/', ' ÷ ')
        dots[k].setAttribute('transform', 'translate(' + left(i) + ' ' + top(series[k][i]) + ')')
      }
    })
    let index
    const save = () => view.save({ x: xs[index] })
    const range = view.slider(variable, min, max, step, input => select(Math.round((input - min) / step)), save)
    const player = duel && duelControls(view, xs, series, unit, draw, save)
    function draw(i) {
      index = i
      const x = xs[i]
      range.value = x
      readout.textContent = variable + ' · x = ' + x
      lines.forEach(line => line(i))
      guide.setAttribute('d', duel ? 'M' + left(i) + ' 8V150' : 'M10 ' + top(ys[i]) + 'H' + left(i) + 'V146')
      if (duel) player.update(i)
    }
    function select(i) {
      if (duel) player.stop()
      draw(i)
    }
    let bounds
    function scrub(px) {
      const i = Math.round(clamp(((px - bounds.left) / bounds.width * 300 - 10) / 280) * n)
      select(i)
    }
    view.drag(plot, (px, box) => { bounds = box; scrub(px) }, scrub, (px) => {
      if (px != null) scrub(px)
      save()
    })
    const domain = output(Math.min(...ys)) + ' to ' + measure(output(Math.max(...ys)), unit)
    view.figure.append(make('div', 'note', '↑ Output · ' + domain), plot, range, axis)
    if (duel) {
      view.figure.className = 'dv-duel'
      view.figure.append(player.controls)
    }
    view.notes.append(make('div', 'note', condition))
    const restored = view.state.x
    draw(xs.indexOf(xs.includes(restored) ? restored : value))
    if (duel) return player.stop
  }

  function duelControls(view, xs, [a, b], unit, draw, save) {
    const gap = make('div', 'gap')
    view.live.append(gap)
    // A sign change only brackets a switch. There may be no input where the values tie.
    // Decimal arithmetic can differ by one rounding step (0.1 × 3 versus 0.3).
    const order = a.map((v, i) => Math.abs(b[i] - v) <= Number.EPSILON *
      Math.max(Math.abs(v), Math.abs(b[i])) ? 0 : Math.sign(b[i] - v))
    const ties = [], switches = []
    order.forEach((sign, i) => {
      if (!sign && order[i - 1] !== 0) ties.push(i)
      if (sign * order[i - 1] < 0) switches.push(i)
    })
    let frame, index, paused = false
    const last = xs.length - 1
    const controls = make('div', 'controls')
    const play = view.button(reduced() ? 'Step →' : 'Play', toggle)
    controls.append(play)
    function jump(label, stops) {
      if (stops.length) controls.append(view.button(label, () => {
        stop()
        draw(stops.find(i => i > index) ?? stops[0])
        save()
      }))
    }
    jump('Find tie', ties)
    jump('Find switch', switches)
    function update(i) {
      index = i
      const delta = round(b[i] - a[i])
      const points = Math.abs(delta) === 1 ? 'percentage point' : 'percentage points'
      const diffUnit = /^(%|percent)$/i.test(unit) ? points : unit
      const flip = switches.includes(i) ? ' · Order flips from ' + xs[i - 1] + ' to ' + xs[i] : ''
      const difference = Number.isFinite(delta)
        ? 'B − A = ' + (delta > 0 ? '+' : '−') + measure(Math.abs(delta), diffUnit)
        : 'Difference outside the numeric range'
      gap.textContent = order[i] ? difference + flip : a[i] === b[i] ? 'Tie' : 'Near tie · rounding precision'
    }
    function stop() {
      if (frame != null) cancelAnimationFrame(frame)
      frame = null
      paused = false
      view.live.setAttribute('aria-live', 'polite')
      play.textContent = reduced() ? 'Step →' : 'Play'
    }
    function toggle() {
      if (frame != null) {
        stop()
        paused = true
        play.textContent = 'Resume'
        save()
        return
      }
      if (reduced()) {
        draw((index + 1) % xs.length)
        save()
        return
      }
      const first = paused ? index : 0
      const start = performance.now()
      const interval = Math.max(40, 3600 / last)
      view.live.setAttribute('aria-live', 'off')
      play.textContent = 'Pause'
      draw(first)
      function advance(time) {
        const i = Math.min(last, first + Math.floor(Math.max(0, time - start) / interval))
        if (i === last || reduced()) {
          stop()
          play.textContent = reduced() ? 'Step →' : 'Replay'
          draw(i)
          save()
        } else {
          if (i !== index) draw(i)
          frame = requestAnimationFrame(advance)
        }
      }
      frame = requestAnimationFrame(advance)
    }
    return { controls, update, stop }
  }

  // Four rigid right triangles move on a 7 × 7 floor. The two outside tiles clear the
  // diagonal route first, so the peach area stays constant even halfway through a drag.
  function tiles(view) {
    let a = [2, 3, 4, 5].includes(view.state.a) ? view.state.a : 3
    let swap = Number.isFinite(view.state.swap) ? clamp(view.state.swap) : 0
    let frame
    function stop() {
      if (frame != null) cancelAnimationFrame(frame)
      frame = null
    }
    const save = () => view.save({ a, swap })
    const floor = svg('svg', { viewBox: '-5 -5 220 220', role: 'img',
      'aria-label': 'Drag horizontally to rearrange four right triangles on a seven by seven floor.' })
    view.figure.className = 'dv-floor'
    const range = view.slider('Slide the tiles', 0, 100, 1, (v) => { stop(); draw(v / 100) }, save)
    const axis = make('div', 'axis')
    axis.append(make('span', 'tick', 'Two gaps'), make('span', 'tick', 'One gap'))
    view.figure.append(floor, range, axis)
    const equation = make('div', 'formula')
    const heading = make('div', 'title')
    view.live.append(make('div', 'caption', 'Area uncovered'), heading, equation)
    const controls = make('div', 'controls')
    const join = view.button('', travel)
    controls.append(join, view.button('Reshape tiles', () => {
      stop()
      a = a === 5 ? 2 : a + 1
      build()
      draw(0)
      save()
    }))
    view.notes.append(controls, make('div', 'note', 'Drag the tiles or use the slider. The longest side of each tile is c.'))

    const before = svg('g', { 'font-size': 22 })
    const after = svg('text', { x: 105, y: 105, 'font-size': 28 }, 'c²')
    const pieces = [0, 1, 2, 3].map(() => svg('g', {}))
    function build() {
      const t = a * 30, u = 210 - t
      const grid = svg('g', { stroke: '#b67c4975' })
      for (let i = 30; i < 210; i += 30) {
        grid.append(svg('path', { d: 'M0 ' + i + 'h210M' + i + ' 0v210' }))
      }
      before.replaceChildren(svg('text', { x: t / 2, y: u + t / 2 }, a + '²'),
        svg('text', { x: t + u / 2, y: u / 2 }, (7 - a) + '²'))
      const gaps = svg('g', { 'text-anchor': 'middle', 'dominant-baseline': 'central',
        'font-family': 'Georgia, serif', fill: '#103c36' })
      gaps.append(before, after)
      pieces.forEach((piece, i) => {
        const badge = svg('g', { transform: 'translate(' + t / 3 + ' ' + u / 3 + ') rotate(' + -90 * i + ')' })
        badge.append(svg('circle', { r: 10, fill: '#12483f' }),
          svg('text', { fill: '#e0f9eb', 'font-size': 12, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, i + 1))
        piece.replaceChildren(
          svg('path', { d: 'M0 0H' + t + 'L0 ' + u + 'Z', fill: i % 2 ? '#227161' : '#2e8270',
            stroke: '#bfead0', 'stroke-width': 1.3 }),
          svg('path', { d: 'M0 10H10V0', fill: 'none', stroke: '#bfead0' }), badge,
        )
      })
      floor.replaceChildren(svg('rect', { width: 210, height: 210, fill: '#fbd5a6' }), grid, gaps, ...pieces,
        svg('rect', { width: 210, height: 210, fill: 'none', stroke: '#fafff8', 'stroke-width': 1.5 }))
    }
    function draw(p) {
      swap = clamp(p)
      const t = a * 30, u = 210 - t, b = 7 - a, area = a * a + b * b
      const outer = 1 - clamp(swap / 0.56), middle = clamp((swap - 0.56) / 0.44)
      const poses = [[0, 0], [210, u * outer], [t + u * middle, u + t * middle], [t * outer, 210]]
      poses.forEach(([x, y], i) => pieces[i].setAttribute('transform', 'translate(' + x + ' ' + y + ') rotate(' + i * 90 + ')'))
      before.setAttribute('opacity', clamp(1 - 10 * swap))
      after.setAttribute('opacity', clamp(10 * swap - 9))
      range.value = Math.round(100 * swap)
      range.setAttribute('aria-valuetext', swap === 1 ? 'One square' : swap === 0 ? 'Two squares' : range.value + '%')
      join.textContent = swap > 0.5 ? 'Separate gaps' : 'Join gaps'
      const title = swap === 1 ? 'One gap. Same area.' : swap === 0 ? 'Four tiles. Two gaps.' : 'Same uncovered area'
      const formula = (swap === 0 || swap === 1
        ? a + '² + ' + b + '² = ' + (swap === 1 ? 'c² = ' : '')
        : '49 − ' + (2 * a * b) + ' = ') + area
      if (heading.textContent !== title) heading.textContent = title
      if (equation.textContent !== formula) equation.textContent = formula
    }
    function travel() {
      stop()
      const from = swap, to = swap > 0.5 ? 0 : 1, start = performance.now()
      function move(time) {
        const p = reduced() ? 1 : clamp((time - start) / 1350)
        draw(p === 1 ? to : from + (to - from) * p * p * (3 - 2 * p))
        if (p < 1) frame = requestAnimationFrame(move)
        else save()
      }
      move(start)
    }
    let origin, start, span
    const slide = (px) => draw(start + (px - origin) / span)
    view.drag(floor, (px, box) => {
      stop()
      origin = px
      start = swap
      span = box.width / 2
    }, slide, (px) => {
      if (px != null && Math.abs(px - origin) < 4) return travel()
      if (px != null) slide(px)
      save()
    })
    build()
    draw(swap)
    return stop
  }

  return { mount }
})()
