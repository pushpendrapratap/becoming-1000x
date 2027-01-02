// The sample lessons of tests/lessons/, drawn at every step in the real window: in the smallest one and in a large one.
// No words may be cut off, lie on top of other words or be too small to read. Only a real browser engine knows where
// words end up, so tests/js cannot check this. run.sh puts the lessons into window.sampleLessons.
// To look at the same scenes yourself, open tests/lessons/demo.html as it describes.
;(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  /** Lets the page finish what it is doing. While the screen is locked, a timer takes seconds and a message does not. */
  const turn = () =>
    new Promise((resolve) => {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = resolve
      port2.postMessage('')
    })
  const tell = (op, data = {}) => window.webkit.messageHandlers.cadence.postMessage({ op, ...data })
  const SMALLEST = 10.4 // pixels. Below this, words in a picture are hard to read.
  const WIDTHS = [800, 1200] // of the picture, in the smallest window and in a large one

  /** How much of an element shows: 0 when it or something around it is hidden. */
  const shown = (element, root) => {
    let opacity = 1
    for (let e = element; e && e !== root; e = e.parentElement) {
      const style = getComputedStyle(e)
      if (style.visibility === 'hidden' || style.display === 'none') return 0
      opacity *= style.opacity
    }
    return opacity
  }
  /** Every piece of text that shows: its words, where its lines are, and the part of the picture that it may use. */
  const pieces = (host) => {
    const found = []
    for (const element of host.querySelectorAll('.sc-stage *')) {
      const own = [...element.childNodes].filter((node) => node.nodeType === 3 && node.data.trim())
      if (!own.length || element.closest('.sc-hidden') || shown(element, host) < 0.06) continue
      const lines = own.flatMap((node) => {
        const range = document.createRange()
        range.selectNodeContents(node)
        return [...range.getClientRects()].filter((line) => line.width > 1 && line.height > 1)
      })
      const room = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
      let scrolls = false
      for (let e = element; e; e = e === host ? null : e.parentElement) {
        const style = getComputedStyle(e)
        // Code moves behind its frame to keep the current line in view, and a long note ends in "…". Both say so.
        if (e.matches('.sc-code-pane, .sc-trace-pane') || style.webkitLineClamp !== 'none') scrolls = true
        if (e !== host && (e instanceof SVGElement || (style.overflowX === 'visible' && style.overflowY === 'visible'))) continue
        if (/auto|scroll/.test(style.overflowX + style.overflowY)) scrolls = true
        const box = e.getBoundingClientRect()
        room.left = Math.max(room.left, box.left)
        room.top = Math.max(room.top, box.top)
        room.right = Math.min(room.right, box.right)
        room.bottom = Math.min(room.bottom, box.bottom)
      }
      found.push({ element, lines, room, scrolls, words: own.map((node) => node.data.trim()).join(' ').slice(0, 50) })
    }
    return found
  }
  /** What a reader could not read in the picture as it stands. */
  const faults = (host) => {
    const stage = host.querySelector('.sc-stage')
    const scale = stage.getBoundingClientRect().width / stage.offsetWidth
    const found = pieces(host)
    const out = []
    for (const { element, lines, room, scrolls, words } of found) {
      const size = parseFloat(getComputedStyle(element).fontSize) * scale
      // The arrow of a link to the source is a sign, not a word.
      if (size < SMALLEST && /\w/.test(words)) out.push(size.toFixed(1) + ' px: ' + words)
      // A line box is taller than its letters, so a fifth of it may be outside.
      const beyond = (line) =>
        Math.max(room.left - line.left, line.right - room.right, room.top - line.top - line.height / 5, line.bottom - room.bottom - line.height / 5)
      if (!scrolls && lines.some((line) => beyond(line) > 1.5)) out.push('cut off: ' + words)
    }
    const boxes = found.flatMap(({ element, lines, room, words }) =>
      lines.map((line) => ({
        element,
        words,
        left: Math.max(room.left, line.left),
        right: Math.min(room.right, line.right),
        top: Math.max(room.top, line.top + line.height / 4),
        bottom: Math.min(room.bottom, line.bottom - line.height / 4),
      })),
    )
    boxes.forEach((a, i) => {
      for (const b of boxes.slice(i + 1)) {
        if (a.element.contains(b.element) || b.element.contains(a.element)) continue
        const across = Math.min(a.right, b.right) - Math.max(a.left, b.left)
        const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
        if (across > 2 && down > 1.5) out.push('on top of each other: ' + a.words + ' / ' + b.words)
      }
    })
    return out
  }

  try {
    await wait(350)
    if (typeof book === 'undefined') {
      // Any edition will do. It brings the scripts that draw.
      tell('importFixture', { repository: true })
      for (let i = 0; i < 300; i++) {
        await wait(200)
        const status = document.getElementById('status').innerText
        if (status.includes('Couldn’t')) throw Error(status)
      }
      throw Error('timeout')
    }
    // Nothing moves, so every picture stands still when it is measured.
    const media = window.matchMedia.bind(window)
    window.matchMedia = (query) =>
      /reduced-motion/.test(query) ? { matches: true, addEventListener() {}, addListener() {} } : media(query)
    const page = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="520"/>')
    const host = document.createElement('div')
    document.body.append(host)
    const kinds = new Set()
    let pictures = 0
    for (const width of WIDTHS) {
      host.style.cssText = `position:fixed;left:0;top:0;z-index:99;width:${width}px;height:${Math.round((width * 620) / 1200)}px`
      const wrong = []
      for (const [name, lesson] of Object.entries(window.sampleLessons)) {
        const tones = Scenes.tones(lesson)
        for (const [i, scene] of lesson.scenes.entries()) {
          kinds.add(scene.kind)
          const drawing = Scenes.draw(host, scene, { tones, open() {}, images: (item) => (item == null ? [] : [page]) })
          for (let step = 0; step < Math.max(1, (scene.steps || []).length); step++) {
            drawing.apply(step, true)
            drawing.reveal?.()
            await turn()
            pictures++
            if (host.querySelector('.sc-empty')) wrong.push(`${name}.json scene ${i} (${scene.kind}) could not be drawn`)
            for (const fault of faults(host)) wrong.push(`${name}.json scene ${i} (${scene.kind}) step ${step}, ${fault}`)
          }
          drawing.destroy()
        }
      }
      for (const line of wrong.slice(0, 20)) tell('report', { value: line })
      if (wrong.length) throw Error(`${wrong.length} faults at ${width} px`)
      tell('report', { value: `PASS every word can be read at ${width} px` })
    }
    // A kind of scene whose sample went missing would not be looked at any more.
    if (kinds.size < 26) throw Error(`only ${kinds.size} kinds of scenes`)
    tell('report', { value: `PASS ${kinds.size} kinds of scenes, ${pictures} pictures` })
    tell('report', { value: 'TEST COMPLETE' })
  } catch (error) {
    tell('report', { value: 'FAIL ' + error.message })
  }
  tell('done')
})()
