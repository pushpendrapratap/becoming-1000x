// Write lessons with the stand-in tutor (tests/fake_tutor.py), watch one, ask a question, have a
// file explained and then the whole project, all in the real window. run.sh starts this with
// CADENCE_TUTOR=claude, so no account is used and nothing leaves the Mac.
;(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const sendTest = (op, data = {}) => window.webkit.messageHandlers.cadence.postMessage({ op, ...data })
  const report = (value) => sendTest('report', { value })
  const assert = (ok, msg) => {
    if (!ok) throw Error(msg)
    report('PASS ' + msg)
  }
  const until = async (check, what, seconds = 60) => {
    for (let i = 0; i < seconds * 5; i++) {
      if (check()) return
      await wait(200)
    }
    throw Error('timeout: ' + what)
  }
  try {
    await wait(350)
    if (typeof book === 'undefined') {
      sendTest('importFixture', { repository: true })
      for (let i = 0; i < 300; i++) {
        await wait(200)
        const status = document.getElementById('status').innerText
        if (status.includes('Couldn’t')) throw Error(status)
      }
      throw Error('timeout')
    }
    assert(window.tutorLabel === 'Claude' && typeof Scenes === 'object', 'tutor chosen, scripts loaded')
    assert($('stage').innerText.includes('Explore'), 'course still opens')

    // The plan is made by the app without a tutor.
    openLessons()
    await until(() => lessonParts().length > 0, 'plan')
    assert(lessonParts()[0].id === 'c0p1' && lessonParts().length === C.length, 'a lesson per chapter')
    assert($('panel').innerText.includes('fits together'), 'the map is offered first')
    sendTest('snap', { name: 'lesson-list' })
    await wait(350)

    // Write the map and watch it.
    const audio = []
    const original = lessonAudio
    window.lessonAudio = lessonAudio = (lesson, step, kind) => {
      audio.push(lesson + ':' + step)
      original(lesson, step, kind)
    }
    createLessons(['c0p1'])
    assert(L.job && $('panel').innerText.includes('Cancel'), 'progress is shown')
    await until(() => lessonReady('c0p1'), 'map written')
    await until(() => L.play?.id === 'c0p1', 'map opens when ready')
    assert(lessonReady('c0p1').by === 'Claude' && lessonReady('c0p1').checked[0] > 0, 'source was checked')
    const P = L.play
    assert($('lsStage').querySelector('.sc-stage'), 'scene drawn')
    assert($('lsCaption').innerText.length > 10, 'caption shown')
    sendTest('snap', { name: 'lesson-player' })
    await wait(350)

    // A larger page while a lesson is open: the picture is drawn again, and nothing leaves the window.
    const inWindow = (id) => {
      const { left, top, right, bottom } = $(id).getBoundingClientRect()
      return left >= -1 && top >= -1 && right <= innerWidth + 1 && bottom <= innerHeight + 1
    }
    const fills = () => {
      const [stage, host] = [$('lsStage').querySelector('.sc-stage'), $('lsStage')].map((e) => e.getBoundingClientRect())
      return stage.width <= host.width + 1 && stage.height <= host.height + 1 && Math.max(stage.width / host.width, stage.height / host.height) > 0.95 // prettier-ignore
    }
    const before = devicePixelRatio
    for (let i = 0; i < 3; i++) sendTest('zoomIn')
    await until(() => devicePixelRatio > before * 1.3, 'larger page', 5)
    await wait(350)
    assert(fills() && ['lsCaption', 'lsPlay', 'lsMore'].every(inWindow), 'a lesson fits into a page that was made larger')
    sendTest('snap', { name: 'lesson-larger' })
    await wait(350)
    sendTest('actualSize')
    await until(() => devicePixelRatio === before, 'the size from before', 5)
    await wait(350)
    assert(fills(), 'and back')
    await until(() => audio.includes('c0p1:0'), 'neural narration of a lesson step', 90)
    lessonToggle()
    const steps = P.flat.length
    for (let n = 0; n < steps; n++) {
      // A question waits for an answer before it goes on.
      if (P.wait === 'pick') lessonPick(0)
      lessonStep(1)
      await wait(60)
    }
    assert(P.ended || P.n === steps - 1, 'stepped to the end')
    sendTest('snap', { name: 'lesson-end' })
    await wait(350)
    closePanel()
    assert(!L.play && S.lessons.c0p1, 'place saved, player closed')

    assert(lessonReady('c0p1').discoveryGraded, 'new lesson includes a checked transfer problem')
    await Discovery.tutor('c0p1')
    const exercise = L.data.c0p1.discovery
    const choose = n => document.querySelectorAll('#discovery .answer')[n].click()
    choose(0)
    assert($('dcFigure').querySelector('.dv-stage') && $('panel').innerText.includes(exercise.predict.repair),
      'a missed prediction opens a trace and the alternate explanation')
    assert(!$('panel').innerText.includes(exercise.apply.why), 'the new case is still private')
    $('dcSource').click()
    await until(() => $('sourceView')?.querySelector('.anchor'), 'the exercise points to a real line')
    fileBack()
    $('dcLater').click()
    const record = S.discovery.records['g' + lessonReady('c0p1').discoveryId]
    assert($('panel').innerText.includes('Ready tomorrow'), 'tomorrow stays separate from today')
    await Discovery.tutor('c0p1')
    assert($('dcFigure') && !$('panel').innerText.includes(exercise.apply.question), 'no early disclosure')
    $('dcLater').click()
    record.studied-- // Simulate opening the edition the next day.
    Discovery.start()
    assert($('panel').innerText.includes(exercise.apply.question) && !$('dcFigure'), 'cold case before notes')
    choose(2)
    assert(!$('panel').innerText.includes(exercise.apply.why) && $('dcNext').disabled, 'explain before reveal')
    $('draft').value = 'An unrelated insertion moves later lines.'
    $('draft').dispatchEvent(new Event('input'))
    document.querySelector('.alternative').click()
    $('dcNext').click()
    assert($('panel').innerText.includes(exercise.apply.why) && record.reason.first === null,
      'self-check reveals feedback without credit')
    closePanel()

    // A file, explained.
    explainFile(0)
    await until(() => lessonReady('f0'), 'file explained')
    await until(() => L.play?.id === 'f0', 'file lesson opens')
    assert(
      L.play.lesson.scenes.some((scene) => scene.kind === 'code' && scene.code.length),
      'real code copied in',
    )
    closePanel()

    // A question. The lesson arrives a moment before its job has ended, and only one can run.
    await until(() => !L.job, 'the job has ended')
    openLessons()
    askLesson()
    $('lsQuestion').value = '-- where is progress saved?'
    sendQuestion()
    await until(() => lessonReady('q1'), 'question answered')
    assert(lessonReady('q1').question.includes('where is progress saved'), 'question kept with its answer')
    await until(() => L.play?.id === 'q1', 'answer opens')
    closePanel()

    await until(() => !L.job, 'question job ended')
    Discovery.path()
    document.querySelector('[onclick="askLesson(true)"]').click()
    assert(!L.job && $('lsQuestion').value.includes('condition'), 'lab request waits for explicit submission')
    sendQuestion()
    await until(() => L.view === 'discovery' && document.querySelector('.answer'), 'lab starts on prediction')
    const lab = L.data.q2.discovery
    choose(0)
    assert($('panel').innerText.includes(lab.predict.feedback[0]), 'feedback addresses just the selected option')
    Array.from($('dcFigure').querySelectorAll('button')).find(b => b.innerText.includes('What if')).click()
    assert($('dcFigure').innerText.includes(lab.visual.fork.steps[1]), 'changed input exposes the first different step')
    await watchLesson('q2', { paused: true })
    document.querySelector('#lsLinks [onclick*="SourceAudit"]').click()
    assert($('panel').innerText.includes('primary source anchors'), 'lesson coverage uses the imported snapshot')
    closePanel()

    // The files survive a reload of the list.
    L.index = null
    await lessonRefresh()
    assert(['c0p1', 'f0', 'q1'].every(lessonReady), 'lessons are on disk')

    // The whole project: the first chapter opens by itself, and the others follow.
    await until(() => !L.job, 'the question has ended')
    openLessons()
    assert($('panel').innerText.includes('Create walkthrough'), 'a walkthrough is offered')
    walkForm()
    assert($('panel').innerText.includes('sent to Claude'), 'the form says what is sent')
    sendTest('snap', { name: 'walk-form' })
    await wait(350)
    startWalkthrough('essentials')
    await until(() => L.play?.id === 'w0', 'the big picture opens')
    const parts = walk().parts.length
    const box = $('lsStage').querySelectorAll('.sc-stage button[aria-label], .sc-stage [role=button]')
    assert(box.length >= parts, 'every part of the map can be pressed')
    if (!$('lsExact').hidden) throw Error('the exact details start folded')
    walkRead()
    assert(!$('lsExact').hidden && L.play.exact, 'the exact details are read aloud')
    walkRead()
    await until(() => !L.job, 'every chapter written', 120)
    assert(walkChapters().every((chapter) => lessonReady(chapter.id)), 'no chapter is missing')
    lessonStep(1)
    sendTest('snap', { name: 'walk-map' })
    await wait(350)
    walkPart(walk().parts[0].k)
    assert($('panel').innerText.includes('Back to the lesson'), 'the card of a part leads back')
    openLessons()
    assert($('panel').innerText.toLowerCase().includes('part by part'), 'chapters are listed')
    sendTest('snap', { name: 'walk-list' })
    await wait(350)
    walkCoverage()
    assert(walk().read.length === files.length, 'every file is accounted for')
    sendTest('snap', { name: 'walk-coverage' })
    await wait(350)
    closePanel()
    report('TEST COMPLETE')
    sendTest('done')
  } catch (e) {
    report('FAIL ' + e + ' ' + e.stack)
    sendTest('snap', { name: 'lesson-failure' })
    await wait(500)
    sendTest('done')
  }
})()
