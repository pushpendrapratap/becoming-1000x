'use strict'
// Draws pictures of data that changes: cells in a row with pointers (`track`), a table of values that
// fills or lights up (`grid`), and a program beside its variables (`trace`).
//
// Loads after scenes.js, which explains how a kind of scene is added. pipeline/scene_data.py checks what a
// tutor wrote for these kinds, and docs/architecture.md describes the fields.
//
// All three work in the same way:
//   1. `…State(scene, step)` replays the steps from the start and says what is there after a step. Going
//      forwards, going back and jumping therefore always end in the same picture.
//   2. `…Layout(scene)` works out once where things stand, from everything the scene will ever hold. So
//      nothing jumps when a step adds something.
//   3. `…Words(state)` says the same picture in words, for someone who cannot see it.
//   4. The drawing moves what is on the screen to where it belongs, and never anything else.
;(() => {
  const { list, text, isKey, limit, round, make, shape, widthOf, grammar } = Scenes.kit,
    { motion, glide, animate } = Scenes.kit
  const W = Scenes.width,
    H = Scenes.height,
    EDGE = 48, // kept free around a picture
    SMALLEST = 24, // no letter on the stage is smaller
    LONGEST = 2300 // ms; however much a step does, it has come to rest by then

  const sum = (numbers) => numbers.reduce((a, b) => a + b, 0)
  const most = (numbers, least = 0) => Math.max(least, ...numbers)

  // ---- Moving things

  /** Run movements {at, ms, paint(0 to 1)} on the one clock of the scene, each slow at its own two ends. */
  function play(view, moves, instant) {
    const end = most(moves.map((move) => move.at + move.ms))
    animate(view, Math.min(end, LONGEST), instant, (_, over) => {
      const time = over * end
      for (const move of moves) {
        if (move.done || time < move.at) continue
        move.done = time >= move.at + move.ms
        move.paint(move.done ? 1 : glide((time - move.at) / move.ms))
      }
    })
  }

  /**
   * Something that can move. `now` is what the screen shows: a few numbers, such as its place x, y and how
   * visible it is, o. `paint` puts them on the page, and `goal` is where the planned moves will take it.
   */
  function thing(now, paint) {
    paint(now)
    return { now, goal: { ...now }, paint }
  }
  /** Forget what was planned. The next move starts from what is on the screen, even in the middle of one. */
  function rest(one) {
    one.now.y += one.now.lift || 0
    one.now.lift = 0
    one.goal = { ...one.now }
  }
  /** Plan to move `one`. `bend` lets it swing out on the way, upwards when it is negative. */
  function moveTo(moves, one, goal, at, ms, bend = 0) {
    const names = Object.keys(goal).filter((name) => goal[name] !== one.goal[name])
    if (!names.length) return
    const from = { ...one.goal }
    Object.assign(one.goal, goal)
    moves.push({
      at,
      ms,
      paint(p) {
        for (const name of names) one.now[name] = from[name] + (goal[name] - from[name]) * p
        if (bend) one.now.lift = p < 1 ? bend * Math.sin(Math.PI * p) ** 0.7 : 0
        one.paint(one.now, p < 1)
      },
    })
  }
  /** Plan something that happens at one moment. */
  const doAt = (moves, at, paint) => moves.push({ at, ms: 0, paint })
  /** Plan to put something in the place of `one`: the old goes out, `change` runs, and the new comes in. */
  function replace(moves, one, at, change) {
    moveTo(moves, one, { o: 0, y: -10 }, Math.max(0, at - 130), 130)
    moveTo(moves, one, { y: 14 }, at, 0)
    doAt(moves, at, change)
    moveTo(moves, one, { o: 1, y: 0 }, at, motion.enter)
  }

  /** Paints an element that stands at x, y and can fade. What moves passes over what stands still. */
  const onStage = (element) => (now, moving) => {
    element.style.transform = 'translate(' + round(now.x) + 'px,' + round(now.y + (now.lift || 0)) + 'px)'
    element.style.opacity = round(now.o * 100) / 100
    element.style.zIndex = moving ? 2 : ''
  }
  /** Plan to draw a line from its start to its end. */
  function drawLine(moves, path, at, ms = 320) {
    path.setAttribute('pathLength', 1)
    path.style.opacity = 0
    const paint = (p) => {
      path.style.strokeDashoffset = round((1 - p) * 100) / 100
      path.style.opacity = p > 0 ? 1 : 0
    }
    moves.push({ at, ms, paint })
  }
  function fadeIn(moves, element, at, ms = motion.mark) {
    element.style.opacity = 0
    moves.push({ at, ms, paint: (p) => (element.style.opacity = round(p * 100) / 100) })
  }

  // ---- Texts and places

  // Chinese, Japanese and Korean signs. pipeline/scene_data.py measures and breaks them in the same way.
  const WIDE = /[\u1100-\u115f\u2e80-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]|[\u{20000}-\u{3fffd}]/gu
  /** Where a text may go on in a second line: at a space, and in a long name also between two wide signs. */
  function breaksIn(words) {
    const spaces = Array.from(words.matchAll(/ /g), (space) => space.index),
      wide = Array.from(words.matchAll(WIDE), (sign) => sign.index),
      between = wide.length < 4 ? [] : wide.filter((at, i) => wide[i - 1] === at - 1)
    return [...spaces, ...between]
  }
  // Bold letters, and above all bold digits, are wider than those that kit.widthOf measures. A wide sign is
  // as wide as two letters.
  const bold = (line) => (widthOf(line) + 0.58 * (line.match(WIDE)?.length || 0)) * 1.12
  /** How wide a text is, in multiples of its size, when it may be broken into two lines. */
  function narrowest(words) {
    const breaks = [0, ...breaksIn(words)]
    return Math.min(...breaks.map((at) => Math.max(bold(words.slice(0, at)), bold(words.slice(at).trim()))))
  }
  /**
   * The size of the texts in cells of w by h. One line if it can be read easily, else two where the cells are
   * high enough for that.
   */
  function cellText(words, w, h, largest) {
    const one = Math.min(w / most(words.map(bold), 0.6), h * 0.45),
      two = h < 72 ? 0 : Math.min(w / most(words.map(narrowest), 0.6), (h - 14) / 2.2)
    return limit(one < 28 ? Math.max(one, two) : one, SMALLEST, largest)
  }

  /** Give an element a place and a size, in stage units. */
  function put(element, { x, y, w, h }) {
    const sides = { left: x, top: y, width: w, height: h }
    for (const [side, size] of Object.entries(sides))
      if (size != null) element.style[side] = round(size) + 'px'
    return element
  }
  /** A sheet over the whole stage for lines and small notes. */
  const sheet = (className) =>
    shape('svg', { class: 'sc-lines ' + className, viewBox: '0 0 ' + W + ' ' + H, 'aria-hidden': 'true' })
  /** The `d` of a path, with its numbers rounded: path('M', x, y, 'L', x, y). */
  const path = (...parts) => parts.map((part) => (typeof part === 'number' ? round(part) : part)).join(' ')
  const trace = (d) => shape('path', { class: 'sc-data-trace', d })

  /** Put labels {want, w} side by side, each with its middle as near as can be to where it wants it. */
  function spread(labels, low, high) {
    const order = [...labels].sort((a, b) => a.want - b.want),
      widest = (high - low) / Math.max(1, order.length) - 10
    for (const one of order) {
      one.w = Math.min(one.w, widest)
      one.x = one.want - one.w / 2
    }
    for (let pass = 0; pass < 80; pass++)
      order.forEach((one, i) => {
        const before = order[i - 1],
          over = before ? before.x + before.w + 10 - one.x : 0
        if (over > 0) {
          before.x = Math.max(low, before.x - over / 2)
          one.x += over / 2
        }
        one.x = limit(one.x, low, high - one.w)
      })
    return order
  }

  /**
   * Say the picture in words, for people who hear it. scenes.js keeps hidden text for that beside a picture
   * and fills it with what is written on the things. Here the values and their places matter, so this says
   * it better. A scene with buttons is read as a page, and gets such a text of its own.
   */
  function describe(view, words) {
    view.words ??= view.stage.appendChild(make('p', 'sc-hidden'))
    view.words.textContent = words.filter(Boolean).join('. ')
  }
  const nothing = (view, words) => view.stage.append(make('div', 'sc-empty', words))

  const SAID = { good: ', right', bad: ', wrong', old: ', old', plain: '' } // how a mark is read out
  const markOf = (as) => (typeof as === 'string' && Object.hasOwn(SAID, as) ? as : 'plain')

  // ---- The key: what the signs of a track or a grid stand for, once a lesson has said it

  const KEYED = ['good', 'bad', 'old'] // the marks that can be seen, in the order of the key

  /**
   * What a sign stands for among these cells, and the names of the rows where it does. `groups` are
   * [name, cells]. Gives nothing if the names do not tell two meanings apart, because a row has both.
   */
  function meaningsIn(groups, as) {
    const found = new Map()
    for (const [name, cells] of groups) {
      const here = new Set(cells.map((cell) => cell?.as === as && cell.means).filter(Boolean))
      if (here.size > 1) return null
      for (const means of here) found.set(means, [...(found.get(means) || []), name])
    }
    return found
  }

  /**
   * Mark cells of a picture. What the mark stands for stays with each cell, because one sign can mean
   * "history kept" in one row and "wood kept" in the next. `ways` are all cells by row, and in a table also by
   * column, each as [[name, cells], …].
   */
  function mark(state, ways, cells, { as, means }) {
    if (!isKey(as)) return // it only lights them up
    const sign = markOf(as),
      words = KEYED.includes(sign) ? text(means) || state.means[sign] || '' : ''
    for (const cell of cells) Object.assign(cell, { as: sign, means: words })
    if (!words) return
    state.means = { ...state.means, [sign]: words } // for the next such mark, if nobody explains it
    for (const [, row] of ways[0])
      for (const cell of row) if (cell?.as === sign) cell.means ||= words
    // Where nothing tells two meanings apart the last one counts, in its row or else in the whole picture.
    const here = ways[0].filter(([, row]) => row.some((cell) => cells.includes(cell)))
    for (const rows of [here, ways[0]]) {
      if (ways.some((groups) => meaningsIn(groups, sign))) return
      for (const [, row] of rows) for (const cell of row) if (cell?.as === sign) cell.means = words
    }
  }
  const said = (cell) => (cell.means ? ', ' + cell.means : SAID[cell.as])

  /** What each sign stands for now, as {good: "kept"}. Two meanings are said with the names of their rows. */
  function keyWords(ways) {
    const words = {}
    for (const as of KEYED) {
      const found = ways.map((groups) => meaningsIn(groups, as)).find(Boolean) || new Map()
      const each = ([means, names]) => (found.size > 1 ? names.join(', ') + ': ' : '') + means
      words[as] = [...found].map(each).join(' · ')
    }
    return words
  }

  /** The entries of the key and the height it needs, from everything it will ever say. */
  function keyLayout(said) {
    const room = W - 2 * EDGE,
      entries = KEYED.filter((as) => said.some((words) => words[as]))
    if (!entries.length) return { entries, h: 0 }
    let lines = 1,
      taken = 0
    for (const as of entries) {
      const w = (as === 'old' ? 56 : 42) + most(said.map((words) => bold(words[as]))) * 24
      if (taken && taken + 36 + w > room) {
        lines++
        taken = 0
      }
      lines += Math.ceil(w / room) - 1 // one that is too long for a line is broken
      taken += (taken ? 36 : 0) + Math.min(w, room)
    }
    return { entries, h: 40 * lines + 16 }
  }

  /** Make the key. Returns how to say what the signs in the picture stand for now. */
  function makeKey(view, { entries, h }, y) {
    if (!entries.length) return () => {}
    const key = put(make('div', 'sc-data-key'), { x: EDGE, y, w: W - 2 * EDGE, h: h - 16 })
    const made = entries.map((as) => {
      const entry = make('span', 'sc-as-' + as + ' sc-off'),
        words = make('span', '')
      entry.append(make('i', 'sc-data-badge'), words)
      key.append(entry)
      return { as, entry, words }
    })
    view.stage.append(key)
    return (now, { means }) => {
      for (const { as, entry, words } of made) {
        words.textContent = now[as] || means[as] || '' // an entry that leaves keeps its words until it is gone
        entry.classList.toggle('sc-off', !now[as])
      }
    }
  }

  // ---- track: cells in a row, with pointers

  const MOST_CELLS = 16, // in a row at one time
    ACTIONS = ['add', 'take', 'pop', 'write', 'swap', 'mark', 'move', 'name']

  // What the current step has done so far. The drawing shows it until the next step.
  const NO_NEWS = {
    did: '', // its last action
    touched: [], // the keys of what it is about, as in trackPlaces
    left: [], // cells that are gone: {id, text, row, at, side}, where side is "front", "end" or ""
    was: [], // texts that were written over: {row, at, text}
    swaps: [], // {row, at: [first place, second place]}
    again: [], // the keys of cells that were taken out and came in again
    copies: [], // {id, of}: a cell that came out of another one
  }

  /** Where the last cell ends, which is also where the next one goes. */
  const endOf = (row) => row.cells.findLastIndex((cell) => cell) + 1
  /** A place as a lesson names it: in a numbered row the number under the cell, else counted from 0. */
  const placeIn = (row, at) => (Number.isInteger(at) ? at - (row.numbered ? row.first : 0) : -1)
  /** The same for a pointer, which may stand one place behind the last cell. */
  const reach = (row, at) => limit(placeIn(row, at), 0, row.size || row.cells.length)

  const trackWays = (rows) => [rows.map((row) => [row.label, row.cells])]

  /**
   * The rows and pointers before the first step. A cell keeps its `id` for the whole scene, so that one which
   * moves is known to be the same. `first` is the number under the first place of a row. In a row with a
   * fixed `size` an empty place is null.
   */
  function trackStart(scene) {
    const rows = [],
      pointers = []
    let made = 0
    for (const row of list(scene?.rows)) {
      if (!row || !isKey(row.k) || rows.some((one) => one.k === String(row.k))) continue
      const size = Number.isInteger(row.size) ? limit(row.size, 0, MOST_CELLS) : 0,
        first = Number.isInteger(row.start) ? row.start : 0
      const cells = list(row.cells)
        .slice(0, size || MOST_CELLS)
        .map((cell) => (text(cell) || !size ? { id: made++, text: text(cell), as: 'plain' } : null))
      while (cells.length < size) cells.push(null)
      const numbered = row.numbered === true
      rows.push({ k: String(row.k), label: text(row.label), numbered, first, size, cells })
    }
    for (const pointer of list(scene?.pointers)) {
      const row = rows.find((one) => one.k === String(pointer?.row))
      if (!row || !isKey(pointer.k) || pointers.some((one) => one.k === String(pointer.k))) continue
      const at = reach(row, pointer.at)
      pointers.push({ k: String(pointer.k), label: text(pointer.label), row: row.k, at })
    }
    return { rows, pointers, made, means: {}, ...NO_NEWS }
  }

  /** The state after one more action. What cannot be done changes nothing. */
  function trackDo(before, op) {
    const did = ACTIONS.find((name) => isKey(op?.[name])),
      state = { ...structuredClone(before), did },
      row = state.rows.find((one) => one.k === String(op?.[did]))
    const touch = (cell) => cell && state.touched.push('cell ' + cell.id)

    if (did === 'move') {
      const pointer = state.pointers.find((one) => one.k === String(op.move)),
        target = state.rows.find((one) => one.k === String(op.row ?? pointer?.row))
      if (!pointer || !target) return before
      Object.assign(pointer, { row: target.k, at: reach(target, op.to) })
      state.touched.push('pointer ' + pointer.k)
      return state
    }
    if (!row) return before

    if (did === 'name') {
      if (!text(op.text)) return before
      row.label = text(op.text)
      return state
    }
    if (did === 'add') {
      const at = op.at == null ? endOf(row) : placeIn(row, op.at),
        words = text(op.text),
        // Cells that stand there make room. In a row of a fixed size they move up to the next empty place.
        room = row.size ? row.cells.indexOf(null, at) : row.cells.length
      if (at < 0 || at > room || room === MOST_CELLS) return before
      // What was taken out in this step and comes in again is the same thing, so it keeps its id.
      const back = state.left.findIndex((cell) => cell.text === words),
        id = back < 0 ? state.made++ : state.left.splice(back, 1)[0].id
      // A pointer goes along with the cell it points at. One that stands at no cell stays where it is.
      for (const pointer of state.pointers)
        if (pointer.row === row.k && pointer.at >= at && pointer.at < room) pointer.at++
      if (row.size) row.cells.splice(room, 1)
      row.cells.splice(at, 0, { id, text: words, as: 'plain' })
      const original = back < 0 && originalOf(state, row, at)
      if (original) state.copies.push({ id, of: original.id })
      if (back >= 0) state.again.push('cell ' + id)
      touch(row.cells[at])
      return state
    }
    if (did === 'take' || did === 'pop') {
      const front = row.cells.findIndex((cell) => cell),
        at = did === 'pop' ? endOf(row) - 1 : op.at == null ? front : placeIn(row, op.at),
        side = did === 'pop' ? 'end' : at === front ? 'front' : ''
      if (!row.cells[at]) return before
      const [cell] = row.cells.splice(at, 1)
      if (row.size) row.cells.push(null)
      else if (side === 'front') row.first++ // a record keeps its number
      state.left.push({ id: cell.id, text: cell.text, row: row.k, at, side })
      // The others close up, and a pointer goes along with the cell it points at.
      if (did === 'take' || !row.size)
        for (const pointer of state.pointers) if (pointer.row === row.k && pointer.at > at) pointer.at--
      return state
    }
    if (did === 'write') {
      const at = placeIn(row, op.at),
        old = row.cells[at],
        words = text(op.text)
      if (at === row.cells.length && !row.size) return trackDo(before, { add: row.k, text: words })
      if (!(at in row.cells)) return before
      if (old?.text && !state.was.some((one) => one.row === row.k && one.at === at))
        state.was.push({ row: row.k, at, text: old.text })
      row.cells[at] = words || !row.size ? { id: old?.id ?? state.made++, text: words, as: 'plain' } : null
      touch(row.cells[at])
      return state
    }
    if (did === 'swap') {
      const [i, j] = list(op.at).map((at) => placeIn(row, at))
      if (!(i in row.cells) || !(j in row.cells) || i === j) return before
      ;[row.cells[i], row.cells[j]] = [row.cells[j], row.cells[i]]
      state.swaps.push({ row: row.k, at: [Math.min(i, j), Math.max(i, j)] })
      touch(row.cells[i])
      touch(row.cells[j])
      return state
    }
    const marked = [op.at].flat().map((at) => row.cells[placeIn(row, at)])
    mark(state, trackWays(state.rows), marked.filter(Boolean), op)
    marked.forEach(touch)
    return state
  }

  /**
   * The record that a new one is a copy of: in another numbered row, with the same number and the same text.
   * Only when no other cell there has this text, or "x, x, x" would seem to be copied all the time.
   */
  function originalOf(state, row, at) {
    const words = row.cells[at].text
    if (!row.numbered || !words) return null
    for (const other of state.rows) {
      const cell = other.cells[row.first + at - other.first]
      if (other === row || !other.numbered || cell?.text !== words) continue
      if (other.cells.filter((one) => one?.text === words).length === 1) return cell
    }
    return null
  }

  /** For the start and then for every step, the states it goes through: one after each of its actions. */
  function trackStory(scene) {
    let state = trackStart(scene)
    const story = [[state]]
    for (const step of list(scene?.steps)) {
      state = { ...state, ...NO_NEWS }
      const states = list(step?.do)
        .slice(0, 4)
        .map((op) => (state = trackDo(state, op)))
      story.push(states.length ? states : [state])
    }
    return story
  }
  /** What is there after step n; -1 is before the first. */
  function trackState(scene, n) {
    const story = trackStory(scene)
    return story[limit(n + 1, 0, story.length - 1)].at(-1)
  }

  // How a row is built up, from top to bottom: its name, a band for what a step leaves behind, the cells in
  // their tray, which is `rim` wider on every side, their numbers and the pointers, each with a `stem` and
  // its name. `u` enlarges everything but the cells, which get the height that is left. The first plan that
  // leaves `least` for them is taken. The last ones are for three or four rows that have everything.
  const TRACK_PLANS = [
    ...[1.5, 1.4, 1.3, 1.2, 1.1, 1].map((u) => ({ u, band: 32, gap: 30, least: 76, rim: 9, stem: 25 })),
    { u: 1, band: 32, gap: 24, least: 56, rim: 9, stem: 22 },
    { u: 1, band: 30, gap: 14, least: 42, rim: 5, stem: 20 },
    { u: 1, band: 0, gap: 14, least: 0, rim: 5, stem: 20 },
  ]
  const flagWidth = (pointer, u) => (bold(pointer.label) * 24 + 30) * u

  /** Where the rows of a track stand and how large everything is, for the whole scene. */
  function trackLayout(scene, story = trackStory(scene)) {
    const states = story.flat(),
      { rows, pointers } = states[0],
      // With more than two rows there is no height left for names above them.
      beside = rows.length > 2,
      pointed = new Set(states.flatMap((state) => state.pointers.map((pointer) => pointer.row))),
      leaves = states.some((state) => state.left.length || state.was.length || state.swaps.length),
      key = keyLayout(states.map((state) => keyWords(trackWays(state.rows)))),
      // A row that is renamed has room for the longest name it ever has.
      longest = most(states.flatMap((state) => state.rows.map((row) => narrowest(row.label))), 1)
    // A pointer may stand behind the last cell, so it needs a place there too.
    const ends = states.flatMap((state) => state.pointers.map((pointer) => pointer.at + 1)),
      slots = most([...ends, ...states.flatMap((state) => state.rows.map((row) => row.cells.length))], 1),
      widest = rows.length === 1 && slots < 5 ? 240 : 200, // a single short row is drawn larger
      // Names beside the rows may take what the cells leave. They stand on two lines, in smaller letters if need be.
      room = Math.max(250, W - 2 * EDGE - 30 - slots * widest)
    const flags = sum(pointers.map((pointer) => flagWidth(pointer, 1) + 10)),
      numbers = states.flatMap((state) => state.rows.map((row) => (row.numbered ? row.first + slots : ''))),
      digits = most(numbers.map((number) => bold(String(number)))) * 24

    let plan, parts, h, names, pitch
    for (plan of TRACK_PLANS) {
      const { u, band, gap, least, stem } = plan
      parts = rows.map((row) => ({
        name: beside ? 0 : 46 * u,
        band: leaves ? band * u : 0,
        number: row.numbered ? 30 * u : 4,
        pointer: pointed.has(row.k) ? (stem + 36) * u : 0,
      }))
      names = beside ? Math.min(room, longest * 28 * u) + 30 : 0
      pitch = Math.min(widest, (W - 2 * EDGE - names) / slots)
      const taken = sum(parts.flatMap(Object.values)) + (rows.length - 1) * gap
      h = (H - 2 * (band ? EDGE : 38) - taken - key.h) / rows.length
      if (h >= least && (u === 1 || (flags * u < W - 40 && digits * u < pitch - 8))) break
    }
    const { u, gap, rim } = plan
    h = Math.min(h, 160, Math.max(pitch * 0.9, 84))

    const cells = states.flatMap((state) => state.rows.flatMap((row) => row.cells)),
      heights = parts.map((part) => sum(Object.values(part)) + h),
      spare = H - 2 * EDGE - sum(heights) - key.h,
      between = rows.length > 1 ? limit(spare / (rows.length - 1), gap, 70) : 0,
      left = (W - names - slots * pitch) / 2,
      placed = new Map()
    let y = (H - sum(heights) - (rows.length - 1) * between - key.h) / 2
    rows.forEach((row, i) => {
      const top = y + parts[i].name + parts[i].band,
        number = top + h + rim - 1
      placed.set(row.k, { name: y, top, number, tip: number + parts[i].number, x: left + names })
      y += heights[i] + between
    })
    return {
      ...{ u, rim, beside, left, names, slots, pitch, h, rows: placed },
      key: { ...key, y: y - between + 16 },
      w: pitch - 6,
      name: beside ? Math.max(20, (names - 30) / longest) : 28 * u,
      size: cellText(cells.map((cell) => cell?.text || ''), pitch - 22, h, 64),
      band: leaves ? plan.band * u : 0,
      stem: plan.stem * u,
      // Numbers that are too long to stand side by side are written under every second cell, or fewer.
      every: Math.ceil((digits * u) / (pitch - 8)) || 1,
    }
  }

  /**
   * Where everything stands in a state, if the keys in `on` are visible: {at: {x, y}, row, …} for the keys
   * "cell 3" (by id), "number log 7" and "pointer billing".
   */
  function trackPlaces(plan, state, on) {
    const places = new Map()
    for (const row of state.rows) {
      if (!on.has(row.k)) continue
      const { x, top, number, tip } = plan.rows.get(row.k),
        slot = (i) => x + i * plan.pitch + 3,
        here = state.pointers.filter((pointer) => pointer.row === row.k && on.has(pointer.k))
      row.cells.forEach((cell, i) => {
        if (cell) places.set('cell ' + cell.id, { at: { x: slot(i), y: top }, row: row.k, slot: i })
      })
      for (let i = 0; row.numbered && i <= row.cells.length; i++) {
        // A place that a pointer stands at always has its number, even the one behind the last cell.
        const far = Math.min(99, ...here.map((pointer) => Math.abs(pointer.at - i))),
          n = row.first + i,
          regular = i < row.cells.length && n % plan.every === 0 && far >= plan.every
        if (far && !regular) continue
        places.set('number ' + row.k + ' ' + n, { at: { x: slot(i), y: number }, row: row.k, slot: i })
      }
      const flags = here.map((pointer) => {
        // Pointers at the same place stand side by side.
        const mates = here.filter((one) => one.at === pointer.at),
          apart = Math.min(26 * plan.u, (plan.w - 20) / mates.length),
          shift = (mates.indexOf(pointer) - (mates.length - 1) / 2) * apart
        return { pointer, want: slot(pointer.at) + plan.w / 2 + shift, w: flagWidth(pointer, plan.u) }
      })
      for (const { pointer, want, x: flag, w } of spread(flags, 20, W - 20))
        places.set('pointer ' + pointer.k, { at: { x: want, y: tip, flag }, row: row.k, slot: pointer.at, w })
    }
    return places
  }

  function drawTrack(view, scene) {
    const story = trackStory(scene),
      plan = trackLayout(scene, story),
      { rows, pointers } = story[0][0],
      { u, rim, pitch, w, h } = plan
    if (!rows.length) return nothing(view, 'There is nothing to draw.')
    view.stage.style.setProperty('--sc-size', round(plan.size) + 'px')
    view.stage.style.setProperty('--sc-name', round(plan.name) + 'px')
    view.stage.style.setProperty('--sc-u', u)
    view.stage.classList.toggle('sc-data-dense', h < 66)

    // At most four colours in one picture. Pointers have to be told apart, so when there are more things than
    // that, a row has a colour only if the lesson gave it one.
    const few = rows.length + pointers.length <= 4,
      toneOf = new Map(rows.map((row, i) => [row.k, view.tone(row.label, few ? i : null)])),
      pointerTones = pointers.map((pointer, i) => view.tone(pointer.label, few ? rows.length + i : i))

    const titles = new Map() // the name of each row, which a step can change
    for (const row of rows) {
      const { x, top, name } = plan.rows.get(row.k),
        back = make('div', 'sc-track-row' + toneOf.get(row.k)),
        label = make('div', 'sc-track-name' + (plan.beside ? ' sc-track-beside' : '')),
        title = label.appendChild(make('span', 'sc-track-title', row.label))
      const moving = thing({ x: 0, y: 0, o: 1 }, onStage(title))
      titles.set(row.k, Object.assign(moving, { element: title, text: row.label }))
      if (plan.beside) put(label, { x: plan.left, y: top + h / 2 - 50, w: plan.names - 30, h: 100 })
      else put(label, { x, y: name, w: W - x - EDGE, h: 46 * u })
      // The tray shows how long a row can get. Without a fixed size it is open at its end.
      const tray = make('div', 'sc-track-tray' + (row.size ? '' : ' sc-track-open')),
        length = (row.size || plan.slots) * pitch
      back.append(label, put(tray, { x: x - rim, y: top - rim, w: length + 2 * rim, h: h + 2 * rim }))
      for (let i = 0; i < row.size; i++)
        back.append(put(make('div', 'sc-track-slot'), { x: x + i * pitch + 3, y: top, w, h }))
      view.stage.append(back)
      view.add(row.k, back)
    }
    const traces = sheet('sc-track-traces'),
      board = make('div', 'sc-track-board'),
      tips = sheet('sc-track-tips')
    view.stage.append(traces, board, tips)
    const showKey = makeKey(view, plan.key, plan.key.y)

    // Everything that can move, by the keys of trackPlaces. Each is made when it first appears. Its `look`
    // gives it the colours of a state: whether the step is about it, the row it is in, and the cell.
    const things = new Map()
    const create = {
      cell(key, now) {
        const element = put(make('div', ''), { w, h }),
          ink = make('span', 'sc-track-text')
        element.append(ink, make('i', 'sc-data-badge'))
        board.append(element)
        const look = (hit, row, cell) => {
          if (ink.textContent !== cell.text) ink.textContent = cell.text
          const kind = ' sc-as-' + cell.as + (cell.text ? '' : ' sc-track-blank') + (hit ? ' sc-hit' : '')
          element.className = 'sc-track-cell' + toneOf.get(row) + kind
        }
        const inside = thing({ x: 0, y: 0, o: 1 }, onStage(ink))
        return { ...thing(now, onStage(element)), ink: inside, look, parts: [element] }
      },
      number(key, now) {
        const element = put(make('div', 'sc-track-number', key.split(' ').at(-1)), { w }),
          look = (hit) => element.classList.toggle('sc-hit', hit)
        board.append(element)
        return { ...thing(now, onStage(element)), look, parts: [element] }
      },
      pointer(key, now, width) {
        const index = pointers.findIndex((pointer) => 'pointer ' + pointer.k === key),
          flag = put(make('div', 'sc-track-flag' + pointerTones[index], pointers[index].label), { w: width }),
          tip = shape('path', { class: 'sc-track-tip' + pointerTones[index] }),
          paintFlag = onStage(flag)
        board.append(flag)
        tips.append(tip)
        const paint = ({ x, y, flag: left, o }, moving) => {
          const top = y + plan.stem,
            foot = limit(x, left + 16, left + width - 16)
          paintFlag({ x: left, y: top, o }, moving)
          tip.setAttribute('d', tipAt(x, y, u) + path('M', x, y + 12 * u, 'L', foot, top))
          tip.style.opacity = round(o * 100) / 100
        }
        const look = (hit) => [flag, tip].forEach((part) => part.classList.toggle('sc-hit', hit))
        return { ...thing(now, paint), look, parts: [flag, tip] }
      },
    }

    /**
     * Where a thing comes from that was not there yet. A new cell comes out of its original, or it flies in:
     * from the right to the end of its row, and from above to a place between others.
     */
    function entrance(key, { at, row, slot }, state, isNew) {
      const copy = state.copies.find(({ id }) => 'cell ' + id === key),
        original = isNew && copy && things.get('cell ' + copy.of)
      if (original) return { ...original.goal }
      if (!isNew || !key.startsWith('cell')) return { ...at, y: at.y + 8, o: 0 }
      const isLast = slot === endOf(state.rows.find((one) => one.k === row)) - 1
      return isLast ? { x: at.x + 120, y: at.y - 26, o: 0 } : { x: at.x, y: at.y - h * 0.7, o: 0 }
    }

    /**
     * Plan the way from what is planned so far to `state`, starting at `time`. Returns how long it takes.
     * After a jump (`next` is false) nothing flies in or swings out, it is simply there.
     */
    function arrange(moves, state, time, next, said) {
      const places = trackPlaces(plan, state, view.on),
        cells = new Map(state.rows.flatMap((row) => row.cells.map((cell) => ['cell ' + cell?.id, cell]))),
        hits = new Set([...state.touched, ...said]),
        begun = moves.length
      // The number that a pointer has just arrived at lights up with it.
      for (const { k, row, at } of state.pointers)
        if (hits.has('pointer ' + k))
          hits.add('number ' + row + ' ' + (state.rows.find((one) => one.k === row).first + at))
      // First a place becomes free, and then the others close up.
      const goes = ([key, one]) => key.startsWith('cell') && one.goal.o && places.get(key)?.row !== one.row,
        wait = next && [...things].some(goes) ? 160 : 0

      for (const [key, one] of things) {
        if (places.has(key) || !one.goal.o) continue
        // What was taken out goes off at its own side of the row. Everything else just fades.
        const out = next && state.left.find((cell) => 'cell ' + cell.id === key),
          x = one.goal.x + ({ front: -34, end: 34 }[out?.side] || 0)
        if (out) moveTo(moves, one, { x, y: one.goal.y - h / 2, o: 0 }, time, motion.enter)
        else moveTo(moves, one, { o: 0 }, time, motion.leave)
      }

      for (const [key, place] of places) {
        const { at, row, slot, w: width } = place,
          isCell = key.startsWith('cell'),
          hit = next && state.touched.includes(key)
        let one = things.get(key)
        if (one) {
          const far = Math.hypot(one.goal.x - at.x, one.goal.y - at.y)
          // A cell goes around the others. Two that change places pass each other, one above and one below.
          const around = state.did === 'swap' ? Math.sign(one.goal.x - at.x) * (h / 2 + 14) : -h * 0.6,
            bend = hit && isCell ? around : 0
          moveTo(moves, one, { ...at, o: 1 }, time + (hit ? 0 : wait), motion.travel(far), bend)
        } else {
          const from = entrance(key, place, state, hit),
            far = Math.hypot(from.x - at.x, from.y - at.y)
          one = create[key.split(' ')[0]](key, from, width)
          things.set(key, one)
          // What comes with its row appears from left to right, and a number comes after its cell.
          const late = hit ? 0 : !isCell && state.touched.length ? 240 : Math.min(300, 30 * slot),
            ms = from.o ? motion.travel(far) : hit ? 480 : motion.enter
          moveTo(moves, one, { ...at }, time + late, ms)
          moveTo(moves, one, { o: 1 }, time + late, motion.enter)
        }
        one.row = row
      }

      for (const { k, label } of state.rows) {
        const title = titles.get(k),
          rename = () => (title.element.textContent = label)
        if (next && title.text !== label) replace(moves, title, time + 130, rename)
        else {
          doAt(moves, time, rename)
          moveTo(moves, title, { o: 1, y: 0 }, time, motion.mark)
        }
        title.text = label
      }

      // Colours and marks change when the step begins, and a new text takes the place of the old one.
      let change = time
      for (const [key, { ink }] of things) {
        const cell = cells.get(key)
        if (!ink || !cell) continue
        if (next && ink.text !== undefined && ink.text !== cell.text) {
          change = time + 130
          replace(moves, ink, change, () => {})
        } else moveTo(moves, ink, { o: 1, y: 0 }, time, motion.mark)
        ink.text = cell.text
      }
      doAt(moves, change, () => {
        for (const [key, { row }] of places) things.get(key).look(hits.has(key), row, cells.get(key))
      })
      return most(moves.slice(begun).map((move) => move.at + move.ms - time), motion.mark)
    }

    let shown = -1
    view.after = (now, instant, step) => {
      const n = limit(step, -1, story.length - 2),
        next = n === shown + 1 && !instant,
        states = story[n + 1],
        last = states.at(-1),
        said = pointers.filter((pointer) => now.has(pointer.k)).map((pointer) => 'pointer ' + pointer.k),
        moves = []
      shown = n
      for (const one of titles.values()) rest(one)
      for (const one of things.values()) {
        rest(one)
        if (one.ink) rest(one.ink)
      }
      // A cell that is taken out and put in elsewhere goes there in one move, without a stop in between.
      const stays = (state) => state.left.every((cell) => last.left.some((one) => one.id === cell.id))
      let time = 0
      for (const state of next ? states.filter(stays) : [last])
        time += arrange(moves, state, time, next, said) + 60
      traces.replaceChildren()
      if (n >= 0) leaveTraces(moves, traces, plan, story[n].at(-1), last, view.on, Math.max(0, time - 320))
      doAt(moves, time, () => {
        for (const [key, one] of things) {
          if (one.now.o) continue
          for (const part of one.parts) part.remove()
          things.delete(key)
        }
      })
      showKey(keyWords(trackWays(last.rows.filter((row) => n >= 0 && view.on.has(row.k)))), last)
      play(view, moves, instant)
      describe(view, n < 0 ? [] : trackWords(last, view.on))
    }
  }

  /**
   * What a step leaves behind until the next one: an arc between two cells that changed places or to where a
   * cell went, the text of a cell that is gone or was written over, and the way that a pointer took.
   */
  function leaveTraces(moves, traces, plan, before, after, on, time) {
    const { u, pitch, band, rim } = plan,
      was = trackPlaces(plan, before, on),
      is = trackPlaces(plan, after, on),
      /** Where a key stood and where it stands, if that is in the same row but not at the same place. */
      wayOf = (key) => {
        const [from, to] = [was.get(key), is.get(key)]
        return from && from.row === to?.row && Math.abs(to.at.x - from.at.x) > 40 ? [from, to] : []
      }
    const line = (d) => drawLine(moves, traces.appendChild(trace(d)), time)
    for (const [k, { x, top }] of plan.rows) {
      if (!band || !on.has(k)) continue
      const middle = (place) => x + (place + 0.5) * pitch,
        of = (some) => some.filter((one) => one.row === k),
        gone = (side) => of(after.left).filter((cell) => cell.side === side)
      const notes = of(after.was).map((one) => ({ words: one.text, struck: true, want: middle(one.at) }))
      // U+FE0E asks for the plain arrow instead of the coloured picture of one.
      for (const { text: words, at } of gone('')) notes.push({ words: '↑\uFE0E ' + words, want: middle(at) })
      const taken = gone('front').map((cell) => cell.text),
        popped = gone('end').map((cell) => cell.text),
        end = endOf(after.rows.find((row) => row.k === k))
      if (taken.length) notes.push({ words: '↖\uFE0E ' + taken.join(', '), want: middle(0) })
      if (popped.length) notes.push({ words: popped.reverse().join(', ') + ' ↗\uFE0E', want: middle(end) })
      for (const note of notes) note.w = bold(note.words) * 24 * u
      for (const { words, struck, x: left, w } of spread(notes, EDGE, W - EDGE)) {
        const at = { x: round(left + w / 2), y: round(top - rim - 8) },
          label = shape('text', { ...at, class: 'sc-data-gone' + (struck ? ' sc-data-struck' : '') }, words)
        traces.append(label)
        fadeIn(moves, label, time)
      }

      // The same band cannot hold both, and what is gone can be seen nowhere else.
      if (notes.length) continue
      const swaps = of(after.swaps).map(({ at }) => ({ at, heads: 2 })),
        ways = after.again.map(wayOf).filter(([from]) => from?.row === k)
      for (const { at, heads } of [...swaps, ...ways.map(([a, b]) => ({ at: [a.slot, b.slot], heads: 1 }))]) {
        const [a, b] = at.map(middle),
          y = top - rim - 3,
          side = Math.sign(b - a)
        line(path('M', a, y, 'Q', (a + b) / 2, y - band * 1.4, b, y))
        for (const [tip, way] of [[b, -side], [a, side]].slice(0, heads)) {
          const d = path('M', tip, y + 3, 'l', 4 * way, -15, 'l', 11 * way, 9, 'z')
          fadeIn(moves, traces.appendChild(shape('path', { class: 'sc-data-head', d })), time + 200)
        }
      }
    }
    for (const key of after.touched) {
      const [from, to] = key.startsWith('pointer') ? wayOf(key) : []
      if (!from) continue
      const { x, y } = from.at,
        side = Math.sign(to.at.x - x)
      line(tipAt(x, y, u))
      line(path('M', x + 16 * u * side, y + 8 * u, 'H', to.at.x - 18 * u * side))
    }
  }
  /** The head of a pointer: a triangle whose upper corner is at x, y. */
  const tipAt = (x, y, u) => path('M', x, y, 'l', 11 * u, 15 * u, 'h', -22 * u, 'z')

  /** The visible rows in words: "Partition 0: a, b, c. Billing at 2". */
  function trackWords(state, on) {
    const words = []
    for (const row of state.rows) {
      if (!on.has(row.k)) continue
      const cells = row.cells.filter((cell) => cell?.text).map((cell) => cell.text + said(cell))
      words.push(row.label + ': ' + (cells.join(', ') || 'empty'))
      for (const pointer of state.pointers) {
        if (pointer.row !== row.k || !on.has(pointer.k)) continue
        const end = pointer.at === row.cells.length ? 'the end' : 'an empty place',
          place = row.numbered ? row.first + pointer.at : row.cells[pointer.at]?.text || end
        words.push(pointer.label + ' at ' + place)
      }
    }
    return words
  }

  Scenes.add('track', { elements: ['rows', 'pointers'], draw: drawTrack })
  Object.assign(Scenes, { trackState, trackLayout, trackPlaces, trackWords })

  // ---- grid: values in rows and columns

  const MOST_LINES = 8, // rows, and also columns
    PLACE = /^(?:r(\d+))?(?:c(\d+))?$/ // what a step names: "r2", "c3" or "r2c3"

  /** The number in a cell, also in "70 %" or "12,500", or null. */
  function numberIn(words) {
    // A comma separates thousands only before exactly three digits, as in scene_data.py.
    const plain = words.replace(/^\s*[-+\u2212]?[1-9]\d{0,2}(,\d{3})+(?!\d)/, (number) => number.replaceAll(',', '')),
      found = /^([-+]?\d*\.?\d+(?:e[-+]?\d+)?)\s*%?$/i.exec(plain.replace('\u2212', '-').trim())
    return found ? Number(found[1]) : null
  }

  const gridWays = ({ rows, columns, cells }) => [
    rows.map((name, r) => [name, cells[r]]),
    columns.map((name, c) => [name, cells.map((row) => row[c])]),
  ]

  /**
   * What the table holds after step n, and what that step is about. A lesson counts rows and columns from 1,
   * this counts from 0. `lit` are whole rows and columns, `spots` single cells [row, column], and `wrote`
   * the cells that got a value, with the one that was there before.
   */
  function gridState(scene, n) {
    const rows = list(scene?.rows).slice(0, MOST_LINES).map(text),
      columns = list(scene?.columns).slice(0, MOST_LINES).map(text),
      given = list(scene?.cells)
    const cells = rows.map((_, r) => columns.map((_, c) => ({ text: text(list(given[r])[c]), as: 'plain' }))),
      state = { rows, columns, cells, lit: { rows: [], columns: [] }, spots: [], wrote: [], means: {} }
    /** Make the step about this cell. Returns it, or nothing if the table has no such place. */
    const spot = (r, c) => {
      if (!cells[r]?.[c]) return null
      if (!state.spots.some((one) => one[0] === r && one[1] === c)) state.spots.push([r, c])
      return cells[r][c]
    }
    for (const step of list(scene?.steps).slice(0, n + 1)) {
      Object.assign(state, { lit: { rows: [], columns: [] }, spots: [], wrote: [] })
      for (const key of list(step?.show)) {
        const [, r, c] = PLACE.exec(String(key)) || []
        if (r && c) spot(r - 1, c - 1)
        else if (rows[r - 1] != null) state.lit.rows.push(r - 1)
        else if (columns[c - 1] != null) state.lit.columns.push(c - 1)
      }
      // A row and a column that are named together are about the cell where they meet.
      const { rows: across, columns: down } = state.lit
      if (across.length === 1 && down.length === 1) spot(across[0], down[0])
      for (const op of list(step?.do).slice(0, 4)) {
        if (Array.isArray(op?.write)) {
          const [r, c] = op.write,
            cell = spot(r - 1, c - 1)
          if (!cell) continue
          state.wrote.push({ r: r - 1, c: c - 1, was: cell.text })
          Object.assign(cell, { text: text(op.value), as: 'plain' })
        } else if (op?.mark) {
          const places = list(op.mark).filter(Array.isArray)
          mark(state, gridWays(state), places.map(([r, c]) => spot(r - 1, c - 1)).filter(Boolean), op)
        }
      }
    }
    return state
  }

  /** The cells that new values are worked out from: what a step is about while it writes into others. */
  const sourcesOf = ({ spots, wrote }) =>
    wrote.length ? spots.filter(([r, c]) => !wrote.some((one) => one.r === r && one.c === c)) : []

  /** Where the cells of a grid stand, how large everything is, and the scale of its colours. */
  function gridLayout(scene) {
    const count = list(scene?.steps).length + 1,
      states = Array.from({ length: count }, (_, i) => gridState(scene, i - 1)),
      { rows, columns } = states[0],
      words = states.flatMap((state) => state.cells.flat().map((cell) => cell.text)),
      corner = text(scene?.corner)

    // The colours start at zero, so that twice the value looks twice as strong. Only values that all lie
    // close together start at the lowest. Values below zero have a colour of their own.
    const numbers = words.map(numberIn).filter((value) => value !== null),
      shade = scene?.shade === true && numbers.length > 1,
      top = most(numbers),
      bottom = Math.min(0, ...numbers),
      least = Math.min(...numbers),
      from = least > 0.6 * top ? least : 0,
      scale = { bottom, from, top, reach: Math.max(top - from, -bottom) || 1 },
      // The key has its numbers as they stand in the cells: 18,200 or 90 %.
      ends = [bottom < 0 ? bottom : from, top].map((end) => words.find((one) => numberIn(one) === end) ?? String(end))

    // A small table is drawn larger.
    const u = rows.length < 4 && columns.length < 5 ? 1.35 : 1,
      twoLines = [corner, ...columns].some((name) => breaksIn(name).length),
      headH = (twoLines ? 70 : 42) * u,
      legend = shade ? 64 : 0,
      key = keyLayout(states.map((state) => keyWords(gridWays(state)))),
      h = Math.min(170, (H - 80 - headH - legend - key.h) / Math.max(1, rows.length)),
      // Only a high row has space for a name in two lines.
      nameWidth = most(rows.map(h < 66 ? bold : narrowest)) * 28,
      narrow = limit((Math.max(nameWidth, narrowest(corner) * SMALLEST) + 22) * u, 40, 290 * u),
      widest = Math.min(290, h * 2.6, (W - 2 * EDGE - narrow) / Math.max(1, columns.length)),
      size = cellText(words, widest - 26, h, 64),
      head = limit((widest - 10) / most(columns.map(narrowest), 0.6), SMALLEST, 28 * u),
      // A cell is hardly wider than it is high, so that a square of dots looks like one. It is wider where a
      // text would otherwise get smaller or be broken.
      needed = most([most(words.map(bold)) * size + 26, most(columns.map(bold)) * head + 24]),
      w = Math.min(widest, Math.max((h - 6) * 1.25 + 6, needed)),
      // A name that is not long stands in one line, where that takes no room from the cells.
      wide = (most(rows.map(bold)) * 28 + 22) * u,
      headW = wide > 290 * u ? narrow : limit(wide, narrow, W - 2 * EDGE - w * columns.length),
      y = (H - headH - h * rows.length - legend - key.h) / 2 + headH
    return {
      ...{ u, w, h, headW, headH, shade, scale, ends, corner, size, head, y },
      x: (W - headW - w * columns.length) / 2 + headW,
      key: { ...key, y: y + h * rows.length + legend + 16 },
    }
  }

  /** How strong the colour of a value is, from 0 to 1, and whether it is the one for values below zero. */
  function gridShade({ from, reach }, value) {
    const below = value < 0
    return { below, strength: limit((below ? -value : value - from) / reach, 0, 1) }
  }

  /** Neighbours together: [1, 2, 5] becomes [[1, 2], [5, 5]], each the first and the last of a run. */
  function runs(numbers) {
    const found = []
    for (const n of [...new Set(numbers)].sort((a, b) => a - b))
      if (found.length && found.at(-1)[1] === n - 1) found.at(-1)[1] = n
      else found.push([n, n])
    return found
  }

  /**
   * The bands that lie over a grid: one over each lit row and column, or two soft ones that lead from both
   * headings to the only cell a step is about. They have names, because "row 0" of one step glides to where
   * "row 0" of the next one is.
   */
  function gridBands({ x, y, w, h, headW, headH }, state) {
    const { rows, columns, lit, spots } = state,
      bands = new Map()
    const across = (i, [from, to], until, soft) => {
      const box = { x: x - headW - 4, y: y + from * h, w: headW + until * w + 4, h: (to - from + 1) * h }
      bands.set('row ' + i, { box, soft })
    }
    const down = (i, [from, to], until, soft) => {
      const box = { x: x + from * w, y: y - headH - 2, w: (to - from + 1) * w, h: headH + until * h + 2 }
      bands.set('column ' + i, { box, soft })
    }
    if (!lit.rows.length && !lit.columns.length && spots.length === 1) {
      const [[r, c]] = spots
      across(0, [r, r], c + 1, true)
      down(0, [c, c], r + 1, true)
    }
    // A band over everything would single out nothing. Then only the headings light up. And where single
    // cells have a ring because a value comes from them, whole rows and columns step back.
    const part = (some, all) => (some.length < all.length ? runs(some) : []),
      soft = sourcesOf(state).length > 0
    part(lit.rows, rows).forEach((run, i) => across(i, run, columns.length, soft))
    part(lit.columns, columns).forEach((run, i) => down(i, run, rows.length, soft))
    return bands
  }

  function drawGrid(view, scene) {
    const plan = gridLayout(scene),
      { rows, columns } = gridState(scene, -1),
      { u, x, y, w, h, headW, headH } = plan,
      count = list(scene.steps).length
    if (!rows.length || !columns.length) return nothing(view, 'There is nothing to draw.')
    view.stage.style.setProperty('--sc-size', round(plan.size) + 'px')
    view.stage.style.setProperty('--sc-head', round(plan.head) + 'px')
    view.stage.style.setProperty('--sc-u', u)
    view.stage.classList.toggle('sc-data-dense', h < 66)

    // A name has the same colour as in the rest of the lesson. But more than four only make a gaudy table.
    const board = make('div', 'sc-grid-board'),
      tones = new Set([...rows, ...columns].map((name) => view.tone(name)).filter(Boolean))
    view.stage.append(board)
    const heading = (name, className, box) => {
      const element = put(make('div', className + (tones.size > 4 ? '' : view.tone(name))), box)
      element.append(make('span', '', name))
      board.append(element)
      return element
    }
    const side = { x: x - headW, w: headW - 14 },
      above = { y: y - headH, h: headH - 8 }
    if (plan.corner) heading(plan.corner, 'sc-grid-corner', { ...side, ...above })
    const rowNames = rows.map((name, r) => heading(name, 'sc-grid-name', { ...side, y: y + r * h, h })),
      columnNames = columns.map((name, c) =>
        heading(name, 'sc-grid-name sc-grid-above', { ...above, x: x + c * w + 3, w: w - 6 }),
      )
    const cells = rows.map((_, r) =>
      columns.map((_, c) => {
        const element = put(make('div', ''), { x: x + c * w + 3, y: y + r * h + 3, w: w - 6, h: h - 6 }),
          words = make('span', 'sc-grid-text'),
          old = make('span', 'sc-grid-was')
        element.append(words, old, make('i', 'sc-data-badge'))
        board.append(element)
        return { element, words, old, ink: thing({ x: 0, y: 0, o: 1 }, onStage(words)) }
      }),
    )
    if (plan.shade) board.append(gridLegend(plan, rows.length, columns.length))
    const showKey = makeKey(view, plan.key, plan.key.y)

    /** Give a cell its text and its colours. */
    function dress({ element, words, old }, cell, classes, was = '') {
      const value = plan.shade ? numberIn(cell.text) : null,
        { below, strength } = gridShade(plan.scale, value ?? 0),
        names = ['sc-grid-cell', 'sc-as-' + cell.as, ...classes]
      words.textContent = cell.text
      old.textContent = was
      if (!cell.text) names.push('sc-grid-empty')
      if (value !== null) {
        names.push('sc-grid-shaded')
        element.style.setProperty('--sc-strength', round(8 + 88 * strength) + '%')
        if (below) names.push('sc-grid-below')
        // The letters turn dark where the colour behind them is light.
        if (strength > (below ? 0.6 : 0.4)) names.push('sc-grid-dark')
      }
      element.className = names.join(' ')
    }

    const bands = new Map()
    /** Plan the way of the bands to where a state wants them. Returns when they have arrived. */
    function moveBands(moves, wanted) {
      for (const [key, band] of bands) if (!wanted.has(key)) moveTo(moves, band, { o: 0 }, 0, motion.leave)
      let arrived = 0
      for (const [key, { box, soft }] of wanted) {
        if (!bands.has(key)) {
          const element = make('div', 'sc-grid-band')
          board.append(element)
          const paint = (now) => (put(element, now).style.opacity = round(now.o * 100) / 100)
          bands.set(key, { ...thing({ ...box, o: 0 }, paint), element })
        }
        const band = bands.get(key),
          far = Math.hypot(band.goal.x - box.x, band.goal.y - box.y),
          ms = band.goal.o && far ? motion.travel(far) : motion.enter
        if (!band.goal.o) moveTo(moves, band, box, 0, 0) // it comes up where it belongs
        moveTo(moves, band, { ...box, o: 1 }, 0, ms)
        band.element.classList.toggle('sc-grid-soft', soft)
        arrived = Math.max(arrived, ms)
      }
      return arrived
    }

    let shown = -1
    view.after = (_, instant, step) => {
      const n = limit(step, -1, count - 1),
        next = n === shown + 1 && !instant,
        state = gridState(scene, n),
        { lit, spots, wrote } = state,
        sources = sourcesOf(state),
        only = spots.length === 1 ? spots[0] : [],
        focus = lit.rows.length + lit.columns.length + spots.length > 0,
        moves = []
      shown = n
      for (const one of [...bands.values(), ...cells.flat().map((cell) => cell.ink)]) rest(one)
      board.classList.toggle('sc-on', n >= 0)
      const lightUp = (names, some, one) =>
        names.forEach((name, i) => name.classList.toggle('sc-hit', some.includes(i) || i === one))
      lightUp(rowNames, lit.rows, only[0])
      lightUp(columnNames, lit.columns, only[1])
      const arrived = moveBands(moves, gridBands(plan, state))

      cells.forEach((row, r) =>
        row.forEach((one, c) => {
          const order = wrote.findIndex((write) => write.r === r && write.c === c),
            isIn = (some) => some.some((spot) => spot[0] === r && spot[1] === c),
            classes = []
          // What a new value is worked out from has a thin ring, and the value itself a strong one.
          if (isIn(spots)) classes.push(isIn(sources) ? 'sc-grid-source' : 'sc-hit')
          else if (focus && !lit.rows.includes(r) && !lit.columns.includes(c)) classes.push('sc-grid-dim')
          // What was there stays in a corner, unless the new text still has it, as "● 3" has the "●".
          const before = order < 0 || h < 84 ? '' : wrote[order].was,
            now = state.cells[r][c].text.split(' '),
            was = before.split(' ').every((word) => now.includes(word)) ? '' : before,
            change = () => dress(one, state.cells[r][c], classes, was)
          if (!next || order < 0) {
            change()
            return moveTo(moves, one.ink, { o: 1, y: 0 }, 0, motion.mark)
          }
          // First one sees where the value goes, and then it arrives.
          one.element.classList.remove('sc-grid-dim')
          one.element.classList.add('sc-hit')
          replace(moves, one.ink, Math.max(arrived, 220) + 160 * order, change)
        }),
      )
      showKey(n < 0 ? {} : keyWords(gridWays(state)), state)
      play(view, moves, instant)
      describe(view, n < 0 ? [] : gridWords(state))
    }
  }

  /** The scale of the colours, with the numbers at its two ends. */
  function gridLegend({ x, y, w, h, scale, ends }, rows, columns) {
    // Narrow columns would leave the scale no length.
    const wide = Math.max(w * columns, 260),
      box = { x: x + (w * columns - wide) / 2, y: y + rows * h + 22, w: wide, h: 32 },
      legend = put(make('div', 'sc-grid-legend'), box)
    legend.append(make('span', '', ends[0]), make('i', scale.bottom < 0 ? 'sc-grid-both' : ''), make('span', '', ends[1]))
    return legend
  }

  /** What the step is about, in words: "Row Mia: fed 0.7, cat 0.1" or "it, cat: 0.6". */
  function gridWords({ rows, columns, cells, lit, spots }) {
    const say = (r, c) => (cells[r][c].text || 'empty') + said(cells[r][c]),
      inRow = (r) => columns.map((name, c) => name + ' ' + say(r, c)).join(', '),
      inColumn = (c) => rows.map((name, r) => name + ' ' + say(r, c)).join(', ')
    // If every row is lit, they have said it all.
    const down = lit.rows.length < rows.length ? lit.columns : []
    return [
      rows.length + ' rows and ' + columns.length + ' columns',
      ...lit.rows.map((r) => 'Row ' + rows[r] + ': ' + inRow(r)),
      ...down.map((c) => 'Column ' + columns[c] + ': ' + inColumn(c)),
      ...spots.map(([r, c]) => rows[r] + ', ' + columns[c] + ': ' + say(r, c)),
    ]
  }

  Scenes.add('grid', { draw: drawGrid })
  Object.assign(Scenes, { gridState, gridLayout, gridShade, gridBands, gridWords })

  // ---- trace: a program beside its variables

  const MOST_CODE = 16,
    MOST_VARS = 6,
    MONO = 0.602 // how wide a letter of code is, in multiples of its size

  /**
   * After step n: the line that has just run, counted from 0 in the code that is shown, and the one before
   * it; what each variable holds, with its earlier values, the newest first; and all that was printed.
   * `same` names the variables that hold one object, and `holder` the one of them that shows its box.
   * `sameBefore` and `holderBefore` are the same from before this step.
   */
  function traceState(scene, n) {
    const count = Math.min(list(scene?.code).length, MOST_CODE),
      names = [...new Set(list(scene?.vars).filter(isKey).map(String))].slice(0, MOST_VARS)
    const vars = names.map((name) => ({ name, value: '', before: [], changed: false, asked: false })),
      state = { line: -1, last: -1, vars, out: [], printed: false }
    Object.assign(state, { same: [], holder: '', sameBefore: [], holderBefore: '' })
    for (const step of list(scene?.steps).slice(0, n + 1)) {
      state.last = state.line
      if (Number.isInteger(step?.line) && step.line > 0 && step.line <= count) state.line = step.line - 1
      const set = step?.set && typeof step.set === 'object' ? step.set : {}
      for (const one of vars) {
        one.changed = Object.hasOwn(set, one.name)
        one.asked = one.changed && !!step.ask
        if (!one.changed) continue
        const value = text(set[one.name])
        if (one.value && one.value !== value) one.before.unshift(one.value)
        one.value = value
      }
      state.printed = !!text(step?.out)
      if (state.printed) state.out.push(text(step.out))
      Object.assign(state, { sameBefore: state.same, holderBefore: state.holder })
      state.same = oneObject(vars, state.same, list(step?.same).map(String))
      state.holder = holderOf(vars, state.same, state.holder)
    }
    return state
  }

  /**
   * The variables that hold one object after a step: those that the step names, or else those that did
   * before, without the ones that were set to something else. Equal values alone never say this.
   */
  function oneObject(vars, before, named) {
    const valueOf = (name) => vars.find((one) => one.name === name)?.value,
      sharing = (names, value) => names.filter((name) => value && valueOf(name) === value),
      claimed = vars.map((one) => one.name).filter((name) => named.includes(name))
    if (claimed.length > 1 && sharing(claimed, valueOf(claimed[0])).length === claimed.length) return claimed
    const untouched = before.find((name) => !vars.find((one) => one.name === name).changed),
      left = sharing(before, valueOf(untouched ?? before[0]))
    return left.length > 1 ? left : []
  }

  /** Of the variables that hold one object, the one that had it first. It shows the box for all of them. */
  function holderOf(vars, names, before) {
    if (names.includes(before)) return before
    return names.find((name) => !vars.find((one) => one.name === name).changed) ?? names[0] ?? ''
  }

  /** The lines as they are shown: a tab is four spaces, and what all lines are set in by is left out. */
  function codeLines(scene) {
    const lines = list(scene?.code)
      .slice(0, MOST_CODE)
      .map((line) => text(line).replaceAll('\t', '    ').trimEnd())
    const common = Math.min(99, ...lines.filter(Boolean).map((line) => line.search(/\S/)))
    return lines.map((line) => line.slice(common))
  }
  /**
   * Break the lines into rows of at most `columns` letters. What continues a line is set in by two more,
   * which tells it from a new block. `at` is where the words of a row begin in their line.
   */
  function codeRows(lines, columns) {
    const rows = []
    lines.forEach((line, i) => {
      const indent = ' '.repeat(Math.min(line.search(/\S|$/) + 2, columns >> 1))
      let words = line,
        at = 0
      while (words.length > columns) {
        // After a space or a bracket if there is one in the second half, else after a dot, else anywhere.
        const after = (signs) => most(signs.map((sign) => words.lastIndexOf(sign, columns - 1) + 1)),
          end = [after([' ', ',', '(']), after(['.', '='])].find((one) => one > columns / 2) || columns
        rows.push({ line: i, words: words.slice(0, end), at })
        const others = words.slice(end).trimStart()
        at = line.length - others.length - indent.length
        words = indent + others
      }
      rows.push({ line: i, words, at })
    })
    return rows
  }

  /** Cuts a line of code at its spaces and around these names, where they are not a part of a longer name. */
  function aroundNames(names) {
    // The longest comes first, or "self.dead" would be found as "self". `plain` takes care of its dot.
    const plain = (name) => name.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&'),
      any = [...names].sort((a, b) => b.length - a.length).map(plain),
      letter = '[\\p{L}\\p{N}_$]'
    return new RegExp('(\\s+' + any.map((name) => `|(?<!${letter})${name}(?!${letter})`).join('') + ')', 'u')
  }

  /**
   * The order in which the variables stand: as the lesson names them, except that those which hold one object
   * at some step stand together, so that the arrows to its box cross no other box.
   */
  function standing(names, groups) {
    const order = [...names]
    for (const [first, ...others] of groups)
      for (const [i, name] of others.entries()) {
        order.splice(order.indexOf(name), 1)
        order.splice(order.indexOf(first) + i + 1, 0, name)
      }
    return order
  }

  /** Where the code and the variables of a trace stand and how large they are, for the whole scene. */
  function traceLayout(scene) {
    const lines = codeLines(scene),
      { vars, out } = traceState(scene, list(scene?.steps).length),
      start = Number.isInteger(scene?.start) ? scene.start : 1,
      values = vars.flatMap(({ value, before }) => [value, ...before]),
      letters = most(values.map((value) => value.length), 2)

    const top = Number.isInteger(scene?.file) ? 84 : 36, // the button that opens the file stands above the code
      tallest = H - top - 36,
      gutter = 60 + String(start + lines.length).length * MONO * SMALLEST
    /** The code in the largest letters with which it fits beside variables that are `side` wide. */
    function beside(side) {
      const gap = side && 76,
        widest = W - 80 - side - gap
      let size, lead, rows, whole
      for (size of [42, 38, 34, 32, 30, 28, 26, 24]) {
        lead = Math.round(size * 1.35) // so that 16 lines of the smallest letters are all in view
        rows = codeRows(lines, Math.floor((widest - gutter - 34) / (size * MONO)))
        whole = rows.length === lines.length && rows.length * lead + 28 <= tallest
        if (whole) break
      }
      return { side, gap, widest, size, lead, rows, whole }
    }
    // The variables take what the longest value needs, and the code has the rest. Where a line of the code
    // would break otherwise, they take only what the smallest letters need: a name, and the value before.
    const beforeAt = (name) => Math.min(name.length * MONO * 26 + 24, 216),
      wanted = vars.length || out.length ? limit(letters * MONO * 30 + 200, 360, 500) : 0,
      least = most(vars.map(({ name }) => beforeAt(name))) + (letters + 2) * MONO * SMALLEST,
      roomy = beside(wanted),
      narrow = roomy.whole ? roomy : beside(Math.min(wanted, limit(least, 360, 500))),
      { side, gap, widest, size, lead, rows } = narrow.whole ? narrow : roomy,
      longest = most(rows.map((row) => row.words.length), 12),
      w = Math.min(widest, gutter + longest * MONO * size + 34),
      // If not all of the code fits, its frame is as high as some whole lines.
      h = Math.min(rows.length, Math.floor((tallest - 28) / lead)) * lead + 28,
      x = (W - w - gap - side) / 2,
      y = top + (tallest - h) / 2,
      left = x + w + gap

    // Each variable has its name above its value. What was printed stands below them.
    const names = vars.map((one) => one.name),
      groups = list(scene?.steps).map((_, i) => traceState(scene, i).same),
      order = standing(
        names,
        groups.filter((group) => group.length),
      )
    const printed = out.length ? 130 : 0,
      each = Math.min(160, (H - 72 - printed) / Math.max(1, vars.length)),
      box = Math.min(84, each - 38),
      big = limit(Math.min((side - 120) / (letters * MONO), box * 0.6), SMALLEST, 50),
      wide = limit(letters * MONO * big + 36, 110, side),
      tall = vars.length * each + printed,
      first = (H - tall) / 2,
      slots = names.map((name) => first + order.indexOf(name) * each),
      byName = vars.map(({ name }, i) => {
        const free = Math.min(beforeAt(name), side * 0.6)
        return { x: left + free, y: slots[i] - 2, w: side - free, h: 32 }
      })
    return {
      ...{ x, y, w, h, size, lead, gutter, rows, lines, start, side, left, big },
      boxes: slots.map((at) => ({ x: left, y: at + 32, w: wide, h: box })),
      // Earlier values stand beside the value, or beside the name if the value takes all the width.
      past: slots.map((at, i) =>
        side - wide >= 110 ? { x: left + wide + 16, y: at + 32, w: side - wide - 16, h: box } : byName[i],
      ),
      byName,
      out: printed ? { x: left, y: first + tall - 106, w: side, h: 106 } : null,
    }
  }

  function drawTrace(view, scene) {
    const plan = traceLayout(scene),
      { x, y, w, h, lead, gutter, rows, start } = plan,
      steps = list(scene.steps),
      { vars } = traceState(scene, -1)
    if (!plan.lines.length) return nothing(view, 'There is no code to show.')
    view.stage.style.setProperty('--sc-size', plan.size + 'px')
    view.stage.style.setProperty('--sc-lead', lead + 'px')
    view.stage.style.setProperty('--sc-big', round(plan.big) + 'px')
    // At most four colours. A variable has the same one in the code and around its value.
    const tones = new Map(vars.map(({ name }, i) => [name, view.tone(name, i < 4 ? i : null)]))

    const board = make('div', 'sc-trace-board'),
      wires = sheet('sc-trace-wires')
    view.stage.append(board, wires)
    if (Number.isInteger(scene.file) && view.options.open) {
      const button = make('button', 'sc-trace-open', 'Open this file at line ' + start + ' ↗\uFE0E')
      button.type = 'button'
      button.onclick = () => view.options.open({ file: scene.file, line: start })
      board.append(put(button, { x, y: y - 44 }))
      view.interactive = true
    }

    // ---- The code. Long code slides up behind its frame, so that the current line is always in view.
    const pane = put(make('div', 'sc-trace-pane'), { x, y, w, h }),
      block = make('div', 'sc-trace-block'),
      band = make('div', 'sc-trace-band'),
      trail = shape('svg', { class: 'sc-trace-trail', width: 30, height: lead, 'aria-hidden': 'true' }),
      arrow = shape('path', { class: 'sc-trace-arrow', d: 'M0 -9L14 0L0 9z' })
    block.append(band, trail)
    // Here a colour means a variable, so the other words get none. A comment steps back, and a name inside a
    // text or a comment is no variable. For that, `looks` knows of every letter what it is part of.
    const read = grammar(text(scene.lang)),
      looks = plan.lines.map((line) => read(line).flatMap(([look, piece]) => Array(piece.length).fill(look))),
      cut = aroundNames([...tones.keys()])
    rows.forEach((row, i) => {
      const isRest = rows[i - 1]?.line === row.line,
        number = make('i', '', isRest ? '' : start + row.line),
        code = make('span', 'sc-trace-code')
      let at = row.at
      for (const part of row.words.split(cut).filter(Boolean)) {
        const look = looks[row.line][at],
          tone = look !== 'string' && tones.get(part)
        if (look === 'comment') code.append(make('span', 'sc-comment', part))
        else code.append(tone ? make('b', tone.trim(), part) : part)
        at += part.length
      }
      row.element = put(make('div', 'sc-trace-row'), { y: i * lead })
      row.element.append(put(number, { w: gutter - 22 }), code)
      block.append(row.element)
    })
    pane.append(block)
    board.append(pane)
    const inView = Math.round((h - 28) / lead), // rows
      hidden = rows.length - inView
    pane.classList.toggle('sc-trace-long', hidden > 0)
    /** Where a line stands in the block: a long line has more than one row. */
    const placeOf = (line) => {
      const own = rows.filter((row) => row.line === line)
      return { y: rows.indexOf(own[0]) * lead, h: own.length * lead }
    }
    const cursor = thing({ y: 0, h: lead, o: 0 }, (now) => {
      put(band, now)
      arrow.setAttribute('transform', 'translate(12 ' + round(now.y + lead / 2) + ')')
      band.style.opacity = arrow.style.opacity = round(now.o * 100) / 100
    })
    const slide = thing({ y: 0 }, (now) => (block.style.transform = 'translateY(' + round(now.y) + 'px)'))

    // ---- The variables and what was printed
    const places = vars.map(({ name }, i) => {
      const box = put(make('div', ''), plan.boxes[i]),
        value = make('span', 'sc-trace-value'),
        past = put(make('div', 'sc-trace-past'), plan.past[i]),
        label = make('div', 'sc-trace-name' + tones.get(name), name)
      box.append(value)
      board.append(put(label, { x: plan.left, y: plan.boxes[i].y - 34, w: plan.side }), box, past)
      const ink = thing({ x: 0, y: 0, o: 1 }, onStage(value)),
        old = thing({ x: 0, y: 0, o: 1 }, onStage(past))
      return { box, value, label, past, ink, old }
    })
    const output = plan.out && board.appendChild(put(make('div', 'sc-trace-out'), plan.out))
    // Variables that hold one object have one box for it. The others have an arrow from their name to it.
    const arrows = make('div', 'sc-trace-same'),
      ties = thing({ x: 0, y: 0, o: 1 }, onStage(arrows))
    board.prepend(arrows)
    let tied = '' // what the arrows say on the screen
    const placeOfName = (name) => plan.boxes[vars.findIndex((one) => one.name === name)]

    /** Draw an arrow from each of these names to the box of the holder. What this step says has the gold. */
    function tie(names, holder, isNews) {
      arrows.replaceChildren()
      const others = names.filter((name) => name !== holder)
      if (!others.length) return
      const lines = sheet('sc-trace-ties' + (isNews ? ' sc-hit' : '')),
        goal = placeOfName(holder),
        x = plan.left + 18
      for (const name of others) {
        const from = placeOfName(name).y - 18, // the middle of the name
          way = from > goal.y ? -1 : 1, // up to a box above it, or down
          end = way < 0 ? goal.y + goal.h + 5 : goal.y - 5
        lines.append(
          shape('path', { d: path('M', x + 14, from, 'h', -6, 'q', -8, 0, -8, 8 * way, 'V', end - 12 * way) }),
          shape('path', { class: 'sc-data-head', d: path('M', x, end, 'l', -8, -13 * way, 'h', 16, 'z') }),
        )
      }
      arrows.append(lines)
    }

    // A question stays answered once its "?" was clicked, also when the learner comes back to it.
    const answered = new Set()
    if (steps.some((step) => step?.ask)) view.interactive = true

    /**
     * Show what a variable holds, and beside it its earlier values, as many as there is room for. One that is
     * `tied` has no box, and of its earlier values only the one that it gave up for this object counts.
     */
    function dress(one, { box, value, past }, { asking, reveal, isTied, room, earlier }) {
      const names = ['sc-trace-box' + tones.get(one.name)]
      if (one.changed) names.push('sc-hit')
      if (!one.value) names.push('sc-trace-unset')
      if (isTied) names.push('sc-trace-tied')
      box.className = names.join(' ')
      value.replaceChildren(asking ? '' : one.value)
      if (asking) {
        const button = make('button', 'sc-trace-ask', '?')
        button.type = 'button'
        button.setAttribute('aria-label', 'Show the value of ' + one.name)
        button.onclick = reveal
        value.append(button)
      }
      past.replaceChildren()
      put(past, room)
      let free = room.w
      earlier.forEach((words, i) => {
        free -= (words.length + 2) * MONO * SMALLEST + 20
        if (i && free < 0) return
        past.append(make('i', '', '←'), make('span', one.changed && !i ? 'sc-data-struck' : '', words))
      })
    }
    /** The last lines that were printed, as many as fit into the two rows there are. */
    function print({ out, printed }) {
      const perRow = Math.floor((plan.side - 36) / (MONO * SMALLEST)),
        lines = []
      let free = 2
      for (const words of out.toReversed()) {
        free -= Math.ceil(words.length / perRow)
        if (free < 0 && lines.length) break
        lines.unshift(make('div', '', words))
      }
      output.replaceChildren(make('i', '', 'Output'), ...lines)
      output.classList.toggle('sc-hit', printed)
    }

    let shown = -1,
      questions = [] // {question, reveal} for each value that this step asks for
    const open = () => questions.filter(({ question }) => !answered.has(question))
    view.hidden = () => open().length
    view.reveal = () => open().forEach(({ reveal }) => reveal())
    view.after = (_, instant, step) => {
      const n = limit(step, -1, steps.length - 1),
        next = n === shown + 1 && !instant,
        state = traceState(scene, n),
        { line, last } = state,
        moves = []
      shown = n
      questions = []
      for (const one of [cursor, slide, ties, ...places.flatMap(({ ink, old }) => [ink, old])]) rest(one)
      // While a value of theirs is asked for, the arrows stay as they were, or they would give the answer away.
      const isAnswered = (i) => answered.has(n + ' ' + vars[i].name),
        asks = (i) => state.vars[i].asked && !isAnswered(i),
        secret = vars.some(({ name }, i) => asks(i) && [...state.same, ...state.sameBefore].includes(name)),
        same = secret ? state.sameBefore : state.same,
        holder = secret ? state.holderBefore : state.holder,
        isTied = (i) => same.includes(vars[i].name) && vars[i].name !== holder && !asks(i),
        // Whether the object itself is another one or has changed, and not only who holds it.
        isOther = state.vars.some((one) => one.name === holder && one.changed)
      board.classList.toggle('sc-on', n >= 0)
      rows.forEach((row) => row.element.classList.toggle('sc-hit', row.line === line))
      wires.replaceChildren()
      trail.replaceChildren(arrow)

      // First the arrow goes to the line, and leaves behind where it was and the way from there.
      let time = 0,
        up = 0
      if (line < 0) moveTo(moves, cursor, { o: 0 }, 0, motion.leave)
      else {
        const goal = placeOf(line),
          far = Math.abs(cursor.goal.y - goal.y)
        // By whole lines, because half a line at the edge looks like a fault.
        up = lead * limit(Math.round((goal.y + goal.h / 2) / lead - inView / 2), 0, hidden)
        if (cursor.goal.o) time = far && motion.travel(far)
        else moveTo(moves, cursor, goal, 0, 0)
        moveTo(moves, cursor, { ...goal, o: 1 }, 0, time || motion.enter)
        if (last >= 0 && last !== line) {
          const from = placeOf(last).y + lead / 2,
            to = goal.y + lead / 2,
            side = Math.sign(to - from)
          const was = path('M', 12, from - 9, 'l', 14, 9, 'l', -14, 9, 'z'),
            way = path('M', 17, from + 14 * side, 'V', to - 13 * side)
          for (const d of [was, way]) drawLine(moves, trail.appendChild(trace(d)), time)
        }
      }
      moveTo(moves, slide, { y: -up }, 0, time || motion.travel(0))

      // Then a line runs from there to everything that changes, and the new value arrives with it.
      const arrival = time + 320
      const wire = (to) => {
        const from = { x: x + w, y: y + 14 - up + placeOf(line).y + lead / 2 },
          middle = (from.x + plan.left) / 2 - 8,
          d = path('M', from.x, from.y, 'C', middle, from.y, middle, to, plan.left - 16, to),
          head = path('M', plan.left - 4, to, 'l', -16, -9, 'v', 18, 'z')
        drawLine(moves, wires.appendChild(trace(d)), time, 360)
        fadeIn(moves, wires.appendChild(shape('path', { class: 'sc-data-head', d: head })), arrival)
      }
      if (line >= 0) {
        const middle = (box) => box.y + box.h / 2
        state.vars.forEach((one, i) => {
          if (one.changed && !isTied(i)) wire(middle(plan.boxes[i]))
          else if (one.changed && !isOther) wire(plan.boxes[i].y - 18) // to its name, which gets the arrow
        })
        if (state.printed) wire(middle(plan.out))
      }
      state.vars.forEach((one, i) => {
        const place = places[i],
          question = n + ' ' + one.name
        const reveal = () => {
          answered.add(question)
          view.after(_, true, n) // finish what is still moving
          Object.assign(place.ink.goal, { y: 14, o: 0 })
          const answer = []
          moveTo(answer, place.ink, { y: 0, o: 1 }, 0, motion.enter)
          play(view, answer, false)
          view.options.revealed?.()
        }
        if (one.asked) questions.push({ question, reveal })
        // An arrow to a box further down passes the name of the holder, which makes way like the others.
        const passed = one.name === holder && same.some((name) => placeOfName(name).y < plan.boxes[i].y),
          indent = isTied(i) || passed ? 36 : 0,
          room = isTied(i) || plan.past[i].y < plan.boxes[i].y ? plan.byName[i] : plan.past[i]
        const look = {
          ...{ asking: asks(i), reveal, isTied: isTied(i) },
          room: room === plan.byName[i] ? { ...room, x: room.x + indent, w: room.w - indent } : room,
          earlier: !isTied(i) ? one.before : one.changed && !isOther ? one.before.slice(0, 1) : [],
        }
        const change = () => {
          dress(one, place, look)
          put(place.label, { x: plan.left + indent, w: plan.side - indent })
        }
        if (next && one.changed) {
          // The old value moves out of the box to the side, and the new one takes its place.
          moveTo(moves, place.old, { o: 0 }, Math.max(0, arrival - 130), 130)
          moveTo(moves, place.old, { x: -40 }, arrival, 0)
          replace(moves, place.ink, arrival, change)
          moveTo(moves, place.old, { x: 0, o: 1 }, arrival, motion.enter)
        } else {
          // A box that comes or goes does so together with the arrow.
          const waits = next && isTied(i) !== place.box.classList.contains('sc-trace-tied')
          doAt(moves, waits ? arrival : 0, change)
          for (const part of [place.ink, place.old]) moveTo(moves, part, { x: 0, y: 0, o: 1 }, 0, motion.mark)
        }
      })
      if (output) doAt(moves, next && state.printed ? arrival : 0, () => print(state))
      const isNews = !secret && state.same.join() !== state.sameBefore.join(),
        says = [holder, ...same].join(' '),
        draw = () => tie(same, holder, isNews)
      if (next && tied !== says) replace(moves, ties, arrival, draw)
      else {
        doAt(moves, 0, draw)
        moveTo(moves, ties, { o: 1, y: 0 }, 0, motion.mark)
      }
      tied = says
      play(view, moves, instant)
      describe(view, n < 0 ? [] : traceWords({ ...state, same }, plan, isAnswered))
    }
  }

  /**
   * What has just happened, in words: "Line 3: b = a % b. a is 48. b is 12, before 18". A value that the
   * learner is asked for is not given away before `isAnswered(its place)`.
   */
  function traceWords({ line, vars, out, printed, same = [] }, { lines, start }, isAnswered = () => false) {
    const said = [line < 0 ? '' : 'Line ' + (start + line) + ': ' + lines[line].trim()]
    vars.forEach(({ name, value, before, changed, asked }, i) => {
      if (!value) return
      const now = asked && !isAnswered(i) ? 'asked for' : value
      said.push(name + ' is ' + now + (changed && before.length ? ', before ' + before[0] : ''))
    })
    if (same.length) said.push(same.slice(0, -1).join(', ') + ' and ' + same.at(-1) + ' are one object')
    if (printed) said.push('It prints ' + out.at(-1))
    return said
  }

  Scenes.add('trace', { draw: drawTrace })
  Object.assign(Scenes, { traceState, traceLayout, traceWords })
})()
