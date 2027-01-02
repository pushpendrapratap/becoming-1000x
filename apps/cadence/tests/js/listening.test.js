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

async function main() {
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
}
main()
