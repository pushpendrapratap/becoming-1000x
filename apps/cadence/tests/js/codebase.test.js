// The repository screens: which file is practiced next, what a practice card hides, search inside
// files, the file viewer and its lists.
//   node tests/js/codebase.test.js REPOSITORY_EDITION_FOLDER
const fs = require('node:fs')
const path = require('node:path')
const { loadEdition } = require('./load-edition')
const folder = process.argv[2]

// A made-up file list replaces that of the edition, so that each test says what it is about.
async function check(name, code) {
  try {
    const { run } = loadEdition(folder)
    for (const file of fs.readdirSync(path.join(folder, 'source')))
      run(fs.readFileSync(path.join(folder, 'source', file), 'utf8'))
    run(`
      $('sourceView').querySelector = () => ({ offsetTop: 0 })
      $('fileVerdict').focus = $('sourceView').focus = () => {}
      const use = (made, text = []) => {
        files.splice(0, files.length, ...made.map(([path, more]) =>
          ({ path, size: 1, symbols: [], area: 'Project root', chunk: 0, ...more })))
        namedMap = haystacks = undefined
        areas.splice(0, areas.length, ...new Set(files.map((f) => f.area)))
        chunks.clear()
        chunks.set(0, made.map((_, i) => text[i] ?? 'x'))
        files.forEach((f, i) => (f.size = (text[i] ?? 'x').split('\\n').length))
      }
    `)
    await run('(async () => {' + code + '})')()
    console.log('PASS ' + name)
  } catch (error) {
    console.error('FAIL ' + name + '\n' + error.stack)
    process.exitCode = 1
  }
}

async function main() {
  await check(
    'practice starts with code that matters, not with settings',
    `
    use([
      ['.agents/skill.yaml', { symbols: [] }],
      ['README.md', {}],
      ['app/leaf.py', { symbols: [['leaf', 1]] }],
      ['app/core.py', { symbols: [['core', 1]], users: [2, 4] }],
      ['tests/test_core.py', { symbols: [['test', 1]], users: [1, 2, 3] }],
    ])
    Object.keys(S.seen).forEach((k) => delete S.seen[k])
    matches = files.map((_, i) => [i, 1, ''])
    assert.equal(nextFresh(matches.map(([i]) => i)), 3)
    S.drills[3] = { level: 1, due: today() + 3 }
    assert.equal(nextFresh(matches.map(([i]) => i)), 2)
  `,
  )

  await check(
    'a short name is hidden as a word, not inside other words',
    `
    use([['q.py', { symbols: [['q', 1]] }]], ['def q(queue):\\n    return queue.quit(q)'])
    await practice(0)
    const shown = $('practice').innerHTML.replace(/<[^>]+>/g, '')
    assert.ok(shown.includes('queue.quit(____)'), shown)
    assert.ok(!shown.includes('____ueue'))
  `,
  )

  await check(
    'an older edition does not ask for a type as if it were declared',
    `
    use([['a.cpp', { symbols: [['uint32_t', 1], ['Pool', 2]] }]], ['const uint32_t n = 1;\\nclass Pool {'])
    await practice(0)
    assert.equal(drill.options[0], 'Pool')
  `,
  )

  await check(
    'practicing again before the file is due does not postpone it',
    `
    use([['a.py', { symbols: [['one', 1], ['two', 2]] }]], ['def one():\\ndef two():'])
    delete S.drills[0]
    await practice(0)
    scoreFile(0)
    const first = { ...S.drills[0] }
    await practice(0)
    scoreFile(0)
    assert.equal(S.drills[0].level, first.level)
    assert.equal(S.drills[0].due, first.due)
    assert.equal(S.drills[0].attempts, 2)
    assert.equal(S.drills[0].next, 2)
    await practice(0)
    scoreFile(1)
    assert.equal(S.drills[0].level, 0, 'a wrong answer always counts')
  `,
  )
  await check(
    'a file that is known comes back later each time, like the questions of a test',
    `
    use([['a.py', { symbols: [['one', 1], ['two', 2]] }]], ['def one():\\ndef two():'])
    delete S.drills[0]
    const days = []
    for (let i = 0; i < 4; i++) {
      if (i) S.drills[0].due = today()
      await practice(0)
      scoreFile(0)
      days.push(S.drills[0].due - today())
    }
    assert.equal(days.join(), '3,7,16,35')
  `,
  )

  await check(
    'search finds text inside files and survives opening one of them',
    `
    use([['a.py', {}], ['b.py', {}]], ['x = 1', 'y = 2\\nraise Error("Queue is FULL")'])
    $('find').value = 'queue is full'
    $('area').value = '-1'
    filterFiles()
    assert.ok($('results').innerHTML.includes('Search inside files'))
    await searchInside()
    assert.ok($('inside').innerHTML.includes('b.py · L2'), $('inside').innerHTML)
    assert.ok($('inside').innerHTML.includes('1 matches'))
    filterFiles()
    assert.ok($('results').innerHTML.includes('b.py · L2'), 'kept when the list is drawn again')
    $('find').value = 'other words'
    filterFiles()
    assert.ok(!$('results').innerHTML.includes('b.py · L2'))
  `,
  )

  await check(
    'code is coloured, and a line of any length stays short',
    `
    const colour = colouring('a.py')
    const html = listing(['return "<b>"  # done', 'x'.repeat(5000)], 1, 1, false, colour)
    assert.ok(html.includes('<span class="cb-word">return</span>'), html.slice(0, 300))
    assert.ok(html.includes('<span class="cb-string">&quot;&lt;b&gt;&quot;</span>'))
    assert.ok(html.includes('<span class="cb-comment"># done</span>'))
    assert.ok(html.length < 3000)
    assert.ok(!listing(['for all'], 1, 1, false, colouring('a.md')).includes('cb-'))
  `,
  )

  await check(
    'a listing that begins inside a long string has the colours of the whole file',
    `
    const text = ['def f():', '  """Says', '  return nothing', '  """', '  return 1', '', 'def g():'].join('\\n')
    use([['a.py', { symbols: [['g', 7]] }]], [text])
    const code = '<span class="cb-word">return</span> <span class="cb-number">1</span>'
    await practice(0) // from line 4, the end of the string
    assert.ok($('practice').innerHTML.includes(code), $('practice').innerHTML)
    scoreFile(0)
    assert.ok($('panel').innerHTML.includes(code))
    // A stop of the tour came with the book. Its colours are put right once the file is there.
    const box = { isConnected: true }, asked = text.split('\\n').slice(3)
    $('stage').querySelector = () => box
    await recolour((colour) => listing(asked, 4, 5, false, colour), 0, 4)
    assert.ok(box.outerHTML.includes(code))
    delete box.outerHTML
    await recolour((colour) => listing(asked.slice(1), 5, 5, false, colour), 0, 5)
    assert.equal(box.outerHTML, undefined, 'and left alone when they are right')
  `,
  )

  await check(
    'moving within a file does not draw the panel again',
    `
    use([['a.py', {}]], [Array.from({ length: 400 }, (_, i) => 'line' + (i + 1)).join('\\n')])
    await viewFile(0, 1)
    const drawn = $('panel').innerHTML
    goLine(200, true)
    assert.equal($('panel').innerHTML, drawn)
    assert.equal($('lineNumber').value, 200)
    assert.ok($('sourceView').innerHTML.includes('line200'))
  `,
  )

  await check(
    'a name declared everywhere is listed nearest first and not all at once',
    `
    use(
      Array.from({ length: 80 }, (_, i) => ['f' + String(i).padStart(2, '0') + '.py',
        { symbols: [['run', 1]], area: i > 70 ? 'near' : 'far', imports: i === 75 ? [79] : undefined }]),
    )
    await viewFile(75)
    definitions('run')
    let html = $('panel').innerHTML
    const order = [...html.matchAll(/f(\\d\\d)\\.py/g)].map((m) => +m[1])
    assert.deepEqual(order.slice(0, 3), [75, 79, 71])
    assert.equal(order.length, 30)
    assert.ok(html.includes('Show all 80'))
    showAll()
    assert.equal([...$('panel').innerHTML.matchAll(/f\\d\\d\\.py/g)].length, 80)
  `,
  )

  await check(
    'a damaged repository is not said to be repaired by a PDF, and nothing says that its progress is safe in the Trash',
    `
    for (const file of ['book.js', 'pages.js', 'tests.js', 'rubrics.js']) {
      const html = incompleteText(file)
      assert.ok(html.includes(file))
      assert.match(html, /backup.*import the repository again.*progress.*in that folder too.*showProgress/)
      assert.doesNotMatch(html, /PDF|'import'/)
    }
  `,
  )
}
main()
