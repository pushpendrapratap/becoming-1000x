// Finishing a course: the closing screen, resuming an unfinished test, and speech only on request.
//   node tests/js/completion.test.js EDITION_FOLDER
const { loadEdition } = require('./load-edition')
const { run } = loadEdition(process.argv[2])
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
