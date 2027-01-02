// Listening: which recordings are asked for and when, and what happens when one is late, broken, paused,
// interrupted or finished. Timers, the clock and the audio element are moved by hand.
//   node tests/js/listening.test.js EDITION_FOLDER
const vm = require('node:vm')
const { loadEdition } = require('./load-edition')
const folder = process.argv[2]

/** An audio element that does what WebKit's does: a new src starts at 0, and the natural end is a pause first. */
function fakeAudio(au) {
  let src = ''
  Object.assign(au, { currentTime: 0, duration: 8, paused: true, ended: false, error: null, loads: [], starts: [] })
  au.broken = () => false // whether a file will not play
  au.getAttribute = () => src
  Object.defineProperty(au, 'src', {
    get: () => src,
    set(file) {
      src = file
      au.loads.push(file)
      Object.assign(au, { currentTime: 0, paused: true, ended: false, error: null, playbackRate: au.defaultPlaybackRate })
    },
  })
  au.play = () => {
    if (au.broken(src)) return Promise.reject(Object.assign(Error('no'), { name: 'NotSupportedError' }))
    Object.assign(au, { paused: false, ended: false })
    au.starts.push(src)
    return Promise.resolve()
  }
  au.pause = () => {
    if (au.paused) return
    au.paused = true
    au.onpause?.()
  }
  au.hear = (second) => {
    au.currentTime = second
    au.ontimeupdate?.()
  }
  au.end = () => {
    Object.assign(au, { currentTime: au.duration, paused: true, ended: true })
    au.ontimeupdate?.()
    au.onpause?.()
    au.onended?.()
  }
}

// load-edition.js has timers that never fire and no listeners. These do, when the test says so.
let clock, timers, listeners, extra
const createContext = vm.createContext
vm.createContext = (globals) => {
  clock = 0
  timers = []
  listeners = {}
  let last = 0
  const start = Date.now()
  globals.setTimeout = (callback, ms = 0) => {
    timers.push({ id: ++last, at: clock + ms, callback })
    return last
  }
  globals.clearTimeout = (id) => (timers = timers.filter((timer) => timer.id !== id))
  globals.Date = class extends Date {
    constructor(...args) {
      super(...(args.length ? args : [start + clock]))
    }
    static now() {
      return start + clock
    }
  }
  globals.document.addEventListener = globals.addEventListener = (type, listener) =>
    (listeners[type] ??= []).push(listener)
  fakeAudio(globals.document.getElementById('audio'))
  Object.assign(globals, extra)
  return createContext(globals)
}
/** Let `ms` pass, firing what is due on the way, with promises settled in between. */
async function pass(ms) {
  const end = clock + ms
  for (;;) {
    await new Promise(setImmediate)
    const next = timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0]
    if (!next) break
    clock = next.at
    timers = timers.filter((timer) => timer !== next)
    next.callback()
  }
  clock = end
}
const emit = (type) => (listeners[type] || []).forEach((listener) => listener({ type }))

// Each check gets a fresh page with three ordinary passages in a row, which begin at `first`.
async function check(name, code, globals) {
  try {
    extra = { pass, emit, ...globals }
    const { run } = loadEdition(folder)
    run(`
      // A visual stop asks for regions.js, the places of the figures. Here it never arrives.
      document.createElement = () => ({})
      document.head = { append() {} }
      const ops = (op) => Array.from(sent.filter((message) => message.op === op))
      const last = (op) => ops(op).at(-1)
      const same = (a, b, message = 'the same') => assert.equal(JSON.stringify(a), JSON.stringify(b), message)
      // The samples are small, so some of these are stops. Here they are ordinary until a check says otherwise.
      const first = A.findIndex((_, i) => i && [0, 1, 2].every((n) => A[i + n] && !A[i + n].quiz) && dayOf(i) === dayOf(i + 2))
      for (const n of [0, 1, 2]) {
        delete A[first + n].focus
        Object.assign(A[first + n], { t: 'Sentence number ' + n + ' ends here.', sec: 'One', ch: A[first].ch })
      }
      const stopAt = (i) => Object.assign(A[i], { focus: 'Look at it.', title: 'A figure', options: ['a', 'b', 'c'] })
      const file = (i, kind = 'wav') => 'audio/' + A[i].id + '.' + kind
      const go = () => {
        jump(first)
        sent.length = 0
        start()
      }
    `)
    await run('(async () => {' + code + '})')()
    console.log('PASS ' + name)
  } catch (error) {
    console.error('FAIL ' + name + '\n' + error.stack)
    process.exitCode = 1
  }
}

/** For a check with a lesson. An old index.html does not name lesson.js, and only a browser adds it then. */
const checkLesson = (name, code) => loadEdition(folder).run('typeof L') === 'object' && check(name, code)

async function main() {
  // ---- What is asked for
  await check(
    'recordings are prepared past a stop, and during a chapter test for the next chapter',
    `
    stopAt(first)
    go()
    const asked = last('warm')
    same(asked.ids.slice(0, 3), [first, first + 1, first + 2], 'what comes after the stop is prepared while you look')
    same(asked.keys, asked.ids.map((i) => A[i].id))

    const quiz = A.findIndex((q, i) => q.quiz && A[i + 1])
    if (quiz < 0) return // a repository so small that it has one chapter
    jump(quiz - 1, true)
    same(last('warm').ids, [quiz - 1], 'the passage that opens a test is never read')
    sent.length = 0
    jump(quiz)
    toggle()
    assert.ok(dlg.open, 'the test is open')
    assert.equal(last('warm').ids[0], quiz + 1, 'the next chapter is prepared during the test')
    assert.ok(last('warm').ids.length <= 8, 'the app ignores longer lists')
  `,
  )
  await check(
    'a recording is played in the format that the app names',
    `
    go()
    assert.ok(loading)
    ready(first, 'm4a')
    assert.equal(au.src, file(first, 'm4a'))
    ready(first + 1) // an app from before M4A names none
    au.end()
    await pass(1000)
    assert.equal(au.src, file(first + 1))
  `,
  )
  await check(
    'a paused recording goes on in place instead of being loaded again',
    `
    ready(first, 'm4a')
    go()
    au.hear(3.25)
    au.currentTime = 3.3 // the voice gets a little further than the last report
    pause()
    assert.equal(S.at, 3.3)
    toggle()
    assert.equal(au.loads.length, 1, 'the file stayed in the audio element')
    assert.equal(au.currentTime, 3.3)
    assert.ok(!au.paused)
    restart()
    assert.equal(au.currentTime, 0, 'Replay begins again')
    assert.equal(au.loads.length, 1)
  `,
  )
  await check(
    'another speed is heard at once, also in the middle of a passage',
    `
    ready(first)
    go()
    assert.equal(au.playbackRate, S.rate)
    S.rate = 2
    au.hear(1)
    assert.equal(au.playbackRate, 2)
  `,
  )

  // ---- The breath between two passages
  await check(
    'passages are separated by a breath, longer where the section changes',
    `
    S.rate = 1
    for (const n of [0, 1, 2]) ready(first + n)
    go()
    au.end()
    assert.equal(S.i, first + 1, 'the page moves on at once')
    assert.ok(playing, 'and still shows Pause')
    assert.equal(au.starts.length, 1)
    await pass(250)
    assert.equal(au.starts.length, 1, 'silence')
    await pass(100)
    assert.equal(au.starts.length, 2)
    A[first + 2].sec = 'Two'
    au.end()
    await pass(700)
    assert.equal(au.starts.length, 2, 'a new section takes longer')
    await pass(200)
    assert.equal(au.starts.length, 3)

    // At twice the speed the breath is half as long.
    S.rate = 2
    jump(first, true)
    au.end()
    await pass(160)
    assert.equal(au.starts.length, 5)

    // A long sentence can be split over two passages. Nobody breathes in the middle of it.
    A[first].t = 'This sentence goes on,'
    A[first + 1].t = 'and ends here.'
    jump(first, true)
    au.end()
    assert.equal(au.starts.length, 7)
  `,
  )
  await check(
    'pausing, moving on and another window end the breath',
    `
    for (const n of [0, 1, 2]) ready(first + n)
    for (const stop of [() => toggle(), () => pause(), () => quietForOtherWindow(), () => week(), () => jump(first + 2)]) {
      jump(first, true)
      au.end()
      const starts = au.starts.length
      stop()
      assert.ok(!playing, 'paused by ' + stop)
      await pass(5000)
      assert.equal(au.starts.length, starts, 'nothing starts later: ' + stop)
      if (dlg.open) closePanel()
    }
    // Continue at a stop is a wish to go on now.
    stopAt(first)
    jump(first, true)
    au.end()
    await pass(1000)
    assert.ok(!playing && S.wait && S.i === first, 'a stop waits')
    const starts = au.starts.length
    toggle()
    assert.equal(S.i, first + 1)
    assert.equal(au.starts.length, starts + 1)
  `,
  )

  // ---- Waiting for a recording
  await check(
    'pausing or moving on while a recording is prepared',
    `
    jump(first)
    S.at = 4
    toggle()
    assert.ok(loading)
    toggle()
    assert.ok(!playing && !loading)
    ready(first)
    await pass(60000)
    assert.equal(au.starts.length, 0, 'a recording that arrives after Pause stays silent')
    assert.equal(ops('speak').length, 0, 'and no other voice takes over')
    toggle()
    assert.equal(au.starts.length, 1, 'it is there at once when asked for')
    assert.equal(au.currentTime, 4, 'at the saved place')

    jump(first + 1, true)
    ready(first + 2)
    ready(first)
    assert.equal(au.starts.length, 1, 'only the passage that is waited for starts')
    quietForOtherWindow()
    ready(first + 1)
    await pass(60000)
    assert.equal(au.starts.length, 1, 'another window speaks')

    jump(0, true)
    assert.ok(loading)
    week()
    ready(0)
    await pass(60000)
    assert.equal(au.starts.length, 1, 'a panel is open')
    assert.equal(ops('speak').length, 0)
  `,
  )
  await check(
    'a request that got lost is repeated, and Heart takes over again when it was only late',
    `
    go()
    await pass(3500)
    assert.equal($('voiceOffer').hidden, false)
    assert.equal(ops('warm').length, 1)
    await pass(9000)
    assert.equal(ops('warm').length, 2, 'the voice worker may have ended just then')
    same(ops('warm')[1], ops('warm')[0])
    await pass(30000)
    assert.equal(last('speak').t, A[first].t, 'a Mac voice reads what was waited for')
    assert.equal($('voiceOffer').hidden, true)
    assert.equal(S.voice, 'heart', 'the preference is kept')
    assert.ok(ops('warm').length > 2, 'Heart is still asked for')

    ready(first)
    ready(first + 1)
    assert.equal(au.starts.length, 0, 'the Mac voice finishes its passage')
    spoken(gen)
    await pass(1000)
    same(au.starts, [file(first + 1)], 'the next one is read by Heart')
    assert.equal(ops('speak').length, 1)
  `,
  )
  await check(
    'while a Mac voice stands in, Heart still plays what exists, and a lesson can say that it works again',
    `
    ready(first + 1)
    go()
    await pass(41000)
    assert.equal(last('speak').t, A[first].t)
    spoken(gen)
    await pass(1000)
    same(au.starts, [file(first + 1)])
    au.end()
    await pass(1000)
    assert.equal(last('speak').t, A[first + 2].t)
    assert.ok(!loading, 'without another wait')

    heartWorks() // lesson.js got a recording
    jump(first, true)
    assert.ok(loading)
    assert.equal(voiceNow(), 'heart')
  `,
  )
  await check(
    'a Mac narrator chosen while Heart is late reads everything, also what Heart has recorded',
    `
    ready(first)
    go()
    au.end()
    await pass(42000)
    assert.equal(last('speak').t, A[first + 1].t, 'a Mac voice stands in')
    settings()
    const choose = $('panel').innerHTML.match(/<select[^>]*onchange="(sessionVoice[^"]+)"/)[1]
    ;(0, eval)(choose.replaceAll('this.value', '"sam"').replaceAll('&quot;', '"'))
    closePanel()
    const played = au.starts.length
    jump(first, true)
    await pass(1000)
    same([last('speak').t, last('speak').voice, au.starts.length], [A[first].t, 'sam', played])
  `,
  )
  await check(
    'a voice that does not work is not asked again and again',
    `
    go()
    fallback()
    assert.equal(ops('speak').length, 1)
    let asked = ops('warm').length
    spoken(gen)
    await pass(1000)
    assert.ok(ops('warm').length > asked, 'the next passage tries once more')
    fallback()
    asked = ops('warm').length
    spoken(gen)
    await pass(1000)
    assert.equal(ops('speak').length, 3, 'reading goes on')
    assert.equal(ops('warm').length, asked)

    // The message names a button in the sidebar and one behind it. Press them.
    assert.match($('toast').textContent, /open Audio settings and choose Retry Heart/)
    assert.match($('settings').innerHTML, /Audio settings/)
    settings()
    ;(0, eval)($('panel').innerHTML.match(/onclick="([^"]+)">Retry Heart</)[1])
    closePanel()
    start()
    assert.ok(loading)
    assert.equal(last('warm').ids[0], S.i)
    ready(S.i)
    assert.equal(au.src, file(S.i))
  `,
  )
  await check(
    'the learner’s own choice of the Mac voice lasts for the session',
    `
    go()
    await pass(3500)
    const press = $('voiceOffer').innerHTML.match(/onclick="([^"]+)"/)[1]
    ;(0, eval)(press)
    assert.equal(last('speak').t, A[first].t)
    ready(first)
    ready(first + 1)
    spoken(gen)
    await pass(1000)
    assert.equal(last('speak').t, A[first + 1].t)
    assert.equal(au.starts.length, 0)
  `,
  )

  // ---- Recordings that fail
  await check(
    'one passage that Heart cannot read is read by a Mac voice, and only that one',
    `
    ready(first)
    go()
    unspeakable(first + 1)
    assert.ok(playing && !au.paused, 'what is playing goes on')
    assert.equal(voiceNow(), 'heart')
    ready(first + 2)
    au.end()
    await pass(1000)
    assert.equal(last('speak').t, A[first + 1].t)
    assert.ok(!last('warm').ids.includes(first + 1), 'it is not asked for again')
    spoken(gen)
    await pass(1000)
    assert.equal(au.src, file(first + 2), 'Heart reads on')

    // The same while it is being waited for.
    jump(0, true)
    assert.ok(loading)
    unspeakable(0)
    assert.equal(last('speak').t, A[0].t)
  `,
  )
  await check(
    'nothing but signs is skipped when Heart cannot read it',
    `
    A[first + 1].t = '>–'
    unspeakable(first + 1)
    ready(first)
    ready(first + 2)
    go()
    au.end()
    await pass(2000)
    assert.equal(ops('speak').length, 0)
    assert.equal(S.i, first + 2)
    assert.equal(au.src, file(first + 2))
  `,
  )
  await check(
    'a recording that does not play is asked for again, and then read by a Mac voice',
    `
    // Cadence replaced the large file by a small one while this page was open.
    au.broken = (name) => name.endsWith('.wav')
    ready(first)
    jump(first)
    S.at = 2
    start()
    await pass(10)
    assert.ok(loading, 'the app is asked where the recording is now')
    assert.equal(last('warm').ids[0], first)
    ready(first, 'm4a')
    await pass(10)
    same(au.starts, [file(first, 'm4a')])
    assert.equal(au.currentTime, 2, 'at the same place')

    au.broken = () => true
    jump(first + 1, true)
    ready(first + 1)
    await pass(10)
    ready(first + 1)
    await pass(10)
    assert.equal(last('speak').t, A[first + 1].t)
    assert.equal(voiceNow(), 'heart')
    au.broken = () => false
    ready(first + 2)
    spoken(gen)
    await pass(1000)
    assert.equal(au.src, file(first + 2))
  `,
  )

  // ---- Stopped and started from outside the page
  await check(
    'sleep and the Mac’s own media controls pause and resume the course',
    `
    ready(first)
    go()
    au.hear(2)
    sent.length = 0
    au.pause() // not by this page: the Mac goes to sleep, or a headset is taken off
    await pass(400)
    assert.ok(!playing, 'the page knows that it is silent')
    assert.equal(JSON.parse(last('save').value).at, 2)
    assert.equal(last('playing').active, false)

    au.paused = false // and starts it again
    au.onplay?.()
    await pass(400)
    assert.ok(playing && !au.paused)
    assert.equal(au.currentTime, 2)

    // One press of a media key can reach both this element and the app, in either order.
    au.pause()
    toggle()
    await pass(400)
    assert.ok(!playing && au.paused, 'paused once')
  `,
  )
  await check(
    'a start that is interrupted is not a broken recording',
    `
    ready(first)
    jump(first)
    au.play = () => {
      au.paused = false
      return Promise.reject(Object.assign(Error('aborted'), { name: 'AbortError' }))
    }
    start()
    au.pause()
    await pass(1000)
    assert.equal(ops('speak').length, 0)
    assert.ok(!playing)
    assert.equal(voiceNow(), 'heart')
  `,
  )
  await checkLesson(
    'media keys reach an open lesson first',
    `
    const asked = []
    let open = true
    lessonMedia = (key) => (asked.push(key), open)
    lessonStep = (n) => asked.push(n)
    jump(first)
    dlg.open = true
    L.view = 'player'
    L.play = { playing: false }
    sent.length = 0
    toggle()
    remotePlay()
    pause()
    step(1)
    step(-1)
    same(asked, ['toggle', 'play', 'pause', 1, -1])
    assert.equal(sent.length, 0, 'the course is left alone')
    assert.equal(S.i, first)

    // No lesson: the same keys belong to the course.
    open = false
    L.play = null
    L.view = ''
    dlg.open = false
    toggle()
    assert.ok(playing)
    remotePlay()
    assert.ok(playing, 'Play does not pause')
    pause()
    assert.ok(!playing)
    step(1)
    assert.equal(S.i, first + 1)
  `,
  )
  await checkLesson(
    'another window silences exact details that are being read, and D works again afterwards',
    `
    let hushed = 0
    lessonHush = () => {
      hushed++
      L.play.exact = false
    }
    lessonToggle = () => assert.fail('the lesson is paused already')
    L.play = { playing: false, exact: true }
    quietForOtherWindow()
    assert.equal(hushed, 1)
    L.play = null
  `,
  )

  // ---- Saving
  await check(
    'listening saves the place now and then, and at once when it matters',
    `
    ready(first)
    go()
    sent.length = 0
    const saves = () => ops('save').length
    const at = () => JSON.parse(last('save').value).at
    for (let second = 1; second <= 60; second++) {
      au.hear(second)
      await pass(1000)
    }
    assert.equal(S.at, 60, 'the place itself is always exact')
    assert.ok(saves() >= 3 && saves() <= 6, saves() + ' saves in a minute')

    await pass(20000)
    let before = saves()
    au.hear(61)
    assert.equal(saves(), before)
    document.hidden = true
    emit('visibilitychange')
    assert.equal(saves(), before + 1, 'hiding the window saves')
    assert.equal(at(), 61)
    emit('pagehide')
    assert.equal(saves(), before + 1, 'nothing is left to save')
    au.hear(62)
    emit('pagehide')
    assert.equal(at(), 62, 'leaving the page saves')
    au.hear(63)
    pause()
    assert.equal(at(), 63, 'and so does Pause')
    before = saves()
    await pass(60000)
    assert.equal(saves(), before)
  `,
  )
  await check(
    'typed text is saved within its time, however fast it is typed',
    `
    sent.length = 0
    for (let i = 0; i < 40; i++) {
      saveSoon(1500)
      await pass(100)
    }
    assert.equal(ops('save').length, 2, 'in four seconds')
    await pass(2000)
    assert.equal(ops('save').length, 3)

    // A wish for an earlier save wins, and a real save leaves nothing to do.
    saveSoon()
    saveSoon(1500)
    await pass(1600)
    assert.equal(ops('save').length, 4)
    saveSoon(1500)
    save()
    await pass(20000)
    assert.equal(ops('save').length, 5)
  `,
  )

  // ---- Text without a recording
  await check(
    'text without a recording gets the best Mac voice beside Heart',
    `
    sayText('A question')
    assert.equal(last('speak').voice, '')
    localVoices = [
      { id: 'com.apple.voice.compact.en-US.Samantha', lang: 'en-US' },
      { id: 'com.apple.voice.premium.en-GB.Serena', lang: 'en-GB' },
      { id: 'com.apple.voice.enhanced.en-US.Evan', lang: 'en-US' },
    ]
    sayText('A question')
    assert.equal(last('speak').voice, 'com.apple.voice.enhanced.en-US.Evan')
    localVoices.push({ id: 'com.apple.voice.premium.en-US.Zoe', lang: 'en-US' })
    sayText('A question')
    assert.equal(last('speak').voice, 'com.apple.voice.premium.en-US.Zoe')
    S.voice = 'com.apple.voice.compact.en-AU.Karen'
    sayText('A question')
    assert.equal(last('speak').voice, S.voice, 'a chosen narrator reads everything')
  `,
  )
  await check(
    'in a normal browser only a real failure of the voice is reported',
    `
    const utterances = []
    speechSynthesis = { cancel() {}, speak: (utterance) => utterances.push(utterance) }
    SpeechSynthesisUtterance = function (text) { this.text = text }
    assert.ok(!bridge)
    sayText('Something')
    $('toast').textContent = ''
    utterances[0].onerror({ error: 'interrupted' })
    utterances[0].onerror({ error: 'canceled' })
    assert.equal($('toast').textContent, '')
    utterances[0].onerror({ error: 'synthesis-failed' })
    assert.match($('toast').textContent, /Open Cadence.app/)
  `,
    { webkit: undefined, location: { pathname: '/' }, localStorage: { getItem: () => null, setItem() {} } },
  )
}
main()
