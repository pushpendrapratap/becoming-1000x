// Sharing a passage with another app, and returning to it from the link.
//   node tests/js/shared-moments.test.js EDITION_FOLDER
const { loadEdition } = require('./load-edition')
const { run } = loadEdition(process.argv[2])
run(`
  const shared = () => sent.filter((message) => message.op === 'shareMoment')
  jump(2)
  shareMoment()
  const note = shared()[0]
  assert.equal(note.segment, A[2].id)
  assert.equal(note.position, 2)

  jump(5)
  openMoment(2, 'stale', '') // The passage changed since the link was made: stay put.
  assert.equal(S.i, 5)
  openMoment(note.position, note.segment, '')
  assert.equal(S.i, 2)

  if (book.code) {
    assert(note.location.includes('snapshot'))
    showing = { i: 0, n: 1, lines: ['first', 'second'] }
    dlg.open = true
    shareMoment()
    assert.equal(shared()[1].suffix, '/file/0/1')
    assert(shared()[1].text.includes('first'))
  } else {
    page(pageCount)
    $('panel').querySelector = () => true
    shareMoment()
    assert.equal(shared()[1].suffix, '/pdf/' + pageCount)
    closePanel()
    openMoment(2, note.segment, shared()[1].suffix)
    assert.equal(pageNo, pageCount)
  }
`)
console.log('PASS share, link, stale link rejected, return')
