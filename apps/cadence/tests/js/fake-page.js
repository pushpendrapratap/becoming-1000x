// A page small enough for Node, so that scenes can be drawn and played without a browser. It knows elements,
// their classes, attributes, styles and listeners, and a clock that moves only when a test moves it. It does
// not lay anything out: every element is as large as the stage and its content always fits.
class Style {
  setProperty(name, value) {
    this[name] = String(value)
  }
  getPropertyValue(name) {
    return this[name] ?? ''
  }
  removeProperty(name) {
    delete this[name]
  }
}

class Element {
  constructor(tag) {
    this.tagName = tag
    this.children = []
    this.attributes = {}
    this.classes = new Set()
    this.style = new Style()
    this.dataset = {}
    this.listeners = {}
    this.parent = null
    Object.assign(this, { clientWidth: 1200, clientHeight: 620, scrollWidth: 10, scrollHeight: 10 })
    Object.assign(this, { offsetWidth: 100, offsetHeight: 20, offsetTop: 0, offsetLeft: 0, scrollTop: 0 })
    this.classList = {
      add: (...names) => names.forEach((name) => this.classes.add(name)),
      remove: (...names) => names.forEach((name) => this.classes.delete(name)),
      contains: (name) => this.classes.has(name),
      toggle: (name, on = !this.classes.has(name)) => (this.classes[on ? 'add' : 'delete'](name), on),
    }
  }
  get className() {
    return [...this.classes].join(' ')
  }
  set className(names) {
    this.classes.clear()
    for (const name of String(names).split(/\s+/)) if (name) this.classes.add(name)
  }
  setAttribute(name, value) {
    if (name === 'class') this.className = value
    else this.attributes[name] = String(value)
  }
  getAttribute(name) {
    return name === 'class' ? this.className : (this.attributes[name] ?? null)
  }
  removeAttribute(name) {
    delete this.attributes[name]
  }
  #adopt(nodes) {
    return nodes.map((node) => {
      const element = node instanceof Element ? node : Object.assign(new Element('#text'), { words: String(node) })
      element.remove()
      element.parent = this
      return element
    })
  }
  // To adopt a node takes it away from where it was, which can be here. So this comes first each time.
  append(...nodes) {
    const added = this.#adopt(nodes)
    this.children.push(...added)
  }
  prepend(...nodes) {
    const added = this.#adopt(nodes)
    this.children.unshift(...added)
  }
  before(...nodes) {
    const added = this.parent.#adopt(nodes)
    this.parent.children.splice(this.parent.children.indexOf(this), 0, ...added)
  }
  appendChild(node) {
    this.append(node)
    return node
  }
  replaceChildren(...nodes) {
    for (const child of this.children) child.parent = null
    this.children = []
    this.append(...nodes)
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this)
    this.parent = null
  }
  get childElementCount() {
    return this.children.filter((child) => child.tagName !== '#text').length
  }
  get firstChild() {
    return this.children[0] ?? null
  }
  get lastChild() {
    return this.children.at(-1) ?? null
  }
  get isConnected() {
    return this.parent ? this.parent.isConnected : this.tagName === 'body'
  }
  get textContent() {
    return this.words ?? this.children.map((child) => child.textContent).join('')
  }
  set textContent(words) {
    this.replaceChildren(...(words === '' ? [] : [words]))
  }
  /** Every element below this one. */
  *all() {
    for (const child of this.children) {
      yield child
      yield* child.all()
    }
  }
  /** Knows ".name", "tag" and ".one.two", which is all that the scenes ask for. */
  querySelectorAll(selector) {
    const [tag, ...names] = selector.split('.')
    return [...this.all()].filter((e) => (!tag || e.tagName === tag) && names.every((n) => e.classes.has(n)))
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null
  }
  closest() {
    return null
  }
  addEventListener(name, listener) {
    ;(this.listeners[name] ??= []).push(listener)
  }
  removeEventListener() {}
  /** What a click or a key does. */
  fire(name, event = {}) {
    for (const listener of this.listeners[name] || []) listener({ target: this, preventDefault() {}, ...event })
    this['on' + name]?.({ target: this, preventDefault() {}, ...event })
  }
  createTHead() {
    return this.appendChild(new Element('thead'))
  }
  insertRow() {
    return this.appendChild(new Element('tr'))
  }
  insertCell() {
    return this.appendChild(new Element('td'))
  }
  getBoundingClientRect() {
    return { x: 0, y: 0, left: 0, top: 0, width: 100, height: 20, right: 100, bottom: 20 }
  }
  getBBox() {
    return { x: 0, y: 0, width: 100, height: 20 }
  }
  getTotalLength() {
    return 100
  }
  getComputedTextLength() {
    return 10 * this.textContent.length
  }
  animate() {
    return { cancel() {}, finish() {}, play() {}, pause() {}, finished: Promise.resolve() }
  }
  scrollTo(to) {
    this.scrollTop = to.top
  }
  focus() {}
  blur() {}
}

/**
 * Put a page with an empty body in place of the browser's globals. `later(ms)` lets time pass, frame by
 * frame, and `calm` says whether the learner has asked macOS for less motion.
 */
function fakePage({ calm = false } = {}) {
  let now = 0,
    frames = new Map(),
    count = 0
  const page = {
    body: new Element('body'),
    calm,
    later(ms) {
      for (const end = now + ms; now < end; ) {
        now += 16
        const due = frames
        frames = new Map()
        for (const frame of due.values()) frame(now)
      }
    },
    get waiting() {
      return frames.size
    },
  }
  Object.assign(globalThis, {
    document: {
      body: page.body,
      createElement: (tag) => new Element(tag),
      createElementNS: (_, tag) => new Element(tag),
      createTextNode: (words) => Object.assign(new Element('#text'), { words }),
      createRange: () => ({ selectNodeContents() {}, getClientRects: () => [], getBoundingClientRect: () => new Element('a').getBoundingClientRect() }), // prettier-ignore
    },
    matchMedia: () => ({ matches: page.calm, addEventListener() {} }),
    requestAnimationFrame: (frame) => (frames.set(++count, frame), count),
    cancelAnimationFrame: (id) => frames.delete(id),
    getComputedStyle: () => new Style(),
  })
  return page
}

module.exports = { fakePage, Element }
