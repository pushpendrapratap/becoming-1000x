'use strict'
// Draws one scene of an animated lesson and moves it from step to step. Nothing else: the list of
// lessons, playback, narration and keys are in lesson.js, and the scene's title is drawn there too.
//
// This file uses nothing from the rest of the reader and defines one name, `Scenes`, so it also loads
// alone in Node (tests/js/scenes.test.js) and in a plain page (tests/lessons/demo.html).
//
//   Scenes.draw(host, scene, options)   fill host; returns { apply(step, instant), destroy() }
//   Scenes.flatten(lesson)              every step in order, as { scene, step, say, id }
//   Scenes.evaluate(expr, values)       the value of a lab formula
//   Scenes.layout(scene)                where a diagram, sequence or system map puts its boxes
//   Scenes.state(scene, step)           which elements are visible and which are highlighted
//   Scenes.tones(lesson)                the colour of each thing that a lesson keeps coming back to
//   Scenes.add(kind, {elements, draw})  a kind of scene that lives in a file of its own
//   Scenes.kit                          the helpers such a file draws with
//
// scenes-data.js, scenes-math.js, scenes-amounts.js and scenes-ideas.js add the pictures that change
// from step to step: a log that fills up, a curve that bends, a tank that runs dry, a timeline. They
// load after this file.
//
// A lesson is written by a language model, so two rules hold everywhere below:
//   - Its text is data. It reaches the page through textContent and attributes, never as HTML, and a
//     lab formula is read by the small parser in `evaluate`, never by eval.
//   - Any field may be missing or odd. Draw what is there instead of throwing.
//
// The stage has a fixed size, W by H, and is scaled to fit its host. A scene is therefore composed
// once, like a frame of a video, and looks the same in a small window. docs/architecture.md
// ("Lessons") describes the fields of every kind of scene.
const Scenes = (() => {
  const W = 1200,
    H = 620,
    PAD = 40

  const list = (value) => (Array.isArray(value) ? value : [])
  const text = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '')
  const isKey = (value) => typeof value === 'string' || typeof value === 'number'
  const limit = (n, low, high) => Math.max(low, Math.min(n, high))

  // ---- Lab formulas

  const FUNCTIONS = {
    min: Math.min,
    max: Math.max,
    sqrt: Math.sqrt,
    abs: Math.abs,
    exp: Math.exp,
    ln: Math.log,
    log: Math.log10,
    log2: Math.log2,
    // Math.round and Python's round disagree on halves. Both evaluators use this instead.
    round: (x) => Math.floor(x + 0.5),
    floor: Math.floor,
    ceil: Math.ceil,
    sin: Math.sin, // of an angle in radians, as in any programming language
    cos: Math.cos,
    tan: Math.tan,
  }
  const TOKEN = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([A-Za-z_]\w*)|([-+*/^(),]))/y

  /** The value of `expr` with the given variables. Throws on anything outside the small grammar. */
  function evaluate(expr, values = {}) {
    if (typeof expr !== 'string') throw Error('The formula is missing.')
    const tokens = []
    TOKEN.lastIndex = 0
    while (TOKEN.lastIndex < expr.length) {
      const start = TOKEN.lastIndex,
        found = TOKEN.exec(expr)
      if (!found) {
        if (!expr.slice(start).trim()) break
        throw Error('The formula has a character that is not allowed.')
      }
      if (found[1]) tokens.push({ number: Number(found[1]) })
      else if (found[2]) tokens.push({ name: found[2] })
      else tokens.push({ sign: found[3] })
    }
    let at = 0
    const sign = (s) => tokens[at]?.sign === s && ++at

    // Lowest to highest: + -, then * /, then a leading minus, then ^ (so that -2^2 is -4).
    function sum() {
      let value = product()
      for (;;) {
        if (sign('+')) value += product()
        else if (sign('-')) value -= product()
        else return value
      }
    }
    function product() {
      let value = negated()
      for (;;) {
        if (sign('*')) value *= negated()
        else if (sign('/')) value /= negated()
        else return value
      }
    }
    function negated() {
      return sign('-') ? -negated() : power()
    }
    function power() {
      const base = atom()
      // The exponent may carry its own minus, and 2^3^2 is 2^(3^2).
      return sign('^') ? Math.pow(base, negated()) : base
    }
    function atom() {
      const token = tokens[at++]
      if (!token) throw Error('The formula ends too early.')
      if ('number' in token) return token.number
      if (token.sign === '(') {
        const value = sum()
        if (!sign(')')) throw Error('The formula has an unclosed bracket.')
        return value
      }
      if (!token.name) throw Error('The formula has a sign in the wrong place.')
      if (tokens[at]?.sign === '(') return call(token.name)
      if (Object.hasOwn(values, token.name) && typeof values[token.name] === 'number')
        return values[token.name]
      if (token.name === 'pi') return Math.PI
      throw Error('The formula uses an unknown name: ' + token.name)
    }
    function call(name) {
      if (!Object.hasOwn(FUNCTIONS, name)) throw Error('The formula uses an unknown function: ' + name)
      at++
      const inputs = []
      if (!sign(')')) {
        do inputs.push(sum())
        while (sign(','))
        if (!sign(')')) throw Error('The formula has an unclosed bracket.')
      }
      const anyNumber = name === 'min' || name === 'max'
      if (anyNumber ? !inputs.length : inputs.length !== 1)
        throw Error(name + ' was given the wrong number of values.')
      return FUNCTIONS[name](...inputs)
    }

    const value = sum()
    if (at < tokens.length) throw Error('The formula has something left over at the end.')
    return value
  }

  // ---- Steps

  /** Every step of a lesson in order. Position in this list is the step number that narration uses. */
  function flatten(lesson) {
    const steps = []
    list(lesson?.scenes).forEach((scene, i) =>
      list(scene?.steps).forEach((step, j) =>
        steps.push({ scene: i, step: j, say: text(step?.say), id: text(step?.id) }),
      ),
    )
    return steps
  }

  const ELEMENTS = {
    points: ['points'],
    diagram: ['nodes', 'edges'],
    compare: ['rows'],
    sequence: ['messages'],
    chart: ['series'],
    formula: ['parts'],
    code: ['marks'],
    system: ['nodes', 'edges'],
    terms: ['terms'],
    record: ['fields'],
    why: ['parts'],
  }
  const edgeKey = (edge) => (isKey(edge?.k) ? edge.k : text(edge?.from) + '>' + text(edge?.to))
  const keyOf = (element, field) => String(field === 'edges' ? edgeKey(element) : element?.k)

  /** The keys of everything in a scene that a step can show. */
  function keysOf(scene) {
    const keys = []
    for (const field of ELEMENTS[scene?.kind] || [])
      for (const element of list(scene[field])) if (element) keys.push(keyOf(element, field))
    return keys
  }

  /**
   * What the scene looks like after step n: `on` holds the keys of the visible elements, `now` those
   * of the current step, and `values` a lab's slider positions. Step -1 is the empty stage.
   */
  function state(scene, n) {
    const steps = list(scene?.steps),
      known = new Set(keysOf(scene)),
      on = new Set(),
      now = new Set(),
      values = {},
      range = {}
    for (const v of list(scene?.vars)) {
      if (!v || !isKey(v.k)) continue
      values[v.k] = Number(v.value)
      range[v.k] = [Number.isFinite(v.min) ? v.min : -Infinity, Number.isFinite(v.max) ? v.max : Infinity]
    }
    const last = steps.length - 1,
      wanted = Number.isInteger(n) ? n : -1
    n = Math.min(wanted, last)
    // A scene without steps has nothing to wait for, so it shows everything at once.
    if (!steps.length && wanted >= 0) for (const key of known) on.add(key)
    // A key can be any word, also "constructor", which an ordinary object already has.
    const ends = Object.create(null),
      map = scene?.kind === 'system'
    if (scene?.kind === 'diagram' || map)
      for (const edge of list(scene.edges))
        if (edge) ends[edgeKey(edge)] = [String(edge.from), String(edge.to)]

    const show = (key, current) => {
      if (!known.has(key)) return
      // A map is crossed again and again, so there both ends of a link light up with it every time.
      if (current && (map || !on.has(key))) now.add(key)
      on.add(key)
    }
    for (let s = 0; s <= n; s++) {
      const current = s === n
      for (const raw of list(steps[s]?.show)) {
        const key = String(raw)
        if (current && known.has(key)) now.add(key)
        // An arrow between boxes that are not there would point at nothing.
        for (const end of ends[key] || []) show(end, current)
        show(key, current)
      }
      const set = steps[s]?.set
      // A step moves only a slider that exists, and only as far as the slider goes.
      if (set && typeof set === 'object')
        for (const k of Object.keys(set))
          if (Object.hasOwn(values, k) && Number.isFinite(set[k])) values[k] = limit(set[k], ...range[k])
    }
    // Nothing may stay hidden for good. lesson_format.py already adds forgotten elements to the last
    // step. This is the same rule, for a lesson that was written by hand. A map hides nothing: its
    // parts are always there, and one that no step mentions stays dim because the scene is not about it.
    if (n >= last && n >= 0 && !map) {
      const named = new Set(steps.flatMap((step) => list(step?.show).map(String)))
      for (const key of known)
        if (!on.has(key) && !named.has(key)) {
          on.add(key)
          now.add(key)
        }
    }
    return { on, now, values }
  }

  // ---- Where the boxes of a diagram go

  const centre = (box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 })

  function graphOf(scene) {
    const nodes = [],
      seen = new Set()
    for (const node of list(scene?.nodes)) {
      if (!node || !isKey(node.k) || seen.has(String(node.k))) continue
      seen.add(String(node.k))
      nodes.push(String(node.k))
    }
    const edges = []
    for (const edge of list(scene?.edges)) {
      if (!edge) continue
      const from = String(edge.from),
        to = String(edge.to)
      if (seen.has(from) && seen.has(to) && from !== to)
        edges.push({ k: edgeKey(edge), from, to, name: text(edge.label), extra: !!edge.extra })
    }
    return { nodes, edges }
  }

  /**
   * Layers for `flow` and `down`: each box goes one layer after the latest box that points at it. What joins
   * the way later stands right before the place where it joins, and not at the far end of a long arrow.
   */
  function layers(nodes, edges) {
    const out = Object.fromEntries(nodes.map((k) => [k, []]))
    for (const edge of edges) out[edge.from].push(edge)
    // An arrow that closes a loop is turned around for this purpose, or the layers would never end.
    const visiting = Object.create(null),
      backward = new Set()
    const visit = (k) => {
      visiting[k] = 1
      for (const edge of out[k]) {
        if (visiting[edge.to] === 1) backward.add(edge)
        else if (!visiting[edge.to]) visit(edge.to)
      }
      visiting[k] = 2
    }
    for (const k of nodes) if (!visiting[k]) visit(k)
    const before = Object.fromEntries(nodes.map((k) => [k, []]))
    for (const edge of edges)
      if (backward.has(edge)) before[edge.from].push(edge.to)
      else before[edge.to].push(edge.from)
    const rank = Object.create(null)
    const rankOf = (k) => (rank[k] ??= before[k].length ? 1 + Math.max(...before[k].map(rankOf)) : 0)
    nodes.forEach(rankOf)
    // A box moves together with everything that leads to it, as far as the arrows that leave them allow.
    const leading = (k, found = new Set()) => {
      if (!found.has(k)) for (const j of (found.add(k), before[k])) leading(j, found)
      return found
    }
    const links = nodes.flatMap((k) => before[k].map((j) => [j, k])),
      groups = nodes.map((k) => leading(k))
    for (let moved = true; moved; ) {
      moved = false
      for (const group of groups) {
        const free = Math.min(...links.filter(([a, b]) => group.has(a) && !group.has(b)).map(([a, b]) => rank[b] - rank[a] - 1)) // prettier-ignore
        if (!(free > 0 && free < Infinity)) continue
        for (const k of group) rank[k] += free
        moved = true
      }
    }
    const ranks = [],
      joined = new Set(links.flat())
    for (const k of nodes) if (joined.has(k) || !links.length) (ranks[rank[k]] ??= []).push(k)
    // A box without any arrow stands where the fewest others are.
    for (const k of nodes)
      if (links.length && !joined.has(k)) ranks.reduce((a, b) => (b.length <= a.length ? b : a)).push(k)

    // Put each box near the boxes it is joined to in the layer beside it, so fewer arrows cross.
    const neighbours = Object.fromEntries(nodes.map((k) => [k, []]))
    for (const edge of edges) {
      neighbours[edge.from].push(edge.to)
      neighbours[edge.to].push(edge.from)
    }
    const place = (r, beside) => {
      const order = ranks[r],
        other = ranks[beside]
      const weight = (k) => {
        const found = neighbours[k].map((j) => other.indexOf(j)).filter((i) => i >= 0)
        return found.length ? found.reduce((a, b) => a + b, 0) / found.length : order.indexOf(k)
      }
      const weights = new Map(order.map((k) => [k, weight(k)]))
      order.sort((a, b) => weights.get(a) - weights.get(b))
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let r = 1; r < ranks.length; r++) place(r, r - 1)
      for (let r = ranks.length - 2; r >= 0; r--) place(r, r + 1)
    }
    return ranks
  }

  /** A layer with more boxes than can be read side by side continues in the layer after it. */
  const splitTall = (ranks, most) =>
    ranks.flatMap((members) => {
      const parts = Math.ceil(members.length / most),
        each = Math.ceil(members.length / parts)
      return Array.from({ length: parts }, (_, i) => members.slice(i * each, (i + 1) * each))
    })

  /**
   * `flow` (left to right) and `down` (top to bottom). Called "main" and "cross" below: layers
   * advance along the main direction. More layers than fit in one line continue in a second line
   * that runs back the other way, so the last box of one line stands next to the first of the next.
   */
  function layeredBoxes(ranks, edges, down) {
    const crossLength = (down ? W : H) - 2 * PAD
    const widest = Math.max(...ranks.map((members) => members.length)),
      crossGap = down ? (widest > 4 ? 20 : 36) : widest > 4 ? 14 : 26

    // The sizes that follow from putting the layers into this many lines.
    const plan = (lines) => {
      const perLine = Math.ceil(ranks.length / lines),
        outside = outsideOf(ranks, edges, perLine, down),
        mainLength = (down ? H : W) - 2 * PAD - outside.before - outside.after,
        lineGap = lines > 1 ? 50 : 0,
        band = (crossLength - (lines - 1) * lineGap) / lines
      // Names of arrows stand between the layers of a flow, so long names push those apart. But the
      // boxes say more than the names do, so all gaps together get no more than a third of the width.
      const letters = lettersFor(perLine),
        named = Math.max(...edges.map((edge) => narrowest(edge.name, letters))) + 10,
        between = limit(named, 110, Math.max(120, mainLength / 3 / Math.max(1, perLine - 1)))
      const size = limit(
        (mainLength - (perLine - 1) * (down ? 64 : between)) / perLine,
        // Five boxes in a line are a little narrower, so that the names between them still fit.
        down ? 64 : perLine > 4 ? 136 : 150,
        down ? 150 : 340,
      )
      const gap = perLine > 1 ? Math.min((mainLength - perLine * size) / (perLine - 1), down ? 120 : 250) : 0
      // The arrow from one line to the next needs room for its name between them.
      const free = lines > 1 && !down ? band - 36 : band,
        crossSize = Math.min(down ? (lines > 1 ? 250 : 340) : 170, (free - (widest - 1) * crossGap) / widest),
        start = PAD + outside.before + (mainLength - perLine * size - (perLine - 1) * gap) / 2
      return { perLine, lineGap, band, size, gap, crossSize, start, outer: outside.outer }
    }
    // Four layers in a line leave room for wide boxes. But lines share the other direction, so
    // when a layer holds many boxes, fewer and longer lines keep those boxes large enough to read.
    let chosen = null
    for (let lines = Math.ceil(ranks.length / 4); lines >= 1 && !chosen; lines--) {
      const tried = plan(lines)
      if (tried.crossSize >= (down ? 150 : 56) && tried.gap >= 30) chosen = tried
    }
    const { perLine, lineGap, band, size, gap, crossSize, start, outer } = chosen || plan(Math.ceil(ranks.length / 4))

    const boxes = {}
    ranks.forEach((members, r) => {
      const line = Math.floor(r / perLine),
        along = r % perLine,
        slot = line % 2 ? perLine - 1 - along : along
      const main = start + slot * (size + gap)
      const pitch = Math.min(band / members.length, crossSize + (down ? 80 : 70))
      const first =
        PAD + line * (band + lineGap) + (band - pitch * members.length) / 2 + (pitch - crossSize) / 2
      members.forEach((k, i) => {
        const cross = first + i * pitch
        boxes[k] = down
          ? { x: cross, y: main, w: crossSize, h: size }
          : { x: main, y: cross, w: size, h: crossSize }
      })
    })
    return { boxes, outer }
  }

  /**
   * Where a line turns back, its last layer stands beside the first one of the next line. An arrow over the
   * turn may then have to pass boxes of these two layers. Inside, it would cross the arrows that arrive
   * there. So it runs round the outside, where nothing else is. This tells how much room that takes
   * `before` and `after` all layers, and for each such arrow, by its key, how wide its name may be there,
   * how far out it runs, and on which side.
   */
  function outsideOf(ranks, edges, perLine, down) {
    const at = Object.fromEntries(ranks.flatMap((members, r) => members.map((k, i) => [k, { r, i }]))),
      letters = lettersFor(down ? 4 : perLine),
      room = { before: 0, after: 0 },
      outer = {}
    for (const { k, from, to, name } of edges) {
      const [a, b] = [at[from], at[to]].sort((a, b) => a.r - b.r),
        passed = ranks[a.r].length - 1 - a.i + b.i
      if (b.r !== a.r + 1 || b.r % perLine || !passed) continue
      const side = Math.floor(a.r / perLine) % 2 ? 'before' : 'after',
        wide = !name ? 0 : down ? 260 : limit(narrowest(name, letters), 70, 150),
        // The name lies on the arrow, in the middle of it, and must not touch the boxes that it passes.
        far = Math.max(30, (!name ? 0 : down ? lineOf(letters) + 6 : wide) / 2 + 6) + 22 * (passed - 1)
      outer[k] = { side: side === 'after' ? 1 : -1, wide, far }
      room[side] = Math.max(room[side], 2 * far + 14 - PAD)
    }
    return { ...room, outer }
  }

  /** `cycle` puts every box on an oval. `hub` puts the first in the middle and the rest on the oval. */
  function ovalBoxes(nodes, hub) {
    const ring = hub ? nodes.slice(1) : nodes,
      n = ring.length
    // The fewer boxes there are, the larger they can be. Nine boxes of the smallest size fit on the
    // oval without touching, and a smaller one would cut the note under its label.
    const w = limit(312 - 15 * n, 220, 270),
      h = limit(142 - 7 * n, 92, 120)
    const rx = (W - 2 * PAD - w) / 2,
      ry = (H - 2 * PAD - h) / 2
    // Start at the top and go clockwise. Two boxes look better side by side, and four around a hub
    // look better in the corners, where they stay clear of the box in the middle.
    const corners = hub && n === 4,
      first = n === 1 ? 0 : n === 2 ? 180 : corners ? -135 : -90,
      reach = corners ? Math.SQRT2 : 1
    const boxes = {}
    if (hub && nodes.length) {
      const middle = n < 6 ? { w: 270, h: 116 } : { w: 240, h: 104 }
      boxes[nodes[0]] = { x: (W - middle.w) / 2, y: (H - middle.h) / 2, ...middle }
    }
    ring.forEach((k, i) => {
      const angle = ((first + (360 * i) / n) * Math.PI) / 180
      boxes[k] = {
        x: W / 2 + reach * rx * Math.cos(angle) - w / 2,
        y: H / 2 + reach * ry * Math.sin(angle) - h / 2,
        w,
        h,
      }
    })
    return boxes
  }

  /** The point where a line from the middle of `box` towards `target` leaves the box. */
  function leave(box, target, margin) {
    const c = centre(box),
      dx = target.x - c.x,
      dy = target.y - c.y
    if (!dx && !dy) return c
    const t = Math.min(
      dx ? (box.w / 2 + margin) / Math.abs(dx) : Infinity,
      dy ? (box.h / 2 + margin) / Math.abs(dy) : Infinity,
    )
    return { x: c.x + dx * t, y: c.y + dy * t }
  }

  const round = (n) => Math.round(n * 10) / 10

  /** A point on a curve given as its four control points, with t from 0 (start) to 1 (end). */
  function along([p1, c1, c2, p2], t) {
    const u = 1 - t,
      at = (name) =>
        u * u * u * p1[name] + 3 * u * u * t * c1[name] + 3 * u * t * t * c2[name] + t * t * t * p2[name]
    return { x: at('x'), y: at('y') }
  }

  /** A curve as the text of an SVG path. `start` is M, or L to go on from where the path is. */
  const pathOf = (curve, start) => {
    const [p1, c1, c2, p2] = curve.map((p) => round(p.x) + ' ' + round(p.y))
    return start + p1 + 'C' + c1 + ',' + c2 + ',' + p2
  }

  /**
   * A curve from one layer to the next that leaves and arrives square to the boxes, as in a flow
   * chart. `shift` moves it to one side, to leave room for the arrow that comes back.
   */
  function squareCurve(a, b, down, shift) {
    const ca = centre(a),
      cb = centre(b),
      margin = 7
    if (down) {
      const forward = b.y > a.y
      const p1 = { x: ca.x + shift, y: forward ? a.y + a.h + margin : a.y - margin },
        p2 = { x: cb.x + shift, y: forward ? b.y - margin : b.y + b.h + margin },
        middle = (p1.y + p2.y) / 2
      return [p1, { x: p1.x, y: middle }, { x: p2.x, y: middle }, p2]
    }
    const forward = b.x > a.x
    const p1 = { x: forward ? a.x + a.w + margin : a.x - margin, y: ca.y + shift },
      p2 = { x: forward ? b.x - margin : b.x + b.w + margin, y: cb.y + shift },
      middle = (p1.x + p2.x) / 2
    return [p1, { x: middle, y: p1.y }, { x: middle, y: p2.y }, p2]
  }

  /**
   * A bow from a to b. It bends to the left of its direction, by `amount` of the distance, so the
   * arrow back from b to a bends the other way and the two do not lie on top of each other.
   */
  function bowCurve(a, b, amount) {
    const ca = centre(a),
      cb = centre(b)
    const pull = {
      x: (ca.x + cb.x) / 2 + (cb.y - ca.y) * amount,
      y: (ca.y + cb.y) / 2 - (cb.x - ca.x) * amount,
    }
    const p1 = leave(a, pull, 7),
      p2 = leave(b, pull, 7)
    const towards = (p) => ({ x: p.x + ((pull.x - p.x) * 2) / 3, y: p.y + ((pull.y - p.y) * 2) / 3 })
    return [p1, towards(p1), towards(p2), p2]
  }

  /** An arrow that leaves and arrives at the same side of its two boxes, and runs `far` away from them. */
  function bracketCurve(a, b, down, { side, far }) {
    const end = (box, out) => {
      const c = centre(box)
      return down
        ? { x: c.x, y: c.y + side * (box.h / 2 + 7 + out) }
        : { x: c.x + side * (box.w / 2 + 7 + out), y: c.y }
    }
    // The middle of such a curve is three quarters as far out as its two control points.
    const out = Math.max(0, far - 7) / 0.75
    return [end(a, 0), end(a, out), end(b, out), end(b, 0)]
  }

  /**
   * How much of a curve lies on top of a box it does not belong to, or outside the stage. The count
   * stops once it is above `enough`, for a caller that looks for a curve with less.
   */
  function trouble(curve, boxes, ends, enough = Infinity) {
    const others = Object.keys(boxes).filter((k) => !ends.includes(k)).map((k) => boxes[k]) // prettier-ignore
    let count = 0
    for (let i = 1; i < 24 && count <= enough; i++) {
      const p = along(curve, i / 24)
      // Leaving the stage is worse than crossing a box: that part of the arrow would not be seen.
      if (p.x < 10 || p.x > W - 10 || p.y < 10 || p.y > H - 10) count += 4
      for (const box of others) {
        if (p.x > box.x - 9 && p.x < box.x + box.w + 9 && p.y > box.y - 9 && p.y < box.y + box.h + 9) count++
      }
    }
    return count
  }

  /** Whether one arrow begins where another one ends. The two then look like one arrow with two heads. */
  const meet = (a, b) => a.leaves !== b.leaves && Math.hypot(a.x - b.x, a.y - b.y) < 16

  /**
   * For an arrow whose plain shapes all run over some other box, where it would seem to begin or end.
   * It may then leave and arrive at any side of its two boxes, and the shortest of the free ways wins.
   * `used` holds the ends of the other arrows, as {x, y, leaves}. Where it would meet one of them,
   * this one keeps beside the middle of the side.
   */
  function wayRound(edge, boxes, best, least, used) {
    const sides = (box, leaves) =>
      [[1, 0], [-1, 0], [0, 1], [0, -1]].flatMap(([x, y]) => { // prettier-ignore
        const at = (share) => ({
          x: box.x + box.w / 2 + x * (box.w / 2 + 7) + (x ? 0 : share * box.w),
          y: box.y + box.h / 2 + y * (box.h / 2 + 7) + (y ? 0 : share * box.h),
          out: (far) => ({ x: x * far, y: y * far }),
        })
        const middle = at(0),
          taken = used.some((end) => meet({ ...middle, leaves }, end))
        return taken ? [at(-0.3), at(0.3)] : [middle]
      })
    const own = [boxes[edge.from], boxes[edge.to]]
    let shortest = Infinity
    const search = (far) => {
      for (const p of sides(own[0], true))
        for (const q of sides(own[1], false))
          for (const reach of far)
            for (const back of far) weigh(p, q, reach, back)
    }
    const weigh = (p, q, reach, back) => {
      const [leaving, arriving] = [p.out(reach), q.out(back)],
        curve = [
          { x: p.x, y: p.y },
          { x: p.x + leaving.x, y: p.y + leaving.y },
          { x: q.x + arriving.x, y: q.y + arriving.y },
          { x: q.x, y: q.y },
        ]
      let found = trouble(curve, boxes, [edge.from, edge.to], least)
      if (found > least) return
      // Through its own boxes it must not run either.
      const points = dots(curve)
      found += points.filter((point) => own.some((box) => !gapTo(point, box))).length
      if (found > least) return
      const long = points.reduce((sum, point, i) => sum + (i ? Math.hypot(point.x - points[i - 1].x, point.y - points[i - 1].y) : 0), 0) // prettier-ignore
      if (found < least || long < shortest) [best, least, shortest] = [curve, found, long]
    }
    // A few lengths are enough for most arrows. Only one that finds no free way this way tries them all.
    search([60, 120, 200, 320])
    if (least) search([30, 60, 90, 120, 160, 200, 240, 280, 320, 360, 400, 440])
    return best
  }

  /**
   * An arrow between two boxes: its path and where its head points. nameArrows adds its name. Several
   * shapes are tried, the plainest first, and the first that crosses no other box is used.
   * `twin` says that an arrow also runs the other way between the same two boxes. Without `used`, the
   * ends of the arrows so far, the answer is null when this one has to go round a box. `way` comes from
   * outsideOf, for an arrow that runs round the outside.
   */
  function arrow(edge, boxes, layout, twin, used, way) {
    const a = boxes[edge.from],
      b = boxes[edge.to],
      down = layout === 'down'
    const apart =
      layout === 'flow' ? b.x > a.x + a.w || b.x + b.w < a.x : down && (b.y > a.y + a.h || b.y + b.h < a.y)
    const forward = down ? b.y > a.y : b.x > a.x
    const shapes = way ? [bracketCurve(a, b, down, way)] : []
    if (apart)
      shapes.push(squareCurve(a, b, down, twin ? (forward ? -17 : 17) : 0))
    // A bow to the other side would lie where the twin bends, so a twin only bends its own way.
    for (const amount of twin ? [0.12, 0.3, 0.5, 0.8] : [0.12, 0.3, -0.3, 0.5, -0.5, 0.8, -0.8])
      shapes.push(bowCurve(a, b, amount))
    let best = shapes[0],
      least = Infinity
    for (const candidate of shapes) {
      const found = trouble(candidate, boxes, [edge.from, edge.to])
      if (found < least) [best, least] = [candidate, found]
      if (!found) break
    }
    if (least && !used) return null
    return finish(edge, boxes, least ? wayRound(edge, boxes, best, least, used) : best)
  }
  /** What the picture needs to know about an arrow along this curve. */
  function finish(edge, boxes, curve) {
    const [p1, , c2, p2] = curve
    const heading = c2.x === p2.x && c2.y === p2.y ? p1 : c2
    return {
      d: pathOf(curve, 'M'),
      curve,
      hidden: trouble(curve, boxes, [edge.from, edge.to]),
      tip: { x: p2.x, y: p2.y, angle: Math.atan2(p2.y - heading.y, p2.x - heading.x) },
      length: Math.hypot(p2.x - p1.x, p2.y - p1.y),
    }
  }

  // ---- Where the names of arrows go

  // About how wide a letter is, as a multiple of its size. Node has no page to measure it on.
  const LETTERS = [
    [/[ijl.,:;'|! ]/, 0.27],
    [/[frt()\-]/, 0.38],
    [/[mwMW]/, 0.86],
    [/[A-Z]/, 0.68],
    [/./s, 0.58],
  ]
  const widthOf = (line) =>
    [...line].reduce((sum, letter) => sum + LETTERS.find(([these]) => these.test(letter))[1], 0)
  const widest = (lines) => Math.max(...lines.map(widthOf))

  /** The parts of a long word between which a line may end: createTopics -> create, Topics. */
  const piecesOf = (word) => word.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[_\-./:])(?=\w)/)

  /** A name on at most four lines, each of which passes `fits`. Only a word that is too long is cut. */
  function labelLines(name, fits) {
    const lines = []
    for (let word of name.split(/\s+/).filter(Boolean)) {
      if (lines.length && fits(lines.at(-1) + ' ' + word)) {
        lines[lines.length - 1] += ' ' + word
        continue
      }
      while (!fits(word)) {
        let n = word.length - 1
        while (n > 1 && !fits(word.slice(0, n))) n--
        // Rather at the end of one of its parts, if one ends before that.
        let whole = 0
        for (const piece of piecesOf(word)) if (whole + piece.length <= n) whole += piece.length; else break // prettier-ignore
        lines.push(word.slice(0, whole || n))
        word = word.slice(whole || n)
      }
      lines.push(word)
    }
    return lines.length > 4 ? [...lines.slice(0, 3), lines[3].slice(0, -1) + '…'] : lines
  }

  const dots = (curve, n = 12) => Array.from({ length: n + 1 }, (_, i) => along(curve, i / n))
  const near = (a, b, margin) =>
    a.x < b.x + b.w + margin &&
    b.x < a.x + a.w + margin &&
    a.y < b.y + b.h + margin &&
    b.y < a.y + a.h + margin
  const boxOf = (name) => name && { x: name.x, y: name.y, w: name.w, h: name.h, lines: name.lines }
  const cheapest = (places) => places.reduce((a, b) => (b.cost < a.cost ? b : a))

  /** How far a point is from a box. Inside it is 0. */
  const gapTo = (p, box) =>
    Math.hypot(Math.max(box.x - p.x, 0, p.x - box.x - box.w), Math.max(box.y - p.y, 0, p.y - box.y - box.h))

  const TOUCHED = 9000 // what it costs a name to lie on a box or on another name: more than anything else
  /**
   * The best place for a name around `at`, moved up or down in steps of 8, or `sideways`. It keeps
   * clear of the boxes in `taken`, rather stands beside the arrows that run through `points` than on
   * them, and stays close to its `own` arrow: beside another arrow it would name that one.
   */
  function freePlace(at, { w, h }, taken, points, own, cost = 0, sideways = false) {
    let best = null
    // From the middle outwards, until even an empty place would be too far away to be better.
    for (let n = 0; n < 156 && !(best && cost + 8 * Math.ceil(n / 2) >= best.cost); n++) {
      const shift = (n % 2 ? -8 : 8) * Math.ceil(n / 2),
        box = { x: at.x - w / 2, y: at.y - h / 2, w, h }
      box[sideways ? 'x' : 'y'] += shift
      if (sideways ? box.x < 6 || box.x + w > W - 6 : box.y < 6 || box.y + h > H - 6) continue
      const touched = taken.filter((other) => near(box, other, 4)).length,
        covered = points.filter((p) => near(box, { ...p, w: 0, h: 0 }, 4)).length,
        away = Math.max(0, Math.min(...own.map((p) => gapTo(p, box))) - 14),
        price = cost + Math.abs(shift) + 14 * covered + TOUCHED * touched + 5 * away
      if (!best || price < best.cost) best = { ...box, cost: price }
    }
    return best || { x: limit(at.x - w / 2, 6, W - 6 - w), y: limit(at.y - h / 2, 6, H - 6 - h), w, h, cost: Infinity }
  }

  /** How large the names of arrows are. With more boxes in a line there is less room between them. */
  const lettersFor = (perLine) => (perLine < 3 ? 24 : perLine < 4 ? 22 : 20)
  /** The width of the plate under a name, and the height of one of its lines. */
  const plateOf = (lines, letters) => widest(lines) * letters + 22
  const lineOf = (letters) => Math.round(letters * 1.22)
  const SMALLEST = 16
  /**
   * The lines of a name, as wide as `most` allows, and the size of its letters. Smaller letters are better
   * than a word that is cut in two, and a wider plate is better than letters that nobody can read.
   */
  function fitName(name, most, letters) {
    const pieces = name.split(/\s+/).filter(Boolean).flatMap(piecesOf),
      needed = (size) => Math.max(0, ...pieces.map((piece) => plateOf([piece], size)))
    let size = letters
    while (size > SMALLEST && needed(size) > most) size--
    const wide = Math.max(most, needed(size))
    return { letters: size, lines: labelLines(name, (line) => plateOf([line], size) <= wide) }
  }
  /** The narrowest plate that holds this name on two lines. */
  function narrowest(name, letters) {
    const words = name.split(/\s+/)
    return Math.min(
      ...words.map((_, i) => plateOf([words.slice(0, i).join(' '), words.slice(i).join(' ')], letters)),
    )
  }

  /**
   * Names for the arrows, clear of every box. In a flow their lines fit between two columns, where
   * they move up and down. In a down layout there is room for one line between two rows, where they
   * move sideways. Around a hub or in a cycle they do either.
   */
  function nameArrows(edges, arrows, boxes, kind, outer = {}) {
    const all = Object.values(boxes),
      starts = [...new Set(all.map((box) => box.x))].sort((a, b) => a - b),
      gaps = kind === 'flow' ? starts.slice(1).map((x, i) => x - starts[i] - all[0].w) : []
    const down = kind === 'down',
      // What counts is how many boxes stand side by side. Around an oval, each takes some of the room.
      abreast = down ? Math.max(...all.map((box) => all.filter((other) => other.y === box.y).length)) : 0,
      letters = lettersFor(down ? 2 * abreast : kind === 'flow' ? starts.length : all.length - 2),
      ways = down ? [true] : kind === 'flow' ? [false] : [false, true],
      room = down ? 340 : Math.max(90, Math.min(12 * letters, ...gaps) - 9)
    const taken = [...all]
    // A level arrow in a flow has only the place above or below it, so its name comes first.
    const steep = ({ k }) => !down && Math.abs(arrows[k].curve[3].y - arrows[k].curve[0].y) > 20
    for (const { k, name } of [...edges].sort((a, b) => steep(a) - steep(b))) {
      const { curve, length } = arrows[k],
        // An arrow that passes over a whole column has room for longer lines than the gap between two.
        passes = kind === 'flow' && Math.abs(curve[3].x - curve[0].x) > all[0].w,
        most = outer[k]?.wide || (passes ? Math.max(room, 10 * letters) : room),
        fitted = fitName(name, most, letters)
      if (!fitted.lines.length) continue
      const size = { w: plateOf(fitted.lines, fitted.letters), h: fitted.lines.length * lineOf(fitted.letters) + 6 },
        own = dots(curve, 24)
      // On a short arrow the name would hide the arrow, so it stands beside it. A long one may run through.
      const others = edges.filter((edge) => edge.k !== k || length < 2.4 * size.w)
      const points = others.flatMap((edge) => dots(arrows[edge.k].curve, 24))
      const placed = (ways) =>
        cheapest((down ? [0.5, 0.4, 0.6, 0.3, 0.7, 0.25, 0.75] : [0.5, 0.4, 0.6, 0.3, 0.7]).flatMap((t) =>
          ways.map((sideways) =>
            freePlace(along(curve, t), size, taken, points, own, 200 * Math.abs(t - 0.5), sideways),
          ),
        ))
      let found = placed(ways)
      // Where no place is free in the usual direction, one further away is better than two names on each other.
      if (found.cost >= TOUCHED) found = cheapest([found, placed([!ways[0]])])
      arrows[k].name = { ...found, ...fitted }
      taken.push(arrows[k].name)
    }
  }

  /** The arrows between these boxes, without their names. */
  function layArrows(edges, boxes, kind, outer = {}) {
    const joined = new Set(edges.map((edge) => edge.from + '\n' + edge.to)),
      arrows = {}
    // The ends of all arrows but this one, as far as they are there.
    const ends = (but) =>
      Object.entries(arrows).flatMap(([k, { curve }]) =>
        k === but ? [] : [{ ...curve[0], leaves: true }, { ...curve[3], leaves: false }])
    // The plain arrows come first, so that one that has to go round knows where they begin and end.
    const lay = (edge, used) => {
      const made = arrow(edge, boxes, kind, joined.has(edge.to + '\n' + edge.from), used, outer[edge.k])
      if (made) arrows[edge.k] = made
      return !!made
    }
    for (const edge of edges.filter((edge) => !lay(edge))) lay(edge, ends())
    // Of two that still meet, the longer one makes way. The short ones lead from box to box.
    for (const edge of [...edges].sort((a, b) => arrows[b.k].length - arrows[a.k].length)) {
      const { curve, hidden } = arrows[edge.k],
        others = ends(edge.k)
      if (others.some((end) => meet({ ...curve[0], leaves: true }, end) || meet({ ...curve[3], leaves: false }, end)))
        arrows[edge.k] = finish(edge, boxes, wayRound(edge, boxes, curve, hidden + 1, others))
    }
    return arrows
  }

  /** How many of the arrows cross another one that begins and ends elsewhere. */
  function crossings(edges, arrows) {
    const lines = edges.map((edge) => ({ ends: [edge.from, edge.to], points: dots(arrows[edge.k].curve) }))
    const side = (a, b, p) => Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x))
    const cut = (a, b, c, d) => side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)
    let count = 0
    lines.forEach((one, i) => {
      for (const other of lines.slice(i + 1))
        if (!one.ends.some((k) => other.ends.includes(k)))
          count += one.points.slice(1).some((p, m) =>
            other.points.slice(1).some((q, n) => cut(one.points[m], p, other.points[n], q))) ? 1 : 0 // prettier-ignore
    })
    return count
  }

  /**
   * Other ways to arrange the layers: two boxes of one layer change places, or a box stands one layer
   * later, when nothing it is joined to is there. A box that begins a line of its own is then next to
   * what it leads to, and not at the far end of an arrow over everything in between.
   */
  function rearranged(ranks, edges) {
    const joined = (k) => edges.flatMap((edge) => (edge.from === k ? [edge.to] : edge.to === k ? [edge.from] : []))
    return ranks.flatMap((members, r) =>
      members.flatMap((k, i) => {
        const swapped = members.slice(i + 1).map((other, j) =>
          ranks.map((all, at) => (at === r ? all.with(i, other).with(i + 1 + j, k) : all)))
        const next = ranks[r + 1]
        if (!next || joined(k).some((other) => next.includes(other))) return swapped
        const later = [[k, ...next], [...next, k]].map((line) =>
          ranks.map((all, at) => (at === r ? all.toSpliced(i, 1) : at === r + 1 ? line : all)).filter((all) => all.length))
        return [...swapped, ...later]
      }),
    )
  } // prettier-ignore

  /**
   * The boxes and arrows of a flow or of a down layout. An arrow that has to run behind a box seems to
   * begin or end there, and one that runs round the outside is long. Often neither has to be when the
   * boxes are arranged in another way.
   */
  function arranged(ranks, edges, kind) {
    const tried = (ranks) => {
      const { boxes, outer } = layeredBoxes(ranks, edges, kind === 'down'),
        arrows = layArrows(edges, boxes, kind, outer),
        hidden = Object.values(arrows).reduce((sum, arrow) => sum + arrow.hidden, 0),
        round = Object.keys(outer).length
      return { ranks, boxes, outer, arrows, poor: hidden + round, cost: 3 * hidden + round + crossings(edges, arrows) }
    }
    let best = tried(ranks)
    for (let round = 0; best.poor && round < 3; round++) {
      const before = best
      for (const ranks of rearranged(before.ranks, edges)) {
        const next = tried(ranks)
        if (next.cost < best.cost) best = next
      }
      if (best === before) break
    }
    return best
  }

  function diagramGeometry(scene) {
    const { nodes, edges } = graphOf(scene)
    if (!nodes.length) return { boxes: {}, arrows: {} }
    // "states" is a flow as well. Only its boxes look different.
    const kind = ['down', 'cycle', 'hub'].includes(scene?.layout) ? scene.layout : 'flow'
    let boxes, arrows, outer
    if (kind === 'cycle' || kind === 'hub') {
      boxes = ovalBoxes(nodes, kind === 'hub')
      arrows = layArrows(edges, boxes, kind)
    } else ({ boxes, arrows, outer } = arranged(splitTall(layers(nodes, edges), kind === 'down' ? 6 : 8), edges, kind))
    nameArrows(edges, arrows, boxes, kind, outer)
    return { boxes, arrows }
  }

  // ---- Where the parts of a system map go
  //
  // The map is one picture that a whole set of lessons returns to, so a part must never move. All of
  // this is worked out from the parts and links of the scene. The steps only decide which names of
  // links have to stay clear of each other.

  const COLUMNS = 5,
    ROWS = 7

  /**
   * The parts in the order in which the flow reaches for them. Links often run in circles, so it has to
   * start somewhere: at the people, then at the entry points, then at what starts more than it is asked.
   */
  function inTurn(nodes, edges, scene) {
    const kinds = ['', 'entry', 'actor'],
      rank = Object.fromEntries(nodes.map((k) => [k, 0]))
    for (const edge of edges) {
      rank[edge.from]++
      rank[edge.to]--
    }
    for (const node of list(scene.nodes))
      if (node) rank[node.k] += 100 * Math.max(0, kinds.indexOf(node.kind))
    return [...nodes].sort((a, b) => rank[b] - rank[a])
  }

  /** The columns of the map from left to right: the layers of a flow, made to fit the stage. */
  function mapColumns(nodes, edges) {
    const ends = new Set(edges.flatMap((edge) => [edge.from, edge.to])),
      linked = nodes.filter((k) => ends.has(k)),
      loose = nodes.filter((k) => !ends.has(k))
    const columns = splitTall(layers(linked, edges), ROWS)
    while (columns.length > COLUMNS) {
      // Join the two neighbours that suffer least: few parts, and few links that end up inside.
      const harm = columns.slice(1).map((next, i) => {
        const both = [...columns[i], ...next],
          inside = edges.filter((edge) => both.includes(edge.from) && both.includes(edge.to))
        return both.length + 2 * inside.length + (both.length > ROWS ? 100 : 0)
      })
      const i = harm.indexOf(Math.min(...harm))
      columns.splice(i, 2, [...columns[i], ...columns[i + 1]])
    }
    // A part without links has no place in the flow, so it goes where there is room.
    for (const k of loose) {
      if (columns.length < COLUMNS && nodes.length > 4 * columns.length) columns.push([])
      columns.reduce((a, b) => (b.length < a.length ? b : a)).push(k)
    }
    return columns
  }

  /**
   * How wide a map of n columns makes its boxes and gaps, and where column c starts. The name of a link
   * stands in a gap, and 120 is the width that a line of 13 letters needs.
   */
  function mapGrid(n) {
    const width = W - 24,
      w = Math.min(230, (width - (n - 1) * (n > 4 ? 120 : 150)) / n),
      gap = n > 1 ? Math.min(300, (width - n * w) / (n - 1)) : 300
    return { w, gap, left: (c) => W / 2 + (c - (n - 1) / 2) * (w + gap) - w / 2 }
  }

  function mapBoxes(columns) {
    const { w, left } = mapGrid(columns.length),
      height = H - 36,
      h = limit(height / Math.max(...columns.map((members) => members.length)) - 20, 10, 122)
    const boxes = {}
    columns.forEach((members, c) => {
      const pitch = Math.min(height / members.length, h + 90)
      members.forEach((k, i) => {
        boxes[k] = { x: left(c), y: H / 2 + (i - (members.length - 1) / 2) * pitch - h / 2, w, h }
      })
    })
    return boxes
  }

  /** The free height between two boxes of a column, which is also kept above the first and below the last. */
  const spaceIn = (members, boxes) => {
    const [first, second] = members.map((k) => boxes[k])
    return second ? Math.min(40, second.y - first.y - first.h) : 40
  }

  /**
   * The way of a wire, as the gaps between columns that it crosses (gap 0 is right of column 0) and
   * its height before, between and after them. It passes a column between two boxes, never over one.
   */
  function wayOf(edge, columns, boxes) {
    const columnOf = (k) => columns.findIndex((members) => members.includes(k)),
      from = columnOf(edge.from),
      to = columnOf(edge.to)
    const start = centre(boxes[edge.from]).y,
      end = centre(boxes[edge.to]).y
    // Two parts of one column are joined by a loop in the gap beside them.
    const beside = Math.min(from, Math.max(0, columns.length - 2))
    if (from === to) return { first: from, step: 0, gaps: [beside], ys: [start, end] }
    const step = Math.sign(to - from),
      gaps = [],
      ys = [start]
    for (let c = from; c !== to; c += step) {
      gaps.push(Math.min(c, c + step))
      if (c + step === to) break
      const wanted = ys.at(-1) + (end - ys.at(-1)) / Math.abs(to - c),
        inOrder = columns[c + step].map((k) => boxes[k]),
        space = spaceIn(columns[c + step], boxes)
      const free = inOrder.map((box, i) => (i ? (inOrder[i - 1].y + box.h + box.y) / 2 : box.y - space / 2))
      free.push(inOrder.at(-1).y + inOrder.at(-1).h + space / 2)
      ys.push(free.reduce((a, b) => (Math.abs(b - wanted) < Math.abs(a - wanted) ? b : a)))
    }
    return { first: from, step, gaps, ys: [...ys, end] }
  }

  /** How hard the wires are to follow: how far they climb, and above all how often they cross. */
  function tangle(edges, columns, start) {
    const inGap = columns.map(() => []),
      boxes = mapBoxes(columns)
    // Reading starts at the top left, so that is a good place for the part where the flow starts.
    let sum = start ? boxes[start].y * 0.3 : 0
    for (const edge of edges) {
      const { step, gaps, ys } = wayOf(edge, columns, boxes)
      gaps.forEach((gap, i) => {
        sum += Math.abs(ys[i + 1] - ys[i])
        // Inside a column the first part belongs above the one it leads to.
        if (!step && ys[1] < ys[0]) sum += 100
        if (step) inGap[gap].push(step > 0 ? [ys[i], ys[i + 1]] : [ys[i + 1], ys[i]])
      })
    }
    for (const wires of inGap)
      wires.forEach(([left, right], i) => {
        for (const [l, r] of wires.slice(0, i)) if ((left - l) * (right - r) < 0) sum += 150
      })
    return sum
  }

  /** Change places inside the columns as long as that makes the wires easier to follow. */
  function untangle(edges, columns, start) {
    let least = tangle(edges, columns, start),
      before
    do {
      before = least
      for (const members of columns)
        for (let i = 1; i < members.length; i++)
          for (let j = 0; j < i; j++) {
            const swap = () => ([members[i], members[j]] = [members[j], members[i]])
            swap()
            const found = tangle(edges, columns, start)
            if (found < least - 1) least = found
            else swap()
          }
    } while (least < before)
    return least
  }

  /** Wires that meet at the side of a box, or between two boxes, each get a place of their own. */
  function spreadWires(wires, columns, boxes) {
    const places = {}
    for (const wire of wires) {
      const { first, step, gaps, ys } = wire
      ys.forEach((y, i) => {
        const box = i === 0 ? wire.from : i === ys.length - 1 ? wire.to : null,
          column = first + i * step,
          place = box ? 'box ' + box + ' ' + gaps[Math.max(0, i - 1)] : 'column ' + column + ' ' + y,
          room = box ? boxes[box].h - 24 : spaceIn(columns[column], boxes) - 10
        // Wires lie in the order of where they go next, and after that of where they end.
        const next = (ys[i - 1] ?? ys[i + 1]) + (ys[i + 1] ?? ys[i - 1]),
          order = next + (ys[0] + ys.at(-1)) / 100
        ;(places[place] ??= []).push({ wire, i, y, order, room })
      })
    }
    for (const stops of Object.values(places)) {
      // An extra link comes last, so that the others lie where they would lie without it.
      const extra = stops.filter((stop) => stop.wire.extra),
        own = stops.filter((stop) => !stop.wire.extra).sort((a, b) => a.order - b.order)
      const count = own.length || 1,
        room = stops[0].room,
        apart = Math.min(16, room / Math.max(count - 1, 1))
      ;[...own, ...extra].forEach(({ wire, i, y }, n) => {
        wire.ys[i] = y + limit((n - (count - 1) / 2) * apart, -room / 2, room / 2)
      })
    }
  }

  /** The curves of a wire, one for each gap it crosses. In between it runs straight through a column. */
  function wireCurves({ first, step, gaps, ys }, { w, gap, left }) {
    const side = (c, right) => left(c) + (right ? w : 0),
      margin = 6
    if (!step) {
      const out = gaps[0] === first ? 1 : -1,
        x = side(first, out > 0) + margin * out,
        far = x + out * gap * 0.4
      return [[{ x, y: ys[0] }, { x: far, y: ys[0] }, { x: far, y: ys[1] }, { x, y: ys[1] }]] // prettier-ignore
    }
    return gaps.map((_, i) => {
      const c = first + i * step,
        x1 = side(c, step > 0) + (i ? 0 : margin * step),
        x2 = side(c + step, step < 0) - (i < gaps.length - 1 ? 0 : margin * step),
        middle = (x1 + x2) / 2
      return [{ x: x1, y: ys[i] }, { x: middle, y: ys[i] }, { x: middle, y: ys[i + 1] }, { x: x2, y: ys[i + 1] }] // prettier-ignore
    })
  }

  /**
   * Give each wire that some step points at a place for its name: in the gap nearest its middle,
   * where there is never a box, moved up or down until it is clear of the names it appears with.
   */
  function placeLabels(scene, wires, grid) {
    const steps = list(scene.steps).map((_, n) => state(scene, n).now)
    for (const wire of wires) {
      const seen = steps.filter((now) => now.has(wire.k)),
        lines = labelLines(wire.name, (line) => line.length <= 13 && widthOf(line) * 16 <= 108)
      if (!seen.length || !lines.length) continue
      const beside = wires.filter((other) => seen.some((now) => now.has(other.k))),
        taken = beside.flatMap((other) => other.label || [])
      const w = widest(lines) * 16 + 12,
        h = lines.length * 19 + 8
      const places = wire.gaps.map((gap, i) => {
        const points = beside.flatMap((other) =>
          other.curves.filter((_, j) => other.gaps[j] === gap).flatMap((curve) => dots(curve)),
        )
        const at = { x: grid.left(gap) + grid.w + grid.gap / 2, y: along(wire.curves[i], 0.5).y }
        // Another gap than the nearest is used only when no place in the nearest is free.
        const far = Math.floor(Math.abs(i - (wire.gaps.length - 1) / 2))
        return freePlace(at, { w, h }, taken, points, dots(wire.curves[i], 24), 1000 * far)
      })
      wire.label = { ...cheapest(places), lines }
    }
  }

  function systemGeometry(scene) {
    const { nodes, edges } = graphOf(scene)
    if (!nodes.length) return { boxes: {}, wires: [] }
    const own = edges.filter((edge) => !edge.extra),
      ordered = inTurn(nodes, own, scene),
      // The search stops at the first arrangement that no single change improves. A second one, that
      // begins upside down, often finds a better picture.
      upright = mapColumns(ordered, own),
      turned = upright.map((members) => [...members].reverse())
    const columns =
      untangle(own, turned, ordered[0]) < untangle(own, upright, ordered[0]) - 1 ? turned : upright
    const boxes = mapBoxes(columns),
      grid = mapGrid(columns.length)
    const wires = edges.map((edge) => ({ ...edge, ...wayOf(edge, columns, boxes) }))
    spreadWires(wires, columns, boxes)
    for (const wire of wires) {
      wire.curves = wireCurves(wire, grid)
      wire.d = wire.curves.map((curve, i) => pathOf(curve, i ? 'L' : 'M')).join('')
      const [, , c, tip] = wire.curves.at(-1)
      wire.tip = { ...tip, angle: c.x > tip.x ? Math.PI : 0 }
    }
    placeLabels(scene, wires, grid)
    return { boxes, wires }
  }

  function sequenceGeometry(scene) {
    const actors = Object.create(null),
      order = []
    for (const actor of list(scene?.actors)) {
      if (!actor || !isKey(actor.k) || actors[actor.k]) continue
      order.push(String(actor.k))
      actors[actor.k] = true
    }
    const column = (W - 2 * PAD) / Math.max(order.length, 1),
      w = Math.min(300, column - 30)
    order.forEach((k, i) => (actors[k] = { x: PAD + column * (i + 0.5) - w / 2, y: 20, w, h: 78 }))
    const messages = Object.create(null),
      valid = list(scene?.messages).filter((m) => m && isKey(m.k) && actors[m.from] && actors[m.to])
    const top = 116,
      row = Math.min(104, (H - 26 - top) / Math.max(valid.length, 1))
    valid.forEach((m, i) => {
      messages[m.k] = {
        y: top + row * (i + 1) - 12,
        x1: centre(actors[m.from]).x,
        x2: centre(actors[m.to]).x,
      }
    })
    return { actors, messages, row, bottom: top + row * valid.length + 8 }
  }

  /** Where a diagram, a sequence or a map puts things, in stage units (the stage is 1200 by 620). */
  function layout(scene) {
    if (scene?.kind === 'diagram') {
      const { boxes, arrows } = diagramGeometry(scene)
      return {
        nodes: boxes,
        edges: Object.fromEntries(Object.entries(arrows).map(([k, a]) => [k, a.d])),
        labels: Object.fromEntries(
          Object.entries(arrows).map(([k, a]) => [k, boxOf(a.name) || along(a.curve, 0.5)]),
        ),
      }
    }
    if (scene?.kind === 'sequence') {
      const { actors, messages } = sequenceGeometry(scene)
      return { actors, messages }
    }
    if (scene?.kind === 'system') {
      const { boxes, wires } = systemGeometry(scene)
      const labels = {}
      for (const { k, label } of wires) if (label) labels[k] = boxOf(label)
      return { nodes: boxes, edges: Object.fromEntries(wires.map((wire) => [wire.k, wire.d])), labels }
    }
    return {}
  }

  // ---- Numbers on axes

  /** Round limits and a few round steps between them, for an axis. */
  function axis(low, high, wanted = 5) {
    if (!(high > low)) {
      high = low + (Math.abs(low) || 1)
      if (low > 0) low = 0
    }
    const rough = (high - low) / wanted,
      power = Math.pow(10, Math.floor(Math.log10(rough))),
      step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough)
    const first = Math.floor(low / step + 1e-9) * step,
      end = Math.ceil(high / step - 1e-9) * step
    const ticks = []
    for (let i = 0; first + i * step <= end + step / 2; i++)
      ticks.push(Number((first + i * step).toPrecision(12)))
    return { low: first, high: ticks.at(-1), step, ticks }
  }

  const decimalsOf = (step) => {
    const part = String(step).split('.')[1] || ''
    return String(step).includes('e-')
      ? Math.min(6, Number(String(step).split('e-')[1]))
      : Math.min(6, part.length)
  }
  const formats = new Map() // making one takes far longer than using it, and a slider needs many
  function plain(n, decimals) {
    if (!formats.has(decimals))
      formats.set(decimals, new Intl.NumberFormat('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })) // prettier-ignore
    return formats.get(decimals).format(n)
  }
  /**
   * How the number of a slider is written: as the result is worked out with it. A lesson may start it or set it
   * between two of its steps, as 3.7 in steps of 0.2. On its way there it has no more digits than those.
   */
  function sliderText({ k, min, value, step }, steps) {
    const set = list(steps).map((entry) => entry?.set?.[k]),
      most = Math.max(...[step, min, value, ...set].map(decimalsOf))
    return (n) => {
      const near = Number(n.toFixed(most))
      return plain(near, Math.max(decimalsOf(step), decimalsOf(near)))
    }
  }
  /** A number as it is in the book, without the noise that binary fractions leave: 0.1 + 0.2 is 0.3. */
  const exact = (n) => n.toLocaleString('en-US', { maximumSignificantDigits: 12 })
  /** A number for an axis or a label: in full when small, 12.5K, 3M or 5B when large. */
  function compact(n, step = 0) {
    const size = Math.abs(n)
    for (const [unit, sign] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) { // prettier-ignore
      if (sign === 'K' && size < 1e4) break
      // On an axis the step says how many decimals keep neighbours apart: 1.25M between 1.2M and 1.3M.
      const places = step ? decimalsOf(Number((step / unit).toPrecision(6))) : null,
        // 999,999 is 1M and not 1,000K, so what counts is the size after rounding. Three digits are enough
        // for a number that stands alone.
        shown = Number(step ? (size / unit).toFixed(places) : (size / unit).toPrecision(size >= 1000 * unit ? 4 : 3))
      if (shown >= 1) return (step ? plain(Math.sign(n) * shown, places) : exact(Math.sign(n) * shown)) + sign
    }
    if (step) return plain(n, decimalsOf(step))
    // 0.004 must not be rounded to nothing, and 3.14159 needs no five decimals.
    return n.toLocaleString(
      'en-US',
      size < 1 ? { maximumSignificantDigits: 3 } : { maximumFractionDigits: size < 100 ? 2 : 1 },
    )
  }

  // ---- Building the page

  const SVG = 'http://www.w3.org/2000/svg'

  function make(tag, className, content) {
    const element = document.createElement(tag)
    if (className) element.className = className
    if (content != null) element.textContent = text(content)
    return element
  }
  function shape(tag, attributes = {}, content) {
    const element = document.createElementNS(SVG, tag)
    for (const name of Object.keys(attributes)) element.setAttribute(name, attributes[name])
    if (content != null) element.textContent = text(content)
    return element
  }
  const place = (element, box) => {
    element.style.left = box.x + 'px'
    element.style.top = box.y + 'px'
    if (box.w != null) element.style.width = box.w + 'px'
    if (box.h != null) element.style.height = box.h + 'px'
    return element
  }
  /** The layer under the boxes that holds the arrows of a scene. */
  function lineLayer(view) {
    const lines = shape('svg', { class: 'sc-lines', viewBox: '0 0 ' + W + ' ' + H, 'aria-hidden': 'true' })
    view.stage.append(lines)
    return lines
  }
  const arrowHead = ({ x, y, angle }) =>
    shape('path', {
      d: 'M0 0L-17 -7.5L-13 0L-17 7.5Z',
      class: 'sc-head',
      transform:
        'translate(' + round(x) + ' ' + round(y) + ') rotate(' + round((angle * 180) / Math.PI) + ')',
    })
  const hasSource = (at) => at && Number.isInteger(at.file) && typeof document !== 'undefined'

  /** A small button that opens the source a box or a message refers to. */
  function sourceButton(at, name, view) {
    const button = make('button', 'sc-source', '↗')
    button.type = 'button'
    button.title = 'Open the source'
    button.setAttribute('aria-label', 'Open the source for ' + name)
    button.onclick = () =>
      view.options.open?.({ file: at.file, line: Number.isInteger(at.line) ? at.line : 1 })
    view.interactive = true
    return button
  }

  /**
   * Give the text of `box` the largest size that fits. Sizes inside use the --sc-scale variable, which
   * goes from `most` down to `least`: a few words fill the stage, and many still fit on it.
   */
  function shrinkToFit(box, least = 0.5, most = 1) {
    let scale = most
    box.style.setProperty('--sc-scale', scale)
    while (
      scale > least &&
      (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1)
    ) {
      scale -= 0.06
      box.style.setProperty('--sc-scale', scale.toFixed(2))
    }
  }

  // ---- Following arrows
  //
  // A step often shows a chain: this box, then the arrow, then the next box. All at once it is a picture
  // to be searched. One link after the other it is a story.

  /**
   * The turn of each arrow of the current step. One that starts where another ends comes after it. Those
   * that start together have the same turn.
   */
  function turnsOf(edges, now) {
    const turns = {}
    let left = edges.filter((edge) => now.has(edge.k))
    while (left.length) {
      const ready = left.filter((edge) => !left.some((other) => other !== edge && other.to === edge.from)),
        // In a ring every arrow waits for another. Then the one that is named first begins.
        next = ready.length ? ready : [left[0]]
      for (const edge of next) {
        const before = edges.filter((other) => other.to === edge.from && other.k in turns && !next.includes(other))
        turns[edge.k] = Math.max(-1, ...before.map((other) => turns[other.k])) + 1
      }
      left = left.filter((edge) => !next.includes(edge))
    }
    return turns
  }

  /**
   * Make the parts of a step arrive in the order in which its arrows lead, and then let a dot run along
   * those arrows three times. `parts` holds { k, element, from, to } for arrows and { k, element } for
   * boxes, and `dots` the path that shows the dot, by the key of its arrow.
   */
  function follow(view, edges, boxes, dots, now, instant) {
    const turns = turnsOf(edges, now),
      last = Math.max(0, ...Object.values(turns)),
      // However long the chain is, its last link has arrived after a second and a half.
      pace = Math.min(0.4, 1.5 / (last + 1))
    const wait = (element, turn) => element.style.setProperty('--sc-wait', (turn * pace).toFixed(2) + 's')
    for (const { k, parts } of edges) for (const part of parts) wait(part, turns[k] || 0)
    for (const { k, element } of boxes) {
      const arriving = edges.filter((edge) => edge.to === k && edge.k in turns)
      wait(element, arriving.length ? Math.max(...arriving.map((edge) => turns[edge.k])) + 0.7 : 0)
    }
    for (const run of view.runs || []) run.cancel()
    view.runs = []
    if (instant || still()) return
    const each = 750,
      cycle = (last + 1) * each + 500
    for (const k of Object.keys(turns))
      for (let i = 0; i < 3; i++) {
        const run = dots[k]?.animate?.(
          [
            { strokeDashoffset: 0, opacity: 1 },
            { strokeDashoffset: -1, opacity: 1 },
          ],
          {
            duration: each + 100,
            delay: 500 + 1000 * pace * (last + 1) + i * cycle + turns[k] * each,
            easing: 'ease-in-out',
          },
        )
        if (run) view.runs.push(run)
      }
  }

  /**
   * Make the text of a box fit, giving up the least important thing first: the note gets smaller
   * letters, then the label does, then the note gets one line, then it goes. A long note has up to four
   * lines where the box is high enough. Resting the pointer on the box always shows the whole note.
   * The label starts at `size` and never gets below `least`.
   */
  function fitBox(box, size, least) {
    box.classList.remove('sc-fine', 'sc-tight', 'sc-tighter', 'sc-clear', 'sc-clear-note')
    box.style.setProperty('--sc-label', size + 'px')
    box.style.removeProperty('--sc-note-lines')
    const label = box.querySelector('.sc-node-label'),
      note = box.querySelector('.sc-node-note')
    const tooTall = () =>
      box.scrollHeight > box.clientHeight + 1 || label.scrollHeight > label.clientHeight + 1
    const cut = () => !!note && note.scrollHeight > note.clientHeight + 1
    // A word wider than the box would be cut in two, and smaller letters are better than that.
    const tooWide = () => {
      label.classList.add('sc-whole')
      const wide = label.scrollWidth > label.clientWidth
      label.classList.remove('sc-whole')
      return wide
    }
    const smaller = (still) => {
      while (size > least && still()) box.style.setProperty('--sc-label', --size + 'px')
    }
    const button = box.querySelector('.sc-source')
    const full = () =>
      [...box.children].reduce((sum, part) => sum + (part === button ? 0 : part.offsetHeight), 16) > box.clientHeight
    const moreLines = () => {
      for (let lines = 3; lines <= 4 && cut(); lines++) {
        box.style.setProperty('--sc-note-lines', lines)
        if (!full()) continue
        box.style.setProperty('--sc-note-lines', lines - 1)
        break
      }
    }
    if (tooTall() || cut()) box.classList.add('sc-fine')
    smaller(() => tooTall() || tooWide())
    moreLines()
    if (cut()) {
      // Smaller letters in the label can free a line for the note. If they do not, they go back.
      const kept = size
      smaller(cut)
      if (cut()) box.style.setProperty('--sc-label', (size = kept) + 'px')
    }
    if (tooTall()) box.classList.add('sc-tight')
    if (tooTall()) box.classList.add('sc-tighter')
    // No text may run under the source button. After smaller letters the last way out is shorter
    // lines, at least in the note, but not at the price of a word cut in two or a line pushed out of the box.
    const hidden = () =>
      !!button && [label, note].some((part) => part && linesOf(part).some((line) => meets(line, button)))
    smaller(hidden)
    for (const way of hidden() ? ['sc-clear', 'sc-clear-note'] : []) {
      box.classList.add(way)
      moreLines()
      if (!tooTall() && !tooWide()) break
      box.classList.remove(way)
    }
  }
  const linesOf = (part) => {
    const range = document.createRange()
    range.selectNodeContents(part)
    return [...range.getClientRects()]
  }
  const meets = (line, button) => {
    const at = button.getBoundingClientRect()
    // A line is taller than its letters, so its upper edge may touch the button.
    const top = line.top + line.height / 4
    return line.right > at.left && line.left < at.right && line.bottom > at.top && top < at.bottom
  }

  // ---- The fourteen kinds. Each fills view.stage and registers what a step can show with view.add(key, element).

  function drawPoints(view, scene) {
    const points = list(scene.points).filter(Boolean)
    const column = make('div', 'sc-points sc-count' + Math.min(points.length, 6))
    for (const point of points) {
      const row = make('div', 'sc-point sc-el')
      row.append(make('div', 'sc-point-text', point.text))
      if (text(point.note)) row.append(make('div', 'sc-point-note', point.note))
      column.append(row)
      view.add(point.k, row)
    }
    view.stage.append(column)
    view.fit.push(() => shrinkToFit(column, 0.5, 1.42))
  }

  function drawDiagram(view, scene) {
    const { boxes, arrows } = diagramGeometry(scene)
    const lines = lineLayer(view),
      dots = {}
    const edges = graphOf(scene).edges.map(({ k, from, to }) => {
      const { d, name, tip } = arrows[k]
      const group = shape('g', { class: 'sc-el sc-edge' })
      group.append(shape('path', { d, pathLength: 1, class: 'sc-arrow' }), arrowHead(tip))
      dots[k] = shape('path', { d, pathLength: 1, class: 'sc-pulse' })
      group.append(dots[k])
      lines.append(group)
      view.add(k, group)
      const parts = [group]
      if (name) {
        const plate = place(make('div', 'sc-edge-label sc-el', name.lines.join('\n')), centre(name))
        plate.style.setProperty('--sc-name', name.letters + 'px')
        plate.style.setProperty('--sc-name-line', lineOf(name.letters) + 'px')
        view.stage.append(plate)
        view.add(k, plate)
        parts.push(plate)
      }
      return { k, from, to, parts }
    })
    const drawn = new Map(),
      steps = list(scene.steps)
    for (const node of list(scene.nodes)) {
      const k = String(node?.k),
        at = boxes[k]
      if (!node || !at || drawn.has(k)) continue
      const look = scene.layout === 'states' ? ' sc-state' : ''
      const box = place(make('div', 'sc-node sc-el' + look + view.tone(node.label)), at)
      box.append(make('div', 'sc-node-label', node.label))
      // A step can write another note into the box, when something is no longer as it was.
      const later = steps.map((step) => (step?.note && Object.hasOwn(step.note, k) ? text(step.note[k]) : '')),
        longest = [text(node.note), ...later].reduce((a, b) => (widthOf(b) > widthOf(a) ? b : a)),
        note = longest && make('div', 'sc-node-note')
      const write = (words) => {
        // An empty line keeps the place of a note that is still to come, so that the label stays where it is.
        note.textContent = words || '\u00a0'
        // In a crowded diagram the note is cut to one line. Resting the pointer on the box shows it whole.
        box.title = [text(node.label), words].filter(Boolean).join(' — ')
      }
      if (note) write(text(node.note)), box.append(note)
      drawn.set(k, { k, element: box, noteAt: (n) => later.slice(0, n + 1).findLast(Boolean) || text(node.note), note, write }) // prettier-ignore
      if (hasSource(node.at)) box.append(sourceButton(node.at, text(node.label), view))
      view.stage.append(box)
      view.add(node.k, box)
      const size = Math.round(limit(Math.min(at.w / 8.5, at.h / 3.4), 24, 38))
      view.fit.push(() => {
        // The letters get the size in which the longest of its notes fits, and keep it.
        const shown = note?.textContent
        if (note) note.textContent = longest
        fitBox(box, size, at.w < 190 ? 18 : 20)
        if (note) note.textContent = shown
      })
    }
    view.before = (instant, n) => {
      for (const { noteAt, note, write } of drawn.values()) {
        if (!note || (noteAt(n) || '\u00a0') === note.textContent) continue
        write(noteAt(n))
        if (!instant && !still()) note.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: motion.morph, easing: 'ease-out' }) // prettier-ignore
      }
    }
    view.after = (now, instant) => follow(view, edges, [...drawn.values()], dots, now, instant)
  }

  /** A piece of a table built from plain blocks, with a role that tells a screen reader what it is. */
  function cell(className, content, role) {
    const element = make('div', className, content)
    element.setAttribute('role', role)
    return element
  }

  function drawCompare(view, scene) {
    const columns = list(scene.columns).map(text),
      rows = list(scene.rows).filter(Boolean)
    const table = cell('sc-compare', null, 'table')
    table.style.setProperty('--sc-columns', Math.max(columns.length, 1))
    const head = cell('sc-compare-head', null, 'row')
    head.append(make('div', 'sc-compare-corner'))
    for (const name of columns) head.append(cell('sc-compare-title' + view.tone(name), name, 'columnheader'))
    table.append(head)
    for (const row of rows) {
      const line = cell('sc-compare-row sc-el', null, 'row')
      line.append(cell('sc-compare-label', row.label, 'rowheader'))
      columns.forEach((name, i) =>
        line.append(cell('sc-compare-cell' + view.tone(name), list(row.cells)[i], 'cell')),
      )
      table.append(line)
      view.add(row.k, line)
    }
    view.stage.append(table)
    view.interactive = true // a table is read cell by cell, so it is not one picture
    view.fit.push(() => shrinkToFit(table, 0.5, 1.42))
  }

  function drawSequence(view, scene) {
    const { actors, messages, row, bottom } = sequenceGeometry(scene)
    const lines = lineLayer(view),
      dots = {},
      arrows = []
    if (row < 58) view.stage.classList.add('sc-dense')
    for (const actor of list(scene.actors)) {
      const box = actor && actors[actor.k]
      if (!box || box.drawn) continue
      box.drawn = true
      const x = centre(box).x
      const tone = view.tone(actor.label)
      lines.append(
        shape('path', {
          d: 'M' + x + ' ' + (box.y + box.h) + 'V' + Math.min(H - 14, bottom + 14),
          class: 'sc-lifeline' + tone,
        }),
      )
      const head = place(make('div', 'sc-actor' + tone, actor.label), box)
      view.stage.append(head)
      view.fit.push(() => shrinkToFit(head, 0.7))
    }
    for (const message of list(scene.messages)) {
      const at = message && messages[message.k]
      if (!at || at.drawn) continue
      at.drawn = true
      const group = shape('g', { class: 'sc-el sc-edge' })
      const self = at.x1 === at.x2,
        right = at.x2 > at.x1,
        // A message to oneself leaves sideways and comes back a little lower. It leaves towards
        // the middle of the stage, where there is room for its name.
        out = at.x1 > W / 2 ? -1 : 1
      let d, tip
      if (self) {
        d = 'M' + at.x1 + ' ' + (at.y - 22) + 'h' + 54 * out + 'v22h' + -46 * out
        tip = { x: at.x1 + 8 * out, y: at.y, angle: out > 0 ? Math.PI : 0 }
      } else {
        d = 'M' + (at.x1 + (right ? 8 : -8)) + ' ' + at.y + 'H' + (at.x2 + (right ? -9 : 9))
        tip = { x: at.x2 + (right ? -8 : 8), y: at.y, angle: right ? 0 : Math.PI }
      }
      group.append(shape('path', { d, pathLength: 1, class: 'sc-arrow' }))
      group.append(arrowHead(tip))
      group.append(shape('circle', { cx: at.x1, cy: self ? at.y - 22 : at.y, r: 6, class: 'sc-origin' }))
      dots[message.k] = shape('path', { d, pathLength: 1, class: 'sc-pulse' })
      group.append(dots[message.k])
      lines.append(group)
      view.add(message.k, group)
      const label = make('div', 'sc-message sc-el')
      label.append(make('span', '', message.label))
      if (hasSource(message.at)) label.append(sourceButton(message.at, text(message.label), view))
      label.style.left = (self ? at.x1 + 66 * out : (at.x1 + at.x2) / 2) + 'px'
      label.style.top = at.y + 'px'
      if (self) label.classList.add(out > 0 ? 'sc-message-self' : 'sc-message-self-left')
      view.stage.append(label)
      view.add(message.k, label)
      // Messages are told in the order in which they stand, so each waits for the one above it.
      arrows.push({ k: String(message.k), from: arrows.length, to: arrows.length + 1, parts: [group, label] })
    }
    view.after = (now, instant) => follow(view, arrows, [], dots, now, instant)
  }

  /** The names of the series with their colours, each appearing together with its series. */
  function legendOf(view, series, unit) {
    const legend = make('div', 'sc-legend')
    for (const s of series) {
      if (!text(s.label)) continue
      const entry = make('div', 'sc-legend-entry sc-el' + s.tone)
      entry.append(make('i'), make('span', '', s.label))
      legend.append(entry)
      view.add(s.k, entry)
    }
    if (!legend.childElementCount) return
    // It shares its line with the unit, in the largest letters for which there is room.
    const room = W - 80 - (unit ? widthOf(unit) * 24 + 30 : 0),
      names = series.map((s) => text(s.label)).filter(Boolean),
      needed = (size) => names.reduce((sum, name) => sum + widthOf(name) * size + 51, 0)
    let size = 25
    while (size > 16 && needed(size) > room) size--
    legend.style.fontSize = size + 'px'
    view.stage.append(legend)
  }

  /** The numbers of a chart as a table, for a screen reader. */
  function tableOf(view, series, names, unit) {
    const table = make('table', 'sc-hidden')
    const top = table.createTHead().insertRow()
    top.append(make('th', '', unit))
    for (const name of names) top.append(make('th', '', name))
    for (const s of series) {
      const row = table.insertRow()
      row.append(make('th', '', s.label))
      names.forEach((_, i) => (row.insertCell().textContent = s.values[i] == null ? '' : String(s.values[i])))
    }
    view.stage.append(table)
  }

  /** A step may talk about some of the columns. `point` in the step holds their numbers, from 0. */
  const pointedAt = (scene, step) => new Set(list(list(scene.steps)[step]?.point).filter(Number.isInteger))

  /**
   * Bars that lie on their side, one row for each name. Names that are too long to stand under a bar can
   * be read here, and every bar has room for its number.
   */
  function drawRows(view, scene, { series, names, unit, alone, high }) {
    if (unit) view.stage.append(make('div', 'sc-rows-unit', unit))
    const rows = make('div', 'sc-rows'),
      pitch = 490 / names.length,
      thick = limit((pitch * 0.8) / series.length - 3, 9, 46)
    rows.style.setProperty('--sc-thick', round(thick) + 'px')
    rows.style.setProperty('--sc-letters', limit(Math.round(pitch * 0.52), 17, 26) + 'px')
    const parts = names.map((name, i) => {
      const label = make('div', 'sc-row-name', name),
        bars = make('div', 'sc-row-bars')
      for (const s of series) {
        if (s.values[i] == null) continue
        const bar = make('div', 'sc-row-bar sc-el' + s.tone)
        // The longest bar leaves room for its number.
        bar.style.setProperty('--sc-long', round((86 * Math.max(0, s.values[i])) / high) + '%')
        bar.append(make('i'), make('b', '', compact(s.values[i])))
        bar.title = [name, alone ? '' : text(s.label), exact(s.values[i]) + (unit ? ' ' + unit : '')].filter(Boolean).join(' · ')
        bars.append(bar)
        view.add(s.k, bar)
      }
      rows.append(label, bars)
      return [label, bars]
    })
    view.stage.append(rows)
    if (!alone) legendOf(view, series, unit)
    view.after = (now, instant, step) => {
      const pointed = pointedAt(scene, step)
      view.stage.classList.toggle('sc-pointing', pointed.size > 0)
      parts.forEach((pair, i) => pair.forEach((part) => part.classList.toggle('sc-pointed', pointed.has(i))))
    }
    tableOf(view, series, names, unit)
  }

  function drawChart(view, scene) {
    const series = list(scene.series)
      .filter((s) => s && list(s.values).length)
      .map((s) => ({
        ...s,
        values: list(s.values).map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)),
      }))
    series.forEach((s, j) => (s.tone = view.tone(s.label, j)))
    const count = Math.max(list(scene.x).length, ...series.map((s) => s.values.length), 0)
    const numbers = series.flatMap((s) => s.values.filter((v) => v != null))
    if (!count || !numbers.length)
      return view.stage.append(make('div', 'sc-empty', 'There is no data to draw.'))
    const names = Array.from({ length: count }, (_, i) => text(list(scene.x)[i]))
    const line = scene.type === 'line',
      unit = text(scene.unit),
      // One series that is called like the unit needs no second label.
      alone = series.length === 1 && nameOf(series[0].label) === nameOf(unit)
    const left = 118,
      right = W - (line ? 236 : 48),
      width = right - left,
      band = width / count
    // The names under bars may take three lines, in the largest letters that break no word. A bar without
    // its name says nothing. Along a line the names have an order, so there some can be left out.
    const sizes = [24, 22, 20, 18, 16],
      broken = (letters) => names.some((name) => name.split(/\s+/).some((word) => widthOf(word) * letters > band - 8)),
      letters = line ? 24 : sizes.find((size) => !broken(size)) || 16,
      under = names.map((name) => (line ? [name] : labelLines(name, (part) => widthOf(part) * letters <= band - 8).slice(0, 3))),
      rows = Math.max(1, ...under.map((lines) => lines.length))
    if (!line && letters < 20 && Math.min(...numbers) >= 0 && Math.max(...numbers) > 0)
      return drawRows(view, scene, { series, names, unit, alone, high: Math.max(...numbers) })
    const box = { left, right, top: 92, bottom: H - 80 - (rows - 1) * letters * 1.15 }
    const height = box.bottom - box.top
    const lowest = Math.min(...numbers),
      highest = Math.max(...numbers)
    // Bars are compared by length, so they must start at zero. A line may leave zero out when all
    // of its values are far from it.
    const fromZero = !line || lowest < 0 || lowest <= highest * 0.6
    const scale = axis(fromZero ? Math.min(0, lowest) : lowest, fromZero ? Math.max(0, highest) : highest)
    const y = (v) => box.bottom - ((v - scale.low) / (scale.high - scale.low)) * height
    const x = (i) => box.left + band * (i + 0.5)
    const svg = shape('svg', { class: 'sc-chart', viewBox: '0 0 ' + W + ' ' + H, 'aria-hidden': 'true' })
    view.stage.append(svg)

    for (const tick of scale.ticks) {
      svg.append(
        shape('path', {
          d: 'M' + box.left + ' ' + round(y(tick)) + 'H' + box.right,
          class: tick === 0 ? 'sc-zero' : 'sc-grid',
        }),
      )
      svg.append(
        shape(
          'text',
          { x: box.left - 14, y: round(y(tick)) + 8, class: 'sc-tick', 'text-anchor': 'end' },
          compact(tick, scale.step),
        ),
      )
    }
    // From the edge of the stage to the right, because a long unit does not fit beside the axis.
    if (unit) svg.append(shape('text', { x: 32, y: 50, class: 'sc-unit' }, unit))
    // What belongs to one column, for the steps that point at it.
    const columns = names.map(() => [])
    const longest = Math.max(...names.map(widthOf), 1),
      every = line ? Math.ceil((longest * letters + 18) / band) : 1
    under.forEach((lines, i) => {
      if (i % every) return
      const name = shape('text', { class: 'sc-tick', 'text-anchor': 'middle', style: 'font-size:' + letters + 'px' })
      lines.forEach((part, j) =>
        name.append(shape('tspan', { x: round(x(i)), y: round(box.bottom + 16 + letters * (1 + 1.15 * j)) }, part)),
      )
      svg.append(name)
      columns[i].push(name)
    })

    const base = y(Math.max(scale.low, Math.min(0, scale.high)))
    // Numbers that would lie on each other stand in a small list instead, when a step points at a column.
    const crowded = series.length > 1 && (line || band / series.length < 90)
    series.forEach((s, j) => {
      const group = shape('g', { class: 'sc-el sc-series' + (line ? ' sc-series-line' : '') + s.tone })
      if (line) {
        let d = '',
          pen = false,
          end = null
        s.values.forEach((v, i) => {
          if (v == null) return (pen = false)
          d += (pen ? 'L' : 'M') + round(x(i)) + ' ' + round(y(v))
          pen = true
          end = { x: x(i), y: y(v) }
        })
        group.append(shape('path', { d, pathLength: 1, class: 'sc-line' }))
        if (end) {
          group.append(shape('circle', { cx: round(end.x), cy: round(end.y), r: 6.5, class: 'sc-dot' }))
          s.end = end
        }
        // A ring at each value, which shows when a step points there.
        s.values.forEach((v, i) => {
          if (v == null) return
          const spot = shape('g', { class: 'sc-spot' })
          spot.append(shape('circle', { cx: round(x(i)), cy: round(y(v)), r: 9 }))
          if (!crowded) {
            // On the side where the line is not: to the left of one that rises, to the right of one that falls.
            const slope = (s.values[i + 1] ?? v) - (s.values[i - 1] ?? v),
              side = slope > 0 ? ['end', -4] : slope < 0 ? ['start', 4] : ['middle', 0]
            spot.append(
              shape('text', { x: round(x(i) + side[1]), y: round(y(v) - 20), class: 'sc-value', 'text-anchor': side[0] }, compact(v)),
            )
          }
          group.append(spot)
          columns[i].push(spot)
        })
      } else {
        // More air than bar. Wide blocks would turn the chart into a wall, and a thin line in an empty
        // field would be as hard to compare.
        const thick = Math.min(104, (band * (count < 5 ? 0.46 : 0.72)) / series.length - 3),
          start = -(series.length * (thick + 3) - 3) / 2
        // A number may be as wide as the way to the next bar. Longer ones are set smaller, and where that
        // is not enough, only the extremes get a number. So it is with many bars, where one on each is
        // noise. The rest can be read from the axis or by pointing at a bar.
        const free = (series.length > 1 ? thick + 3 : band) - 6,
          size = Math.floor(free / widest(numbers.map((v) => compact(v)))),
          many = count * series.length > 8,
          few = !many && size >= 19,
          extremes = [Math.max(...numbers), Math.min(...numbers)]
        svg.style.setProperty('--sc-value', limit(size, 19, many ? 23 : 30) + 'px')
        s.values.forEach((v, i) => {
          if (v == null) return
          const left = x(i) + start + j * (thick + 3),
            top = y(v),
            up = top <= base
          const r = Math.min(5, thick / 2, Math.abs(top - base))
          // Rounded at the end that shows the value, square where it stands on the axis.
          const d = up
            ? 'M' + round(left) + ' ' + round(base) + 'V' + round(top + r) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + round(thick - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + r + 'V' + round(base) + 'Z'
            : 'M' + round(left) + ' ' + round(base) + 'V' + round(top - r) + 'q0 ' + r + ' ' + r + ' ' + r + 'h' + round(thick - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + -r + 'V' + round(base) + 'Z' // prettier-ignore
          const bar = shape('path', { d, class: 'sc-bar' + (up ? '' : ' sc-bar-down') }),
            value = shape(
              'text',
              {
                x: round(left + thick / 2),
                y: round(top + (up ? -12 : 28)),
                class: 'sc-value' + (few || extremes.includes(v) ? '' : ' sc-value-asked'),
                'text-anchor': 'middle',
              },
              compact(v),
            )
          group.append(bar, value)
          columns[i].push(bar)
          if (!crowded) columns[i].push(value)
        })
      }
      svg.append(group)
      view.add(s.k, group)
    })
    if (!line && !alone) legendOf(view, series, unit)

    if (line) {
      // Name each line at its end. Names that would touch are moved apart and joined to their line.
      const ends = series.filter((s) => s.end && text(s.label)).sort((a, b) => a.end.y - b.end.y)
      const half = (s) => (labelLines(s.label, (part) => widthOf(part) * 25 <= 168).length * 27.5) / 2,
        apart = (i) => half(ends[i - 1]) + half(ends[i]) + 8
      ends.forEach((s, i) => (s.labelY = Math.max(s.end.y, i ? ends[i - 1].labelY + apart(i) : box.top)))
      const over = ends.length ? ends.at(-1).labelY + half(ends.at(-1)) - (H - 24) : 0
      if (over > 0) ends.forEach((s) => (s.labelY -= over))
      for (let i = ends.length - 2; i >= 0; i--)
        ends[i].labelY = Math.min(ends[i].labelY, ends[i + 1].labelY - apart(i + 1))
      for (const s of ends) {
        const label = make('div', 'sc-end-label sc-el' + s.tone, s.label)
        label.style.left = s.end.x + 30 + 'px'
        label.style.top = s.labelY + 'px'
        view.stage.append(label)
        view.add(s.k, label)
        const lead = shape('path', {
          d:
            'M' +
            round(s.end.x + 10) +
            ' ' +
            round(s.end.y) +
            'L' +
            round(s.end.x + 25) +
            ' ' +
            round(s.labelY),
          class: 'sc-lead sc-el',
        })
        svg.append(lead)
        view.add(s.k, lead)
      }
    }

    // Pointing at a column shows its exact values, for the series that are visible so far.
    const tip = make('div', 'sc-tip')
    const rule = shape('path', { class: 'sc-rule', d: '' })
    svg.append(rule)
    view.stage.append(tip)
    const hide = () => {
      tip.classList.remove('sc-tip-on')
      rule.setAttribute('d', '')
    }
    names.forEach((name, i) => {
      const zone = shape('rect', {
        x: round(box.left + band * i),
        y: box.top - 20,
        width: round(band),
        height: height + 40,
        class: 'sc-zone',
      })
      zone.addEventListener('mouseenter', () => {
        tip.replaceChildren(make('b', '', name))
        series.forEach((s) => {
          if (s.values[i] == null || !view.on.has(String(s.k))) return
          const row = make('div', 'sc-tip-row' + s.tone)
          row.append(
            make('i'),
            make('span', '', text(s.label)),
            make('b', '', exact(s.values[i]) + (unit ? ' ' + unit : '')),
          )
          tip.append(row)
        })
        if (tip.childElementCount < 2) return hide()
        rule.setAttribute('d', 'M' + round(x(i)) + ' ' + box.top + 'V' + box.bottom)
        const leftSide = x(i) > W * 0.62
        tip.style.left = (leftSide ? x(i) - 22 : x(i) + 22) + 'px'
        tip.style.top = box.top + 6 + 'px'
        tip.classList.toggle('sc-tip-left', leftSide)
        tip.classList.add('sc-tip-on')
      })
      zone.addEventListener('mouseleave', hide)
      svg.append(zone)
    })

    const posts = shape('path', { class: 'sc-posts', d: '' }),
      said = make('div', 'sc-said')
    if (line) svg.prepend(posts)
    view.stage.append(said)
    view.after = (now, instant, step) => {
      const pointed = pointedAt(scene, step)
      view.stage.classList.toggle('sc-pointing', pointed.size > 0)
      columns.forEach((parts, i) => parts.forEach((part) => part.classList.toggle('sc-pointed', pointed.has(i))))
      posts.setAttribute('d', names.map((_, i) => (pointed.has(i) ? 'M' + round(x(i)) + ' ' + box.top + 'V' + box.bottom : '')).join('')) // prettier-ignore
      said.replaceChildren()
      if (!crowded) return
      for (const i of pointed) {
        const shown = series.filter((s) => s.values[i] != null && view.on.has(String(s.k)))
        if (!shown.length || i >= count) continue
        const numbers = make('div', 'sc-said-list'),
          highest = Math.min(...shown.map((s) => y(s.values[i])))
        for (const s of shown.sort((a, b) => b.values[i] - a.values[i])) {
          const row = make('div', 'sc-tip-row' + s.tone)
          row.append(make('i'), make('b', '', compact(s.values[i])))
          numbers.append(row)
        }
        // Above the highest of them, or beside them when that would leave the stage. The names of the
        // lines stand to the right of the last point, so there the numbers go to the left.
        const above = highest - 24 - 34 * shown.length > 60,
          last = line && i === count - 1,
          side = last ? -20 : above ? 0 : 20
        numbers.classList.toggle('sc-said-beside', !above)
        numbers.classList.toggle('sc-said-left', last)
        place(numbers, { x: round(x(i)) + side, y: round(above ? highest - 20 : highest) })
        said.append(numbers)
      }
    }
    tableOf(view, series, names, unit)
    view.interactive = true
  }

  function drawFormula(view, scene) {
    const box = make('div', 'sc-formula'),
      row = make('div', 'sc-formula-row')
    box.append(row)
    const parts = list(scene.parts).filter(Boolean),
      // Most formulas here are words. One with a part such as x^2 is set as in a book (scenes-math.js).
      maths = kit.math && parts.some((part) => /[\^_]|sqrt\(/.test(text(part.text)))
    for (const part of parts) {
      const note = text(part.note)
      const piece = make('div', 'sc-part sc-el' + (note ? '' : ' sc-part-plain'))
      const written = make('div', 'sc-part-text', maths ? '' : part.text)
      if (maths) written.append(kit.math(part.text))
      piece.append(written)
      if (note) piece.append(make('div', 'sc-part-note', note))
      row.append(piece)
      view.add(part.k, piece)
    }
    view.stage.append(box)
    // One line if it fits when made smaller, else two.
    const shrink = (minimum) => {
      let scale = 1
      const tooBig = () => row.offsetWidth > box.clientWidth || row.offsetHeight > box.clientHeight
      box.style.setProperty('--sc-scale', scale)
      while (scale > minimum && tooBig()) box.style.setProperty('--sc-scale', (scale -= 0.06).toFixed(2))
      return !tooBig()
    }
    view.fit.push(() => {
      row.classList.remove('sc-wrap')
      if (shrink(0.62)) return
      row.classList.add('sc-wrap')
      shrink(0.5)
    })
  }

  /**
   * The formula of a lab, set as in a book and with the names that stand at the sliders. A long one begins
   * with "=", because the name of the result stands right above it. If that is not enough, it gets smaller
   * letters, then the short names of the formula itself, and at last stands there as it was typed.
   */
  function fitExpression(element, expr, vars, label) {
    const words = (name) => '"' + name.replace(/["“”]/g, '') + '"'
    const named = (nameOf) =>
      (label ? ' = ' : '') +
      expr.replace(/(?<![\w.])[A-Za-z_]\w*/g, (word) => {
        const found = vars.find((v) => String(v.k) === word)
        return found ? words(nameOf(found)) : word === 'log2' ? 'log_2' : word
      })
    const full = named((v) => text(v.label) || String(v.k)),
      ways = [
        [(label ? words(label) : '') + full, 24],
        [full, 18],
        [named((v) => String(v.k)), 18],
      ]
    for (const [formula, smallest] of kit.math ? ways : []) {
      element.replaceChildren(kit.math(formula))
      for (let size = 27; size >= smallest; size--) {
        element.style.fontSize = size + 'px'
        if (element.scrollWidth <= element.clientWidth + 1) return
      }
    }
    element.style.fontSize = ''
    element.textContent = (label ? label + ' = ' : '') + expr
  }

  function drawLab(view, scene) {
    const vars = list(scene.vars).filter(
      (v) => v && isKey(v.k) && Number.isFinite(Number(v.min)) && Number(v.max) > Number(v.min),
    )
    const result = scene.result && typeof scene.result === 'object' ? scene.result : {}
    const digits = Number.isInteger(result.digits) ? limit(result.digits, 0, 6) : 2
    const plotted = vars.find((v) => String(v.k) === String(scene.plot))
    const values = {},
      inputs = {},
      readouts = {},
      readoutOf = {},
      // Sliders that a step has sent somewhere and that have not arrived yet.
      arriving = new Set()
    const stepOf = (v) => (Number(v.step) > 0 ? Number(v.step) : (v.max - v.min) / 100)
    /** A number of the lesson. It may lie between two steps of the slider, and is said aloud as it is. */
    const within = (v, n) => limit(Number(Number(n).toPrecision(12)), Number(v.min), Number(v.max))
    const snap = (v, n) => {
      const step = stepOf(v)
      return limit(
        Number((Math.round((n - v.min) / step) * step + Number(v.min)).toPrecision(12)),
        Number(v.min),
        Number(v.max),
      )
    }
    const compute = (given) => {
      try {
        const value = evaluate(text(scene.expr), given)
        return Number.isFinite(value) ? value : null
      } catch {
        return null
      }
    }

    const lab = make('div', 'sc-lab' + (plotted ? '' : ' sc-lab-plain'))
    if (text(scene.ask)) lab.append(make('div', 'sc-ask', scene.ask))
    const controls = make('div', 'sc-controls')
    const side = make('div', 'sc-side')
    const answer = make('div', 'sc-result')
    answer.setAttribute('aria-live', 'polite')
    const figure = make('div', 'sc-result-value')
    answer.append(make('div', 'sc-result-label', result.label), figure)
    if (text(result.unit)) answer.append(make('div', 'sc-result-unit', result.unit))
    side.append(answer)
    const written = make('div', 'sc-expr')
    side.append(written)
    view.fit.push(() => fitExpression(written, text(scene.expr), vars, text(result.label)))
    const plot = plotted && shape('svg', { class: 'sc-plot', viewBox: '0 0 660 300', 'aria-hidden': 'true' })
    if (plot) side.append(plot)

    const PLOT = { left: 84, right: 640, top: 16, bottom: 244 }
    // The values before the last change. Their curve stays as a shadow, because a change can only be
    // seen against what was there. `reach` is how far the axis has had to go in this scene. An axis that
    // followed the curve would make a curve that doubles look as if nothing had happened.
    let before = null,
      reach = null
    const remember = () => (before = { ...values })
    function sample(given) {
      const low = Number(plotted.min),
        high = Number(plotted.max)
      return Array.from({ length: 121 }, (_, i) => {
        const at = low + ((high - low) * i) / 120
        return [at, compute({ ...given, [plotted.k]: at })]
      })
    }
    function drawPlot() {
      const low = Number(plotted.min),
        high = Number(plotted.max),
        samples = sample(values),
        moved = before && vars.some((v) => v !== plotted && before[v.k] !== values[v.k]),
        shadow = moved ? sample(before) : []
      const found = [...samples, ...shadow].map((s) => s[1]).filter((v) => v != null)
      plot.replaceChildren()
      if (!found.length) return
      const least = Math.min(...found),
        most = Math.max(...found),
        // Once the axis is five times too long for the curve, it starts again.
        kept = reach && reach[1] - reach[0] < 5 * (most - least) ? reach : [least, most]
      reach = [Math.min(kept[0], least), Math.max(kept[1], most)]
      const scale = axis(...reach, 4)
      const px = (v) => PLOT.left + ((v - low) / (high - low)) * (PLOT.right - PLOT.left),
        py = (v) => PLOT.bottom - ((v - scale.low) / (scale.high - scale.low)) * (PLOT.bottom - PLOT.top)
      for (const tick of scale.ticks) {
        plot.append(
          shape('path', {
            d: 'M' + PLOT.left + ' ' + round(py(tick)) + 'H' + PLOT.right,
            class: tick === 0 ? 'sc-zero' : 'sc-grid',
          }),
        )
        plot.append(
          shape(
            'text',
            { x: PLOT.left - 12, y: round(py(tick)) + 7, class: 'sc-tick', 'text-anchor': 'end' },
            compact(tick, scale.step),
          ),
        )
      }
      for (const end of [low, high])
        plot.append(
          shape(
            'text',
            {
              x: round(px(end)),
              y: PLOT.bottom + 28,
              class: 'sc-tick',
              'text-anchor': end === low ? 'start' : 'end',
            },
            compact(end),
          ),
        )
      plot.append(
        shape(
          'text',
          {
            x: (PLOT.left + PLOT.right) / 2,
            y: PLOT.bottom + 46,
            class: 'sc-axis-name',
            'text-anchor': 'middle',
          },
          plotted.label,
        ),
      )
      for (const [points, look] of [
        [shadow, 'sc-curve sc-curve-before'],
        [samples, 'sc-curve'],
      ]) {
        let d = '',
          pen = false
        for (const [at, value] of points) {
          if (value == null) pen = false
          else {
            d += (pen ? 'L' : 'M') + round(px(at)) + ' ' + round(py(value))
            pen = true
          }
        }
        if (d) plot.append(shape('path', { d, class: look }))
      }
      nameShadow(shadow, samples, px, py)
      const here = compute(values)
      if (here != null) {
        const cx = round(px(values[plotted.k])),
          cy = round(py(limit(here, scale.low, scale.high)))
        plot.append(shape('path', { d: 'M' + cx + ' ' + cy + 'V' + PLOT.bottom, class: 'sc-drop' }))
        plot.append(shape('circle', { cx, cy, r: 9, class: 'sc-here' }))
      }
    }
    /** Say which curve is the one from before, at the first place along it where the words cover nothing. */
    function nameShadow(shadow, samples, px, py) {
      const moved = vars.filter((v) => v !== plotted && before?.[v.k] !== values[v.k])
      if (!shadow.length || !moved.length) return
      const was = moved.length === 1 ? ': ' + readoutOf[moved[0].k](before[moved[0].k]) : '',
        half = (widthOf('before' + was) * 24) / 2 + 6,
        on = ([at, value]) => value != null && [px(at), py(value)],
        lines = [...shadow, ...samples].map(on).filter(Boolean)
      for (let i = 120; i >= 0; i -= 10) {
        const [x, y] = on(shadow[i]) || []
        if (x == null) continue
        // Above it or below it, and at a steep curve beside it.
        const beside = [-half - 8, half + 8].flatMap((dx) => [[dx, y - 8], [dx, y + 26]]) // prettier-ignore
        for (const [dx, base] of [[0, y - 14], [0, y + 32], ...beside]) {
          const middle = limit(x + dx, PLOT.left + half, PLOT.right - half),
            covers = ([a, b]) => Math.abs(a - middle) < half && b > base - 24 && b < base + 10
          if (base - 20 < PLOT.top || base + 8 > PLOT.bottom || lines.some(covers)) continue
          const words = { x: round(middle), y: round(base), class: 'sc-tick sc-before', 'text-anchor': 'middle' }
          return plot.append(shape('text', words, 'before' + was))
        }
      }
    }
    function refresh() {
      for (const v of vars) {
        inputs[v.k].value = values[v.k]
        readouts[v.k].textContent = readoutOf[v.k](values[v.k])
        inputs[v.k].setAttribute('aria-valuetext', readouts[v.k].textContent)
      }
      const value = compute(values)
      figure.textContent = value == null ? '—' : plain(value, digits)
      figure.classList.toggle('sc-result-none', value == null)
      if (plot) drawPlot()
    }

    for (const v of vars) {
      values[v.k] = within(v, Number.isFinite(Number(v.value)) ? v.value : v.min)
      readoutOf[v.k] = sliderText({ ...v, step: stepOf(v) }, scene.steps)
      const control = make('label', 'sc-control' + (plotted === v ? ' sc-control-plotted' : ''))
      const head = make('div', 'sc-control-head')
      readouts[v.k] = make('b')
      head.append(make('span', '', text(v.label) || v.k), readouts[v.k])
      const input = (inputs[v.k] = make('input'))
      input.type = 'range'
      input.min = v.min
      input.max = v.max
      input.step = stepOf(v)
      input.setAttribute('aria-label', text(v.label) || String(v.k))
      input.addEventListener('pointerdown', remember)
      input.addEventListener('focus', remember)
      input.addEventListener('input', () => {
        // The learner has taken over this slider. The others go where the lesson has sent them.
        cancelAnimationFrame(view.frame)
        for (const other of arriving) if (other !== v) values[other.k] = targets[other.k]
        arriving.clear()
        values[v.k] = snap(v, Number(input.value))
        refresh()
      })
      control.append(head, input)
      controls.append(control)
    }
    lab.append(controls, side)
    view.stage.append(lab)
    view.interactive = true
    refresh()

    // A step moves a slider only when its target changed, so what the learner set by hand stays
    // until the lesson has something new to show.
    const targets = { ...values }
    view.move = (wanted, instant) => {
      let changed = false
      for (const v of vars) {
        if (!Number.isFinite(wanted[v.k]) || within(v, wanted[v.k]) === targets[v.k]) continue
        targets[v.k] = within(v, wanted[v.k])
        arriving.add(v)
        changed = true
      }
      // A step that comes early takes over the sliders that are still on their way.
      if (!changed && !(instant && arriving.size)) return
      remember()
      const from = { ...values }
      animate(view, motion.morph, instant, (t) => {
        for (const v of arriving)
          values[v.k] = t === 1 ? targets[v.k] : snap(v, from[v.k] + (targets[v.k] - from[v.k]) * t)
        if (t === 1) arriving.clear()
        refresh()
      })
    }
  }

  // The words with a fixed meaning in the languages that lessons show most. One list for all of them: a
  // word that is special in one is rarely a name in another, and a colour is no reason to get it exact.
  const WORDS = new Set(
    (
      'abstract and as assert async await break case catch class const continue def defer del do elif else enum ' +
      'except export extends extern false final finally fn for from func function global go if impl implements ' +
      'import in instanceof interface is lambda let match mod mut namespace new nil none not null or override ' +
      'package pass private protected pub public raise return select self static struct super switch this throw ' +
      'throws trait true try type typedef union unsafe use using var virtual void where while with yield ' +
      'True False None int float double bool boolean char string str byte long short unsigned val fun object'
    ).split(' '),
  )
  const HASHED =
    /^(py|python|sh|bash|shell|zsh|ruby|rb|ya?ml|toml|r|perl|make|makefile|dockerfile|conf|ini|properties)$/i
  const COMMENT = { hash: /(#.*)/, dash: /(--.*)/, slash: /(\/\/.*|\/\*)/ }
  const TOKENS =
    /("""|''')|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)|(\b\d[\w.]*)|([A-Za-z_]\w*)/

  /**
   * A reader for lines of code in the language `lang`. It gives each line as pieces, [look, text], where
   * the look is "word", "string", "number", "comment" or nothing. It knows little more than that, and so
   * is rarely wrong. An open comment or a long string is remembered from one line to the next.
   */
  function grammar(lang) {
    const kind = HASHED.test(lang) ? 'hash' : /^sql$/i.test(lang) ? 'dash' : 'slash',
      token = new RegExp(COMMENT[kind].source + '|' + TOKENS.source, 'g')
    let open = null // the look of what began on an earlier line, and the text that ends it
    return (line) => {
      const pieces = []
      let at = 0
      const put = (look, to) => {
        if (to > at) pieces.push([look, line.slice(at, to)])
        at = Math.max(at, to)
      }
      const finish = (from) => {
        const end = line.indexOf(open.end, from)
        put(open.look, end < 0 ? line.length : end + open.end.length)
        if (end >= 0) open = null
      }
      if (open) finish(0)
      while (at < line.length) {
        token.lastIndex = at
        const found = token.exec(line)
        if (!found) break
        const [whole, note, long, string, number, word] = found,
          next = found.index + whole.length
        put('', found.index)
        if (note === '/*' || long) {
          open = note ? { look: 'comment', end: '*/' } : { look: 'string', end: long }
          finish(next)
        } else
          put(
            note ? 'comment' : string ? 'string' : number ? 'number' : WORDS.has(word) ? 'word' : '',
            next,
          )
      }
      put('', line.length)
      return pieces
    }
  }

  function drawCode(view, scene) {
    const given = list(scene.code).map(text),
      start = Number.isInteger(scene.start) ? scene.start : 1
    // An excerpt from deep inside a class begins far to the right. What all its lines share says nothing.
    const margins = given.filter((content) => content.trim()).map((content) => content.match(/^[ \t]*/)[0]),
      shared = margins.reduce((a, b) => {
        let n = 0
        while (n < a.length && a[n] === b[n]) n++
        return a.slice(0, n)
      }, margins[0] || ''),
      code = given.map((content) => (content.startsWith(shared) ? content.slice(shared.length) : content.trimStart()))
    const marks = list(scene.marks)
      .filter((m) => m && isKey(m.k) && code.length)
      .map((m) => {
        const from = limit(Number.isInteger(m.from) ? m.from : start, start, start + code.length - 1)
        return { ...m, from, to: limit(Number.isInteger(m.to) ? m.to : from, from, start + code.length - 1) }
      })
    // Long lines need the whole width. Their notes then stand in a row below.
    const wide = code.some((content) => content.length > 60)
    const frame = make('div', 'sc-code' + (wide ? ' sc-code-wide' : ''))
    const head = make('div', 'sc-code-head')
    if (Number.isInteger(scene.file) && view.options.open) {
      const button = make('button', 'sc-code-open', 'Open this file at line ' + start + ' ↗')
      button.type = 'button'
      button.onclick = () => view.options.open({ file: scene.file, line: start })
      head.append(button)
    } else head.append(make('span', '', text(scene.lang) || 'Example'))
    const pane = make('div', 'sc-code-pane')
    pane.tabIndex = 0
    pane.setAttribute('aria-label', 'Code')
    // The inner block is as wide as the longest line, so a tinted line is tinted to its end.
    const block = make('div', 'sc-code-lines')
    pane.append(block)
    const colours = grammar(text(scene.lang))
    const rows = code.map((content, i) => {
      const row = make('div', 'sc-code-line'),
        line = make('code'),
        indent = content.search(/\S|$/) + 2
      // The rest of a long line goes on below, two letters further in than it began.
      line.style.paddingLeft = indent + 'ch'
      line.style.textIndent = -indent + 'ch'
      for (const [look, piece] of colours(content)) line.append(look ? make('span', 'sc-' + look, piece) : piece)
      if (!content) line.append(' ')
      row.append(make('i', '', start + i), line)
      block.append(row)
      return row
    })
    const notes = make('div', 'sc-notes')
    for (const mark of marks) {
      const note = make('div', 'sc-note sc-el')
      const where = mark.from === mark.to ? 'Line ' + mark.from : 'Lines ' + mark.from + '–' + mark.to
      note.append(make('div', 'sc-note-where', where), make('div', 'sc-note-text', mark.note))
      notes.append(note)
      view.add(mark.k, note)
      for (let n = mark.from; n <= mark.to; n++) {
        rows[n - start].classList.add('sc-marked')
        view.add(mark.k, rows[n - start])
      }
    }
    frame.append(head, pane, notes)
    view.stage.append(frame)
    view.interactive = true
    view.fit.push(() => {
      frame.style.top = ''
      // A note that is not there yet waits a little to the right, and that would count as too wide.
      notes.classList.add('sc-measured')
      shrinkToFit(notes, 0.7, wide ? 0.8 : 1.12)
      notes.classList.remove('sc-measured')
    })
    // The largest letters with which all of the code is in view and no line is broken. Before they get
    // small, a long line may rather go on below. If nothing fits, the code scrolls.
    view.fit.push(() => {
      const use = (size) => pane.style.setProperty('--sc-code-size', size + 'px')
      let inView = 0,
        size = 36
      for (; size >= 16; size -= size > 24 ? 2 : 1) {
        use(size)
        if (block.offsetHeight > pane.clientHeight) continue
        inView ||= size
        if (size > 18 && rows.every((row) => row.offsetHeight < size * 2)) break
      }
      if (size < 16) use(Math.min(inView || 18, 21))
      // A few lines stand in the middle, with their notes beside them.
      const used = Math.max(pane.offsetHeight, notes.scrollHeight),
        free = wide ? 0 : frame.clientHeight - pane.offsetTop - used
      if (free > 0) frame.style.top = frame.offsetTop + free / 2 + 'px'
    })
    // Keep the lines of the current step in view. Without a current mark, show the first one.
    view.after = (now, instant) => {
      const current =
        marks.find((m) => now.has(String(m.k))) ||
        (pane.scrollTop ? null : marks.find((m) => view.on.has(String(m.k))))
      if (!current) return
      const first = rows[current.from - start],
        last = rows[current.to - start]
      const middle = (first.offsetTop + last.offsetTop + last.offsetHeight) / 2
      const wanted = Math.min(first.offsetTop, middle - pane.clientHeight / 2),
        // The pane begins with a whole line, because half a line at its edge looks like a fault.
        top = Math.max(0, (rows.find((row) => row.offsetTop >= wanted) || first).offsetTop - 6)
      if (pane.scrollTo && !instant && !still()) pane.scrollTo({ top, behavior: 'smooth' })
      else pane.scrollTop = top
    }
  }

  /**
   * One picture of a figure: a file, or { page, region } for a part of a page, as large as it fits. The
   * region is [left, top, right, bottom] in shares of the page, and the page's width divided by its height.
   */
  function pictureOf(source, name) {
    if (typeof source === 'string') {
      const picture = make('img')
      picture.alt = name
      picture.src = source
      return [picture, picture]
    }
    const [left, top, right, bottom, form] = source.region,
      tall = 1000,
      wide = tall * form,
      width = round((right - left) * wide),
      height = round((bottom - top) * tall)
    // The outer picture fits the room, and the inner one cuts off what lies beside the figure.
    const picture = shape('svg', { role: 'img', 'aria-label': name, viewBox: '0 0 ' + width + ' ' + height }),
      part = shape('svg', { width, height, viewBox: [round(left * wide), round(top * tall), width, height].join(' ') }),
      page = shape('image', { href: source.page, width: round(wide), height: tall })
    part.append(page)
    picture.append(part)
    return [picture, page]
  }

  function drawFigure(view, scene) {
    let pictures = []
    try {
      pictures = list(view.options.images?.(scene.item)).filter((picture) => typeof (picture?.page ?? picture) === 'string')
    } catch {
      pictures = []
    }
    const frame = make('div', 'sc-figure')
    const missing = () => {
      const page = scene.ref?.p
      frame.replaceChildren(
        make(
          'div',
          'sc-figure-missing',
          'Look at this figure in the book' + (Number.isInteger(page) ? ', on page ' + page + '.' : '.'),
        ),
      )
    }
    if (!pictures.length) missing()
    // A step may talk about one part of the picture: `look` says which, as in "top left". The view then
    // moves there, as a teacher would point at it. With several pictures side by side it stays.
    view.after = (now, instant, step) => {
      const look = pictures.length === 1 ? text(list(scene.steps)[step]?.look) : '',
        far = 38,
        aside = /left/.test(look) ? far : /right/.test(look) ? -far : 0,
        along = /top/.test(look) ? far : /bottom/.test(look) ? -far : 0
      frame.style.setProperty('--sc-look', look ? 'translate(' + aside + '%,' + along + '%) scale(1.76)' : 'none')
    }
    for (const source of pictures.slice(0, 3)) {
      const [picture, file] = pictureOf(source, text(scene.title) || 'Figure from the book')
      file.onerror = missing
      frame.append(picture)
    }
    view.stage.append(frame)
  }

  function drawQuiz(view, scene) {
    const options = list(scene.options).map(text),
      right = Number.isInteger(scene.answer) ? scene.answer : 0
    let picked = Number.isInteger(view.options.picked) ? view.options.picked : null
    const quiz = make('div', 'sc-quiz')
    quiz.append(make('div', 'sc-question', scene.question))
    const buttons = options.map((label, i) => {
      const button = make('button', 'sc-option')
      button.type = 'button'
      const mark = make('i')
      mark.setAttribute('aria-hidden', 'true') // the button's label says it in words
      button.append(make('b', '', i + 1), make('span', '', label), mark)
      button.onclick = () => {
        if (quiz.classList.contains('sc-revealed')) return
        picked = i
        reveal()
        view.options.pick?.(i)
      }
      quiz.append(button)
      return button
    })
    const why = make('div', 'sc-why')
    why.setAttribute('aria-live', 'polite')
    quiz.append(why)
    function reveal() {
      quiz.classList.add('sc-revealed')
      buttons.forEach((button, i) => {
        button.disabled = true
        button.classList.toggle('sc-right', i === right)
        button.classList.toggle('sc-wrong', i === picked && i !== right)
        button.lastChild.textContent = i === right ? '✓' : i === picked ? '✕' : ''
        const said = i === right ? ', the right answer' : i === picked ? ', your answer' : ''
        button.setAttribute('aria-label', i + 1 + '. ' + options[i] + said)
      })
      why.textContent =
        (picked == null ? '' : picked === right ? 'Correct. ' : 'Not quite. ') + text(scene.why)
    }
    function cover() {
      quiz.classList.remove('sc-revealed')
      for (const button of buttons) {
        button.disabled = false
        button.classList.remove('sc-right', 'sc-wrong')
        button.lastChild.textContent = ''
        button.removeAttribute('aria-label')
      }
      why.textContent = ''
    }
    view.stage.append(quiz)
    view.interactive = true
    view.fit.push(() => {
      // The explanation needs room before it is there. So everything fits, and nothing moves when it appears.
      const said = why.textContent
      why.style.minHeight = ''
      why.textContent = 'Not quite. ' + text(scene.why)
      shrinkToFit(quiz, 0.5, 1.24)
      why.style.minHeight = why.offsetHeight + 'px'
      why.textContent = said
    })
    // The first step waits for a choice. Any later step shows the answer, chosen or not. Going
    // back hides it again, unless the reader has answered: an answer given stays given.
    view.after = (now, instant, step) => {
      if (picked != null || step >= 1) reveal()
      else cover()
    }
  }

  // What a part is, in a word an engineer knows before knowing this repository. Other kinds say it already.
  const PART_KINDS = { actor: 'user', entry: 'entry point', external: 'service' }
  // Three kinds are told apart at a glance: someone, a place where data stays, and a line that waits.
  const MARKS = {
    actor: 'M8 7.6a3.2 3.2 0 1 0 0-6.4a3.2 3.2 0 0 0 0 6.4M1.8 15c0-3.4 2.6-4.8 6.2-4.8s6.2 1.4 6.2 4.8',
    store: 'M2 3.8c0-3 12-3 12 0s-12 3-12 0v8.4c0 3 12 3 12 0v-8.4',
    queue: 'M1.5 3h3.2v10h-3.2zM6.4 3h3.2v10h-3.2zM11.3 3h3.2v10h-3.2z',
  }

  function drawSystem(view, scene) {
    const { boxes, wires } = systemGeometry(scene)
    const lines = lineLayer(view),
      names = []
    for (const { k, d, tip, label } of wires) {
      const wire = shape('g', { class: 'sc-wire' })
      wire.append(shape('path', { d, pathLength: 1, class: 'sc-arrow' }), arrowHead(tip))
      wire.append(shape('path', { d, pathLength: 1, class: 'sc-pulse' }))
      lines.append(wire)
      view.add(k, wire)
      if (!label) continue
      const name = place(make('div', 'sc-wire-name', label.lines.join('\n')), label)
      names.push(name)
      view.add(k, name)
    }
    const drawn = new Set()
    for (const node of list(scene.nodes)) {
      if (!node || !boxes[node.k] || drawn.has(String(node.k))) continue
      drawn.add(String(node.k))
      const kind = text(node.kind),
        outside = node.inside === false,
        word = PART_KINDS[kind] || kind,
        // There is room for one word. A store or a queue has its mark as well.
        short = outside && kind !== 'actor' ? 'outside' : word
      const box = place(make('div', 'sc-node sc-part-box' + (outside ? ' sc-outside' : '')), boxes[node.k])
      const line = make('div', 'sc-part-kind')
      if (MARKS[kind]) {
        const mark = shape('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' })
        mark.append(shape('path', { d: MARKS[kind] }))
        line.append(mark)
      }
      line.append(make('span', '', short))
      if (short) box.append(line)
      box.append(make('div', 'sc-node-label', node.label))
      if (text(node.note)) {
        box.append(make('div', 'sc-node-note', node.note))
        box.title = text(node.label) + ' — ' + text(node.note)
      }
      // The button lies over the box instead of around it, because the box may hold a second one.
      if (view.options.part) {
        const button = make('button', 'sc-part-open')
        button.type = 'button'
        const said = [text(node.label), word, outside && 'outside the imported files', text(node.note)]
        button.setAttribute('aria-label', said.filter(Boolean).join(', '))
        button.onclick = () => view.options.part?.(String(node.k))
        box.append(button)
        view.interactive = true
      }
      if (hasSource(node.at)) box.append(sourceButton(node.at, text(node.label), view))
      view.stage.append(box)
      view.add(node.k, box)
      view.fit.push(() => fitBox(box, 23, 18))
    }
    view.stage.append(...names)
  }

  function drawTerms(view, scene) {
    const terms = list(scene.terms).filter(Boolean)
    const grid = make('div', 'sc-terms sc-terms' + limit(terms.length, 1, 6))
    for (const term of terms) {
      const card = make('div', 'sc-term sc-el' + view.tone(term.term))
      card.append(make('div', 'sc-term-name', term.term))
      if (text(term.code)) card.append(make('div', 'sc-term-code', term.code))
      card.append(make('div', 'sc-term-meaning', term.meaning))
      if (hasSource(term.at)) card.append(sourceButton(term.at, text(term.term), view))
      grid.append(card)
      view.add(term.k, card)
    }
    view.stage.append(grid)
    view.fit.push(() => shrinkToFit(grid, 0.5, 1.24))
  }

  function drawRecord(view, scene) {
    const fields = list(scene.fields).filter(Boolean),
      typed = fields.some((field) => text(field.type))
    const table = cell('sc-record' + (typed ? '' : ' sc-untyped'), null, 'table')
    if (text(scene.name)) table.append(cell('sc-record-name', scene.name, 'caption'))
    for (const field of fields) {
      const row = cell('sc-record-row sc-el', null, 'row')
      row.append(cell('sc-record-field', field.field, 'rowheader'))
      if (typed) row.append(cell('sc-record-type', field.type, 'cell'))
      row.append(cell('sc-record-meaning', field.meaning, 'cell'))
      table.append(row)
      view.add(field.k, row)
    }
    view.stage.append(table)
    view.interactive = true
    view.fit.push(() => shrinkToFit(table, 0.5, 1.36))
  }

  const WHY = { decision: 'The decision', because: 'Because', instead: 'Not chosen' }
  const SURE = {
    record: 'From the commit history',
    comment: 'Written in the source',
    inferred: 'Worked out by the guide. Nothing written confirms it.',
  }

  function drawWhy(view, scene) {
    const parts = list(scene.parts).filter(Boolean),
      reason = parts.find((part) => part.k === 'because')
    // Whoever cannot say how sure a reason is does not know it, so anything odd counts as a guess.
    const sure = Object.hasOwn(SURE, text(scene.sure)) ? scene.sure : 'inferred'
    const badge = make('div', 'sc-sure sc-el sc-sure-' + sure)
    badge.append(make('b', '', SURE[sure]))
    if (sure === 'record' && scene.commit) {
      if (text(scene.commit.id)) badge.append(make('code', '', text(scene.commit.id).slice(0, 10)))
      badge.append(make('span', '', scene.commit.subject))
    }
    const box = make('div', 'sc-reason')
    for (const part of parts) {
      const piece = make('div', 'sc-reason-part sc-el sc-reason-' + (WHY[part.k] ? part.k : 'other'))
      if (WHY[part.k]) piece.append(make('div', 'sc-reason-label', WHY[part.k]))
      piece.append(make('div', 'sc-reason-text', part.text))
      box.append(piece)
      view.add(part.k, piece)
      // The badge speaks about the reason, so it stands under the reason and comes with it.
      if (part === (reason || parts[0])) {
        box.append(badge)
        view.add(part.k, badge)
      }
    }
    view.stage.append(box)
    view.fit.push(() => shrinkToFit(box, 0.5, 1.3))
  }

  const KINDS = {
    points: drawPoints,
    diagram: drawDiagram,
    compare: drawCompare,
    sequence: drawSequence,
    chart: drawChart,
    formula: drawFormula,
    lab: drawLab,
    code: drawCode,
    figure: drawFigure,
    quiz: drawQuiz,
    system: drawSystem,
    terms: drawTerms,
    record: drawRecord,
    why: drawWhy,
  }

  /**
   * Add a kind of scene. `elements` names the fields whose entries a step can show by their key, and
   * `draw(view, scene)` fills view.stage like the functions above.
   *
   * A picture that changes sets view.after(now, instant, step): it is called after every move with the
   * number of the step, and must show the state after that step whether the learner came forwards,
   * backwards or from far away. The simple way is to replay the steps from the start. Texts that change are
   * written in view.before(instant, step), because what a screen reader hears is read off the picture.
   *
   * With `sliders` the scene's `vars` are sliders. A picture that hides something until the learner asks
   * for it sets view.hidden(), how much that is now, and view.reveal(), which shows all of it. It calls
   * options.revealed() after anything was shown.
   */
  function add(kind, { elements = [], draw: fill, sliders = false }) {
    ELEMENTS[kind] = elements
    KINDS[kind] = fill
    if (sliders) WITH_SLIDERS.add(kind)
  }
  const WITH_SLIDERS = new Set(['lab'])
  /** How many things the learner can change in this scene to see what follows. A lesson waits for that. */
  const slidersOf = (scene) => (WITH_SLIDERS.has(scene?.kind) ? list(scene.vars).length : 0)

  // ---- Colours that mean something

  /** The fields whose entries are things with a name, in any kind of scene. */
  const NAMED = ['nodes', 'actors', 'columns', 'series', 'terms', 'rows', 'pointers', 'curves', 'stocks', 'lanes', 'levels', 'groups', 'items', 'vars'] // prettier-ignore
  /** One spelling for "Producer", "producers" and "The producer", so that they count as one thing. */
  const nameOf = (label) =>
    text(label)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .replace(/^(the|an?) /, '')
      .replace(/([^su])s$/, '$1')

  /** What a name is about: "Ill, found" and "Ill (missed)" are both about the ill. */
  const aboutOf = (label) => nameOf(text(label).split(/[,;:(]| [–—-] /)[0]) || nameOf(label)
  /**
   * Whose name a longer name begins with: "Ana's hours" are about Ana and "Log on disk" about the log, if these
   * stand in the lesson on their own as well. A "log reader" is no log, so two nouns in a row say nothing.
   */
  const ownerOf = (label) => nameOf(text(label).split(/['’]s? | (?:on|in|at|of|for|from|to|with|without|by|per|before|after) /i)[0])

  /** The things in a scene: {name: {about, owner}} */
  const namesIn = (scene) =>
    new Map(
      NAMED.flatMap((field) => list(scene?.[field]))
        .map((entry) => (entry && typeof entry === 'object' ? (entry.label ?? entry.name ?? entry.term) : entry))
        .map((label) => [nameOf(label), { about: aboutOf(label), owner: ownerOf(label) }])
        .filter(([name]) => name),
    ) // prettier-ignore

  /**
   * The things that a lesson keeps coming back to, each with a colour from 1 to 6. A thing then has the
   * same colour in every scene, and the eye finds it before the label is read. "Ill, found" and "Ill at
   * home" have the colour of "Ill", unless both stand in one scene, where they must differ. What stands in
   * one scene only gets none, because a colour that never returns tells the learner nothing.
   *
   * After the six most frequent things no colour is left. The next ones share that of a thing which they
   * never meet in a scene. They get it as 7 to 12, for the pictures that cannot do without colours.
   */
  function tones(lesson) {
    const names = new Map(), // name -> the numbers of its scenes
      about = new Map(), // name -> what it is about
      returns = new Map(), // what names are about -> the numbers of its scenes
      add = (all, key, n) => all.set(key, (all.get(key) || new Set()).add(n))
    list(lesson?.scenes).forEach((scene, n) => {
      for (const [name, thing] of namesIn(scene)) {
        about.set(name, thing)
        add(names, name, n)
      }
    })
    for (const [name, { about: thing, owner }] of about) about.set(name, thing === name && names.has(owner) ? owner : thing)
    for (const [name, scenes] of names) for (const n of scenes) add(returns, about.get(name), n)
    const given = new Map(),
      colours = [1, 2, 3, 4, 5, 6],
      often = [...names.keys()]
        .filter((name) => returns.get(about.get(name)).size > 1)
        .sort((a, b) => names.get(b).size - names.get(a).size)
    for (const name of often) {
      const others = [...given].filter(([other]) => [...names.get(name)].some((n) => names.get(other).has(n))),
        met = new Set(others.map(([, colour]) => colourOf(colour))),
        alike = [...given].filter(([other]) => about.get(other) === about.get(name)),
        same = alike.find(([, colour]) => !met.has(colourOf(colour)))
      if (!same && alike.length && names.get(name).size === 1) continue
      const used = new Set([...given.values()].map(colourOf)),
        shared = colours.find((n) => !met.has(n)),
        colour = same?.[1] ?? colours.find((n) => !used.has(n)) ?? (shared && shared + 6)
      if (colour) given.set(name, colour)
    }
    return given
  }
  const colourOf = (tone) => ((tone - 1) % 6) + 1

  // ---- Moving

  /** True when nothing may move: the learner asked macOS for less motion. */
  const still = () =>
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

  /**
   * How long things take, in milliseconds. Every kind of scene uses these, so a whole lesson moves like
   * one thing. What arrives is quick, and what travels takes longer the further it has to go.
   */
  const motion = {
    mark: 200, // a highlight or another colour
    enter: 300,
    leave: 180,
    morph: 900, // one picture turns into another
    camera: 1000, // the view moves, and nothing else does
    apart: 60, // between the entries of a list that arrive together
    travel: (distance) => Math.min(900, 400 + Math.abs(distance) / 2),
  }
  /** From 0 to 1, slow at both ends, like a thing that is carried from one place to another. */
  const glide = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(2 - 2 * t, 3) / 2)

  /**
   * Call paint(0 to 1) on every frame for `ms` milliseconds. A scene has one such run at a time, and a
   * new one takes over from the last, so paint has to start from what is on the screen now. A jump, or
   * a learner who asked for less motion, goes straight to paint(1). Its second argument is the share of
   * the time that is over, for a paint that moves several things, each in its own time.
   */
  function animate(view, ms, instant, paint) {
    cancelAnimationFrame(view.frame)
    if (instant || still() || !(ms > 0)) return paint(1, 1)
    let start
    const tick = (now) => {
      start ??= now
      const t = Math.min(1, (now - start) / ms)
      paint(glide(t), t)
      if (t < 1) view.frame = requestAnimationFrame(tick)
    }
    view.frame = requestAnimationFrame(tick)
  }

  /**
   * What the picture shows so far, in words, for people who hear it: what is on each thing, then what
   * leads where. elements are the parts of the picture with their keys, on the keys that are shown.
   */
  function inWords(scene, elements, on) {
    const isOn = (key) => on.has(String(key))
    const lists = Object.values(scene).filter(Array.isArray).flat()
    const names = new Map(lists.filter((item) => item?.label).map((item) => [String(item.k), text(item.label)]))
    const arrows = lists.filter((item) => item && isKey(item.from) && isKey(item.to) && isKey(item.k))
    const named = new Set(arrows.map((arrow) => String(arrow.k)))
    const said = [],
      // The text of x² is x2. A formula knows how it is read aloud.
      spoken = (part) => (part.querySelector('math')?.getAttribute('aria-label') || part.textContent).trim()
    for (const [element, keys] of elements) {
      if (!keys.some(isOn) || keys.some((key) => named.has(key))) continue
      const own = [...(element.children || [])].map(spoken).filter(Boolean)
      said.push(own.length ? own.join(', ') : spoken(element))
    }
    for (const { k, from, to, label } of arrows)
      if (isOn(k) && names.has(String(from)) && names.has(String(to)))
        said.push(names.get(String(from)) + ' to ' + names.get(String(to)) + (label ? ': ' + text(label) : ''))
    return [...new Set(said.filter(Boolean))].join('. ')
  }

  let scenesDrawn = 0
  /**
   * Fill `host` with the scene. `apply(step)` then shows the state after that step, forwards or
   * backwards, and `destroy()` lets go of everything.
   */
  function draw(host, scene, options = {}) {
    scene = scene && typeof scene === 'object' ? scene : {}
    const frame = make('div', 'sc-frame')
    const stage = make('div', 'sc-stage sc-kind-' + (KINDS[scene.kind] ? scene.kind : 'unknown'))
    frame.append(stage)
    const elements = new Map(),
      others = new Map() // the colours of the things that only this scene has
    const view = {
      stage,
      options: options || {},
      fit: [],
      on: new Set(),
      interactive: false,
      // An element can belong to several keys: a line of code may lie inside two marks.
      add(key, element) {
        if (!isKey(key)) return
        if (!elements.has(element)) elements.set(element, [])
        elements.get(element).push(String(key))
      },
      /**
       * The class that gives an element its colour, as --sc-tone. A thing that the lesson keeps coming
       * back to has the colour that `tones` gave it. Another, number i in its scene, gets one that nothing
       * else in this scene has, if there is one, and rather one that means nothing elsewhere. Without an i
       * it gets no colour.
       */
      tone(label, i) {
        const given = view.options.tones instanceof Map ? view.options.tones : new Map(),
          own = given.get(nameOf(label))
        if (own && (own <= 6 || Number.isInteger(i))) return ' sc-tone' + colourOf(own)
        if (!Number.isInteger(i)) return ''
        const key = i + ' ' + nameOf(label)
        if (!others.has(key)) {
          const elsewhere = new Set([...given.values()].map(colourOf)),
            named = [...namesIn(scene).keys()].filter((name) => given.has(name)),
            here = new Set([...named.map((name) => colourOf(given.get(name))), ...others.values()]),
            free = [1, 2, 3, 4, 5, 6].filter((n) => !here.has(n))
          others.set(key, free.find((n) => !elsewhere.has(n)) ?? free[0] ?? (i % 6) + 1)
        }
        return ' sc-tone' + others.get(key)
      },
    }
    try {
      if (KINDS[scene.kind]) KINDS[scene.kind](view, scene)
      else stage.append(make('div', 'sc-empty', 'This kind of scene cannot be shown yet.'))
    } catch (error) {
      // One broken scene must not stop the lesson.
      stage.replaceChildren(make('div', 'sc-empty', 'This scene could not be drawn.'))
      elements.clear()
      console.error(error)
    }
    // A picture is announced as one thing. A scene with buttons or sliders must stay reachable.
    if (!view.interactive) {
      stage.setAttribute('role', 'img')
      stage.setAttribute('aria-label', text(scene.title) || 'Illustration')
      view.words = make('p', 'sc-hidden')
      view.words.id = 'sc-words-' + ++scenesDrawn
      stage.setAttribute('aria-describedby', view.words.id)
      frame.append(view.words)
    }
    host.replaceChildren(frame)

    let fitted = 0
    function resize() {
      const width = host.clientWidth,
        height = host.clientHeight
      if (!width) return
      // A host without a height of its own gets the height the stage needs at this width.
      const scale = height > 10 ? Math.min(width / W, height / H) : width / W
      frame.style.height = height > 10 ? '100%' : H * scale + 'px'
      stage.style.transform =
        'translate(' +
        (width - W * scale) / 2 +
        'px,' +
        (height > 10 ? (height - H * scale) / 2 : 0) +
        'px) scale(' +
        scale +
        ')'
      // The stage always has the same size inside. So its text is fitted again only when the smallest
      // text has to grow: in a small window, where it would end up below 11 pixels on the screen.
      const least = Math.round(Math.max(16, 11 / scale))
      if (least === fitted) return
      fitted = least
      stage.style.setProperty('--sc-least', least + 'px')
      for (const fit of view.fit) fit()
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
    observer?.observe(host)
    resize()

    return {
      apply(step, instant = false) {
        const { on, now, values } = state(scene, step),
          at = Number.isInteger(step) ? step : -1
        view.on = on
        if (instant) stage.classList.add('sc-instant')
        for (const [element, keys] of elements) {
          element.classList.toggle(
            'sc-on',
            keys.some((key) => on.has(key)),
          )
          element.classList.toggle(
            'sc-now',
            keys.some((key) => now.has(key)),
          )
        }
        stage.classList.toggle('sc-focus', now.size > 0)
        view.before?.(instant, at)
        if (view.words) view.words.textContent = inWords(scene, elements, on)
        view.move?.(values, instant)
        view.after?.(now, instant, at)
        if (instant) {
          void stage.offsetWidth // let the browser draw this state before transitions come back
          stage.classList.remove('sc-instant')
        }
      },
      hidden: () => view.hidden?.() || 0,
      reveal: () => view.reveal?.(),
      destroy() {
        observer?.disconnect()
        cancelAnimationFrame(view.frame)
        host.replaceChildren()
      },
    }
  }

  const kit = {
    list, text, isKey, limit, round, make, shape, place, centre, arrowHead, axis, compact, plain, decimalsOf,
    sliderText, shrinkToFit, sourceButton, hasSource, widthOf, still, motion, glide, animate, grammar, turnsOf,
  }
  return { draw, flatten, evaluate, layout, state, tones, add, slidersOf, kit, width: W, height: H }
})()
if (typeof module === 'object') module.exports = Scenes
