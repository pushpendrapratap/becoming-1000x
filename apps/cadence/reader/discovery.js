// Turn an edition into a local practice map. Tutor activities join it only after their source is checked.
window.Discovery = (() => {
  const plan = window.DiscoveryPlan
  const data = {
    book, tests: typeof tests === 'undefined' ? [] : tests,
    files: typeof files === 'undefined' ? [] : files,
    pageText: typeof pageText === 'undefined' ? [] : pageText,
  }
  let spotlight, dispose
  // Keys distinguish changed questions and option order without copying source text into progress.
  function localRow(key, activity) {
    let fingerprint = 0
    const questions = [activity.predict, activity.apply].map(q => q && [q.question, q.options, q.answer])
    for (const character of JSON.stringify(questions))
      fingerprint = (Math.imul(fingerprint, 31) + character.codePointAt(0)) >>> 0
    return { key: key + '-' + fingerprint, activity, name: activity.title }
  }
  // Local exercises are built the first time the map or an exercise needs them,
  // and kept: an edition never changes while it is open. Opening a book stays fast.
  const built = new Map()
  function variant(ch, bank) {
    const id = ch + ':' + bank
    if (!built.has(id)) {
      let row = null, problem = ''
      try {
        const activity = DiscoverySource.build(data, ch, { bank })
        if (activity) row = localRow('c' + ch, activity)
      } catch (error) {
        problem = ' (could not build activity · ' + error.message + ')'
      }
      built.set(id, { row, problem })
    }
    return built.get(id)
  }
  // Practice leaves the chapter test's questions unasked until the test is done.
  // An exercise already begun stays the one it was, whichever kind it is.
  function chapterExercise(ch) {
    const records = S.discovery?.records || {}
    const closed = variant(ch, false)
    const tested = data.tests[ch]?.length && S.tests?.[ch]?.length === data.tests[ch].length
    const begun = Object.keys(records).some(key => key.startsWith('c' + ch + '-'))
    if (!data.tests[ch]?.length || !(tested || begun)) return closed
    const open = variant(ch, true)
    if (open.row && records[open.row.key]) return open
    if (closed.row && records[closed.row.key]) return closed
    return tested ? open : closed
  }
  let featured
  function feature() {
    if (featured) return featured
    for (let ch = 0; ch < C.length && !spotlight; ch++) {
      try {
        spotlight = DiscoveryLatency.build(data, ch)
      } catch {
        // The chapter's own exercise reports what is wrong with its text.
      }
    }
    return (featured = spotlight ? [localRow('race', spotlight)] : [])
  }
  function localExercises() {
    const local = [], missing = []
    for (let ch = 0; ch < C.length; ch++) {
      const { row, problem } = chapterExercise(ch)
      if (row) local.push(row)
      else missing.push(C[ch].name + problem)
    }
    return { local, missing }
  }

  function rows(local = localExercises().local) {
    const guided = [], included = new Set()
    for (const [id, info] of Object.entries(L.index?.ready || {})) {
      if (!lessonIdOK(id) || !info.discovery || !/^[a-f0-9]{24}$/.test(info.discoveryId)) continue
      if (included.has(info.discoveryId)) continue
      included.add(info.discoveryId)
      guided.push({ key: 'g' + info.discoveryId, id, name: info.title || id, graded: info.discoveryGraded === true })
    }
    return [...feature(), ...guided, ...local]
  }
  function readable() {
    if (!('discovery' in S)) return true
    const d = S.discovery
    const object = x => x && typeof x === 'object' && !Array.isArray(x)
    if (d?.version === 1 && object(d.records) && Object.values(d.records).every(r =>
      object(r) && (!('reason' in r) || object(r.reason)))) return true
    lessonPanel('discovery', 'Interactive lessons', '<p>Cadence cannot read this version of your practice history. It has been left intact.</p>')
    return false
  }
  function closed() {
    if (L.view === 'discovery') stopSpeech()
    dispose?.()
    dispose = null
  }
  const kinds = { duel: 'Compare', latency: 'Race', sequence: 'Explore', tiles: 'Rearrange', trace: 'Trace', compare: 'Compare', lab: 'Experiment' }
  const mark = '<svg aria-hidden="true" width="27" height="24" viewBox="0 0 32 26" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 20H9Q14 20 16 13T22 6H30M2 6H9Q14 6 16 13T22 20H30"/><circle cx="7" cy="6" r="3" fill="currentColor"/></svg>'
  const offer = () => btn(mark + ' Interactive lessons <span>↗</span>', 'Discovery.path()', 'dc-offer')
  $('totals').insertAdjacentHTML('beforebegin', offer())

  function labOptions() {
    const tutor = lessonTutor()
    const connect = 'Connect Claude or ChatGPT to create custom labs and narrated animations.'
    const action = !bridge ? 'Open Cadence.app to create a lab.' : !tutor ?
      btn('Choose tutor', "send('tutorSettings')", 'ghost') :
      btn('Build a lab with ' + esc(tutor), 'askLesson(true)', 'solid')
    const prompt = bridge && tutor ? 'Change one assumption in “' + esc(C[A[labPosition()]?.ch]?.name || book.title) +
      '”. Review the request before sending it.' : connect
    return '<div class="dc-labs"><div><b>Offline · Sample lab</b><span>Race a stamp against a press. When does the faster tool lose?</span>' +
      btn('Try the print shop →', 'Discovery.sample()', 'dc-link') + '</div><div><b>From your ' +
      (book.code ? 'snapshot' : 'chapter') + '</b><span>' + prompt + '</span>' + action + '</div></div>'
  }

  function decision(a) {
    const d = a.decision
    const parts = d ? [['Constraint', d.problem], ['Rival approach', d.alternative],
      ['Trade-off', d.tradeoff], ['When to use it', d.use]] : []
    return (d ? '<details class="dc-details"><summary>Why this choice? · A reconstruction</summary><dl>' +
      parts.map(([title, detail]) => '<dt>' + title + '</dt><dd>' + esc(detail) + '</dd>').join('') +
      '</dl></details>' : '') + (a.history ? '<details class="dc-details"><summary>How it evolved · Source excerpt</summary>' +
      '<blockquote>' + esc(a.history) + '</blockquote></details>' : '')
  }

  function sample() {
    open({ sample: true }, DiscoverySource.sample())
  }

  function path() {
    if (!readable()) return
    const { local, missing } = localExercises()
    const list = rows(local), records = S.discovery?.records || {}, day = today()
    const s = plan.stats(list, records, day)
    const next = plan.next(list, records, day)
    const count = list.filter(row => records[row.key]?.reason?.completed).length
    const waiting = !next && count < list.length
    const intro = waiting ? 'Your new cases are saved. Come back tomorrow to try them from memory.' :
      s.due ? 'Try this from memory before you open the source.' :
      next?.activity?.goal || (next ? 'Predict an outcome, test it and explain why.' : 'Revisit any exercise below.')
    const check = s.total ? '<strong>' + s.pass + ' / ' + s.total + ' first tries correct</strong> · Target 90% · ' +
      s.miss + ' missed · ' + s.unseen + ' untested · ' + s.unscored + ' unscored · ' + s.delayed + ' tested later' :
      'Local practice is unscored. A prediction alone never counts as understanding.'
    const items = list.map((row, i) => {
      const r = records[row.key]
      const state = plan.due(r, day) ? 'Recall now' : r?.reason?.completed ?
        ({ pass: 'Passed', miss: 'Review', unscored: 'Unscored', practice: 'Practised' })[plan.outcome(row, r)] :
        r?.deferred ? 'Ready tomorrow' : r ? 'Resume' : row.id ? 'Tutor' : kinds[row.activity.visual.kind]
      return btn('<b>' + (i + 1) + '</b><span>' + esc(row.name) + '</span><small>' + state + ' ›</small>',
        'Discovery.start(' + i + ')', 'dc-row')
    }).join('')
    lessonPanel('path', 'Interactive lessons · ' + count + ' of ' + list.length + ' practised',
      '<section id="discovery"><div class="dc-hero"><small>' + (s.due ? 'Recall from memory' :
        next ? 'Your next puzzle' : 'Your map') + '</small><h2>' +
        esc(next?.name || (waiting ? 'Back tomorrow' : count ? 'Practice complete' : 'No exercises yet')) + '</h2><p>' + esc(intro) + '</p>' +
        (next ? btn((records[next.key] ? 'Resume' : 'Try it') + ' →', 'Discovery.start()', 'dc-go') : '') +
      '</div><div class="dc-days"><span><b>Day 1</b> Predict → experiment</span><span><b>Day 2</b> Recall → explain</span></div>' +
      labOptions() + '<div class="dc-bar"><small>Practice on this Mac · Saved lessons work offline</small>' +
      (window.SourceAudit ? btn('Check coverage', 'SourceAudit.open()', 'dc-link') : '') + '</div>' +
      '<details class="dc-details"><summary>' + local.length + ' of ' + C.length + ' chapters sampled · ' +
        (list.length - local.length - feature().length) + ' tutor activities · See scope</summary>' +
        '<p>Spend two thirds of your time experimenting and the rest explaining. Choose “Test me tomorrow” for a fresh start. For a single day, try another chapter between practice and recall.</p>' +
        (missing.length ? '<p>Without a local puzzle · ' + esc(missing.join(' · ')) + '</p>' : '') +
        '<p>' + check + '</p><p>Only current tutor cases with a first choice and a graded explanation can pass. Every new case expands this set. It does not measure the whole field.</p></details>' +
      '<div class="dc-list">' + items + '</div><div class="dc-foot"><span>Browse animations and saved exercises.</span>' +
      btn('Lesson options', 'openLessons()') + '</div></section>')
  }

  async function start(index) {
    if (!readable()) return
    const list = rows()
    const row = index == null ? plan.next(list, S.discovery?.records || {}, today()) : list[index]
    if (!row) return path()
    if (row.id) return tutor(row.id)
    open(row, row.activity)
  }
  async function tutor(id) {
    const token = ++L.navigation
    if (!readable()) return
    const info = lessonReady(id)
    const entry = rows().find(item => item.key === 'g' + info?.discoveryId)
    if (!entry || !lessonIdOK(id)) return toast('This exercise is unavailable. Open Lessons to check its source.')
    const row = { ...entry, id }
    if ('g' + L.data[id]?.discoveryId !== row.key) await lessonScript(id)
    if (token !== L.navigation) return
    const lesson = L.data[id], d = lesson?.discovery, ref = lesson?.scenes?.[d?.scene]?.ref
    if (!d || !ref?.checked || 'g' + lesson.discoveryId !== row.key)
      return toast('Could not load this exercise and its source. Try reopening the edition.')
    open(row, { ...d, ref })
  }

  function open(row, activity) {
    const records = S.discovery?.records || {}
    const r = row.sample ? {} : records[row.key] || {}
    const persist = () => { if (!row.sample) save() }
    const a = activity, q = a.apply
    const choice = test => test.options.map((option, i) =>
      '<button class="answer"><b>' + (i + 1) + '</b>' + esc(option) + '</button>').join('')
    const hear = '<button class="dc-link" id="dcHear">Listen</button>'
    const forward = label => '<button class="solid" id="dcNext">' + label + ' →</button>'
    function render(step) {
      const prediction = step === 'predict', exploring = step === 'explore', applying = step === 'apply'
      const done = step === 'result', question = prediction || exploring ? a.predict : q
      const test = prediction || applying
      const label = prediction ? 'Predict' : exploring ? 'Explore' : applying ? 'New case' : done ? 'Review' : 'Explain'
      const selected = exploring ? r.prediction : r.last
      const correct = question && selected === question.answer
      const feedback = question?.feedback?.[selected]
      const comment = !question ? '' : correct ? question.why + (feedback ? ' ' + feedback : '') :
        (feedback || question.repair) + ' ' + question.why
      const stage = exploring ? 2 : prediction ? 1 : applying ? 3 : done ? 5 : 4
      let body, speech
      if (test) {
        const race = a.visual.kind === 'latency'
        speech = (race && applying ? a.predict.question + ' ' : '') + question.question + ' ' + question.options.join('. ')
        const prompt = race && prediction ? 'Two servers start together. Who finishes 13 tokens first?' : question.question
        body = (race ? '<div class="dc-lanes"><span>A <b>0.2 s</b> to start · 5 tokens/s</span><span>B <b>1 s</b> to start · 10 tokens/s</span></div>' : '') +
          '<h2>' + esc(prompt) + '</h2>' + choice(question) +
          '<p class="summary">' + (prediction ? 'Make a guess. You’ll see why.' :
            row.graded && !r.helped ? 'Your first choice and explanation count together.' : 'Practice · unscored') + '</p>' +
          (applying ? '<button id="dcHint" class="dc-link">Review the idea · unscored</button>' : '')
      } else if (exploring) {
        speech = comment + ' ' + a.explain
        body = '<div id="dcFigure"></div><div id="dcReveal"><p class="dc-why" role="status"><b>' +
          (correct ? 'Your prediction was right. ' : 'Revisit your prediction. ') +
          '</b>' + esc(comment) + '</p><details class="dc-details"><summary>How it works</summary><p>' +
          esc(a.explain) + '</p><p>Start with · ' + esc(a.prerequisite) + '</p></details>' + decision(a) +
          '<div class="dc-foot">' + (row.sample || r.reason?.completed ? '' :
            '<button class="solid" id="dcLater">' + (r.deferred ? 'Keep for tomorrow' : 'Test me tomorrow') + '</button>') +
          forward(r.reason?.completed ? 'Your review' : r.deferred ? 'Test me now anyway' : 'Test me now') + '</div></div>'
      } else if (!done) {
        speech = a.teach
        body = (q ? '<p class="summary">' + (a.teach.includes(q.question) ? '' : esc(q.question) + ' · ') +
          'You chose ' + esc(q.options[r.last]) + '</p>' : '') +
          '<div id="dcReason"></div><div class="dc-foot"><span>Explain before revealing the answer.</span>' + forward('See result') + '</div>'
      } else {
        const title = !q ? 'Your explanation' : correct ? 'Your choice fits.' : 'Here’s the missing step.'
        speech = title + ' ' + comment
        body = '<h2>' + title + '</h2>' + (q ? '<p>' + esc(q.question) + '</p><p><b>' +
          esc(q.options[q.answer]) + '</b> · ' + esc(comment) + '</p>' : '') +
          '<div id="dcReason"></div><div class="dc-foot"><button id="dcAgain" class="ghost">Explore again</button>' +
          forward(!row.sample && plan.next(rows(), records, today()) ? 'Next puzzle' : 'Your map') + '</div>'
      }
      lessonPanel('discovery', label + ' · ' + a.title,
        '<section id="discovery" tabindex="-1" aria-label="' + label + '"><div class="dc-progress" aria-hidden="true"><i style="width:' + (stage * 20) + '%"></i></div>' +
        '<div class="dc-bar">' + btn('‹ Map', 'Discovery.path()', 'dc-link') +
        '<small>' + (row.sample ? 'Sample · unsaved' : row.id ? 'Tutor' : 'Local practice') + ' · ' + label + '</small>' + hear +
        '</div>' + (row.id ? '<p class="dc-details sa-warn">Tutor exercise · Only the source reference was matched. ' +
          'Check the assumptions, numbers, steps and answers against the original.</p>' : '') +
        '<div class="dc-beat">' + body + '</div>' +
        (a.ref && (exploring || done) ? '<div class="dc-links"><button id="dcSource" class="dc-link">' +
          (book.code ? 'View code' : 'Page ' + Number(a.ref.p)) + ' ↗</button>' +
          (row.id ? btn('Watch lesson', "watchLesson('" + row.id + "')", 'dc-link') : '') + '</div>' : '') +
        '</section>')
      $('discovery').focus?.({ preventScroll: true })
      const listen = $('dcHear')
      listen.onclick = () => {
        if (listen.textContent === 'Stop') {
          stopSpeech()
          listen.textContent = 'Listen'
        } else {
          send('speaking')
          listen.textContent = 'Stop'
          sayText(speech, () => { listen.textContent = 'Listen' })
        }
      }
      if (test) {
        if (applying) $('dcHint').onclick = () => {
          r.helped = true
          persist()
          render('explore')
        }
        dlg.querySelectorAll('.answer').forEach((button, index) => {
          button.onclick = () => {
            if (prediction) {
              if (!row.sample) {
                S.discovery ??= { version: 1, records }
                records[row.key] = r
              }
              r.prediction = index
            }
            else plan.answer(r, q, index, today())
            persist()
            render(prediction ? 'explore' : 'reason')
          }
        })
      } else if (exploring) {
        const visual = a.visual.kind === 'latency' ? DiscoveryLatency : DiscoveryVisual
        const reveal = $('dcReveal')
        if (visual === DiscoveryLatency && !r.ran) reveal.hidden = listen.hidden = true
        const state = visual === DiscoveryLatency ? { ...r.control, ran: r.ran } : r.control
        dispose = visual.mount($('dcFigure'), a.visual, value => { r.control = value; persist() }, state, () => {
          reveal.hidden = listen.hidden = false
          if (!r.ran) { r.ran = true; persist() }
        })
        function study(later) {
          r.studied = today()
          r.deferred = later
          persist()
          if (later) path()
          else render(q && !('applied' in r) ? 'apply' : 'reason')
        }
        if (!row.sample && !r.reason?.completed) $('dcLater').onclick = () => study(true)
        $('dcNext').onclick = () => r.reason?.completed ? render('result') : study(false)
      } else {
        const next = $('dcNext')
        dispose = DiscoveryReason.mount($('dcReason'), a, r, () => {
          next.disabled = !r.reason.completed
          persist()
        })
        next.disabled = !r.reason.completed
        next.onclick = () => done ? (row.sample ? path() : start()) : render('result')
        if (done) $('dcAgain').onclick = () => render('explore')
      }
      if (a.ref && (exploring || done)) $('dcSource').onclick = () => {
        const back = () => render(step)
        if (book.code && row.id) viewFile(a.ref.file, a.ref.line, back)
        else page(a.ref.p, back)
      }
    }
    if (r.deferred && plan.due(r, today())) {
      r.deferred = false
      persist()
    }
    render(r.reason?.completed ? 'result' : r.deferred ? 'explore' :
      r.studied != null ? (q && !('applied' in r) ? 'apply' : 'reason') :
      'prediction' in r ? 'explore' : 'predict')
  }
  return { start, path, sample, tutor, closed, offer }
})()
