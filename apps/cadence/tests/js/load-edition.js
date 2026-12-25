// Run a real edition's scripts in Node with a fake page, so the logic can be tested in milliseconds.
// Scripts and their order come from the edition's own index.html.
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const assert = require('node:assert/strict')

function fakeElement() {
  return {
    classList: { toggle() {}, add() {}, remove() {} },
    style: { setProperty() {} },
    setAttribute() {},
    pause() {},
    insertAdjacentHTML() {},
    showModal() {
      this.open = true
    },
    close() {
      this.open = false
    },
    querySelector: () => null,
    querySelectorAll: () => [{ textContent: 'example' }],
  }
}

/** Returns { run(code), sent }: evaluate code inside the page, and every message it sent to the app. */
function loadEdition(folder, savedState) {
  const elements = {}
  const sent = []
  const document = {
    body: fakeElement(),
    getElementById: (id) => (elements[id] ??= fakeElement()),
    querySelectorAll: () => [],
    querySelector: () => ({}),
    addEventListener() {},
  }
  const context = vm.createContext({
    document,
    savedState,
    webkit: { messageHandlers: { cadence: { postMessage: (message) => sent.push(message) } } },
    assert,
    sent,
    clearInterval,
    clearTimeout,
    setTimeout() {},
    setInterval() {},
  })
  // In a browser `window` is the global object: a function of one script is `window.name` to the others.
  context.window = context
  const run = (code, filename) => vm.runInContext(code, context, { filename })
  const html = fs.readFileSync(path.join(folder, 'index.html'), 'utf8')
  for (const [, source] of html.matchAll(/<script src="([^"]+)"/g)) {
    // Shared scripts are always taken from this checkout's reader/, wherever the edition lives.
    const file = source.startsWith('../../')
      ? path.join(__dirname, '../../reader', source.slice(6))
      : path.join(folder, source)
    run(fs.readFileSync(file, 'utf8'), file)
  }
  return { run, sent }
}

module.exports = { loadEdition }
