// Finishing a course: the closing screen, resuming an unfinished test, and speech only on request.
//   node tests/js/completion.test.js EDITION_FOLDER
const { loadEdition } = require('./load-edition')
const { run } = loadEdition(process.argv[2])
if (!run('book.code')) loadEdition(process.argv[2]).run(`
  {
    const i = A.findIndex(x => x.focus)
    const old = A[i], original = JSON.stringify(A), state = JSON.stringify(S)
    const track = { i, source: old.id, p: old.p, id: '0123456789abcdef12',
      t: 'The slope doubles.', excerpt: 'a < b', image: true }
    const data = { count: A.length, tracks: [track] }
    assert.throws(() => installListening({ ...data, tracks: [{ ...track, source: 'wrong' }] }))
    assert.throws(() => installListening({ ...data, tracks: [track, track] }))
    installListening(data)
    assert.equal(JSON.stringify(A), original)
    assert.equal(JSON.stringify(S), state)
    jump(i)
    assert.match($('stage').innerHTML, /Read example/)
    readExample()
    assert.match($('panel').innerHTML, /a &lt; b/)
    assert.equal(sent.filter(m => m.op === 'speak').at(-1).t, track.excerpt)
    closePanel()
    assert.equal(pageReading(old.p), track.t)
    book.problems = ['Some text is unreadable on page ' + old.p + '.']
    showProblems()
    assert.match($('panel').innerHTML, /spoken description/)
    closePanel()
    S.voice = 'system'
    restart()
    assert.equal(sent.filter(m => m.op === 'speak').at(-1).t, track.t)
    spoken(gen)
    assert.equal(S.wait, true)
    assert.equal(S.i, i)
    assert.ok(!S.seen[i])
    S.voice = 'heart'
    S.at = 3
    delete S.recording // saved by the reader before any alternate track existed
    start()
    assert.equal(sent.filter(m => m.op === 'warm').at(-1).ids[0], i)
    restart()
    const request = sent.filter(m => m.op === 'warm').at(-1)
    assert.equal(request.ids[0], A.length)
    assert.equal(request.keys[0], track.id)
    ready(i)
    assert.ok(loading)
    au.play = () => Promise.resolve()
    ready(A.length)
    assert.equal(au.src, 'audio/' + track.id + '.wav')
    au.currentTime = 4
    pause()
    start()
    assert.equal(au.currentTime, 4)
    assert.equal(au.src, 'audio/' + track.id + '.wav')
    assert.equal(JSON.stringify(A), original)
    quiet()
    sent.length = 0
  }
`)
run(`
  const finished = book.code ? /Guided tour complete/ : /Book complete/
  const spoken = () => sent.filter((message) => message.op === 'speak').map((message) => message.t)
  S.i = A.length - 1
  S.wait = true
  A.forEach((_, i) => (S.seen[i] = true))
  tests.slice(1).forEach((questions, i) => (S.tests[i + 1] = questions.map(() => ({ ok: true }))))
  draw()
  assert.match($('stage').innerHTML, finished)
  toggle()
  assert.match($('panel').innerHTML, finished)
  assert.doesNotMatch($('panel').innerHTML, /Continue listening/)
  closePanel()

  // One answer missing from the final test: resume at exactly that question.
  S.tests[finalTest].pop()
  toggle()
  assert.equal(session.index, 3)
  assert.equal(session.ch, finalTest)
  assert.equal(spoken().length, 0)
  deferOral()
  closePanel()
  assert.match($('stage').innerHTML, finished)

  // One passage not heard: no longer complete.
  delete S.seen[1]
  draw()
  assert.doesNotMatch($('stage').innerHTML, finished)

  // The last chapter's test was taken early, from the sidebar. Reaching it finishes the course.
  const lastStop = A.findLastIndex((passage) => passage.quiz)
  S.seen[1] = true
  delete S.seen[lastStop]
  S.i = lastStop
  openTest()
  assert.ok(S.seen[lastStop])
  draw()
  assert.match($('stage').innerHTML, finished)
  closePanel()

  // An import covers the recording controls, so it stops a recording. Its later progress messages
  // do not, because by then another answer may be under way.
  const cancelled = () => sent.filter((message) => message.op === 'cancelOral').length
  const find = document.getElementById
  document.getElementById = (id) =>
    id === 'importStatus' && !find('panel').innerHTML.includes(id) ? null : find(id)
  for (const status of ['Opening PDF…', 'Reading page 5']) {
    oralBusy = true
    importing(status)
    assert.equal(cancelled(), 1, status)
  }
  oralBusy = false
  document.getElementById = find
  closePanel()

  // Questions are read aloud only when the learner asks.
  S.tests[1] = []
  S.i = A.findIndex((passage) => passage.quiz)
  start()
  assert.equal(spoken().length, 0)
  const hear = $('panel').innerHTML.match(/onclick="(sayText[^"]+)"/)[1]
  assert.equal(hear, 'sayText(session.script)')
  sayText(session.script)
  assert.deepEqual([...spoken()], [session.script])
  answer(1)
  assert.equal(spoken().length, 1)
`)
console.log('PASS completion, resume and opt-in speech')
