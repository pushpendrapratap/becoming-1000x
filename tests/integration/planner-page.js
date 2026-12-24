// Runs Chief of Staff's real planner scripts in Node, without a window.
//
// The planner writes its pages as HTML text and asks the Mac app for everything else through prompt().
// So a very small stand-in for the page is enough: it reads form fields back out of that HTML. It does
// not check how anything looks. If the planner starts to use another selector, find() below throws.
const fs = require('node:fs')
const vm = require('node:vm')
const { sourceFiles, fixtures } = require('../../apps/chief-of-staff/tests/load-planner.js')

const unescape = (text) =>
  text
    .replaceAll('&#39;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replaceAll('&amp;', '&')

const attribute = (tag, name) => unescape(tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? '')

class Element {
  open = false
  html = ''
  children = new Map()
  set innerHTML(html) {
    this.html = html
    this.children.clear()
  }
  get innerHTML() {
    return this.html
  }
  showModal() {
    this.open = true
  }
  close() {
    this.open = false
  }
  focus() {}

  // One element per selector, so that a handler set by the planner can be called by a test.
  querySelector(selector) {
    if (!this.children.has(selector)) this.children.set(selector, new Element())
    return this.children.get(selector)
  }

  // Supports only [name=x] and [name=x]:checked, on checkboxes.
  querySelectorAll(selector) {
    const [, name, checked] = selector.match(/^\[name=(\w+)\](:checked)?$/)
    const boxes = [...this.html.matchAll(/<input type="checkbox"[^>]*>/g)]
      .map(([tag]) => ({
        name: attribute(tag, 'name'),
        value: attribute(tag, 'value'),
        checked: / checked>$/.test(tag),
      }))
      .filter((box) => box.name === name)
    return checked ? boxes.filter((box) => box.checked) : boxes
  }
}

/** Start the planner. `native(op, value)` answers its requests, like apps/chief-of-staff/src/Bridge.swift. */
function openPlanner(native) {
  const modal = new Element()
  const fixed = new Map([['#modal', modal]])
  const find = (selector) => {
    if (selector === 'dialog form') return modal.querySelector('form')
    const id = selector.match(/^#(\w+)$/)?.[1]
    if (!id) return new Element()
    const field = modal.html.match(new RegExp(`<(?:input|textarea)[^>]*\\bid="${id}"[^>]*>([^<]*)`))
    if (field) {
      const element = modal.querySelector(selector)
      element.value ??= unescape(field[1]) || attribute(field[0], 'value')
      return element
    }
    if (!fixed.has(selector)) fixed.set(selector, new Element())
    return fixed.get(selector)
  }
  const context = vm.createContext({
    files: fixtures,
    document: { querySelector: find, addEventListener() {} },
    window: { scrollTo() {} },
    prompt: native,
    setInterval() {},
    setTimeout() {},
    clearTimeout() {},
  })
  vm.runInContext(sourceFiles.map((file) => fs.readFileSync(file, 'utf8')).join('\n'), context)
  const read = (code) => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, context))
  return {
    /** Press a button: its data-act and data-id. */
    press: (act, id = '') =>
      vm.runInContext(`action(${JSON.stringify(act)}, ${JSON.stringify(id)})`, context),
    /** Submit the open form. Returns the error shown in the dialog, or ''. */
    submit() {
      const error = find('#error')
      error.textContent = ''
      modal.querySelector('form').onsubmit({ preventDefault() {} })
      return error.textContent
    },
    items: () => read('s.items'),
    scheduled: () => read('p.slots'),
    received: () => read('received'),
    dialog: () => (modal.open ? modal.html : ''),
  }
}

module.exports = { openPlanner }
