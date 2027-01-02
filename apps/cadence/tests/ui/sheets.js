// What the tests share: how to wait, and for setup, settings and import-options how to use the app's own sheets.
// src/TestHooks.swift loads this before every test.
window.sheetTest = (() => {
  /** Lets the page finish what it is doing. */
  const turn = () =>
    new Promise((resolve) => {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = resolve
      port2.postMessage('')
    })
  // In a silent page that nobody sees, because the screen is locked or another window covers it, a timer that
  // was started by a timer takes seconds. One that was started by a message is hardly late.
  const wait = async (ms) => {
    await turn()
    await new Promise((resolve) => setTimeout(resolve, ms))
  }
  const tell = (op, data = {}) => window.webkit.messageHandlers.cadence.postMessage({ op, ...data })
  const assert = (ok, what) => {
    if (!ok) throw Error(what)
    tell('report', { value: 'PASS ' + what })
  }
  /** Ask the app something and wait for the function that it calls in return. */
  const reply = async (name, op) => {
    const original = window[name]
    const answer = await new Promise((resolve, reject) => {
      window[name] = resolve
      tell(op)
      setTimeout(() => reject(Error('no answer to ' + op)), 5000)
    })
    window[name] = original
    return answer
  }
  const readSheet = () => reply('sheetRead', 'readSheet')
  /** The open sheet, or null for none, once `ready` accepts it. */
  const sheetWhen = async (ready, what) => {
    let sheet
    for (let i = 0; i < 100; i++) {
      sheet = await readSheet()
      if (ready(sheet)) return sheet
      await wait(100)
    }
    throw Error(what + ': ' + JSON.stringify(sheet))
  }
  /** The sheet, once its Model menu offers this. The list arrives a moment after the choice. */
  const offering = (model) =>
    sheetWhen((sheet) => sheet?.menus.Model?.titles.includes(model), 'the menu does not offer ' + model)
  const closed = () => sheetWhen((sheet) => !sheet, 'the sheet stayed open')
  const says = (sheet, text) => !!sheet?.texts.some((line) => line.includes(text))
  return { turn, wait, tell, assert, reply, readSheet, sheetWhen, offering, closed, says }
})()
