// Teach-back borrows oral.js for recording and grading. Only Discovery owns these drafts and results.
window.DiscoveryReason = (() => {
  function node(tag, className = '', text = '') {
    const el = document.createElement(tag)
    el.className = className
    el.textContent = text
    return el
  }

  function mount(element, activity, record, changed) {
    const r = (record.reason ??= { draft: '' })
    const { teach, criteria } = activity
    const box = node('div', 'discoveryReason')
    const draft = node('textarea')
    draft.id = 'draft'
    draft.maxLength = 2400
    draft.placeholder = 'Explain why in your own words…'
    draft.setAttribute('aria-label', 'Your explanation')
    draft.value = r.draft || ''

    // The oral event router updates these controls while a native request is in flight.
    const status = node('div', 'summary')
    status.id = 'oralStatus'
    status.setAttribute('role', 'status')
    const controls = node('div', 'reasonControls')
    const mic = node('button', 'ghost mic')
    const check = node('button', 'solid check', 'Check answer')
    const compare = node('button', 'ghost alternative', 'Self-check · unscored')
    const settings = node('button')
    settings.id = 'examinerSettings'
    const privacy = node('span', '', examinerPrivacy())
    privacy.id = 'examinerPrivacy'
    const result = node('div', 'reasonResult')
    result.setAttribute('aria-live', 'polite')

    box.append(node('div', 'question', teach), draft, status)
    if (bridge) {
      settings.textContent = (window.examinerLabel || 'On this Mac') + ' · Settings'
      settings.onclick = () => send('examSettings')
      const note = node('div', 'summary privacy')
      note.append(settings, privacy)
      box.append(note)
      controls.append(mic, check)
    }
    controls.append(compare)
    box.append(controls, result)
    element.replaceChildren(box)

    function feedback() {
      result.replaceChildren()
      if (r.findings) {
        const gap = r.findings.findIndex((f) => !f.met)
        const label = r.first === null || r.attempts > 1 ? 'Practice' : 'First try'
        const heading = gap < 0 ? 'Reasoning explained' : 'One point to revisit'
        const card = node('div', gap < 0 ? 'coach' : 'coach retry')
        card.append(node('b', '', label + ' · ' + heading))
        if (gap >= 0) {
          const f = r.findings[gap]
          if (f.reason) card.append(node('div', '', f.reason))
          card.append(node('strong', '', f.followUp || criteria[gap]))
          card.append(node('div', '', 'Revise your explanation and try again.'))
        } else {
          card.append(node('div', '', r.findings[0].reason || criteria[0]))
        }
        const previous = node('details')
        previous.append(node('summary', '', 'Answer checked'), node('div', '', r.answer))
        card.append(previous)
        result.append(card)
      }
      if (r.selfChecked) {
        const card = node('div', 'coach')
        card.append(node('b', '', 'Self-check · unscored'), node('div', '', 'Which points did you explain?'))
        const list = node('ul')
        for (const criterion of criteria) list.append(node('li', '', criterion))
        card.append(list)
        result.append(card)
      }
    }

    function ready(message = '', error = false) {
      draft.disabled = settings.disabled = false
      mic.className = 'ghost mic'
      mic.textContent = draft.value.trim() ? 'Add recording' : 'Record · 2 min'
      mic.onclick = () => recordAnswer(reply)
      mic.disabled = draft.value.length >= draft.maxLength
      const answer = draft.value.trim()
      compare.disabled = !answer || !!r.selfChecked
      check.disabled = !answer || answer === r.answer || answer.length > draft.maxLength
      status.className = error ? 'summary error' : 'summary'
      status.textContent = answer.length > draft.maxLength
        ? 'Shorten your explanation to 2,400 characters before grading.'
        : message
    }

    function reply(kind, value) {
      if (kind === 'text') {
        draft.value = r.draft = (draft.value + ' ' + value).trim()
        ready('Edit the transcript before checking your answer.')
      } else if (kind === 'graded') {
        if (
          !Array.isArray(value) ||
          value.length !== criteria.length ||
          !value.length ||
          !value.every((f) => typeof f?.met === 'boolean')
        ) {
          return ready('Incomplete feedback. Try again or use self-check.', true)
        }
        // A prior reveal sets first to null permanently, even after a successful practice attempt.
        if (!('first' in r)) r.first = value.every((f) => f.met)
        r.completed = true
        r.attempts = (r.attempts || 0) + 1
        r.answer = draft.value.trim()
        r.findings = value
        ready()
        feedback()
      } else {
        // The native examiner's offline alternative in a chapter test is a separate exercise.
        return ready(value.replaceAll('the offline case', 'self-check'), true)
      }
      changed()
    }

    draft.oninput = () => {
      r.draft = draft.value
      ready()
      changed(true)
    }
    check.onclick = () => {
      if (!oralBusy && bridge && !check.disabled) requestAssessment(teach, criteria, draft.value.trim(), reply)
    }
    compare.onclick = () => {
      if (oralBusy || compare.disabled) return
      stopSpeech()
      if (!('first' in r)) r.first = null
      r.completed = r.selfChecked = true
      ready()
      feedback()
      changed()
    }
    ready()
    feedback()
    return () => {
      if (oralReply === reply) cancelOral()
    }
  }

  return { mount }
})()
