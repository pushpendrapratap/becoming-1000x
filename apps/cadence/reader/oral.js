// Spoken and typed explanations: record, transcribe, grade, follow up, or switch to an offline case.
// An attempt lives in S.oral["chapter-question"] and moves through these stages:
//   initial (explain three ideas) -> probe (one missing idea at a time) -> transfer (a new case) -> passed
//   repair (after a wrong multiple-choice answer) -> passed
// An unfinished assessment survives closing a panel or quitting the app.
// Only the native app has access to the local examiner and microphone.
S.oral ??= {}
let oralToken = 0,
  oralTimer = 0,
  oralClock = 0,
  oralBusy = false,
  oralReply = null, // Discovery shares the microphone and examiner, but has its own attempt.
  oralAgain = null // The button for a recording that the app still has, because its words could not be found out.
const RECORDING_KEPT = 'Your recording is kept until you leave this question.'
/** The app deletes the recording when it hears this, except with `keep`. */
function cancelOral(keep = false) {
  clearInterval(oralClock)
  clearTimeout(oralTimer)
  if (oralBusy || (oralAgain && !keep)) send('cancelOral', keep ? { keep } : {})
  oralToken++
  oralBusy = false
  if (keep) return
  oralReply = null
  forgetRecording()
}
function forgetRecording() {
  oralAgain?.remove()
  oralAgain = null
}
/** Nobody can give the same two-minute answer twice, so offer to try once more with what was said. */
function keepRecording(reply) {
  oralAgain = document.createElement('button')
  oralAgain.className = (reply ? 'ghost' : 'solid') + ' again' // an exercise has its own main button
  oralAgain.textContent = 'Transcribe again'
  oralAgain.onclick = () =>
    send('transcribeAgain', { token: busyOral('Turning speech into text on this Mac…', reply) })
}
function activeOral() {
  return S.oral[currentQuestion().key]
}
function sameTask(attempt) {
  const o = activeOral()
  return (
    attempt?.stage === o.stage &&
    (o.stage !== 'probe' ||
      (attempt.index === undefined ? attempt.prompt === oralTask().prompt : attempt.index === o.index))
  )
}
function startOral(choice = null) {
  const { key } = currentQuestion()
  S.oral[key] ??= {
    review: !!session.review,
    choice,
    stage: choice === null ? 'initial' : 'repair',
    covered: {},
    history: [],
    draft: '',
    missed: choice !== null,
  }
  const o = activeOral(),
    last = o.history.at(-1)
  // Restore only an attempt at this same question. Never carry a prior
  // answer into a new probe, and never overwrite an edit in progress.
  if (!o.draft && last && !last.pass && sameTask(last)) {
    o.draft = last.answer
  }
  // What went wrong with the grading the last time says nothing about now.
  delete o.examError
  save()
  oralScreen()
}
function oralTask() {
  const { ch, id, q, p } = currentQuestion(),
    o = activeOral(),
    r = rubrics[ch]
  if (o.stage === 'repair') {
    const [prompt, criterion] = repairs[ch][id]
    return { label: 'Work through the mistake', prompt, criteria: [criterion], source: p }
  }
  if (o.stage === 'initial')
    return { label: 'Explain your reasoning', prompt: q, criteria: r.slice(0, 3).map((x) => x[1]), source: p }
  const index = o.stage === 'transfer' ? 3 : o.index
  return {
    label: index === 3 ? 'Apply it to a new case' : 'Follow-up · ' + r[index][0],
    prompt: r[index][2],
    criteria: [r[index][1]],
    source: r[index][3] ?? p, // Editions made before follow-ups had a source of their own.
  }
}
// Keep the learner's transcript distinct from the examiner's interpretation.
function ideaEvidence(o, i) {
  const attempt = o.history.findLast((h) =>
    i === 3
      ? h.stage === 'transfer' && h.pass
      : h.stage === 'initial'
        ? h.findings[i]?.met
        : h.stage === 'probe' && h.pass && h.index === i,
  )
  const finding = attempt?.findings[attempt.stage === 'initial' ? i : 0]
  const quote = finding?.evidence || o.covered[i] || ''
  if (!finding?.reason) return '“' + esc(quote) + '”'
  return esc(finding.reason) + '<details><summary>Your words</summary>“' + esc(quote) + '”</details>'
}
function updateExaminer(label) {
  window.examinerLabel = label
  const el = $('examinerSettings')
  if (el) el.textContent = label + ' · Settings'
  const note = $('examinerPrivacy')
  if (note) note.textContent = examinerPrivacy()
}
function examinerPrivacy() {
  if (book.code && window.examinerLabel !== 'On this Mac')
    return 'Online grading may share repository excerpts in questions, criteria and your answer. Offline cases stay local.'
  return window.examinerLabel === 'On this Mac'
    ? 'Local grading only. Audio is deleted after transcription.'
    : 'Online grading shares your answer, the question and its criteria with the selected provider. These can include short passages of the book. Audio stays local.'
}
/** What an examiner said about the point that is asked now, if it was not accepted: about the last answer
    to this question, or else about the first explanation, which was checked for all three ideas at once. */
function missedFinding(o) {
  const last = o.history.at(-1)
  if (last && !last.pass && sameTask(last)) return last.findings.find((f) => !f.met)
  if (o.stage !== 'probe') return
  const first = o.history.findLast((h) => h.stage === 'initial')?.findings[o.index]
  return first?.met ? undefined : first
}
/** Online examiners have a name, and ask a follow-up question of their own for each idea that is missing. */
function onlineFeedback(o) {
  const finding = missedFinding(o)
  return finding?.source ? finding : undefined
}
/** The same from the examiner on this Mac, which only sums up what it understood. Without this nobody
    learns whether an answer was wrong, or just too short. */
function localNote({ decision, reason }) {
  const said = /^\W*(missing|absent|none)?\W*$/i.test(reason || '') ? '' : reason.trim()
  if (decision === 'missing') return said || 'Your answer does not cover this idea yet.'
  const understood = said && 'Cadence understood: ' + said.replace(/[.!?]*$/, '. ')
  if (decision === 'wrong' || decision === 'contradicted')
    return understood + (said ? 'That conflicts' : 'Your answer conflicts') + ' with this idea.'
  return said ? understood + 'Something essential is missing.' : 'Your answer does not cover this idea yet.'
}
function oralScreen(edit = false) {
  cancelOral(edit && !!oralAgain)
  const { ch, id, q, why, options } = currentQuestion(),
    o = activeOral(),
    task = oralTask()
  const last = o.history.at(-1)
  session.answered = true
  if (o.localStep != null) return showCase()
  // In an imported book the explanation of the right choice is also what an answer is checked for. Shown
  // above the question, it would leave nothing to think about.
  const givenAway = o.stage === 'repair' && why === task.criteria[0]
  let context = ''
  if (o.choice !== null)
    context =
      '<div class="coach"><b>You chose “' + esc(options[o.choice]) + '”</b><br>' +
      (givenAway
        ? 'That is not it. Work out why before you look.<details><summary>Show the explanation</summary>' + esc(why) + '</details>'
        : esc(why)) +
      '</div>'
  else if (last)
    context =
      '<details class="coach"><summary>' +
      Object.keys(o.covered).length +
      ' of 3 ideas demonstrated · See evidence</summary>' +
      rubrics[ch]
        .slice(0, 3)
        .map(
          ([skill], i) =>
            '<p>' +
            (o.covered[i] ? '✓ ' : '○ ') +
            esc(skill) +
            (o.covered[i] ? ' — ' + ideaEvidence(o, i) : '') +
            '</p>',
        )
        .join('') +
      '</details>'
  const retry = last && !last.pass && sameTask(last)
  const feedback = onlineFeedback(o),
    missed = missedFinding(o),
    note = missed && !feedback ? localNote(missed) : ''
  if (feedback)
    context +=
      '<div class="coach retry codexFeedback"><b>' +
      esc(feedback.source) +
      ' feedback</b><p>' +
      esc(feedback.reason) +
      '</p>' +
      (feedback.followUp ? '<strong>' + esc(feedback.followUp) + '</strong>' : '') +
      '</div>'
  // Two misses in one sitting are enough. Those from before a deferral do not count.
  const recent = o.history.slice(o.priorTurns || 0)
  const limitReached = retry && sameTask(recent.at(-2)) && !recent.at(-2).pass
  const correction = [note, limitReached && 'The key idea: ' + task.criteria[0]].filter(Boolean).join(' ')
  if (limitReached && !edit && !feedback) {
    session.script = 'Let’s revisit this tomorrow. ' + correction
    panel(
      'Chapter ' + ch + ' · ' + (id + 1) + ' / 4',
      '<h2>Let’s revisit this one</h2><p>' +
        esc(task.prompt) +
        '</p>' +
        (note ? '<div class="coach retry">' + esc(note) + '</div>' : '') +
        '<div class="coach"><b>Key idea</b><p>' +
        esc(task.criteria[0]) +
        '</p></div><details class="coach"><summary>Your last answer</summary><p>' +
        esc(last.answer) +
        '</p></details><p class="summary" style="margin-top:16px">Continue to the next question and review this one tomorrow. It will stay marked as unresolved.</p><div class="actions">' +
        caseButton() +
        btn('Hear feedback', 'sayText(session.script)') +
        btn('Edit answer', 'oralScreen(true)') +
        btn('Continue & review tomorrow', 'deferOral()', 'solid continueReview') +
        '</div>',
    )
    return
  }
  // The first miss says what is wrong and leaves the answer to the learner. Copying it teaches nothing.
  // After a second one the key idea has been shown, so it stays in sight.
  if (note)
    context +=
      '<div class="coach retry"><b>' + (retry ? 'Not there yet' : 'About your explanation') + '</b><br>' + esc(note) +
      (limitReached ? '<p><b>Key idea</b> · ' + esc(task.criteria[0]) + '</p>' : '') + '</div>'
  let prefix =
    o.stage === 'repair' && !last
      ? givenAway ? '' : why + ' '
      : correction
        ? correction + ' '
        : o.stage === 'transfer'
          ? 'One more case. '
          : o.stage === 'probe'
            ? 'Let’s check one point. '
            : ''
  let script = feedback ? feedback.reason + ' ' + (feedback.followUp || task.prompt) : prefix + task.prompt
  session.script = script
  const microphone =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M9 22h6"/></svg>'
  let body =
    context +
    '<h3 class="oralTitle">' +
    esc(task.label) +
    '</h3><div class="question">' +
    esc(task.prompt) +
    '</div>'
  body +=
    '<div class="row microw">' +
    btn(
      microphone + (retry || oralAgain ? ' Record again' : ' Record answer'),
      'recordAnswer()',
      (oralAgain ? 'ghost' : 'solid') + ' mic',
    ) +
    btn(icon('sound', 16) + ' Hear question', 'sayText(session.script)', 'ghost hear') +
    '</div>'
  body +=
    '<p class="summary" id="oralStatus" role="status">' +
    (!bridge
      ? 'Open Cadence.app for on-device transcription and grading.'
      : oralAgain
        ? RECORDING_KEPT
        : retry
          ? 'Edit your previous answer or record a replacement.'
          : 'Record or type an answer to enable Check answer. Up to 2 minutes.') +
    '</p>'
  body += caseButton()
  body +=
    '<textarea id="draft" aria-label="Your answer" maxlength="2400" placeholder="Record or type your reasoning…" oninput="storeDraft()">' +
    esc(o.draft) +
    '</textarea>'
  if (bridge)
    body +=
      '<div class="summary privacy"><button type="button" class="ghost" id="examinerSettings" onclick="send(\'examSettings\')">' +
      esc(window.examinerLabel || 'On this Mac') +
      ' · Settings</button> <span id="examinerPrivacy">' +
      esc(examinerPrivacy()) +
      '</span></div>'
  body +=
    '<div class="actions">' +
    btn(sourceLabel(task.source), 'oralSource()', 'ghost source') +
    btn('Review tomorrow', 'deferOral()', 'ghost defer') +
    btn('Check answer →', 'checkAnswer()', 'solid check') +
    '</div>'
  panel((ch === finalTest ? finalTitle : 'Chapter ' + ch) + ' · ' + (id + 1) + ' / 4', body)
  if (o.examError) {
    $('oralStatus').textContent = o.examError
    $('oralStatus').className = 'summary error'
    document.querySelector('.mic').lastChild.textContent = ' Record a replacement'
  }
  document.querySelector('.mic').disabled = !bridge
  document.querySelector('.check').disabled = !bridge || !o.draft.trim()
  if (oralAgain) document.querySelector('.mic').before(oralAgain)
}
function oralSource() {
  page(oralTask().source, () => oralScreen(true))
}
function storeDraft() {
  const o = activeOral()
  o.draft = $('draft').value
  saveSoon(1500) // all progress goes into one file, which is too much to write for every letter
  document.querySelector('.check').disabled = oralBusy || !bridge || !o.draft.trim()
}
function busyOral(label, reply = null) {
  forgetRecording() // The app deletes it for a new recording or an answer to check, or it is used now.
  oralBusy = true
  oralReply = reply
  stopSpeech()
  document
    .querySelectorAll('.mic,.hear,.source,.defer,.check,.alternative,#examinerSettings')
    .forEach((b) => (b.disabled = true))
  $('draft').disabled = true
  $('oralStatus').textContent = label
  $('oralStatus').className = 'summary working'
  return ++oralToken
}
function recordAnswer(reply) {
  if (oralBusy) return
  const token = busyOral('Waiting for microphone access…', reply)
  send('record', { token })
}
function finishAnswer() {
  clearInterval(oralClock)
  const mic = document.querySelector('.mic')
  mic.disabled = true
  send('finishAnswer', { token: oralToken })
}
function checkAnswer() {
  const o = activeOral()
  if (oralBusy || !bridge || !o.draft.trim()) return
  const t = oralTask()
  const follow = onlineFeedback(o)?.followUp
  const question = follow ? t.prompt + ' Follow-up: ' + follow : t.prompt
  o.asked = follow // for the list of answers, where the standard question alone would not explain the answer
  requestAssessment(question, t.criteria, o.draft.trim())
}
function requestAssessment(question, criteria, answer, reply) {
  const token = busyOral('Checking the reasoning in your answer…', reply)
  send('assess', { token, question, criteria, answer })
  oralTimer = setTimeout(
    () =>
      oralEvent(
        token,
        'unscored',
        'The examiner timed out. Your draft is saved. Continue with the offline case.',
      ),
    60000,
  )
}
function oralEvent(token, kind, value, kept = false) {
  if (!oralBusy || token !== oralToken || !dlg.open || !$('draft')) return
  const mic = document.querySelector('.mic')
  if (kind === 'online') {
    clearTimeout(oralTimer)
    $('oralStatus').textContent = value + ' is checking your reasoning…'
    oralTimer = setTimeout(
      () => oralEvent(token, 'unscored', 'Online grading timed out. Your draft is saved and unscored.'),
      95000,
    )
    return
  }
  if (kind === 'recording') {
    const since = Date.now()
    mic.disabled = false
    mic.classList.add('recording')
    mic.textContent = '■  Stop recording'
    mic.onclick = finishAnswer
    // VoiceOver reads this line once. If it also read the seconds, they would end up in the recording.
    const seconds = document.createElement('span')
    seconds.setAttribute('aria-hidden', 'true')
    $('oralStatus').textContent = 'Recording. Stop to transcribe. '
    $('oralStatus').append(seconds)
    const clock = () => (seconds.textContent = time((Date.now() - since) / 1000) + ' of 2:00')
    clock()
    oralClock = setInterval(clock, 500)
    return
  }
  if (kind === 'transcribing') {
    clearInterval(oralClock)
    mic.disabled = true
    mic.textContent = 'Transcribing…'
    $('oralStatus').textContent = 'Turning speech into text on this Mac…'
    oralTimer = setTimeout(
      () => oralEvent(token, 'error', 'Transcription timed out. Please try a shorter recording.'),
      90000,
    )
    return
  }
  const reply = oralReply
  cancelOral(kept)
  if (kept) {
    keepRecording(reply)
    value += ' ' + RECORDING_KEPT
  }
  if (reply) {
    reply(kind, value)
    if (kept) document.querySelector('.mic').before(oralAgain)
    return
  }
  const o = activeOral()
  if (kind === 'unscored') {
    o.examError = value
    save()
    oralScreen(true)
    return
  }
  if (kind === 'graded') {
    delete o.examError
    assessed(value)
    return
  }
  const retry = sameTask(o.history.at(-1))
  if (kind === 'text') {
    o.draft = retry || o.examError ? value.trim() : (o.draft + ' ' + value).trim()
    delete o.examError
  }
  save()
  oralScreen(true)
  $('oralStatus').textContent =
    kind === 'error' ? value : 'Check names and numbers. Edit the transcript before submitting.'
  if (kind === 'error') $('oralStatus').className = 'summary error'
}
function assessed(findings, local = null) {
  cancelOral() // also for an offline case, which takes the place of a recording that is still kept
  const { ch, id, key } = currentQuestion(),
    o = activeOral(),
    t = oralTask(),
    stage = o.stage
  const pass = findings.length === t.criteria.length && findings.every((x) => x.met)
  o.history.push({
    stage,
    index: o.index,
    prompt: t.prompt,
    asked: local ? undefined : o.asked,
    answer: o.draft.trim(),
    findings,
    pass,
    ...local,
  })
  delete o.asked
  if (!pass) o.missed = true
  if (stage === 'initial')
    findings.forEach((x, i) => {
      if (x.met) o.covered[i] = x.evidence
    })
  if (stage === 'probe' && pass) o.covered[o.index] = findings[0].evidence
  if (stage === 'initial' || stage === 'probe') {
    o.index = [0, 1, 2].find((i) => !o.covered[i])
    o.stage = o.index === undefined ? 'transfer' : 'probe'
  } else if (pass) o.stage = 'passed'
  if (pass || stage === 'initial') o.draft = ''
  save()
  if (o.stage === 'passed') oralDone()
  else if (local) showCase()
  else oralScreen()
}
function oralDone() {
  const { ch, id, why, p } = currentQuestion(),
    o = activeOral()
  const title = o.missed
    ? 'Corrected with practice'
    : o.history.at(-1).offline
      ? 'Case completed'
      : 'Applied correctly'
  const reasoning = id === 3 || o.history.at(-1).offline ? '' : o.history.at(-1).findings[0].reason || ''
  const note = o.missed
    ? 'I’ll bring this back tomorrow for an independent check.'
    : o.history.some((h) => h.offline)
      ? 'Your decisions and reasoning were checked locally. Your spoken draft remains unscored.'
      : 'You explained the core ideas and applied them to a new case.'
  const detail =
    id === 3
      ? rubrics[ch]
          .map(([label], i) => '<p><b>✓ ' + esc(label) + '</b><br>' + ideaEvidence(o, i) + '</p>')
          .join('')
      : '<p>“' + esc(o.history.at(-1).findings[0].evidence) + '”</p>'
  session.script = (reasoning || title) + '. ' + note
  panel(
    'Spoken assessment' +
      (o.history.at(-1).findings[0].source ? ' · ' + o.history.at(-1).findings[0].source : ''),
    '<h2>' +
      title +
      '</h2><p>' +
      esc(reasoning) +
      '</p><p class="summary" id="oralResult">' +
      note +
      '</p><div class="coach evidence">' +
      detail +
      '</div><details class="coach"><summary>Compare with the reference</summary><p>' +
      esc(why) +
      '</p></details><div class="actions">' +
      btn(book.code ? sourceLabel(p) : 'PDF · ' + p, 'page(' + p + ',()=>oralDone())') +
      btn('Hear feedback', 'sayText(session.script)') +
      btn('Next →', 'finishOral()', 'solid') +
      '</div>',
  )
  focusNext($('panel'), 'oralResult')
}
/** Put the keyboard, and with it VoiceOver, on the button that goes on. `about` is the id of the text
    that VoiceOver reads with it. Also for the multiple-choice questions of extras.js. */
function focusNext(place, about) {
  const next = place.querySelector?.('.solid')
  if (about) next?.setAttribute('aria-describedby', about)
  next?.focus({ preventScroll: true })
}
function finishOral() {
  const { key } = currentQuestion(),
    o = activeOral()
  if (o.stage !== 'passed') return
  delete S.oral[key]
  const offline = o.history.some((h) => h.offline) || undefined
  grade(true, { history: o.history, coached: o.missed, choice: o.choice, offline }, !o.review)
}
function deferOral() {
  cancelOral() // nobody comes back to a recording that is still kept
  const { key } = currentQuestion(),
    o = activeOral()
  delete S.oral[key]
  // The card keeps the whole attempt, and question() goes on with it when the card is due. With nothing
  // written, a fresh start is better. The result of a test keeps a copy, for its list of answers.
  if (o.draft || o.history.length) {
    S.cards[key] ??= { level: 0, due: today() }
    S.cards[key].deferred = { ...o, review: true, priorTurns: o.history.length }
  }
  grade(false, { history: o.history, draft: o.draft, choice: o.choice })
}

// An independent application exercise. Never infer a grade from a model error.
const agreementCase = [
  {
    q: 'Two people label independently. Each picks Pass 97% of the time. How often would their labels match by chance?',
    choices: [
      '50% because there are two labels.',
      'About 94% because both can pick Pass or both can pick Fail.',
      '97% because that’s how often one person picks Pass.',
    ],
    correct: 1,
    hint: 'Count both ways to match. Multiply the two Pass probabilities, then do the same for Fail and add the results.',
  },
  {
    q: 'Expected agreement is 94.18%. Observed agreement is also 94.18%. What does Cohen’s κ tell you?',
    choices: [
      'κ is about 0.94 because nearly all labels match.',
      'κ is 1 because the observed rate matches the prediction.',
      'κ is 0 because the reviewers agree no more often than chance predicts.',
    ],
    correct: 2,
    hint: 'κ measures the improvement over chance as a fraction of the possible improvement. What is observed agreement minus expected agreement?',
  },
]
function caseButton() {
  return btn('Try an offline case', 'showCase()', 'ghost alternative')
}
function caseSteps() {
  const { ch, id } = currentQuestion(),
    o = activeOral()
  const slots =
    o.stage === 'initial' ? [3, 4, 5] : [o.stage === 'repair' ? id : o.stage === 'probe' ? 3 + o.index : 6]
  if (!book.title && ch === 4 && slots[0] === 6) return agreementCase
  return slots.flatMap((slot, k) => {
    const [action, other, why, misconception] = caseBank[ch][slot]
    const q = slot < 3 ? repairs[ch][slot][0] : rubrics[ch][slot - 3][2]
    // `about` is what the learner has to have in sight, and `asked` names the step in the list of answers.
    function step(q, good, bad, hint, n, more) {
      const correct = o.caseOrder[2 * k + n]
      return { q, choices: correct ? [bad, good] : [good, bad], correct, hint, k, ...more }
    }
    // An imported book has no cases of its own for its three ideas: they are the questions of the test
    // once more. Choosing the same answer again shows nothing, so only its reason is asked.
    if (slot >= 3 && slot < 6 && String(caseBank[ch][slot]) === String(caseBank[ch][slot - 3]))
      return [
        step('Which explanation supports this answer?', why, misconception, oralTask().criteria[k], 1,
          { about: q + ' ' + action, asked: q }),
      ]
    return [
      step(q, action, other, why, 0),
      step('Which explanation supports your decision?', why, misconception, oralTask().criteria[k], 1,
        { about: action, asked: '' }),
    ]
  })
}
function showCase(hint = false) {
  const o = activeOral(),
    { ch, q } = currentQuestion()
  if (oralBusy || o.stage === 'passed') return
  stopSpeech()
  o.localStep ??= 0
  o.caseOrder ??= Array.from({ length: 6 }, () => Math.floor(Math.random() * 2))
  const steps = caseSteps()
  // Left half done in an earlier version, which asked about each idea twice. The same number is another step now.
  if (o.caseLength !== steps.length) o.localStep = 0
  o.caseLength = steps.length
  const item = steps[o.localStep]
  const context = item.about ?? (['initial', 'probe'].includes(o.stage) ? q : '')
  save()
  session.answered = true
  session.script = [context, item.q, ...item.choices, hint ? item.hint : ''].filter(Boolean).join(' ')
  panel(
    (ch === finalTest ? 'Final challenge' : 'Chapter ' + ch) +
      ' · Offline case · ' +
      (o.localStep + 1) +
      ' / ' +
      steps.length,
    (context ? '<div class="coach">' + esc(context) + '</div>' : '') +
      '<div class="question">' +
      esc(item.q) +
      '</div>' +
      item.choices.map((s, i) => btn(esc(s), 'chooseCase(' + i + ')', 'answer choiceCase')).join('') +
      (hint ? '<div class="coach retry">Try again · ' + esc(item.hint) + '</div>' : '') +
      '<p class="summary">Scored on this device without Apple Intelligence. Your draft stays unscored.</p><div class="actions">' +
      btn('Back to recording', 'leaveCase()') +
      btn('Hear choices', 'sayText(session.script)') +
      btn('Review tomorrow', 'deferOral()') +
      '</div>',
  )
}
function leaveCase() {
  const o = activeOral()
  delete o.localStep
  delete o.caseOrder
  delete o.caseLength
  save()
  oralScreen(true)
}
function chooseCase(i) {
  const o = activeOral()
  if (o.localStep == null || o.stage === 'passed' || oralBusy) return
  const steps = caseSteps(),
    item = steps[o.localStep]
  stopSpeech()
  if (i !== item.correct) {
    o.missed = true
    return showCase(true)
  }
  if (++o.localStep < steps.length) return showCase()
  const chosen = (list) => list.map((x) => x.choices[x.correct])
  const findings = oralTask().criteria.map((_, k) => {
    const mine = chosen(steps.filter((x) => (x.k ?? 0) === k))
    return { met: true, evidence: mine.join(' '), reason: mine.at(-1), decision: 'offline' }
  })
  const local = {
    offline: true,
    prompt: steps.map((x) => x.asked ?? x.q).filter(Boolean).join(' '),
    answer: chosen(steps).join(' '),
    unscoredDraft: o.draft,
  }
  delete o.localStep
  delete o.caseOrder
  delete o.caseLength
  delete o.examError
  assessed(findings, local)
}
