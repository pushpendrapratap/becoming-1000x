// A streaming response race for PDF chapters that discuss both initial delay and token pace.
'use strict'
const DiscoveryLatency = (() => {
  const first = /\b(?:ttft|time to (?:the )?first token|first token (?:delay|latency))\b/i
  const pace = /\b(?:tokens?\s*(?:per |\/\s*)s(?:ec(?:ond)?)?|token generation (?:speed|rate)|inter ?token latency|time per output token|tpot)\b/i
  const listing = /^(?:\d+\s+)?(?:(?:table of )?contents|glossary|index|references|abbreviations)\b/i
  const clean = text => String(text || '').replace(/\u00ad/g, '').replace(/[\s‐‑–-]+/g, ' ').trim()

  function build({ book, pageText }, chapterIndex) {
    const chapter = book?.chapters?.[chapterIndex]
    if (book?.code || !chapter || listing.test(clean(chapter.name))) return null
    const pages = new Map()
    const end = book.chapters[chapterIndex + 1]?.at ?? book.items.length
    for (let i = chapter.at; i < end; i++) {
      const { p, t, ch, sec, quiz } = book.items[i]
      if (ch !== chapterIndex || quiz || !(Number.isInteger(p) && p > 0) || listing.test(clean(sec))) continue
      if (t?.includes('Listen for the main idea and how you could use it.')) continue
      if (!pages.has(p)) pages.set(p, [])
      pages.get(p).push({ i, text: clean(t) })
    }

    // Anchor to the actual discussion. A figure may only appear in the page transcript.
    let anchor, hasPace = false
    for (const [p, passages] of pages) {
      const text = clean(pageText?.[p]) || passages.map(part => part.text).join(' ')
      if (listing.test(text) || /(?:\.{3,}|…+)\s*\d/.test(text)) continue
      // Bare labels and acronym expansions alone do not establish an explanation.
      const context = text.replace(/\b(?:ttft|tps|tpot|itl)\b/gi, '').replace(first, '').replace(pace, '')
      if (!/\b[a-z]{2,}\b.*\b[a-z]{2,}\b/i.test(context)) continue
      const rate = pace.test(text)
      if (rate) hasPace = true
      if (!first.test(text)) continue
      const match = passages.find(part => first.test(part.text)) || passages.find(part => pace.test(part.text))
      anchor ??= { p, i: (match || passages[0]).i }
      if (rate) return activity({ p, i: (match || passages[0]).i })
    }
    return anchor && hasPace ? activity(anchor) : null
  }

  function activity(ref) {
    return {
      title: 'The first token race',
      goal: 'Choose a server for a short reply and a long one.',
      prerequisite: 'A token is one piece of the reply. The first piece counts.',
      practiceOnly: true,
      ref,
      predict: {
        question: 'Two imaginary servers start together. A sends its first token at 0.2 s, then 5 tokens/s. B sends its first at 1 s, then 10 tokens/s. Who finishes 13 tokens first?',
        options: ['A', 'B', 'Tie'],
        answer: 1,
        why: 'B finishes at 2.2 s. A leads at first but takes 2.6 s to finish.',
        repair: 'Mark the first token on each clock. Now count 12 gaps. Each takes 0.2 s for A and 0.1 s for B.',
      },
      visual: { kind: 'latency' },
      explain: 'The initial wait ends with token one. Each later gap takes 1 ÷ rate seconds. B saves 0.1 s per gap, so eight gaps erase its 0.8 s delay.',
      apply: {
        question: 'A voice assistant needs only five tokens to start speaking. Which server gets speech started sooner?',
        options: ['B', 'Tie', 'A'],
        answer: 2,
        why: 'A delivers token five at 1.0 s. B has just sent its first token and reaches five at 1.4 s.',
        repair: 'Stop the race after four gaps. B recovers only 0.4 s of its 0.8 s disadvantage.',
      },
      teach: 'Explain why the winner changes with reply length. What if you only care when the first word fragment appears?',
      criteria: [
        'Count the first token once, then add one gap for every remaining token.',
        'Show why nine tokens tie and longer replies favor B at these steady rates.',
        'For the first token alone, choose A. Later gaps have no effect.',
      ],
    }
  }

  // Integer milliseconds keep the tie and every arrival exact, including token one.
  const servers = [
    { label: 'A', first: 200, gap: 200 },
    { label: 'B', first: 1000, gap: 100 },
  ]
  const seconds = ms => (ms / 1000).toFixed(1) + ' s'
  const finish = (server, count) => server.first + (count - 1) * server.gap
  function make(tag, name, text = '') {
    const el = document.createElement(tag)
    el.className = 'dl-' + name
    el.textContent = text
    return el
  }

  function mount(host, visual, onChange, initialState, onFinish) {
    const events = new AbortController()
    const listen = (el, type, fn) => el.addEventListener(type, fn, { signal: events.signal })
    const root = make('div', 'race dv-stage')
    const top = make('div', 'top')
    const replay = make('button', 'replay', 'Run race')
    replay.type = 'button'
    const count = make('strong', 'count')
    top.append(count, replay)
    const slider = make('input', 'length')
    slider.type = 'range'
    slider.min = 1
    slider.max = 21
    slider.step = 1
    slider.setAttribute('aria-label', 'Reply length in tokens')
    const saved = initialState?.tokens
    slider.disabled = !initialState?.ran
    let tokens = !slider.disabled && Number.isInteger(saved) && saved >= 1 && saved <= 21 ? saved : 13
    slider.value = tokens
    root.append(top, slider)

    const lanes = servers.map(server => {
      const lane = make('div', 'lane dl-' + server.label)
      const caption = make('div', 'caption')
      const speed = make('strong', 'speed', server.label + ' · ' + seconds(server.first) + ' then ' + 1000 / server.gap + ' tokens/s')
      const score = make('span', 'score')
      const track = make('div', 'track')
      track.setAttribute('aria-hidden', 'true')
      const bar = make('div', 'bar')
      const wait = make('div', 'wait')
      const formula = make('div', 'formula')
      caption.append(speed, score)
      track.append(wait, bar)
      lane.append(caption, track, formula)
      root.append(lane)
      return { server, score, track, bar, wait, formula }
    })
    const result = make('strong', 'result')
    result.setAttribute('aria-live', 'polite')
    root.append(result, make('div', 'note', 'Illustration · Stripes show the wait. Each dot is a token. Rates stay constant.'))
    host.replaceChildren(root)

    let frame, duration, elapsed
    const position = time => 100 * time / duration + '%'
    function stop() {
      if (frame != null) cancelAnimationFrame(frame)
      frame = null
    }
    function draw(time) {
      elapsed = Math.min(time, duration)
      for (const { server, score, bar, track, dots } of lanes) {
        const arrived = Math.max(0, Math.min(tokens, 1 + Math.floor((elapsed - server.first) / server.gap)))
        bar.style.width = position(Math.min(elapsed, finish(server, tokens)))
        // A dotted outline of future arrivals would give away the result.
        if (dots.length === arrived) continue
        score.textContent = arrived + ' / ' + tokens
        while (dots.length < arrived) {
          const dot = make('span', 'dot dl-lit')
          dot.style.left = position(finish(server, dots.length + 1))
          track.append(dot)
          dots.push(dot)
        }
      }
      if (elapsed < duration) return
      slider.disabled = false
      for (const { server, formula } of lanes) {
        formula.textContent = seconds(server.first) + ' + ' + (tokens - 1) + ' × ' + seconds(server.gap) + ' = ' + seconds(finish(server, tokens))
      }
      const delta = finish(servers[0], tokens) - finish(servers[1], tokens)
      result.textContent = delta === 0 ? 'Tie at ' + seconds(duration)
        : (delta < 0 ? 'A' : 'B') + ' wins by ' + seconds(Math.abs(delta))
      replay.textContent = '↻ Replay'
    }
    function layout() {
      stop()
      elapsed = 0
      duration = Math.max(...servers.map(server => finish(server, tokens)))
      const gaps = tokens - 1
      count.textContent = tokens + (tokens === 1 ? ' token' : ' tokens') + ' · ' + gaps + (gaps === 1 ? ' gap' : ' gaps')
      for (const lane of lanes) {
        const { server, wait, track, bar, formula, score } = lane
        lane.dots = []
        score.textContent = '0 / ' + tokens
        bar.style.width = '0%'
        wait.style.width = position(server.first)
        track.replaceChildren(wait, bar)
        formula.textContent = seconds(server.first) + ' to the first token'
      }
      result.textContent = '0.0 s · Both servers ready'
    }
    listen(slider, 'input', () => {
      if (slider.disabled) {
        slider.value = tokens
        return
      }
      tokens = Number(slider.value)
      layout()
      draw(duration)
    })
    listen(slider, 'change', () => {
      if (!slider.disabled) onChange({ tokens })
    })
    listen(replay, 'click', () => {
      if (frame != null) {
        stop()
        draw(duration)
        return onFinish?.()
      }
      if (elapsed === duration) layout()
      const motion = matchMedia('(prefers-reduced-motion: reduce)')
      if (motion.matches) {
        // Advance to the next distinct arrival. Simultaneous tokens share one step.
        const next = lanes.map(({ server, dots }) =>
          dots.length < tokens ? finish(server, dots.length + 1) : Infinity)
        draw(Math.min(...next))
        if (elapsed === duration) return onFinish?.()
        replay.textContent = 'Next token'
        result.textContent = seconds(elapsed) + ' · ' + lanes.map(l => l.server.label + ' ' + l.dots.length).join(' · ')
        return
      }
      replay.textContent = 'Finish'
      result.textContent = 'Streaming…'
      const offset = elapsed
      let start
      function tick(now) {
        start ??= now
        draw(motion.matches ? duration : offset + now - start)
        if (elapsed < duration) frame = requestAnimationFrame(tick)
        else {
          frame = null
          onFinish?.()
        }
      }
      frame = requestAnimationFrame(tick)
    })
    layout()
    return () => {
      stop()
      events.abort()
    }
  }

  return { build, mount }
})()
if (typeof window !== 'undefined') window.DiscoveryLatency = DiscoveryLatency
if (typeof module !== 'undefined') module.exports = DiscoveryLatency
