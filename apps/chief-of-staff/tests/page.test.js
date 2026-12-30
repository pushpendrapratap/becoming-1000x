// Clicks through the planner without a browser. The page elements are simple stand-ins and storage is in memory,
// so no window, clipboard, speech or real workspace is involved. It cannot check how anything looks.
//
//   node tests/page.test.js                 tests the source files in the order given by page.html
//   node tests/page.test.js FILE.html       tests a page built by src/bundle.py
const fs = require('node:fs')
const vm = require('node:vm')
const assert = require('node:assert/strict')
const { sourceFiles, fixtures } = require('./load-planner')

const builtPage = process.argv[2]
const scripts = builtPage
  ? [...fs.readFileSync(builtPage, 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
  : [`const files = ${JSON.stringify(fixtures)}`, ...sourceFiles.map((file) => fs.readFileSync(file, 'utf8'))]

const store = new Map()
let selection = 'demo'
let selectedFile

// Starts the planner in a fresh JavaScript context, like opening the app. `store` survives, like the disk.
function boot(fault = {}) {
  const views = new Map()
  function view(key) {
    if (!views.has(key))
      views.set(key, {
        close() {
          this.open = false
        },
        showModal() {
          this.open = true
        },
        querySelector() {
          return null
        },
        value: '',
        checked: false,
      })
    return views.get(key)
  }
  // Stands in for src/Bridge.swift.
  const bridge = (op, v) => {
    if (op === fault.op) return '!operation failed'
    if (op === 'inboxCount' || op === 'inbox') {
      assert.equal(selection, 'personal')
      return op === 'inboxCount' ? '1' : '[]'
    }
    const [verb, mode] = op.split('-')
    if (verb === 'load') return store.get(mode) || ''
    if (verb === 'save') store.set(mode, v)
    if (verb === 'clear') store.delete(mode)
    if (verb === 'workspace') return selection
    if (verb === 'select') selection = v
    if (verb === 'import') return JSON.stringify(selectedFile)
    return 'OK'
  }
  const context = vm.createContext({
    document: { querySelector: view, addEventListener() {} },
    window: { scrollTo() {} },
    setInterval() {},
    setTimeout() {},
    clearTimeout() {},
    prompt: bridge,
  })
  const run = (code) => vm.runInContext(code, context)
  scripts.forEach(run)
  return {
    run,
    view,
    act: (name, id) => run(`action(${JSON.stringify(name)}, ${JSON.stringify(id)})`),
    submit: () => view('dialog form').onsubmit({ preventDefault() {} }),
  }
}

const { run, view, act, submit } = boot()

// Focus: start and finish the first item. The demo clock moves to the end of its slot.
assert.equal(run('p.next.id'), 'pilot')
act('start', 'pilot')
assert.equal(run('page'), 'focus')
act('done', 'pilot')
assert.equal(run('now'), '2026-12-22T09:40')

// Replanning after a failure, and an exact undo.
act('lock', 'trace')
act('close')
const saved = run('JSON.stringify(p.slots)')
act('failure')
assert.equal(run('p.next.id'), 'failure')
assert(run('changes.lines.some((line) => line.includes("Share pilot"))'))
act('undo')
assert.equal(run('JSON.stringify(p.slots)'), saved)

// Evening review: finishing a prerequisite releases the work behind it.
act('failure')
act('close')
act('start', 'failure')
act('done', 'failure')
act('review')
act('done', 'assets')
assert(run('p.slot("invite")'))
act('snooze', 'draft')
act('drop', 'idea')
act('finish')

// Personal starts empty. Captured text is shown as text, never as markup.
act('personal')
assert.equal(run('s.items.length'), 0)
act('capture')
view('#goal').value = 'Test'
view('#notes').value = 'Send note 20m\nWaiting for Mira\n<img src=x>'
submit()
for (let i = 0; i < 3; i++)
  for (const key of ['title', 'kind', 'minutes'])
    view(`#${key}${i}`).value = String(run(`captureRows[${i}].${key}`))
submit()
act('plan')
assert(view('#app').innerHTML.includes('&lt;img src=x&gt;'))

// A chosen file changes nothing until it is confirmed.
selectedFile = { name: 'work.ics', text: fixtures.calendar }
act('import')
assert.equal(run('s.events.length'), 0)
act('applyImport')
assert.equal(run('s.events.length'), 3)
act('undo')
assert.equal(run('s.events.length'), 0)

// Restart: both workspaces are still there, and deleting one leaves the other alone.
const reopened = boot()
assert.equal(reopened.run('mode'), 'personal')
assert.equal(reopened.run('s.items.length'), 3)
reopened.act('confirmClear')
assert(!store.has('personal'))
reopened.act('demo')
assert(reopened.run('find("trace").locked'))
assert.equal(reopened.run('find("draft").snooze'), '2026-12-23')
assert.equal(reopened.run('find("idea").status'), 'canceled')
assert.equal(reopened.run('s.closed'), '2026-12-22')

// A protected block keeps its time. A sudden meeting causes a warning, and undo removes it.
reopened.act('confirmClear')
reopened.act('inspect', 'pilot')
reopened.view('#fixed').value = '09:00'
reopened.act('protect', 'pilot')
assert(reopened.run('p.slot("pilot").protected'))
reopened.act('close')
reopened.act('eventAdd')
const meeting = { title: 'Emergency', date: '2026-12-22', start: '09:15', end: '09:45' }
for (const [id, value] of Object.entries(meeting)) reopened.view(`#${id}`).value = value
reopened.submit()
assert(reopened.run('p.conflicts.includes("pilot") && p.misses.some((y) => y.id === "pilot")'))
reopened.act('undo')
assert(reopened.run('p.slot("pilot").protected'))

// Drafts.
reopened.act('draft', 'pilot')
assert(reopened.view('#draft').value.includes('Prepare the pilot handoff'))
reopened.view('#format').value = 'reply'
reopened.view('#format').onchange()
assert(reopened.view('#draft').value.startsWith('Hi,'))

// Both directions and the personal inbox shortcut must switch the visible and saved workspace together.
for (const target of ['demo', 'personal', 'switchInbox']) {
  const to = target === 'demo' ? 'demo' : 'personal'
  const from = to === 'demo' ? 'personal' : 'demo'
  for (const failure of ['load-' + to, 'parse', 'plan', 'history', 'select']) {
    selection = from
    store.clear()
    const fault = {}
    const probe = boot(fault)
    probe.act('listen')
    probe.act('workspace')
    const snapshot = 'JSON.stringify([mode,s,p,now,page,changes,historyStack,app.innerHTML,modal.open,speaking])'
    const before = probe.run(snapshot)
    if (failure === 'parse') store.set(to, '{')
    else if (failure === 'plan') store.set(to, JSON.stringify({ state: { items: [], events: null } }))
    else if (failure === 'history') store.set(to, probe.run('JSON.stringify({state:s, changes:{}})'))
    else fault.op = failure
    assert.throws(() => probe.act(target))
    assert.equal(selection, from)
    assert.equal(probe.run(snapshot), before, target + ' after ' + failure)

    store.delete(to)
    delete fault.op
    probe.act(target)
    assert.equal(probe.run('mode'), to)
    assert.equal(probe.run('speaking'), false)
    assert.equal(selection, to)
    if (to === 'personal') assert(probe.run('app.innerHTML.includes("Shared inbox · 1")'))
    assert.equal(boot({ op: 'select' }).run('mode'), to, 'reopen without writing selection')
  }
}

selection = 'demo'
store.clear()
const blocked = boot({ op: 'clear-demo' })
blocked.run("captureDrafts.set(mode, 'unfinished note')")
assert.throws(() => blocked.act('confirmClear'), /operation failed/)
assert.equal(blocked.run('captureDrafts.get(mode)'), 'unfinished note')

console.log(`PASS page actions (${builtPage ? 'built page' : 'source files'})`)
