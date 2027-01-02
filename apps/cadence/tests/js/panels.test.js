// The dialog around everything else: its keys, its name, where the keyboard is, the focus timer, pages and
// figures.
//   node tests/js/panels.test.js EDITION_FOLDER
const vm = require('node:vm')

// load-edition.js ignores keys and timers. Keep them for these checks.
let keydown = []
const createContext = vm.createContext
vm.createContext = (globals) => {
  keydown = []
  globals.document.addEventListener = (type, listener) => type === 'keydown' && keydown.push(listener)
  globals.timers = []
  globals.setTimeout = (run, ms) => globals.timers.push({ run, ms })
  return createContext(globals)
}
const { loadEdition } = require('./load-edition')
const folder = process.argv[2]

// Each check gets a fresh page. Saved progress goes through JSON, as it does in the app.
async function check(name, code, state) {
  try {
    const { run } = loadEdition(folder, state && structuredClone(state))
    const press = (key, { on = null, ...more } = {}) => {
      let stopped = false
      // `on` is the kind of element that has the focus.
      const target = { matches: (kinds) => !!on && kinds.split(',').some((kind) => kind.startsWith(on)), closest: (kinds) => (on && kinds.split(',').includes(on) ? {} : null) }
      for (const listener of keydown) listener({ key, target, preventDefault: () => (stopped = true), stopPropagation() {}, ...more })
      return stopped
    }
    run(`
      const shown = () => $('panel').innerHTML + ($('panel').innerHTML.includes('id="found"') ? $('found').innerHTML : '')
      const words = () => shown().replace(/<[^>]+>/g, ' ').replace(/\\s+/g, ' ')
      const same = (a, b, ...message) => assert.equal(JSON.stringify(a), JSON.stringify(b), ...message)
      // The buttons and choices of a panel, as objects that act like the real ones.
      const parts = (selector, html = $('panel').innerHTML) => [...html.matchAll(/<(button|select)([^>]*)>/g)].map(([, tag, rest]) => {
        const value = (name) => rest.match(new RegExp(name + '="([^"]*)"'))?.[1] ?? null
        const control = {
          tag, names: (value('class') || '').split(' '), disabled: / disabled/.test(rest), getAttribute: value,
          matches: (kinds) => kinds.split(',').some((kind) => kind.startsWith(tag) && !(kind.includes(':not(.answer)') && control.names.includes('answer')) ),
          click() { if (!control.disabled) (0, eval)(value('onclick')) },
          focus() { focused = control },
        }
        return control
      }).filter((control) => selector.startsWith('.') ? control.names.includes(selector.slice(1)) : control.matches(selector))
      let focused = null, title = null
      const heading = { style: {}, focus() { focused = 'title' } }
      const picture = { large: false, classList: { toggle: () => (picture.large = !picture.large) } }
      $('panel').querySelectorAll = (selector) => parts(selector)
      $('panel').querySelector = (selector) =>
        selector === '.label' ? heading : selector === '.pdfpage,.gallery' ? picture : (parts(selector)[0] ?? null)
      $('panel').contains = (element) => !!element
      dlg.setAttribute = (name, value) => name === 'aria-label' && (title = value)
      $('found').querySelectorAll = () => parts('button', $('found').innerHTML)
      const button = (label) => shown().match(new RegExp('onclick="([^"]+)"[^>]*>' + label))?.[1]
      const click = (label) => {
        assert.ok(button(label), 'no button ' + label)
        ;(0, eval)(button(label))
      }
      const saves = () => sent.filter((message) => message.op === 'save').length
      // Two figures, on pages 1 and 2. The page of the sample book itself has only one.
      const figures = () => {
        for (const i of [1, 3]) Object.assign(A[i], { focus: 'Look here', title: 'Figure ' + i, crops: [[A[i].p, 0]] })
        stopIds.splice(0, stopIds.length, 1, 3)
      }
    `)
    await run('(async (press) => {' + code + '})')(press)
    console.log('PASS ' + name)
  } catch (error) {
    console.error('FAIL ' + name + '\n' + error.stack)
    process.exitCode = 1
  }
}

const isCode = loadEdition(folder).run('!!book.code')

async function main() {
  // ---- The focus timer

  await check(
    'the focus timer ends where you are, and never in the middle of a recording',
    `
    const over = () => timers.findLast(({ ms }) => ms === 1200000).run()
    const message = () => $('toast').textContent
    let toggled = 0
    lessonToggle = () => toggled++

    setTimer(20)
    $('toast').textContent = ''
    help()
    over()
    assert.match(message(), /^Focus time complete/, 'a panel is open')
    assert.equal(alarm, 0)

    setTimer(20)
    L.play = { playing: true, wait: false }
    over()
    assert.equal(toggled, 1, 'the lesson plays on')
    setTimer(20)
    L.play = { playing: true, wait: true }
    over()
    assert.equal(toggled, 1, 'a lesson that waits for an answer would move on')
    L.play = null

    // An answer that is being recorded.
    for (const end of [(token) => oralEvent(token, 'text', 'my words'), () => closePanel()]) {
      setTimer(20)
      S.tests[1] = [{ ok: true }, { ok: true }, { ok: true }]
      document.querySelector = () => ({ lastChild: {}, classList: { add() {} } })
      test(1)
      recordAnswer()
      const { token } = sent.at(-1)
      $('toast').textContent = ''
      over()
      assert.ok(oralBusy, 'the recording was cut off')
      assert.equal(message(), '')
      end(token)
      assert.match(message(), /^Focus time complete/, 'nobody is told')
      closePanel()
    }

    // A new timer is a new sitting.
    setTimer(20)
    $('toast').textContent = ''
    closePanel()
    assert.equal(message(), '')
  `,
  )
  await check(
    'setting the timer while listening does not end the listening',
    `
    start()
    assert.ok(playing)
    timerMenu()
    assert.ok(!playing)
    setTimer(20)
    assert.ok(playing, 'the sitting begins in silence')
    timerMenu()
    setTimer(0)
    assert.ok(playing)
    pause()
    timerMenu()
    setTimer(20)
    assert.ok(!playing, 'it was not playing before')
  `,
  )

  // ---- Keys

  await check(
    'Space presses the button with the focus, and plays everywhere else',
    `
    const place = S.i
    for (const on of ['button', 'summary', 'a']) {
      assert.ok(!press(' ', { on }), on + ' never gets its key')
      same([S.i, playing], [place, false])
    }
    assert.ok(press(' '))
    assert.ok(playing)
  `,
  )
  await check(
    'letters work with Caps Lock on',
    `
    press('B')
    assert.ok(S.marks[S.i])
    press('b')
    assert.ok(!S.marks[S.i])
    press('R')
    assert.ok(playing)
  `,
  )

  // ---- The dialog

  await check(
    'the dialog has a name, and the keyboard goes on where it was',
    `
    const go = (selector) => {
      document.activeElement = focused = parts(selector)[0]
      document.activeElement.click()
    }
    settings()
    assert.equal(title, 'Playback')
    const faster = parts('button').find((b) => b.getAttribute('onclick').includes('S.rate=1.4'))
    document.activeElement = faster
    faster.click()
    assert.equal(focused.getAttribute('onclick'), faster.getAttribute('onclick'), 'the speed is lost')
    timerMenu()
    assert.equal(focused, 'title', 'another panel begins at its top')
    assert.equal(title, 'Focus timer')

    // The same place in the next case is another answer. Return would choose it without reading.
    S.tests[1] = [{ ok: true }, { ok: true }, { ok: true }]
    test(1)
    showCase()
    focused = null
    document.activeElement = parts('.choiceCase')[caseSteps()[0].correct]
    chooseCase(caseSteps()[0].correct)
    assert.equal(focused, 'title')
    closePanel()

    // A dialog that opens takes the focus by itself.
    focused = null
    document.activeElement = null
    help()
    assert.equal(focused, null)
  `,
  )

  await check(
    'the settings say whether a Mac voice only stands in for Heart',
    `
    S.voice = 'heart'
    fallback()
    settings()
    assert.match(words(), /A Mac voice reads until Heart is ready\\. Retry Heart/)
    fallback() // it fails once more before it was ready
    settings()
    assert.match(words(), /Mac voice is active for this session\\. Retry Heart/)
  `,
  )

  // ---- Pages and figures

  if (!isCode) {
    await check(
      'the arrow keys turn pages and figures, and do nothing where there are none',
      `
      figures()
      regions = {}
      page(1)
      press('ArrowRight')
      assert.equal(pageNo, 2)
      press('ArrowLeft')
      assert.equal(pageNo, 1)
      assert.match(shown(), /aria-label="Next page"[^>]* onclick="page\\(pageNo\\+1,returnPage\\)"/)

      preview(1)
      press('ArrowRight')
      assert.equal(title, 'Visual preview · p. 2')
      press('ArrowRight')
      assert.equal(title, 'Visual preview · p. 2', 'this was the last one')
      assert.ok(parts('.turnOn')[0].disabled)
      press('ArrowLeft')
      assert.equal(title, 'Visual preview · p. 1')
      assert.ok(parts('.turnBack')[0].disabled)
      click('Full page')
      assert.equal(title, 'Original PDF · 1 of 2')
      click('‹ Back')
      assert.equal(title, 'Visual preview · p. 1')

      A[S.i].excerpt = 'An example'
      readExample()
      const before = shown()
      press('ArrowRight')
      assert.equal(shown(), before)
    `,
    )
    await check(
      'a page and a figure are enlarged with a button, which says what it does',
      `
      figures()
      regions = { 1: [0.1, 0.2, 0.9, 0.6, 0.7] }
      for (const open of [() => page(1), () => preview(1)]) {
        open()
        assert.match(shown(), /<button[^>]* id="enlarge" aria-pressed="false" onclick="enlarge\\(\\)">Zoom in/)
        assert.match(shown(), /class="(pdfpage|gallery)[^"]*"[^>]* onclick="enlarge\\(\\)"/, 'a click on the picture does the same')
        picture.large = false
        $('enlarge').setAttribute = function (name, value) { this[name] = value }
        enlarge()
        same([picture.large, $('enlarge')['aria-pressed'], $('enlarge').textContent], [true, 'true', 'Zoom out'])
        enlarge()
        same([picture.large, $('enlarge')['aria-pressed'], $('enlarge').textContent], [false, 'false', 'Zoom in'])
      }
      // The figure alone, as on the main screen, if its outline is known.
      assert.match(shown(), /<svg role="img" aria-label="Figure 1"/)
      preview(3)
      assert.match(shown(), /<img src="pages\\/2.webp"/)
    `,
    )
    await check(
      'a book without visual stops says so, and a chapter without them offers the others',
      `
      regions = {}
      looks(1)
      assert.match(words(), /Browse all visuals/)
      stopIds.splice(0)
      looks()
      assert.doesNotMatch(words(), /Browse all visuals/)
      assert.match(words(), /No visual stops/)
      click('Open page')
      assert.match(title, /^Original PDF/)
    `,
    )
  }
}
main()
