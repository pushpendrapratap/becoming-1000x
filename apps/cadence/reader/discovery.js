// Turn an edition into a local practice map. Tutor activities join it only after their source is checked.
window.Discovery = (() => {
  const plan = window.DiscoveryPlan
  const data = {
    book, tests: typeof tests === 'undefined' ? [] : tests,
    files: typeof files === 'undefined' ? [] : files,
    pageText: typeof pageText === 'undefined' ? [] : pageText,
  }
  let spotlight, spotlightChapter, dispose
  // Keys distinguish changed questions and option order without copying source text into progress.
  function localRow(key, activity) {
    let fingerprint = 0
    const questions = [activity.predict, activity.apply].map(q => q && [q.question, q.options, q.answer])
    for (const character of JSON.stringify(questions))
      fingerprint = (Math.imul(fingerprint, 31) + character.codePointAt(0)) >>> 0
    return { key: key + '-' + fingerprint, activity, name: activity.title }
  }
  // A record under another key of this exercise was made when it asked other questions. Finished work
  // and "Test me tomorrow" stay under their key, and today's question is their recall. The choices in
  // such a record are places in questions that are gone: `now` marks the ones made since.
  function earlier(prefix, row) {
    const records = S.discovery?.records || {}
    const done = key => !!records[key]?.reason?.completed
    if (row && done(row.key)) return row
    const [key] = Object.keys(records)
      .filter(key => key.startsWith(prefix + '-') && key !== row?.key &&
        (records[key].studied != null || records[key].reason))
      .sort((a, b) => done(b) - done(a) || (records[b].studied || 0) - (records[a].studied || 0))
    if (!key || (records[row?.key] && !done(key))) return row
    return { ...row, key, now: row?.key, kept: true }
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
        if (activity) row = { ...localRow('c' + ch, activity), ch, from: C[ch].at }
      } catch (error) {
        problem = ' (could not build activity · ' + error.message + ')'
      }
      built.set(id, { row, problem })
    }
    return built.get(id)
  }
  // Practice leaves the chapter test's questions unasked until the test is done.
  // An exercise already begun stays the one it was, whichever kind it is.
  function chapterVariant(ch) {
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
  function chapterExercise(ch) {
    const { row, problem } = chapterVariant(ch)
    const kept = earlier('c' + ch, row)
    // A chapter that no longer makes an exercise still shows the work done on it.
    return { problem, row: kept && { name: C[ch].name, activity: null, ch, from: C[ch].at, ...kept } }
  }
  let featured
  function feature() {
    if (featured) return featured
    for (let ch = 0; ch < C.length && !spotlight; ch++) {
      try {
        spotlight = DiscoveryLatency.build(data, ch)
        if (spotlight) spotlightChapter = ch
      } catch {
        // The chapter's own exercise reports what is wrong with its text.
      }
    }
    return (featured = spotlight
      ? [{ ...earlier('race', localRow('race', spotlight)), ch: spotlightChapter, from: C[spotlightChapter].at }] : [])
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
      const part = lessonParts().find(p => p.id === id)
      guided.push({ key: 'g' + info.discoveryId, id, name: info.title || id, graded: info.discoveryGraded === true,
        ch: part?.ch, from: part?.from })
    }
    // Book order, with a chapter's tutor exercises first. Questions of your own have no chapter.
    const list = [...feature(), ...guided, ...local].sort((a, b) =>
      (a.ch ?? C.length) - (b.ch ?? C.length) || !a.id - !b.id || (a.from || 0) - (b.from || 0))
    scheduleOld(list)
    return list
  }
  // Whether anything about a finished exercise says that it should come back soon. With one case
  // only, the choice itself is the score, unless it was made in a question that is gone.
  const missed = (r, a) => !!(r.helped || r.reason?.first === false || r.applied === false ||
    (a && !a.apply && (r.recalled ?? r.prediction) !== a.predict.answer))
  // Exercises finished before there were reviews have no day to come back on. They get one here.
  function scheduleOld(list) {
    let changed = false
    for (const row of list) {
      const r = S.discovery?.records?.[row.key]
      if (!r?.reason?.completed || r.review || row.activity === null) continue
      plan.schedule(r, !missed(r, row.kept ? null : row.activity), today())
      changed = true
    }
    if (changed) save()
  }
  // The chapter being read or listened to, where practice starts.
  const here = () => A[labPosition()]?.ch ?? 0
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
    const prompt = bridge && tutor ? 'Change one assumption in “' + esc(C[here()]?.name || book.title) +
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
    const next = plan.next(list, records, day, here())
    const count = list.filter(row => records[row.key]?.reason?.completed).length
    const waiting = !next && count < list.length
    const intro = waiting ? 'Your new cases are saved. Come back tomorrow to try them from memory.' :
      s.due ? 'Try this from memory before you open the source.' :
      next?.activity?.goal || (next ? 'Predict an outcome, test it and explain why.' : 'Revisit any exercise below.')
    const check = s.total ? '<strong>' + s.pass + ' / ' + s.total + ' first tries correct</strong> · Target 90% · ' +
      s.miss + ' missed · ' + s.unseen + ' untested · ' + s.unscored + ' unscored · ' + s.delayed + ' tested later' :
      'Local practice is unscored. A prediction alone never counts as understanding.'
    const heading = ch => C[ch] ? C[ch].name + (ch === here() ? ' · You’re here' : '') : 'Your questions'
    // Where every chapter has one exercise, its row already says the chapter's name.
    const grouped = list.some((row, i) => i && row.ch === list[i - 1].ch)
    const items = list.map((row, i) => {
      const r = records[row.key]
      const state = plan.due(r, day) ? 'Recall now' : r?.reason?.completed ?
        ({ pass: 'Passed', miss: 'Review', unscored: 'Unscored', practice: 'Practised' })[plan.outcome(row, r)] :
        r?.deferred ? 'Ready tomorrow' : r ? 'Resume' : row.id ? 'Tutor' : kinds[row.activity.visual.kind]
      return (!grouped || i && row.ch === list[i - 1].ch ? '' : '<h3 class="dc-chapter">' + esc(heading(row.ch)) + '</h3>') +
        btn('<b>' + (i + 1) + '</b><span>' + esc(row.name) + '</span><small>' + state + ' ›</small>',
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
    const row = index == null ? plan.next(list, S.discovery?.records || {}, today(), here()) : list[index]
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

  // Saved tutor activities mostly list the right answer in the same place. Their
  // choices are shown in a mixed order that is fixed for each question. Answers
  // are still stored, and read, as places in the saved list.
  function displayOrder(text, length) {
    let seed = 0
    for (const char of text) seed = (Math.imul(seed, 31) + char.codePointAt(0)) >>> 0
    const order = Array.from({ length }, (_, i) => i)
    for (let i = length - 1; i > 0; i--) {
      seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 1) >>> 0
      const j = (seed >>> 16) % (i + 1)
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    return order
  }

  function open(row, activity) {
    const records = S.discovery?.records || {}
    const r = row.sample ? {} : records[row.key] || {}
    const persist = () => { if (!row.sample) save() }
    const a = activity, q = a?.apply
    // With no second case, a later day asks the first one again from memory.
    const asked = q || a?.predict
    const pick = () => q ? r.last : r.recalled
    const finished = () => !!r.reason?.completed
    const schedule = passed => { if (!row.sample) plan.schedule(r, passed, today()) }
    // Local exercises and the sample are already mixed when they are built.
    const places = test => row.id ? displayOrder(row.key + test.question, test.options.length)
      : test.options.map((_, i) => i)
    const choice = test => places(test).map((index, i) =>
      '<button class="answer"><b>' + (i + 1) + '</b>' + esc(test.options[index]) + '</button>').join('')
    const hear = '<button class="dc-link" id="dcHear">Listen</button>'
    const forward = label => '<button class="solid" id="dcNext">' + label + ' →</button>'
    const comesBack = () => {
      const due = r.review?.day - today()
      return due > 0 ? '<p class="summary">This comes back ' + (due === 1 ? 'tomorrow' : 'in ' + due + ' days') + '.</p>' : ''
    }
    const judged = (question, selected) => {
      const feedback = question.feedback?.[selected]
      return selected === question.answer ? question.why + (feedback ? ' ' + feedback : '') :
        (feedback || question.repair) + ' ' + question.why
    }
    // The page of an exercise done when it asked something else. Its draft and old feedback belong to
    // that question, so they are only shown: nothing here grades or changes them.
    function memory() {
      if (!a && plan.due(r, today())) {
        schedule(true)
        persist()
      }
      const selected = a && r.asked === row.now ? pick() : null
      const words = [...new Set([r.reason?.answer, r.reason?.draft].filter(Boolean))]
      const advice = (r.reason?.findings || []).flatMap(f => [f.reason, f.followUp]).filter(Boolean)
      const paragraphs = list => list.map(text => '<p>' + esc(text) + '</p>').join('')
      lessonPanel('discovery', (finished() ? 'Review' : 'Saved') + ' · ' + row.name,
        '<section id="discovery" tabindex="-1" aria-label="Review"><div class="dc-bar">' +
        btn('‹ Map', 'Discovery.path()', 'dc-link') + '<small>Local practice</small></div><div class="dc-beat">' +
        '<h2>' + (selected === asked?.answer ? 'Your choice fits.' : selected != null ? 'Here’s the missing step.' :
          finished() ? 'You practised this.' : 'Saved for tomorrow.') + '</h2>' +
        '<p class="summary">This exercise has been rewritten since you worked on it. Your work is kept.</p>' +
        (selected != null ? '<p>' + esc(asked.question) + '</p><p><b>' + esc(asked.options[asked.answer]) +
          '</b> · ' + esc(judged(asked, selected)) + '</p>' : '') + comesBack() +
        (words.length ? '<details class="dc-details" open><summary>Your explanation</summary>' + paragraphs(words) +
          (advice.length ? '<p class="summary">Feedback you had</p>' + paragraphs(advice) : '') + '</details>' : '') +
        '<div class="dc-foot">' + (a ? '<button class="solid" id="dcRecall">Try today’s question →</button>' : '') +
        btn('Your map', 'Discovery.path()', 'ghost') + '</div></div></section>')
      $('discovery').focus?.({ preventScroll: true })
      if (a) $('dcRecall').onclick = () => render('apply')
    }
    function render(step) {
      const prediction = step === 'predict', exploring = step === 'explore', applying = step === 'apply'
      const done = step === 'result', question = prediction || exploring ? a.predict : asked
      const test = prediction || applying
      const again = applying && (!q || finished() || row.kept)
      const label = prediction ? 'Predict' : exploring ? 'Explore' : again ? 'From memory' :
        applying ? 'New case' : done ? 'Review' : 'Explain'
      const selected = exploring ? r.prediction : pick()
      // A local sequence keeps its reason back until the learner has said it and opened the last step.
      const veiled = exploring && !row.id && a.visual.kind === 'sequence' && !r.ran
      // Some passages are their own explanation. Say them once.
      const repeats = a.explain === a.predict.why
      const correct = question && selected === question.answer
      const comment = selected == null ? '' : judged(question, selected)
      const stage = exploring ? 2 : prediction ? 1 : applying ? 3 : done ? 5 : 4
      let body, speech
      if (test) {
        const race = a.visual.kind === 'latency'
        speech = (race && applying && q ? a.predict.question + ' ' : '') + question.question + ' ' + places(question).map(i => question.options[i]).join('. ')
        const prompt = race && prediction ? 'Two servers start together. Who finishes 13 tokens first?' : question.question
        body = (race ? '<div class="dc-lanes"><span>A <b>0.2 s</b> to start · 5 tokens/s</span><span>B <b>1 s</b> to start · 10 tokens/s</span></div>' : '') +
          '<h2>' + esc(prompt) + '</h2>' + choice(question) +
          '<p class="summary">' + (prediction ? 'Make a guess. You’ll see why.' :
            again ? 'Answer before you look back.' + (finished() ? ' Your first score stays as it was.' : '') :
            row.graded && !r.helped ? 'Your first choice and explanation count together.' : 'Practice · unscored') + '</p>' +
          // Looking back leads through the choices made before, which a kept record no longer has.
          (applying && !row.kept ? '<button id="dcHint" class="dc-link">Review the idea · unscored</button>' : '')
      } else if (exploring) {
        speech = comment + (repeats ? '' : ' ' + a.explain)
        const verdict = correct ? 'Your prediction was right. ' : 'Revisit your prediction. '
        body = '<div id="dcFigure"></div>' + (veiled ? '<p class="dc-why" id="dcVeil" role="status"><b>' + verdict +
            '</b>Say why to yourself, then choose the last step to check.</p>' : '') +
          '<div id="dcReveal"><p class="dc-why" role="status"><b>' + verdict +
          '</b>' + esc(comment) + '</p><details class="dc-details"><summary>How it works</summary>' +
          (repeats ? '' : '<p>' + esc(a.explain) + '</p>') + '<p>Start with · ' + esc(a.prerequisite) + '</p></details>' + decision(a) +
          '<div class="dc-foot">' + (row.sample || r.reason?.completed ? '' :
            '<button class="solid" id="dcLater">' + (r.deferred ? 'Keep for tomorrow' : 'Test me tomorrow') + '</button>') +
          forward(finished() ? 'Your review' : r.deferred ? 'Test me now anyway' : 'Test me now') + '</div></div>'
      } else if (!done) {
        speech = a.teach
        body = (pick() != null ? '<p class="summary">' + (a.teach.includes(asked.question) ? '' : esc(asked.question) + ' · ') +
          'You chose ' + esc(asked.options[pick()]) + '</p>' : '') +
          '<div id="dcReason"></div><div class="dc-foot"><span>Explain before revealing the answer.</span>' + forward('See result') + '</div>'
      } else {
        const title = selected == null ? 'Your explanation' : correct ? 'Your choice fits.' : 'Here’s the missing step.'
        speech = title + ' ' + comment
        // A missed exercise can be tried again here, and comes back by itself.
        const retry = !row.sample && (r.review ? r.review.level === 0 : missed(r, a))
        body = '<h2>' + title + '</h2>' + (selected != null ? '<p>' + esc(asked.question) + '</p><p><b>' +
          esc(asked.options[asked.answer]) + '</b> · ' + esc(comment) + '</p>' : '') +
          comesBack() +
          '<div id="dcReason"></div><div class="dc-foot">' +
          (retry ? '<button id="dcRetry" class="ghost">Try again</button>' : '') +
          (row.kept ? '' : '<button id="dcAgain" class="ghost">Explore again</button>') +
          forward(!row.sample && plan.next(rows(), records, today(), here()) ? 'Next puzzle' : 'Your map') + '</div>'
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
        if (applying && !row.kept) $('dcHint').onclick = () => {
          // Looking back during a review is a miss for the review only. The first score stands.
          if (finished()) schedule(false)
          else {
            r.helped = true
            r.deferred = false
          }
          persist()
          render('explore')
        }
        const order = places(question)
        dlg.querySelectorAll('.answer').forEach((button, place) => {
          button.onclick = () => {
            const index = order[place]
            if (prediction) {
              if (!row.sample) {
                S.discovery ??= { version: 1, records }
                records[row.key] = r
              }
              r.prediction = index
              persist()
              return render('explore')
            }
            const reviewing = finished()
            if (row.kept) r.asked = row.now
            if (q) plan.answer(r, q, index, today())
            else {
              r.recalled = index
              r.deferred = false
            }
            if (reviewing) {
              // A pass before the due day says little about memory, so only a miss moves it then.
              const passed = index === asked.answer
              if (!passed || !r.review || r.review.day <= today()) schedule(passed)
            }
            persist()
            if (reviewing && row.kept) return memory()
            render(reviewing ? 'result' : 'reason')
          }
        })
      } else if (exploring) {
        const visual = a.visual.kind === 'latency' ? DiscoveryLatency : DiscoveryVisual
        const reveal = $('dcReveal')
        if ((visual === DiscoveryLatency || veiled) && !r.ran) reveal.hidden = listen.hidden = true
        const state = visual === DiscoveryLatency ? { ...r.control, ran: r.ran } : r.control
        dispose = visual.mount($('dcFigure'), a.visual, value => { r.control = value; persist() }, state, () => {
          reveal.hidden = listen.hidden = false
          if (veiled) $('dcVeil').hidden = true
          if (!r.ran) { r.ran = true; persist() }
        })
        function study(later) {
          r.studied = today()
          r.deferred = later
          persist()
          if (later) path()
          else render(q && !('applied' in r) ? 'apply' : 'reason')
        }
        if (!row.sample && !finished()) $('dcLater').onclick = () => study(true)
        $('dcNext').onclick = () => finished() ? render('result') : study(false)
      } else {
        const next = $('dcNext')
        dispose = DiscoveryReason.mount($('dcReason'), a, r, (typing) => {
          next.disabled = !r.reason.completed
          if (r.reason.completed && !r.review) schedule(!missed(r, a))
          // Not at every key: the whole progress is written each time.
          typing && !row.sample ? saveSoon(1500) : persist()
        })
        next.disabled = !r.reason.completed
        next.onclick = () => done ? (row.sample ? path() : start()) : render('result')
        if (done) {
          if (!row.kept) $('dcAgain').onclick = () => render('explore')
          if ($('dcRetry')) $('dcRetry').onclick = () => render('apply')
        }
      }
      if (a.ref && (exploring || done)) $('dcSource').onclick = () => {
        const back = () => render(step)
        if (book.code && row.id) viewFile(a.ref.file, a.ref.line, back)
        else page(a.ref.p, back)
      }
    }
    const owed = plan.due(r, today())
    if (q && r.deferred && owed) {
      r.deferred = false
      persist()
    }
    if (row.kept) {
      if (!a || (!owed && (finished() || r.deferred))) return memory()
      // Answered today but not yet explained: carry on with the explanation.
      return render(!finished() && r.asked === row.now ? 'reason' : 'apply')
    }
    render(finished() ? (owed ? 'apply' : 'result') : r.deferred ? (owed ? 'apply' : 'explore') :
      r.studied != null ? (q && !('applied' in r) ? 'apply' : 'reason') :
      'prediction' in r ? 'explore' : 'predict')
  }
  /** The exercise made from the text of one chapter, for Today and the page of a chapter: {key, open}, or null. */
  function local(ch) {
    const { row } = chapterExercise(ch)
    return row && { key: row.key, open: () => { if (readable()) open(row, row.activity) } }
  }
  return { start, path, sample, tutor, closed, offer, local }
})()
