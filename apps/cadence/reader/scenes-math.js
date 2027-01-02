'use strict'
// Pictures of mathematics. Loads after scenes.js, which explains how a kind of scene is added.
//
//   Scenes.kit.math(text)       a formula set as in a book, from the small notation described below
//   Scenes.kit.mathWords(text)  the same formula as one reads it aloud
//   Scenes.kit.mathTree(text)   what it is made of, for tests
//   derive                      a derivation: every line comes out of a line above it
//   plot                        curves on axes that bend, with a dot, a tangent and areas
//
// Like every lesson, these scenes are written by a language model. A formula becomes MathML, which
// WebKit draws by itself, and each element of it is made here. No text ever turns into markup or code.
// pipeline/scene_math.py checks what arrives here and has the words that explain it to a tutor.
;(() => {
  const { list, text, isKey, limit, round, make, shape, place, axis, compact, plain } = Scenes.kit
  const { decimalsOf, sliderText, widthOf, still, motion, glide, animate, arrowHead } = Scenes.kit
  const W = Scenes.width,
    H = Scenes.height,
    PAD = 48

  // ---- Formulas: from text to a tree
  //
  //   x + 3 = 7          a single letter is a quantity, a longer name is a word: speed = distance/time
  //   m a, 2 x, 2*x      a product. * is drawn as a dot, and × or ÷ may be written as they are
  //   x^2  e^(-k t)      a power            x_1  v_max   an index
  //   half-life  max_len  5-year  F1-score
  //                      one name each. x-y, 1-recall and (new-old)/old are subtractions
  //   8e-9               a number with its power of ten
  //   1/2  (a + b)/c     a fraction. The brackets around its halves disappear
  //   sqrt(x)  abs(x)    a root, and the distance from zero
  //   sum_(i=1)^n  int_a^b  lim_(x->0)
  //   vec(v)  hat(x)  bar(x)  dot(x)
  //   alpha … omega  Gamma … Omega  inf
  //   <= >= != ~ -> => +-
  //   "any words"        stay as they are
  //
  // A tutor writes these lines by hand, and some can be read in two ways. Those are drawn as they were written:
  // a slash that is left in the line is never wrong, and a bar over the wrong half is. The same holds for a name
  // with a hyphen, and for an x that could be a times sign.
  //
  // The tree has these nodes. `spaced` says that a space stood before a node in the text.
  //
  //   { is: 'name' | 'number' | 'sign' | 'bracket' | 'words', text }
  //   { row: [node, …] }                      side by side
  //   { group: node, open, close }            in brackets
  //   { over: node, under: node }             a fraction
  //   { root: node }
  //   { base: node, sub?: node, sup?: node, limits?: true }   limits stand below and above
  //   { mark: '→', on: node }                 an arrow, a hat, a bar or a dot

  // prettier-ignore
  const GREEK = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι',
    kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', omicron: 'ο', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ',
    upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ',
    Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω', partial: '∂',
  }
  // prettier-ignore
  const SIGNS = {
    '<=>': '⇔', '<->': '↔', '->': '→', '=>': '⇒', '<=': '≤', '>=': '≥', '!=': '≠', '~=': '≈', '~': '≈',
    '+-': '±', '...': '…', '-': '−', '*': '·', "'": '′', '’': '′',
  }
  const BIG = { sum: '∑', prod: '∏', int: '∫', '∑': '∑', '∏': '∏', '∫': '∫' }
  const MARKS = { vec: '→', hat: '^', bar: '‾', dot: '˙' }
  const FENCES = { abs: ['|', '|'], floor: ['⌊', '⌋'], ceil: ['⌈', '⌉'] }
  const namesIn = (line) => new Set(line.split(' '))
  const FUNCTIONS = namesIn(
    'sin cos tan cot sec csc sinh cosh tanh arcsin arccos arctan ln lg log exp min max gcd det Pr Var Cov round',
  )
  const LIMITS = new Set(['lim', 'min', 'max', 'argmin', 'argmax', '∑', '∏'])
  // Two letters are a product, as in mc^2 or dx. These are not.
  const SHORT = namesIn(
    'is in of to at or if we so no an as by it on up do be vs km cm mm nm kg mg lb oz ml mL kW MW GW Hz kB KB ' +
      'MB GB TB ms ns hr Pa eV kJ MJ dB pH Wh kWh kN kPa keV MeV kHz MHz GHz',
  )
  const LINKS = namesIn('of for over from and is in to at by so as or if per') // they join words, not quantities
  const UNITS = namesIn(
    'm s h g N J W V A K C L km cm mm nm kg mg kJ MJ kW MW kWh Hz kHz MHz GHz min ms Pa kPa mol ml mL eV keV ' +
      'MeV GeV KB MB GB TB',
  )
  const RELATIONS = new Set('=≈≠<>≤≥→⇒⇔↔∝≡'),
    BEFORE = new Set('([{⟨'),
    AFTER = new Set(')]}⟩')
  const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ',
    LOWERED = '₀₁₂₃₄₅₆₇₈₉',
    PLAIN = '0123456789+−n'
  const LONGEST = 300 // a longer text is no formula, and deep nesting could not be drawn
  // In code, max_tokens is a name. In max_x the same words are operators with an index.
  const CODE = namesIn('max min log sum int prod')
  // "5-year survival" is about five years, but 1-recall is a subtraction.
  const MEASURES = namesIn('year month week day hour minute second bit byte fold way shot')

  const TOKEN =
    /(\s+)|"([^"]+)"|“([^”]+)”|([⁰¹²³⁴-⁹⁺⁻ⁿ]+)|([₀-₉]+)|(\d{1,3}(?:,\d{3})+(?!\d)(?:\.\d+)?|(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][-+]?\d+)?)|((?=[\p{sc=Arabic}\p{sc=Hebrew}])\p{L}[\p{L}\p{M}]*(?:\s+(?=[\p{sc=Arabic}\p{sc=Hebrew}])\p{L}[\p{L}\p{M}]*)*|\p{L}[\p{L}\p{M}]*(?:[-_]\p{L}[\p{L}\p{M}]*)*)|(<=>|<->|->|=>|<=|>=|!=|~=|\+-|\.{3}|.)/suy
  const SENTENCE = /^\p{L}+(?:['’-]\p{L}+)*[,.;:?!]?(?:\s+\p{L}+(?:['’-]\p{L}+)*[,.;:?!]?){2,}$/u

  const own = (table, name) => (Object.hasOwn(table, name) ? table[name] : undefined)
  // Arabic and Hebrew run from right to left. Set one by one, their words would stand in reverse order, so a
  // run of them is one piece.
  const PIECES = /\S*[\p{sc=Arabic}\p{sc=Hebrew}]\S*(?:\s+\S*[\p{sc=Arabic}\p{sc=Hebrew}]\S*)*|\S+/gu
  const words = (content) => {
    const row = (content.match(PIECES) || [content]).map((word) => ({
      is: 'words',
      text: word,
      spaced: true,
    }))
    return row.length === 1 ? row[0] : { row }
  }
  /** mc, dx and nRT are letters side by side. So are three consonants, as in mgh. Other scripts have words. */
  const isProduct = (name) =>
    !SHORT.has(name) &&
    !SHORT.has(name.toLowerCase()) &&
    !FUNCTIONS.has(name) &&
    !own(GREEK, name) &&
    /^[\p{sc=Latin}\p{sc=Greek}]+$/u.test(name) &&
    (name.length === 2 || (name.length === 3 && /[a-z][A-Z]|^[b-df-hj-np-tv-xz]{3}$/.test(name)))

  /** sin(x), sqrt(x) and abs(x) are worked out from what is in the brackets. */
  const isFunction = (name) => FUNCTIONS.has(name) || name === 'sqrt' || !!own(FENCES, name)
  /** A name that is a word, such as income, and nothing of mathematics. */
  const isPlainWord = (name) =>
    name.length > 2 && !isProduct(name) && !own(GREEK, name) && !isFunction(name) && !own(BIG, name) && !own(MARKS, name)

  /**
   * How much of x-axis, max_tokens or x-y is one name: all of it, or only what stands before its first hyphen
   * or underscore.
   */
  function wholeName(found, before, after) {
    const parts = found.split(/[-_]/),
      [first] = parts,
      last = parts.at(-1)
    if (parts.length === 1) return found
    if (!found.includes('_')) {
      // A hyphen joins where a word stands beside it, as in neg-log, and between single letters it is a minus.
      // "log-sum-exp" is a name too, because nobody subtracts from a logarithm of nothing. But no name ends with
      // a root, as in mean-sqrt(x).
      const isBare = parts.slice(0, -1).some((name) => isFunction(name) && !/^m(ax|in)$/.test(name)),
        isRoot = last === 'sqrt' && after.startsWith('(')
      return isBare || (parts.some(isPlainWord) && !isRoot && !isDifference(before, after)) ? found : first
    }
    // No name in code has a hyphen, so max_tokens-used is a subtraction.
    const code = found.split('-')[0]
    if (code !== found) return wholeName(code, before, found.slice(code.length) + after)
    // With a word as its index it is an operator only where something follows that can be nothing else: an upper
    // limit, as in int_start^end, a function such as Q(s, a), or the p^2 of a sum.
    const isNamed = parts.slice(1).some((part) => /^\p{L}{3}/u.test(part) && !own(GREEK, part)),
      called = /^\s+(\p{L}+)\(/u.exec(after)?.[1],
      isOperator =
        (own(BIG, first) && /^\^\p{L}{3}/u.test(after)) ||
        (called && first !== 'log' && !isFunction(called)) ||
        (first === 'sum' && /^\s+\p{L}[_^]/u.test(after))
    return CODE.has(first) && isNamed && !isOperator ? found : first
  }
  /**
   * Nobody puts one name in brackets to divide or to multiply it, so (new-old)/old is a difference. But behind a
   * word or an amount, as in revenue (pre-tax)/sales and O(n) (worst-case), the brackets hold a remark.
   */
  function isDifference(before, after) {
    if (!/\($/.test(before) || !after.startsWith(')')) return false
    const isFirst = /(?:^|[-+*/·×÷^=≈≠<>≤≥~→⇒|,;:([{])\s*\($/.test(before),
      isUsed = /^\)(?:\(|\s*[/*·×^])/.test(after) || /[/*·×]\s*\($/.test(before)
    return (isFirst && isUsed) || /[\p{N})\]}]\($/u.test(before) // or it touches the amount, as in 2(new-old)
  }

  function tokensOf(line) {
    const tokens = []
    let spaced = false,
      found
    TOKEN.lastIndex = 0
    while (TOKEN.lastIndex < line.length && (found = TOKEN.exec(line))) {
      let [all, space, quoted, curly, raised, lowered, number, name] = found
      if (space) {
        spaced = true
        continue
      }
      if (name) {
        // After ^ or _ the name is a power or an index, and what follows its hyphen is not part of that.
        name = /[_^]/.test(line[found.index - 1])
          ? name.split(/[-_]/)[0]
          : wholeName(name, line.slice(0, found.index), line.slice(found.index + name.length))
        TOKEN.lastIndex = found.index + name.length
      }
      const add = (is, shown, more) => tokens.push({ is, text: shown, spaced, ...more })
      if (quoted || curly) add('words', quoted || curly)
      else if (raised) add('sup', [...raised].map((c) => PLAIN[RAISED.indexOf(c)]).join(''))
      else if (lowered) add('sub', [...lowered].map((c) => PLAIN[LOWERED.indexOf(c)]).join(''))
      else if (number) add('number', number)
      else if (name && /^(inf|infinity|oo)$/.test(name)) add('number', '∞')
      else if (name && isProduct(name))
        [...name].forEach((letter, i) => {
          add('name', letter, { word: tokens.length - i })
          spaced = false
        })
      else if (name) add('name', own(GREEK, name) || name, { raw: name })
      else if (BEFORE.has(all) || AFTER.has(all)) add('bracket', all)
      else if (/[%$€£¥₹°]/.test(all)) add('words', all)
      else add('sign', own(SIGNS, all) || all, { raw: all })
      spaced = false
    }
    // The hyphen of "5-year survival" and of "F1-score" joins as well.
    tokens.forEach((token, i) => {
      const before = tokens[i - 1],
        next = tokens[i + 1]
      if (token.raw !== '-' || token.spaced || !before || !next || next.spaced) return
      const isIndex =
        before.is === 'sub' || (!before.spaced && (tokens[i - 2]?.is === 'name' || tokens[i - 2]?.raw === '_'))
      if ((before.is === 'number' && MEASURES.has(next.raw)) || (isIndex && next.raw === 'score'))
        Object.assign(token, { is: 'words', text: '-' })
    })
    // In 25 m/s the letters are units. They stand upright, and their slash stays a slash.
    tokens.forEach((token, i) => {
      const before = tokens[i - 1],
        next = tokens[i + 1]
      if (!UNITS.has(token.raw) || next?.raw === '_' || next?.is === 'sub') return // m_1 is a mass
      if (before?.raw === '/' && tokens[i - 2]?.isUnit) Object.assign(before, { is: 'words', spaced: false })
      else {
        // A unit follows a number, as in 5 kg, or another unit, as in 5 kg m. But 3 m g h is a product.
        const follows = before?.is === 'number' || (before?.isUnit && before.raw.length > 1)
        if (!token.spaced || !follows || next?.text === '(') return
        if (token.raw.length === 1 && next?.is === 'name') return
      }
      Object.assign(token, { is: 'words', isUnit: true })
    })
    // In v^2/(2 g) the g is no gram. A quantity on the same side of the equals sign says that this is algebra.
    let side = 0
    for (const token of tokens) token.side = token.is === 'sign' && RELATIONS.has(token.text) ? ++side : side
    const isSlash = (token) => token?.raw === '/' && token.is === 'words',
      isQuantity = ({ is, text: shown }) => is === 'name' && /^[^πe]$/u.test(shown)
    tokens.forEach((token, i) => {
      if (!token.isUnit || token.raw.length > 1 || isSlash(tokens[i - 1]) || isSlash(tokens[i + 1])) return
      if (tokens.some((other) => other.side === token.side && isQuantity(other)))
        Object.assign(token, { is: 'name', isUnit: false })
    })
    // Between two words, the "a" of "once a year" is a word as well.
    const isLong = (token) => token?.is === 'name' && (token.text.length > 2 || SHORT.has(token.text))
    tokens.forEach((token, i) => {
      if (token.raw === 'a' && isLong(tokens[i - 1]) && isLong(tokens[i + 1])) token.is = 'words'
    })
    // Pair the brackets. One without a partner stays an ordinary sign, so nothing that was written is lost.
    const open = []
    tokens.forEach((token, i) => {
      if (token.is !== 'bracket') return
      if (BEFORE.has(token.text)) open.push(i)
      else if (open.length) tokens[open.pop()].partner = i
    })
    return tokens
  }

  /** What a formula is made of. Text that is no formula comes back as words, and nothing is ever lost. */
  function mathTree(value) {
    const line = text(value).trim()
    try {
      const long = (word) => word.length > 2 && !own(GREEK, word) && !FUNCTIONS.has(word)
      if (line.length > LONGEST || (SENTENCE.test(line) && line.split(/\s+/).some(long))) return words(line)
      return parse(tokensOf(line))
    } catch {
      return words(line)
    }
  }

  function parse(tokens) {
    let at = 0
    const isSign = (node, sign) => node?.is === 'sign' && node.text === sign
    const isOperand = (node) => !!node && node.is !== 'sign' && !(node.is === 'bracket' && !node.partner)
    /** True when the next token is part of a product with what stands before it. */
    const goesOn = (end) => at < end && (isOperand(tokens[at]) || tokens[at].raw === '√')
    const touches = (end) => goesOn(end) && !tokens[at].spaced
    const leaf = ({ is, text: shown, spaced }) => ({ is, text: shown, spaced })
    /** A sum, an integral or max_x is taken of what follows it. */
    const isTaken = (node) => !!node?.limits || (!!node && isOperator(node))
    const isWord = (node) => {
      const { is, text: shown } = node?.base || node || {}
      return /^(name|words)$/.test(is) && shown.length > 1 && !isTaken(node) && !FUNCTIONS.has(shown)
    }
    const isFactor = (node) => isOperand(node) && !isWord(node) && !node.over && !isTaken(node)
    /** The brackets of "profit (before tax)" say more about the name before them. Nothing is multiplied there. */
    const isRemark = (nodes, i) =>
      nodes[i].group && nodes[i].spaced && isWord(nodes[i - 1]) && !leavesOf(nodes[i]).some(({ is }) => is === 'sign')
    /** The brackets around the halves of a fraction or around a power only said where it ends. */
    const bare = (node) => (node.group && /[({]/.test(node.open) ? node.group : node)
    const joined = (nodes) => (nodes.length === 1 ? nodes[0] : { row: nodes, spaced: nodes[0]?.spaced })

    function row(end) {
      const nodes = []
      while (at < end) if (!isSign(tokens[at], '/') || !fraction(nodes, end)) nodes.push(unit(end))
      return joined(nodes)
    }

    /**
     * Turn the last of `nodes` and what follows the slash into a fraction. In 2x/3 all that touches the slash
     * belongs to it, and in G m M / r^2, with spaces around the slash, all of the product does. It stays in the
     * line where a half could go on beyond what would stand over or under the bar: a/2g, a / b c, net income/total
     * revenue, 240 km/3 h and half-life/2. But 1/2mv^2 is clear. Returns whether there is a fraction.
     */
    function fraction(nodes, end) {
      const slash = at,
        { spaced } = tokens[slash]
      let first = nodes.length
      while (first && isOperand(nodes[first - 1]) && (first === nodes.length || !nodes[first].spaced)) first--
      if (first === nodes.length) return false
      if (isRemark(nodes, first)) first--
      at++
      const under = goesOn(end) ? factor(end) : null,
        before = nodes[first - 1],
        isNumber = (node) => node?.is === 'number',
        isNamed = (node) => isWord(node) || node?.is === 'words',
        isJoined = (node) => /^\p{L}.*-/u.test((node.base || node).text),
        numbers =
          isNumber(under) && first === nodes.length - 1 && isNumber(nodes[first]) && !(spaced && isOperand(before)),
        isCut =
          (isWord(nodes[first]) && isWord(before)) ||
          (isWord(under) && goesOn(end) && isWord(tokens[at]) && !isIndexed()) ||
          (!spaced && nodes.slice(first).some(isJoined)) ||
          (!spaced && isNumber(before) && isNamed(nodes[first]) && isNumber(under))
      if (spaced && !numbers && !isCut) {
        while (first && isFactor(nodes[first - 1])) first--
        while (isWord(nodes[first - 1]) && !nodes[first].spaced) first++ // a name keeps the brackets that touch it
        // The x of "part x 100 / total" may be a times sign, and over the bar that would belong to nothing.
        const isLoose = isOperand(nodes[first - 1]) && !isTaken(nodes[first - 1])
        if (isLoose && nodes[first].text === 'x' && first < nodes.length - 1) first++
      }
      const isOpen = touches(end) || (spaced && goesOn(end) && !isComplete(nodes, first, under))
      if (!under || (!numbers && (isCut || isOpen)) || isSign(nodes[first - 1], '/')) {
        at = slash
        return false
      }
      const over = joined(nodes.splice(first))
      nodes.push({ over: bare(over), under: bare(under), spaced: over.spaced })
      return true
    }
    /** Whether "a / b" is a fraction of its own although the line goes on. Otherwise that may stand under the bar. */
    function isComplete(nodes, first, under) {
      const next = tokens[at],
        isChange = (node) => /^[dΔ∂]$/.test((node.row?.[0] || node.base || node).text)
      // A rate of change, as in dy / du du / dx
      if (under.row && isChange(under) && nodes.slice(first).some(isChange)) return true
      // A number over brackets, as in 1 / (4 pi) q
      const isBracketed = (under.root || (under.group && under.open !== '[')) && AFTER.has(tokens[at - 1].text)
      if (isBracketed && first === nodes.length - 1 && nodes[first].is === 'number') return !next.partner
      // The dx of an integral comes next, or a sum or a limit with its index
      const term = nodes.slice(nodes.findLastIndex((node) => node.is === 'sign' && !/[·×]/.test(node.text)) + 1)
      return isIndexed() || (next.text === 'd' && term.some((node) => (node.base || node).text === '∫'))
    }
    /** True where a sum or a limit with an index comes next. It is taken of what follows it. */
    const isIndexed = () =>
      (!!own(BIG, tokens[at].raw || '') || LIMITS.has(tokens[at].raw)) &&
      (/^[_^]$/.test(tokens[at + 1]?.raw) || tokens[at + 1]?.is === 'sub')

    /** One factor of a product: dx, v^2 or f(x) belong together. */
    function factor(end) {
      const { word } = tokens[at],
        nodes = [unit(end)]
      while (word !== undefined && at < end && tokens[at].word === word) nodes.push(unit(end))
      const last = nodes.at(-1)
      if (last.is === 'name' && touches(end) && tokens[at].partner && isCall(last.text)) nodes.push(atom(end))
      return joined(nodes)
    }
    /** f(x), P(A), N(0) and neg-log(p_i) are values of a function. b(c + d) is a product. */
    const isCall = (name) =>
      /^[fghFGPE]$/.test(name) || isFunction(name.split('-').at(-1)) || tokens[at].partner === at + 2

    /** An atom with its powers and indices. A function takes what follows it, as in ln 2 or sin(x). */
    function unit(end) {
      const spaced = tokens[at].spaced
      let node = atom(end)
      if (node.is === 'sign' || node.is === 'bracket') return node
      const name = node.is === 'name' ? node.text : ''
      if (name === 'log' && touches(end) && tokens[at].is === 'number' && tokens[at + 1]?.partner)
        node = { base: node, sub: leaf(tokens[at++]) }
      while (at < end) {
        const token = tokens[at]
        if (token.is === 'sup' || token.is === 'sub') {
          at++
          node = raise(node, token.is, { is: 'number', text: token.text })
        } else if ((isSign(token, '^') || isSign(token, '_')) && canRaise(end)) {
          at++
          node = raise(node, token.text === '^' ? 'sup' : 'sub', script(end))
        } else if ((isSign(token, '!') || isSign(token, '′')) && !token.spaced) {
          at++
          node = { row: [node, { ...leaf(token), after: true }] }
        } else break
      }
      if (node.base && LIMITS.has(name)) node.limits = true
      if (FUNCTIONS.has(name) && goesOn(end) && !node.limits) {
        const nodes = [node]
        if (tokens[at].partner) nodes.push(unit(end))
        else {
          do nodes.push(unit(end))
          while (touches(end))
        }
        node = { row: nodes, call: true }
      }
      node.spaced = spaced
      return node
    }
    function raise(node, where, what) {
      if (!node.base) return { base: node, [where]: what }
      node[where] = node[where] ? raise(node[where], where, what) : what
      return node
    }
    const canRaise = (end) => {
      const next = /^[−+]$/.test(tokens[at + 1]?.text) ? at + 2 : at + 1
      return next < end && (isOperand(tokens[next]) || tokens[next].raw === '√')
    }
    /** What stands behind ^ or _: one thing, with its sign. */
    function script(end) {
      const nodes = tokens[at].is === 'sign' && tokens[at].raw !== '√' ? [leaf(tokens[at++])] : [],
        { word } = tokens[at]
      // In n^log_b(a) the logarithm takes its base and its brackets up into the power with it.
      const head = tokens[at],
        next = tokens[at + 1],
        applies =
          FUNCTIONS.has(head.text) &&
          next &&
          !next.spaced &&
          (next.partner || next.raw === '_' || (next.is === 'number' && tokens[at + 2]?.partner))
      do nodes.push(bare(applies ? unit(end) : atom(end)))
      while (word !== undefined && at < end && tokens[at].word === word)
      const { is, text: name } = nodes.at(-1)
      if (is === 'name' && /^[fg]$/.test(name) && touches(end) && tokens[at].partner)
        nodes.push(atom(end))
      return joined(nodes)
    }

    function atom(end) {
      const token = tokens[at++],
        next = tokens[at],
        head = token.raw
      if (token.partner) {
        const inside = row(token.partner)
        at = token.partner + 1
        return { group: inside, open: token.text, close: tokens[at - 1].text, spaced: token.spaced }
      }
      if (token.is === 'words') return Object.assign(words(token.text), { spaced: token.spaced })
      if (at < end && next.partner && !next.spaced) {
        const inside = () => bare(atom(end))
        if (head === 'sqrt' || head === '√') return { root: inside() }
        if (own(MARKS, head)) return { mark: MARKS[head], on: inside() }
        if (own(FENCES, head)) return { group: inside(), open: FENCES[head][0], close: FENCES[head][1] }
      }
      if ((head === 'sqrt' || head === '√') && goesOn(end)) return { root: unit(end) }
      // Delta v is one quantity: the change of v.
      if (/^[Δ∂]$/.test(token.text) && at < end && next.is === 'name')
        return { row: [leaf(token), unit(end)] }
      // "sum = 12", "real sum" and "sum of" are about a word. A sum sign has limits or something to add up.
      if (own(BIG, head) && at < end) {
        const before = tokens[at - 2]?.raw || '',
          isSaid = (/^\p{L}{3,}$/u.test(before) && !FUNCTIONS.has(before) && !own(GREEK, before)) || LINKS.has(next.raw)
        if (/[_^]/.test(next.text) || next.is === 'sub' || (isOperand(next) && !isSaid))
          return { is: 'name', text: BIG[head], spaced: token.spaced }
      }
      return leaf(token)
    }

    return row(tokens.length)
  }

  /**
   * The smallest pieces of a formula in reading order, which is also the order in which they are drawn.
   * `small` ones stand in a power or an index, `below` ones under the bar of a fraction, and the two
   * brackets of a pair share one `pair`. Those that share a `term` are read as one thing, such as 2k, x² or
   * (k + 1)², so they light up together.
   */
  function leavesOf(node, small = false, below = false, term = null) {
    if (!node) return []
    if (!term && (node.base || node.on)) term = {}
    const inside = (child, own = term) => leavesOf(child, small, below, own),
      leaf = (is, shown) => ({ is, text: shown, small, below, term })
    if (node.is) return [leaf(node.is, node.text)]
    if (node.row) {
      // What is written without a space between, as 2k or a(b + c), is one product.
      const isFactor = (child) => child && child.is !== 'sign' && child.is !== 'bracket',
        joins = (i) => isFactor(node.row[i]) && isFactor(node.row[i + 1]) && !node.row[i + 1].spaced
      let run = null
      return node.row.flatMap((child, i) => {
        if (!term && joins(i)) run ||= {}
        const own = term || run
        if (!joins(i)) run = null
        return inside(child, own)
      })
    }
    if (node.group) {
      const pair = {},
        bracket = (shown) => ({ ...leaf('bracket', shown), pair })
      return [bracket(node.open), ...inside(node.group), bracket(node.close)]
    }
    if (node.over) return [...inside(node.over), ...leavesOf(node.under, small, true, term)]
    if (node.root) return inside(node.root)
    if (node.on) return [...inside(node.on), leaf('sign', node.mark)]
    const raised = (child) => leavesOf(child, true, below, term)
    return [...inside(node.base), ...raised(node.sub), ...raised(node.sup)]
  }

  // ---- Formulas: from the tree to words, for people who hear the picture

  // prettier-ignore
  const SAID = {
    '=': 'equals', '≈': 'is about', '≠': 'is not', '<': 'is less than', '>': 'is greater than', '≤': 'is at most',
    '≥': 'is at least', '→': 'goes to', '⇒': 'implies', '⇔': 'is the same as', '+': 'plus', '−': 'minus',
    '±': 'plus or minus', '·': 'times', '×': 'times', '÷': 'divided by', '/': 'over', '|': 'given', '!': 'factorial',
    '′': 'prime', '∞': 'infinity', '%': 'percent', '∑': 'the sum of', '∏': 'the product of', '∫': 'the integral of',
    sin: 'sine', cos: 'cosine', tan: 'tangent', ln: 'natural log', lim: 'the limit', exp: 'the exponential',
    ...Object.fromEntries(Object.entries(GREEK).map(([name, letter]) => [letter, name])),
  }
  const FENCED = { '|': 'the absolute value of ', '⌊': 'the floor of ', '⌈': 'the ceiling of ' }
  const MARKED = { '^': ' hat', '‾': ' bar', '˙': ' dot' }
  const SHARES = ['', '', 'half', 'third', 'quarter', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']
  /** 1/2 is “1 half” and 3/4 is “3 quarters”. Gives nothing for any other fraction. */
  const shareOf = ({ over, under }) => {
    const share = over?.is === 'number' && under.is === 'number' && SHARES[under.text]
    return share && over.text + ' ' + (over.text === '1' ? share : share.replace(/f$/, 've') + 's')
  }
  /** A part with a sign in it, such as a + b. Heard alone, nobody would know where it ends. */
  const isLong = (node) => leavesOf(node).some((leaf) => leaf.is === 'sign')
  /** A sum, an integral or a limit is no factor of what follows it. */
  const isOperator = (node) => /^([∑∏∫]|lim)$/.test((node.base || node).text)
  /** A part that ends with a pause where its end could be missed. */
  const closed = (node) => wordsOf(node) + (isLong(node) ? ',' : '')

  function wordsOf(node) {
    if (!node) return ''
    // The slash in 25 m/s is not that of a fraction.
    if (node.is === 'words') return own({ '/': 'per', '-': ' ' }, node.text) || own(SAID, node.text) || node.text
    if (node.is) return own(SAID, node.text) || node.text.replaceAll('_', ' ')
    if (node.row) return inTurnOf(node)
    if (node.group) {
      const fenced = own(FENCED, node.open)
      return fenced ? fenced + closed(node.group) : 'open bracket ' + wordsOf(node.group) + ' close bracket'
    }
    if (node.over)
      return (
        shareOf(node) ||
        (isLong(node.over) ? closed(node.over) + ' all over ' : wordsOf(node.over) + ' over ') +
          (isLong(node.under) ? 'all of ' : '') +
          closed(node.under)
      )
    if (node.root) return 'the square root of ' + closed(node.root)
    if (node.on)
      return node.mark === '→' ? 'vector ' + wordsOf(node.on) : wordsOf(node.on) + MARKED[node.mark]
    const { base, sub, sup } = node,
      big = /^[∑∏∫]$/.test(base.text)
    if (big && sub && sup)
      return wordsOf(base).replace(/of$/, 'from ' + wordsOf(sub) + ' to ' + closed(sup)) + ' of'
    if (big || base.text === 'lim')
      return wordsOf(base).replace(/ of$/, '') + (big ? ' over ' : ' as ') + wordsOf(sub || sup) + ' of'
    const power = { 2: ' squared', 3: ' cubed' }[sup?.text] || (sup ? ' to the power of ' + closed(sup) : '')
    return (
      wordsOf(base) +
      (base.text === 'log' && sub ? ' to the base' : '') +
      (sub ? ' ' + wordsOf(sub) : '') +
      power
    )
  }
  /** The parts of a row one after the other. f(x) is “f of x”, and $5 stays together. */
  function inTurnOf({ row, call }) {
    const joined = (node, before) => {
      if (!before) return ''
      const name = leavesOf(before)[0],
        isOpen = node.group && /[({]/.test(node.open) && !node.spaced,
        isValue = name?.is === 'name' && (/^[fghFGPE]$/.test(name.text) || !isLong(node))
      if (call ? before === row[0] : isOpen && isValue) return ' of '
      // Where a fraction ends could not be heard: a/b c is not a/(b c).
      const isProduct = before.is !== 'sign' && node.is !== 'sign' && !isOperator(before) && !shareOf(before)
      if (isProduct && (before.over || node.over)) return before.over ? ', times ' : ' times '
      return before.is === 'words' && /^[$€£¥₹]$/.test(before.text) && !node.spaced ? '' : ' '
    }
    return row
      .map((node, i) => {
        const link = joined(node, row[i - 1]),
          // What a function is applied to needs no brackets.
          inside = link === ' of ' && node.group && /[({]/.test(node.open) ? node.group : null
        return link + (inside ? closed(inside) : link === ' of ' ? closed(node) : wordsOf(node))
      })
      .join('')
  }
  /** A formula as one reads it aloud: x^2 is “x squared”, and (a + b)/c is “a plus b, all over c”. */
  function mathWords(value) {
    try {
      const said = wordsOf(mathTree(value))
      return said
        .replace(/\s+/g, ' ')
        .replace(/ (?=[,.;:?])/g, '')
        .replace(/,(?=[,.;:?]|$)/g, '')
        .trim()
    } catch {
      return text(value)
    }
  }

  // ---- Formulas: from the tree to the page

  const MATHML = 'http://www.w3.org/1998/Math/MathML'

  function tag(name, children = [], attributes = {}) {
    const element = document.createElementNS(MATHML, name)
    for (const key of Object.keys(attributes)) element.setAttribute(key, attributes[key])
    element.append(...children)
    return element
  }

  function leafTag({ is, text: shown, after }, before) {
    if (is === 'number') return tag('mn', [shown])
    if (is === 'words') return tag('mtext', [shown])
    // By custom a quantity leans, and a capital Greek letter stands upright.
    if (is === 'name' && !/^[∑∏∫]$/.test(shown))
      return tag('mi', [shown], /^[Α-Ω]$/.test(shown) ? { mathvariant: 'normal' } : {})
    if (shown === '|') return tag('mo', [shown], { stretchy: 'false', lspace: '0.12em', rspace: '0.12em' })
    if (after) return tag('mo', [shown], { form: 'postfix' })
    // The minus of −1 stands close to its number. MathML sees that only at the start of a row.
    const first = /^[−+±]$/.test(shown) && (!before || before.is === 'sign')
    return tag('mo', [shown], first ? { form: 'prefix' } : {})
  }

  /** The space between two factors, as a multiple of the letter size. Signs bring their own. */
  function gapBetween(a, b) {
    // A colon between words or cases keeps the space that was written. In 3:1 there is none.
    if (a.text === ':' || b.text === ':') return b.spaced ? 0.22 : 0
    if (a.is === 'sign' || b.is === 'sign') return 0
    const last = leavesOf(a).at(-1),
      first = leavesOf(b)[0]
    const isWord = (leaf) => leaf?.is === 'words' || (leaf?.is === 'name' && leaf.text.length > 1)
    if (isWord(last) && isWord(first)) return b.spaced ? 0.28 : 0
    if (isWord(last) || isWord(first) || a.call || b.call) return b.spaced ? 0.2 : 0
    if (last?.is === 'number' && first?.is === 'number') return 0.3
    if (a.over || b.over) return a.over && b.over ? 0.28 : 0.12
    return b.spaced ? 0.06 : 0
  }

  /** The element for one node. The elements of its leaves are added to `pieces` in reading order. */
  function draw(node, pieces, before) {
    const inner = (child) => draw(child, pieces)
    if (node.is) {
      const element = leafTag(node, before)
      pieces.push(element)
      return element
    }
    if (node.row) {
      const elements = []
      node.row.forEach((child, i) => {
        const gap = i ? gapBetween(node.row[i - 1], child) : 0
        if (gap) elements.push(tag('mspace', [], { width: gap + 'em' }))
        elements.push(draw(child, pieces, node.row[i - 1]))
      })
      return tag('mrow', elements)
    }
    if (node.group) {
      const fence = (shown, form) => {
        const element = tag('mo', [shown], { form, fence: 'true' })
        pieces.push(element)
        return element
      }
      const parts = [fence(node.open, 'prefix'), inner(node.group), fence(node.close, 'postfix')]
      return tag('mrow', parts, { class: 'sc-math-tall' })
    }
    if (node.over) return tag('mfrac', [inner(node.over), inner(node.under)])
    if (node.root) return tag('msqrt', [inner(node.root)])
    if (node.on) {
      const on = inner(node.on),
        mark = tag('mo', [node.mark], node.mark === '˙' ? { stretchy: 'false' } : {})
      pieces.push(mark)
      return tag('mover', [on, mark], { accent: 'true', class: 'sc-math-tall' })
    }
    const { base, sub, sup, limits } = node,
      both = limits ? 'munderover' : 'msubsup',
      one = limits ? (sub ? 'munder' : 'mover') : sub ? 'msub' : 'msup'
    return tag(sub && sup ? both : one, [base, sub, sup].filter(Boolean).map(inner))
  }

  /**
   * A formula as one <math> element, set in the size and the colour of the place it is put in. Whatever
   * the text is, this gives an element that shows it. `pieces` receives the element of every leaf. Its
   * text alone would say x2 for x², so its label has the words of mathWords.
   */
  function math(value, pieces = []) {
    let inside
    try {
      inside = draw(mathTree(value), pieces)
    } catch {
      inside = tag('mtext', [text(value)])
      pieces.splice(0, Infinity, inside)
    }
    return tag('math', [inside], { class: 'sc-math', displaystyle: 'true', 'aria-label': mathWords(value) })
  }
  Object.assign(Scenes.kit, { math: (value) => math(value), mathWords, mathTree })

  // ---- derive: where every piece of a line comes from

  const isContent = (leaf) => leaf.is !== 'sign' && leaf.is !== 'bracket'
  /** A word without its capitals and commas. */
  const bare = ({ is, text: shown }) =>
    (is === 'words' || is === 'name') && shown.length > 1 && /[\p{L}\p{N}]/u.test(shown)
      ? shown.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
      : shown
  /** What two pieces must share to be the same thing: "6 baskets cost" and "1 basket costs" share two words. */
  const faceOf = (leaf) => bare(leaf).replace(/(?<=\p{L}{3})s$/u, '')

  /** The number of the leaf that holds the line together, such as its equals sign, or -1. */
  function middleOf(tree) {
    let at = 0
    for (const child of tree.row || [tree]) {
      if (child.is === 'sign' && RELATIONS.has(child.text)) return at
      at += leavesOf(child).length
    }
    return -1
  }

  /**
   * The pieces that stand in both lists in the same order, as pairs of their numbers. Of all such runs
   * this is the weightiest one: a name or a number counts for more than a sign, and a piece whose
   * neighbour is the same as well counts for a little more.
   */
  function common(a, b) {
    const isSame = (i, j) => i < a.length && j < b.length && a[i].face === b[j].face
    const worth = (i, j) =>
      isSame(i, j) &&
      (isContent(a[i]) ? 3 : 1) + (a[i].small === b[j].small ? 0.5 : 0) + (isSame(i + 1, j + 1) ? 0.25 : 0)
    const best = Array.from({ length: a.length + 1 }, () => new Float64Array(b.length + 1))
    for (let i = a.length - 1; i >= 0; i--)
      for (let j = b.length - 1; j >= 0; j--) {
        const both = worth(i, j)
        best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], both && both + best[i + 1][j + 1])
      }
    const pairs = []
    let i = 0,
      j = 0
    while (i < a.length && j < b.length) {
      const both = worth(i, j)
      if (both && best[i][j] === both + best[i + 1][j + 1]) pairs.push([i++, j++])
      else if (best[i + 1][j] >= best[i][j + 1]) i++
      else j++
    }
    return pairs
  }

  /**
   * True when one side of a line has become a single number that was worked out. Then it is not the same
   * number as any above, even if an equal one stood there: the 2 in x = 2 is not that of x = 4 - 2. After
   * a 0 or a 1, though, it came over from the other side: x - 5 = 0 becomes x = 5.
   */
  function isResult(before, after) {
    const was = before.filter(isContent),
      is = after.filter(isContent)
    if (is.length !== 1 || is[0].is !== 'number' || !was.length) return false
    return was.length > 1 || !['0', '1', is[0].text].includes(was[0].text)
  }

  /** The pieces that stay where they are between two lines: on the left, in the middle, on the right. */
  function keptPieces(above, line) {
    const part = (from, to, start, end) => {
      const before = above.leaves.slice(from, to),
        after = line.leaves.slice(start, end)
      return isResult(before, after) ? [] : common(before, after).map(([i, j]) => [i + from, j + start])
    }
    const pairs = [
      ...part(0, Math.max(0, above.middle), 0, Math.max(0, line.middle)),
      ...part(Math.max(0, above.middle), above.middle + 1, Math.max(0, line.middle), line.middle + 1),
      ...part(above.middle + 1, above.leaves.length, line.middle + 1, line.leaves.length),
    ]
    // A bracket moves together with its partner or not at all.
    const partner = new Map()
    for (const [i, j] of pairs) {
      const { pair } = line.leaves[j]
      if (pair) partner.set(pair, [...(partner.get(pair) || []), above.leaves[i].pair])
    }
    return pairs.filter(([i, j]) => {
      const both = partner.get(line.leaves[j].pair)
      return !both || (both.length === 2 && both[0] === both[1] && above.leaves[i].pair)
    })
  }

  /** A reason that begins like this says that its line is not worked out from the lines above. */
  const SUPPOSES = /^(suppose|assume|given|now test|let(?!['’]| us\b))\b/i

  /**
   * The lines of a derivation, each with its pieces. A piece says where it comes `from`, as [line, piece],
   * and whether it is `changed`: new in this line, or brought here from another place. It is `lit` when
   * its term has such a piece, and `moves` are the terms that went from the line above into this one. `uses`
   * lists the pieces above that turned into something else, and `used` the whole terms of those. A line
   * that `starts` something new, like a second fact, does not come out of the line above, so nothing in it
   * counts as changed. A line that is `given` (supposed or observed) always starts anew.
   */
  function derivation(scene) {
    const lines = []
    for (const entry of list(scene?.lines)) {
      const content = text(entry?.text).trim()
      if (!content) continue
      const tree = mathTree(content),
        leaves = leavesOf(tree)
      for (const leaf of leaves) Object.assign(leaf, { face: faceOf(leaf), from: null, changed: false })
      const why = text(entry.why).trim(),
        supposed = SUPPOSES.test(why),
        given = supposed || entry.given === true
      lines.push({ k: entry.k, text: content, why, given, supposed, leaves, middle: middleOf(tree) })
    }
    const seen = new Set(lines.flatMap((line) => line.leaves.map((leaf) => leaf.text)))
    lines.forEach((line, n) => {
      line.why = reasonIn(line.why, seen)
      line.uses = []
      line.starts = n === 0 || line.given
      if (!line.starts) connect(line, lines.slice(0, n))
      for (const leaf of line.leaves)
        leaf.lit = leaf.changed || (!!leaf.term && line.leaves.some((o) => o.term === leaf.term && o.changed))
      const used = line.uses.flatMap(([at, i]) => {
        const { leaves } = lines[at],
          { term } = leaves[i]
        return [...leaves.keys()].filter((j) => j === i || (term && leaves[j].term === term)).map((j) => [at, j])
      })
      line.used = [...new Map(used.map((piece) => [String(piece), piece])).values()]
      line.moves = n ? movesInto(line, n - 1) : []
    })
    return lines
  }

  // What can stand high or low in plain text, each sign above or below the one that it stands for.
  const PAIRS = (plain, set) => new Map([...plain].map((sign, i) => [sign, [...set][i]])),
    HIGH = PAIRS('0123456789+-−abcdefghijklmnoprstuvwxyz', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻ'),
    LOW = PAIRS('0123456789+-−aehijklmnoprstuvx', '₀₁₂₃₄₅₆₇₈₉₊₋₋ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ')

  /** A reason is made of words, but a quantity looks the same in it as in the lines: x², v₀, Sₖ₊₁, k · k or μ. */
  function reasonIn(why, seen) {
    const inSigns = (signs) => (all, number, letter, sum) => {
      const plain = [...(number ?? letter ?? sum).replaceAll(' ', '')]
      return plain.every((sign) => signs.has(sign)) ? plain.map((sign) => signs.get(sign)).join('') : all
    }
    // A number, or one letter or a short sum in brackets. Before a letter stands one letter, or it is a name.
    return why
      .replace(/\^(?:(\d+)|([a-z])(?![\p{L}\p{N}_])|\(([^()]{1,7})\))/gu, inSigns(HIGH))
      .replace(/_(\d+)|(?<=(?<![\p{L}\p{N}_])\p{L})_(?:([a-z])(?![\p{L}\p{N}_])|\(([^()]{1,7})\))/gu, inSigns(LOW))
      .replace(/(?<=[\p{L}\p{N})])( ?)\*\1(?=[\p{L}\p{N}(])/gu, '$1·$1') // but *this* is no product
      .replace(/[A-Za-z]+/g, (name) => (seen.has(own(GREEK, name)) ? GREEK[name] : name))
  }

  /**
   * Which pieces went together from the line above into this one. Only a term gets an arrow of its own: a
   * sign, a lone number, an index or an exponent would show a step that nobody takes.
   */
  function movesInto(line, above) {
    const groups = []
    line.leaves.forEach(({ changed, from }, j) => {
      const last = groups.at(-1)
      if (!changed || from?.[0] !== above) return
      if (last && last.to.at(-1) === j - 1 && last.from.at(-1) === from[1] - 1) {
        last.to.push(j)
        last.from.push(from[1])
      } else groups.push({ to: [j], from: [from[1]] })
    })
    return groups.filter(({ to }) => {
      const content = to.map((j) => line.leaves[j]).filter(isContent),
        full = content.filter((leaf) => !leaf.small)
      return full.length && (content.length > 1 || full[0].is !== 'number')
    })
  }

  /**
   * An exponent or an index goes with its base or not at all. Otherwise the 2 of k² would fly over to
   * (k + 1)², which is a move that the algebra does not make.
   */
  function keepExponentsWithBases(line, above) {
    const source = ([at, i]) => above[at].leaves[i]
    line.leaves.forEach((leaf) => {
      if (!leaf.small || !leaf.changed || !leaf.from) return
      const { term } = source(leaf.from),
        goesAlong = line.leaves.some(
          (base) =>
            !base.small && base.term === leaf.term && base.from?.[0] === leaf.from[0] && term && source(base.from).term === term, // prettier-ignore
        )
      if (goesAlong) return
      const [at, i] = leaf.from
      line.uses = line.uses.filter((use) => use[0] !== at || use[1] !== i)
      leaf.from = null
    })
  }

  function connect(line, above) {
    // The line above is the natural source. An earlier one takes its place only if it is clearly closer.
    let best
    for (let i = above.length - 1; i >= 0; i--) {
      const pairs = keptPieces(above[i], line),
        worth = pairs.filter(([, j]) => isContent(line.leaves[j])).length - (above.length - 1 - i) * 0.75
      if (!best || worth > best.worth) best = { at: i, pairs, worth }
    }
    const source = above[best.at],
      used = new Set()
    for (const [i, j] of best.pairs) {
      line.leaves[j].from = [best.at, i]
      used.add(i)
    }

    // That all humans are mortal and that Socrates is a human are two facts, so here the forms of a word count.
    const isSame = (one, other) => isContent(one) && bare(one) === bare(other),
      named = line.leaves.filter((leaf) => isContent(leaf) && leaf.is !== 'number'),
      known = named.filter((leaf) => source.leaves.some((other) => isSame(leaf, other))),
      isNear = best.worth > 0 && best.pairs.some(([i, j]) => isSame(line.leaves[j], source.leaves[i]))
    line.starts = !isNear && line.middle !== 0 && named.length > 0 && known.length * 2 < named.length
    const isLike = (one, other) => one.face === other.face && (!line.starts || bare(one) === bare(other))
    for (const [i, j] of best.pairs) if (!isLike(source.leaves[i], line.leaves[j])) line.leaves[j].from = null

    const sideOf = ({ leaves, middle }, isLeft) =>
      isLeft ? leaves.slice(0, Math.max(0, middle)) : leaves.slice(middle + 1)
    const [isLeftNew, isRightNew] = [true, false].map((isLeft) =>
      isResult(sideOf(source, isLeft), sideOf(line, isLeft)),
    )
    line.leaves.forEach((leaf, j) => {
      if (leaf.from) return
      // The first equals sign of a chain says nothing by itself.
      leaf.changed = !line.starts && !(j === line.middle && source.middle < 0)
      if (!isContent(leaf) || (leaf.is === 'words' && leaf.face.length < 4)) return
      if (leaf.is === 'number' && (j < line.middle ? isLeftNew : isRightNew)) return
      leaf.from = broughtFrom(leaf, line.leaves[j - 1]?.from)
      if (leaf.from && leaf.changed) line.uses.push(leaf.from)
    })
    /** Where a piece was brought from that did not just stay, or null when that is not certain. */
    function broughtFrom(leaf, neighbour) {
      // A number must not turn from a power into a factor: the 2 of x^2 = 4 is not the 2 of x = 2.
      const isNumber = leaf.is === 'number',
        same = (other) => isLike(other, leaf) && (!isNumber || other.small === leaf.small),
        places = [...source.leaves.keys()].filter((i) => same(source.leaves[i])),
        free = places.filter((i) => !used.has(i)),
        next = neighbour?.[0] === best.at ? neighbour[1] + 1 : -1
      let i
      if (free.includes(next)) i = next
      // An equal number can be chance, so it has to be the only one in both lines.
      else if (free.length === 1 && (!isNumber || line.leaves.filter(same).length === 1)) i = free[0]
      // A factor can go to several places, as in a(b + c) = ab + ac.
      else if (places.length === 1 && !isNumber) {
        const [only] = places,
          isKept = best.pairs.some((pair) => pair[0] === only)
        if (!isKept || source.leaves[only].below === leaf.below) i = only
      }
      if (i >= 0) {
        used.add(i)
        return [best.at, i]
      }
      if (isNumber && leaf.text.length < 2) return null
      for (let at = above.length - 1; at >= 0; at--) {
        const found = at === best.at ? -1 : above[at].leaves.findIndex(same)
        if (found >= 0) return [at, found]
      }
      return null
    }
    if (line.starts) return
    keepExponentsWithBases(line, above)
    // A line that begins with its equals sign goes on from the right side of the line above.
    const first = line.middle === 0 ? source.middle + 1 : 0
    source.leaves.forEach((_, i) => {
      if (i >= first && !best.pairs.some((pair) => pair[0] === i)) line.uses.push([best.at, i])
    })
  }

  /** How many lines stand there after a step, and the number of the line that is being explained. */
  function deriveState(scene, step) {
    const { on, now } = Scenes.state(scene, step),
      keys = derivation(scene).map((line) => String(line.k))
    const last = (set) => keys.findLastIndex((key) => set.has(key))
    return { shown: last(on) + 1, now: last(now) }
  }
  Object.assign(Scenes, { derivation, deriveState })

  // ---- derive: the picture

  /** kit.animate counts in a time that is slow at both ends. This gives back the even one. */
  const evenly = (t) => (t < 0.5 ? Math.cbrt(t / 4) : 1 - Math.cbrt(2 * (1 - t)) / 2)
  /** How far a part that runs from `from` to `to` has come at `time`. */
  const during = (time, from, to) => limit((time - from) / (to - from), 0, 1)
  const sum = (numbers) => numbers.reduce((a, b) => a + b, 0)

  /**
   * Run several movements one after the other on the one clock of a scene. Each has a length in
   * milliseconds and a paint(0 to 1), and `render` is called once after every round of them. When they
   * would take too long for the narration, all of them get faster.
   */
  function inTurn(view, parts, instant, render = () => {}) {
    const all = sum(parts.map((part) => part.lasts))
    const run = (t) => {
      let at = evenly(t) * all
      for (const part of parts) {
        part.paint(during(at, 0, part.lasts))
        at -= part.lasts
      }
      render()
    }
    run(0)
    animate(view, Math.min(2400, all), instant, run)
  }

  const MOST = 72, // the largest letters of a derivation
    ARC = 62 // the room for the arrow between a line and its reason

  function drawDerive(view, scene) {
    const lines = derivation(scene)
    if (!lines.length) return view.stage.append(make('div', 'sc-empty', 'There are no lines to show.'))
    const layer = shape('svg', { class: 'sc-lines', viewBox: '0 0 ' + W + ' ' + H, 'aria-hidden': 'true' })
    view.stage.append(layer)
    const rows = lines.map((line) => {
      const pieces = [],
        row = { ...line, pieces, formula: make('div', 'sc-derived'), time: 1 }
      row.formula.append(math(line.text, pieces))
      row.stretched = [...row.formula.querySelectorAll('.sc-math-tall')]
      row.reason = make('div', 'sc-derived-why', line.why)
      // A line that takes nothing from above only has to appear.
      row.travels = line.leaves.some((leaf) => leaf.from)
      row.lasts = row.travels ? 1300 : 400
      row.arrows = shape('g', { class: 'sc-derived-arrows' })
      layer.append(row.arrows)
      view.stage.append(row.formula, row.reason)
      return row
    })
    let arranged = false,
      latest = [-1, true]

    /** Where an element is on the stage, whatever the size of the window. */
    const boxOf = (element) => {
      const stage = view.stage.getBoundingClientRect(),
        box = element.getBoundingClientRect(),
        scale = stage.width / W
      return {
        x: (box.left - stage.left) / scale,
        y: (box.top - stage.top) / scale,
        w: box.width / scale,
        h: box.height / scale,
      }
    }
    const setLetters = (size) => view.stage.style.setProperty('--sc-letters', size + 'px')
    /** How far each line reaches to the left and to the right of its equals sign. */
    function measure(size) {
      setLetters(size)
      const chained = rows.some((row) => row.middle >= 0)
      for (const row of rows) {
        const whole = boxOf(row.formula),
          sign = row.middle >= 0 && row.pieces[row.middle] && boxOf(row.pieces[row.middle])
        // A line without an equals sign stands where the right sides of the others stand.
        row.left = sign ? sign.x + sign.w / 2 - whole.x : chained ? -0.7 * size : 0
        row.right = whole.w - row.left
        row.h = whole.h
      }
    }

    /** The largest letters with which all lines and all reasons fit, and where the lines stand then. */
    function plan() {
      measure(MOST)
      const reach = Math.max(...rows.map((row) => row.left)) + Math.max(...rows.map((row) => row.right)),
        reasoned = rows.some((row) => row.why)
      let best
      // Letters below 34 make an index hard to read, and reasons below 24 are hard to read themselves.
      for (const [small, enough] of [
        [28, 34],
        [24, 24],
        [20, 20],
        [16, 0],
      ]) {
        view.stage.style.setProperty('--sc-why', small + 'px')
        for (const width of reasoned ? [220, 270, 320, 370, 420] : [0]) {
          for (const row of rows) row.reason.style.width = width + 'px'
          const reasons = rows.map((row) => (row.why ? row.reason.offsetHeight : 0)),
            room = W - 2 * PAD - (reasoned ? width + ARC : 0)
          for (let size = Math.min(MOST, (MOST * room) / reach); size > 14; size -= 2) {
            const heights = rows.map((row) => (row.h * size) / MOST),
              stands = stack(heights, size, reasons)
            if (!stands) continue
            // Wider reasons are worth it for larger letters, and where narrow ones would run into each other.
            if (!best || size > best.size + 1 || (size > best.size - 1 && stands.apart > best.apart))
              best = { size, width, small, ...stands }
            break
          }
        }
        // Reasons that nearly touch look like one text, so there the next smaller letters are tried as well.
        if (best?.size >= enough && (best.apart > 8 || small < 28)) return best
      }
      if (best) return best
      // Nothing fits, which the checker would not have let pass. Then it is as small as it has to be.
      const width = reasoned ? 420 : 0,
        size = Math.min(16, (MOST * (W - 2 * PAD - (reasoned ? width + ARC : 0))) / reach),
        middles = rows.map((_, i) => ((i + 0.5) * H) / rows.length)
      return { size, width, small: 16, middles, spots: middles.map((_, i) => reasonAt(i, middles)) }
    }
    /** Where the lines and their reasons stand, or nothing when they have no room. */
    function stack(heights, size, reasons) {
      // A line that is given stands a little further from the one above, as long as that costs no size.
      const starts = rows.filter((row, i) => i && row.given).length
      for (const extra of [0.6, 0.4, 0.25, 0].map((share) => share * size)) {
        const free = H - 2 * PAD - sum(heights) - extra * starts,
          most = free / Math.max(1, heights.length - 1)
        // Lines stand close to each other, unless their reasons need more room.
        for (const gap of [Math.min(size * 1.15, most), most]) {
          if (gap < size * 0.28) break
          let at = (H - sum(heights) - gap * (heights.length - 1) - extra * starts) / 2
          const middles = heights.map((h, i) => {
            if (i) at += gap + (rows[i].given ? extra : 0)
            at += h
            return at - h / 2
          })
          for (const apart of [20, 8]) {
            const spots = spotsOf(reasons, middles, apart)
            if (spots) return { middles, spots, apart }
          }
        }
      }
      return null
    }
    // A reason stands between the two lines it connects. Where a line that starts something new has one
    // as well, two reasons would run together, and then each stands beside its own line.
    const between = !rows.some((row) => row.starts && row.why),
      reasonAt = (i, middles) => (between ? (middles[i - 1] + middles[i]) / 2 : middles[i])
    /**
     * The middles of the reasons, which are at least `apart` from each other. Long ones push each other along
     * their arrows, but not past the ends.
     */
    function spotsOf(reasons, middles, apart) {
      const spots = middles.map((_, i) => (reasons[i] ? reasonAt(i, middles) : 0)),
        told = [...spots.keys()].filter((i) => reasons[i])
      let edge = PAD / 2
      for (const i of told) {
        spots[i] = Math.max(spots[i], edge + reasons[i] / 2)
        edge = spots[i] + reasons[i] / 2 + apart
      }
      edge = H - PAD / 2
      for (const i of told.reverse()) {
        spots[i] = Math.min(spots[i], edge - reasons[i] / 2)
        edge = spots[i] - reasons[i] / 2 - apart
      }
      const isNear = (i) =>
        Math.abs(spots[i] - reasonAt(i, middles)) <= (between ? (middles[i] - middles[i - 1]) / 2 - 9 : 12)
      return edge >= PAD / 2 - apart && told.every(isNear) ? spots : null
    }

    function arrange() {
      const best = plan()
      view.stage.style.setProperty('--sc-why', best.small + 'px')
      measure(best.size)
      const left = Math.max(...rows.map((row) => row.left)),
        right = Math.max(...rows.map((row) => row.right)),
        side = best.width ? best.width + ARC : 0,
        start = (W - left - right - side) / 2,
        edge = start + left + right + 14
      rows.forEach((row, i) => {
        const y = best.middles[i]
        place(row.formula, { x: start + left - row.left, y: y - row.h / 2 })
        row.reason.style.width = best.width + 'px'
        place(row.reason, { x: edge + ARC - 14, y: best.spots[i] - row.reason.offsetHeight / 2 })
        if (row.why && !row.starts) row.arrows.append(bend(edge, best.middles[i - 1] + 9, y - 9))
      })
      for (const row of rows) Object.assign(row, { boxes: row.pieces.map(boxOf), letters: best.size })
      rows.forEach((row, i) => i && trails(row, i))
      arranged = true
    }
    /** The arrow from one line to the next, beside which the reason stands. */
    function bend(x, from, to) {
      const group = shape('g', { class: 'sc-derived-bend' }),
        out = x + 34
      group.append(
        shape('path', { d: 'M' + [x, from, 'C' + out, from, out, to, x + 10, to].map(rounded).join(' ') }),
        arrowHead({ x, y: to, angle: Math.PI }),
      )
      return group
    }
    const rounded = (n) => (typeof n === 'number' ? round(n) : n)
    /**
     * Thin lines that show, also when nothing may move, which way a term has gone. Pieces that went
     * together share one line. A line that would have to cross other pieces is left out.
     */
    function trails(row, i) {
      const above = rows[i - 1]
      for (const group of row.moves) {
        const start = hull(group.from.map((j) => above.boxes[j])),
          end = hull(group.to.map((j) => row.boxes[j]))
        const isBeside = (other, box) => other.x > box.x + box.w - 3 || other.x + other.w < box.x + 3,
          isFree = (boxes, own, box, side) =>
            boxes.every((other, j) => own.includes(j) || isBeside(other, box) || side * (other.y - box.y) < 0)
        if (!isFree(above.boxes, group.from, start, 1) || !isFree(row.boxes, group.to, end, -1)) continue
        const x1 = start.x + start.w / 2,
          y1 = start.y + start.h + 6,
          x2 = end.x + end.w / 2,
          y2 = end.y - 6
        if (Math.abs(x1 - x2) < row.letters || y2 - y1 < 12) continue
        const level = (y1 + y2) / 2 + (y2 - y1) * 0.1
        row.arrows.append(
          shape('path', {
            d: 'M' + [x1, y1, 'C' + x1, level + 12, x2, level - 12, x2, y2].map(rounded).join(' '),
            class: 'sc-derived-trail',
            pathLength: 1,
          }),
        )
      }
    }
    const hull = (boxes) => {
      const x = Math.min(...boxes.map((box) => box.x)),
        y = Math.min(...boxes.map((box) => box.y))
      return {
        x,
        y,
        w: Math.max(...boxes.map((box) => box.x + box.w)) - x,
        h: Math.max(...boxes.map((box) => box.y + box.h)) - y,
      }
    }

    /**
     * WebKit forgets how tall a bracket or how wide an arrow was when its own colour or place changes,
     * until the row around it changes as well. A padding that nobody can see is such a change.
     */
    function stretch(row) {
      row.touched = ((row.touched || 0) + 1) % 64
      for (const around of row.stretched) around.style.paddingRight = row.touched / 10000 + 'px'
    }

    /**
     * Show a line as it is `time` (0 to 1) after it was called: first the reason, then the pieces that
     * come down from above, then what is new.
     */
    function paint(row, time) {
      row.time = time
      const moved = glide(during(time, 0.16, 0.8)),
        fresh = row.travels ? during(time, 0.66, 1) : time
      row.pieces.forEach((piece, j) => {
        const { from, changed } = row.leaves[j] || {},
          start = from && rows[from[0]].boxes?.[from[1]],
          end = row.boxes?.[j]
        piece.style.opacity = start || time >= 1 ? '' : fresh
        if (!start || !end?.h || moved >= 1) return (piece.style.transform = '')
        const left = 1 - moved,
          x = left * (start.x + start.w / 2 - end.x - end.w / 2),
          y = left * (start.y + start.h / 2 - end.y - end.h / 2),
          // A piece that changes sides passes under the others and not through them.
          room = Math.min(row.letters * 0.8, Math.abs(start.x - end.x) / 3),
          bow = changed ? Math.sin(Math.PI * moved) * room : 0,
          size = 1 + left * (limit(start.h / end.h, 0.4, 2.5) - 1)
        piece.style.transform =
          'translate(' + round(x) + 'px,' + round(y + bow) + 'px) scale(' + size.toFixed(3) + ')'
      })
      stretch(row)
      // The bar of a fraction and the sign of a root cannot travel. They come with what is new.
      row.formula.classList.toggle('sc-settled', fresh > 0.1)
      row.reason.style.opacity = time >= 1 ? '' : during(time, 0, 0.2)
      row.arrows.style.opacity = time >= 1 ? '' : during(time, 0, 0.2)
      row.arrows.style.setProperty('--sc-drawn', moved)
    }

    function show(step, instant) {
      latest = [step, instant]
      const { shown, now } = deriveState(scene, step),
        uses = new Set((rows[now]?.used || []).map(String))
      rows.forEach((row, i) => {
        const on = i < shown,
          was = row.formula.classList.contains('sc-shown')
        if (on && !was) row.time = 0
        for (const part of [row.formula, row.reason, row.arrows]) {
          part.classList.toggle('sc-shown', on)
          part.classList.toggle('sc-current', on && i === now)
          part.classList.toggle('sc-past', now >= 0 && i !== now)
        }
        row.pieces.forEach((piece, j) => {
          piece.classList.toggle('sc-changed', i === now && !!row.leaves[j]?.lit)
          piece.classList.toggle('sc-used', i !== now && uses.has(i + ',' + j))
        })
        stretch(row)
      })
      const told = rows
        .slice(0, shown)
        .map((row, i) => {
          // A reason such as "suppose …" says it already.
          const start = i && row.given && !row.supposed ? 'New start: ' : ''
          return start + [mathWords(row.text), row.why].filter(Boolean).join(', ')
        })
      if (view.words) view.words.textContent = told.join('. ')
      if (!arranged) return
      // Lines that are still on their way go on from where they are.
      const coming = rows.filter((row) => row.formula.classList.contains('sc-shown') && row.time < 1)
      const parts = coming.map((row) => {
        const begun = row.time
        return { lasts: row.lasts, paint: (time) => paint(row, begun + (1 - begun) * time) }
      })
      inTurn(view, parts, instant)
    }

    view.fit.push(() => {
      arrange()
      show(latest[0], true)
    })
    view.after = (now, instant, step) => show(step, instant)
  }
  Scenes.add('derive', { elements: ['lines'], draw: drawDerive })

  // ---- plot: what there is to draw, without a page

  const SAMPLES = 120 // for working out how tall a picture has to be. scene_math.py uses the same number

  const MOST_HIGH = 1e15 // no axis could name a larger number, and to draw it would exceed what a number can be
  const shown = (n) => (Math.abs(n) <= MOST_HIGH ? n : NaN)
  const number = (value) =>
    typeof value === 'number' || (typeof value === 'string' && value.trim()) ? shown(Number(value)) : NaN
  const blend = (from, to, share) => (share < 1 ? from + (to - from) * share : to)
  const spread = (from, to, count) =>
    Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count)

  /** The parts of a plot that can be drawn, with their numbers checked once. */
  function plotOf(scene) {
    const keyed = (entries) => list(entries).filter((entry) => entry && isKey(entry.k)),
      low = number(scene?.x?.min),
      high = number(scene?.x?.max)
    const x = high > low ? { low, high } : { low: 0, high: 10 }
    // 1,990 is a number of things, and 1990 is a year.
    x.isYear = /\b(year|date)\b/i.test(text(scene?.x?.label)) && x.low >= 1000 && x.high <= 3000
    const curves = keyed(scene?.curves)
      .map(({ k, label, expr, points, shape: form }) => ({
        k: String(k),
        label: text(label),
        expr: text(expr),
        shape: ['dots', 'steps'].includes(form) ? form : 'line',
        points: list(points)
          .filter((point) => Array.isArray(point))
          .map((point) => point.slice(0, 2).map(number))
          .filter((point) => point.length === 2 && point.every(Number.isFinite))
          .sort((a, b) => a[0] - b[0]),
      }))
      .filter((curve) => curve.expr || curve.points.length)
    const curveOf = (key) => curves.find((curve) => curve.k === String(key))
    const marks = keyed(scene?.marks)
      .map(({ k, label, x: at, y, on }) => ({
        k: String(k),
        label: text(label),
        x: Number.isFinite(number(at)) ? pointNear(curveOf(on), number(at)) : NaN,
        y: number(y),
        on: curveOf(on) ? String(on) : null,
      }))
      .filter((mark) => Number.isFinite(mark.x) || Number.isFinite(mark.y))
    const areas = keyed(scene?.areas)
      .filter((area) => curveOf(area.under))
      .map(({ k, label, under, above, from, to }) => ({
        k: String(k),
        label: text(label),
        under: String(under),
        above: curveOf(above) ? String(above) : null,
        from: Math.max(x.low, Number.isFinite(number(from)) ? number(from) : x.low),
        to: Math.min(x.high, Number.isFinite(number(to)) ? number(to) : x.high),
      }))
      .filter((area) => area.to > area.from)
    const vars = list(scene?.vars).filter(
      (v) => v && isKey(v.k) && Number.isFinite(number(v.min)) && number(v.max) > number(v.min),
    )
    return { x, curves, marks, areas, vars, curve: curveOf }
  }

  /** The height of a curve at x, or NaN where it has none. */
  function heightAt(curve, x, values) {
    if (!curve) return NaN
    if (curve.expr) {
      try {
        return shown(Scenes.evaluate(curve.expr, { ...values, x }))
      } catch {
        return NaN
      }
    }
    const { points, shape: form } = curve,
      next = points.findIndex((point) => point[0] >= x)
    if (next < 0 || (next === 0 && points[0][0] > x)) return NaN
    const [x2, y2] = points[next],
      [x1, y1] = points[next - 1] || points[next]
    if (form === 'dots') return x - x1 < x2 - x ? y1 : y2
    if (form === 'steps') return x === x2 ? y2 : y1
    return x2 === x1 ? y2 : y1 + ((y2 - y1) * (x - x1)) / (x2 - x1)
  }

  /** A curve of dots was measured only at its points, so the dot stands on the one that is nearest to x. */
  const pointNear = (curve, x) =>
    curve?.shape === 'dots' && !curve.expr
      ? curve.points.reduce((near, [at]) => (Math.abs(at - x) <= Math.abs(near - x) ? at : near), Infinity)
      : x

  /**
   * The picture after a step, replayed from the start: what is shown, where the sliders and the dot stand,
   * and where they stood before this step, if it moved them.
   */
  function plotState(scene, step) {
    const plot = plotOf(scene),
      { on, now, values } = Scenes.state(scene, step),
      steps = list(scene?.steps)
    // A slider without a usable value stands at its lowest one.
    const settle = (found) =>
      Object.fromEntries(
        plot.vars.map(({ k, min, max }) => {
          const value = number(found[k])
          return [k, Number.isFinite(value) ? limit(value, number(min), number(max)) : number(min)]
        }),
      )
    const dotAfter = (n) => {
      for (let i = Math.min(n, steps.length - 1); i >= 0; i--) {
        const at = steps[i]?.at
        if (at && plot.curve(at.curve) && Number.isFinite(number(at.x)))
          return {
            curve: String(at.curve),
            x: pointNear(plot.curve(at.curve), limit(number(at.x), plot.x.low, plot.x.high)),
            tangent: at.tangent === true,
            step: i,
          }
      }
      return null
    }
    const here = settle(values),
      earlier = settle(Scenes.state(scene, step - 1).values),
      dot = dotAfter(step),
      isBent = step > 0 && Object.keys(here).some((k) => here[k] !== earlier[k])
    return {
      on,
      now,
      values: here,
      dot,
      moved: !!dot && dot.step === step,
      before: { values: isBent ? earlier : null, dot: dot?.step === step ? dotAfter(step - 1) : null },
    }
  }

  /**
   * The lowest and the highest y that the picture has to show, as round numbers. scene_math.py works it
   * out in the same way, and tests/lessons/math.json has cases that both must agree on.
   */
  function plotRange(scene) {
    const plot = plotOf(scene),
      steps = list(scene?.steps),
      fixed = { low: number(scene?.y?.min), high: number(scene?.y?.max) }
    if (fixed.high > fixed.low) return fixed
    const settings = [-1, ...steps.keys()].map((step) => plotState(scene, step)),
      start = settings[0].values
    const heights = (values) =>
      plot.curves.flatMap((curve) =>
        curve.expr
          ? spread(plot.x.low, plot.x.high, SAMPLES).map((x) => heightAt(curve, x, values))
          : curve.points.filter(([x]) => x >= plot.x.low && x <= plot.x.high).map((point) => point[1]),
      )

    // What a step or a mark points at has to be in the picture, whatever the rest looks like.
    const needed = plot.areas.some((area) => !area.above) ? [0] : []
    for (const { values, dot } of settings) {
      if (dot) needed.push(heightAt(plot.curve(dot.curve), dot.x, values))
      for (const { x, y, on } of plot.marks) needed.push(on ? heightAt(plot.curve(on), x, values) : y)
    }
    const asked = settings.flatMap(({ values }) => heights(values)),
      limits = around(asked, needed)
    // The learner can move the sliders further than the steps do. Leave room for that if it costs little.
    const ends = plot.vars.flatMap((v) => [v.min, v.max].map((end) => ({ ...start, [v.k]: number(end) }))),
      wider = around([...asked, ...ends.flatMap(heights)], needed),
      best = wider.high - wider.low <= 1.5 * (limits.high - limits.low) ? wider : limits
    // A limit that was given stays, as long as the rest fits beside it.
    const isLow = fixed.low < best.high,
      isHigh = fixed.high > (isLow ? fixed.low : best.low)
    let low = isLow ? fixed.low : best.low,
      high = isHigh ? fixed.high : best.high
    // Zero belongs in the picture unless all heights are far away from it.
    if (!isLow && low > 0 && low <= high * 0.6) low = 0
    if (!isHigh && high < 0 && high >= low * 0.6) high = 0
    // With ten steps instead of the usual five, little of the height is left over.
    const scale = axis(low, high, 10)
    return { low: isLow ? low : scale.low, high: isHigh ? high : scale.high }
  }

  /**
   * The lowest and the highest of these heights. When a few of them shoot far out, as 1/x does near
   * zero, the picture is made for the many others, and the curve leaves it at the edge.
   */
  function around(heights, needed) {
    const sorted = heights.filter(Number.isFinite).sort((a, b) => a - b),
      extra = needed.filter(Number.isFinite)
    if (!sorted.length && !extra.length) return { low: 0, high: 1 }
    let low = sorted[0] ?? extra[0],
      high = sorted.at(-1) ?? extra[0]
    const at = (share) => sorted[Math.round((sorted.length - 1) * share)],
      most = at(0.9) - at(0.1)
    if (most > 0 && high - low > 6 * (at(0.95) - at(0.05))) {
      low = Math.max(low, at(0.1) - most / 2)
      high = Math.min(high, at(0.9) + most / 2)
    }
    return { low: Math.min(low, ...extra), high: Math.max(high, ...extra) }
  }

  /**
   * The points of a curve, in pieces. Where its formula has no value, and where it jumps, one piece ends
   * and another begins, so that nothing is drawn that is not there. `tall` is the height of the picture.
   */
  function traceCurve(height, from, to, tall, count = 160) {
    const pieces = [[]],
      add = (x, y) => pieces.at(-1).push([x, y]),
      cut = () => pieces.at(-1).length && pieces.push([])
    let a = from,
      high = height(from)
    if (Number.isFinite(high)) add(a, high)
    for (const b of spread(from, to, count).slice(1)) {
      const next = height(b)
      if (Number.isFinite(high) && Number.isFinite(next)) {
        const gap = Math.abs(next - high) > tall / 40 && jumpBetween(height, a, high, b, next)
        if (gap) {
          add(...gap[0])
          cut()
          add(...gap[1])
        }
        add(b, next)
      } else if (Number.isFinite(high) || Number.isFinite(next)) {
        // The formula stops having a value somewhere in between. Draw the curve up to that place.
        let [inside, outside] = Number.isFinite(high) ? [a, b] : [b, a]
        for (let i = 0; i < 40; i++) {
          const middle = (inside + outside) / 2
          if (Number.isFinite(height(middle))) inside = middle
          else outside = middle
        }
        add(inside, height(inside))
        if (Number.isFinite(high)) cut()
        else add(b, next)
      }
      a = b
      high = next
    }
    return pieces.filter((piece) => piece.length)
  }

  /** The two edges of a jump between a and b, or null when the curve is only steep there. */
  function jumpBetween(height, a, low, b, high) {
    const whole = Math.abs(high - low),
      edges = () => [
        [a, low],
        [b, high],
      ]
    for (let i = 0; i < 40; i++) {
      const middle = (a + b) / 2,
        value = height(middle)
      if (middle === a || middle === b) break
      if (!Number.isFinite(value)) return edges()
      if (Math.abs(value - low) > Math.abs(high - value)) [b, high] = [middle, value]
      else [a, low] = [middle, value]
      // A steep curve rises a little less in each half. At a jump, one half has all of it.
      if (i === 4 && Math.abs(high - low) < whole * 0.6) return null
    }
    return Math.abs(high - low) > whole * 0.3 ? edges() : null
  }

  /** How steep a curve is at x, or NaN at a corner, at a jump and at its ends. */
  function slopeAt(curve, x, values, wide, tall) {
    if (!curve || curve.shape !== 'line') return NaN
    if (!curve.expr) {
      const after = curve.points.findIndex((point) => point[0] > x),
        next = after < 0 ? curve.points.length - 1 : Math.max(1, after),
        [x1, y1] = curve.points[next - 1] || [],
        [x2, y2] = curve.points[next] || []
      return (y2 - y1) / (x2 - x1)
    }
    const step = wide / 1e6,
      here = heightAt(curve, x, values),
      left = (here - heightAt(curve, x - step, values)) / step,
      right = (heightAt(curve, x + step, values) - here) / step
    return Math.abs(right - left) * wide > tall / 20 ? NaN : (left + right) / 2
  }
  /** A number with as many decimals as can be told apart on an axis of this length. */
  function figure(n, span) {
    const decimals = limit(Math.ceil(-Math.log10(span / 300)), 0, 6),
      value = Number(n.toFixed(decimals)) + 0
    const grouped = value.toLocaleString('en-US', { maximumFractionDigits: decimals }),
      short = Math.abs(value) >= 1e6 ? compact(value) : grouped
    return short.replace('-', '−')
  }
  /** A label that reads like a formula is set like one, and read aloud like one. */
  const isFormula = (label) => /[\^_=]|sqrt\(/.test(label),
    sayLabel = (label) => (isFormula(label) ? mathWords(label) : label)
  const figureAcross = (x, { low, high, isYear }) => (isYear ? String(Math.round(x)) : figure(x, high - low))
  /** How steep a curve is, in three digits. A slope that nobody could see is none. */
  const slopeText = (slope, flat) =>
    'slope ' +
    (Math.abs(slope) < flat ? 0 : slope)
      .toLocaleString('en-US', { maximumSignificantDigits: 3 })
      .replace('-', '−')

  /**
   * What a plot shows after a step, for people who hear it: where each curve begins and ends and how far
   * it goes in between, and then what is marked. `values` and `dot` are those of plotState, or what the
   * learner has made of them. `up` is what plotRange gives.
   */
  function plotWords(scene, { on, values, dot }, up = plotRange(scene)) {
    const plot = plotOf(scene),
      tall = up.high - up.low,
      nameOf = (thing) => sayLabel(thing.label) || 'without a name',
      atX = (x) => figureAcross(x, plot.x),
      atY = (y) => figure(y, tall),
      place = (x, y) => atY(y) + ' at ' + atX(x)
    const isShown = ({ k }) => on.has(k)
    const curves = plot.curves.filter(isShown).map((curve) => {
      const points = curve.expr
        ? spread(plot.x.low, plot.x.high, SAMPLES).map((x) => [x, heightAt(curve, x, values)])
        : curve.points
      const real = points.filter(([, y]) => Number.isFinite(y))
      if (!real.length) return 'Curve ' + nameOf(curve) + ': no height'
      const first = real[0],
        last = real.at(-1),
        most = real.reduce((a, b) => (b[1] > a[1] ? b : a)),
        least = real.reduce((a, b) => (b[1] < a[1] ? b : a)),
        // Only a turn that stands out is worth a word.
        turns = (far) => far > tall / 50,
        // Near zero 1/x has no highest place. It leaves the picture there.
        peak = (name, edge, [x, y]) =>
          limit(y, up.low - tall * 1e-6, up.high + tall * 1e-6) === y
            ? name + ' ' + place(x, y)
            : 'leaves the picture at the ' + edge + ' near ' + atX(x)
      return [
        'Curve ' + nameOf(curve) + ': from ' + place(...first) + ' to ' + place(...last),
        turns(most[1] - Math.max(first[1], last[1])) && peak('highest', 'top', most),
        turns(Math.min(first[1], last[1]) - least[1]) && peak('lowest', 'bottom', least),
      ]
        .filter(Boolean)
        .join(', ')
    })
    const marks = plot.marks.filter(isShown).map((mark) => {
      const y = mark.on ? heightAt(plot.curve(mark.on), mark.x, values) : mark.y,
        where = [Number.isFinite(mark.x) && 'at ' + atX(mark.x), Number.isFinite(y) && 'height ' + atY(y)]
      return nameOf(mark) + ': ' + where.filter(Boolean).join(', ')
    })
    const areas = plot.areas.filter(isShown).map((area) => {
      const [under, above] = [area.under, area.above].map((k) => k && nameOf(plot.curve(k)))
      const between = above ? 'between ' + under + ' and ' + above : 'under ' + under
      return nameOf(area) + ': the area ' + between + ' from ' + atX(area.from) + ' to ' + atX(area.to)
    })
    const axes = [scene?.x?.label, scene?.y?.label].map((label) => sayLabel(text(label)))
    return [
      (axes[0] || 'Across') + ' from ' + atX(plot.x.low) + ' to ' + atX(plot.x.high),
      (axes[1] || 'Up') + ' from ' + atY(up.low) + ' to ' + atY(up.high),
      ...curves,
      ...marks,
      ...areas,
      dot && on.has(dot.curve) && 'The dot is on ' + nameOf(plot.curve(dot.curve)) + ' at ' + atX(dot.x),
    ]
      .filter(Boolean)
      .join('. ')
  }
  Object.assign(Scenes, { plotState, plotRange, plotWords, traceCurve })

  // ---- plot: the picture

  const named = (element, label) => {
    if (isFormula(label)) element.append(math(label))
    else element.textContent = label
    return element
  }
  const namesOf = (expr) => expr.match(/[A-Za-z_]\w*/g) || []
  const ticksBetween = (low, high, wanted) => {
    const scale = axis(low, high, wanted),
      near = (high - low) * 1e-6
    return { step: scale.step, at: scale.ticks.filter((tick) => tick >= low - near && tick <= high + near) }
  }

  function drawPlot(view, scene) {
    const plot = plotOf(scene)
    if (!plot.curves.length && !plot.marks.length)
      return view.stage.append(make('div', 'sc-empty', 'There is no curve to draw.'))
    const across = plot.x,
      up = plotRange(scene),
      wide = across.high - across.low,
      tall = up.high - up.low,
      xTicks = ticksBetween(across.low, across.high, 7),
      yTicks = ticksBetween(up.low, up.high, 7),
      xName = text(scene.x?.label),
      xText = (x) => figureAcross(x, across),
      tickText = (tick, step) => compact(tick, step).replace('-', '−')
    // The words beside the axes decide how much of the stage is left for the curves.
    const roomFor = (labels, size, most) => Math.min(most, Math.max(0, ...labels.map(widthOf)) * size),
      hasDot = list(scene.steps).some((step) => step?.at),
      plates = hasDot ? [1 / 3, 11 / 15].map((share) => figure(up.low + tall * share, tall)) : [],
      yNumbers = yTicks.at.map((tick) => tickText(tick, yTicks.step)),
      curveNames = plot.curves.map((curve) => curve.label)
    const sliderNames = plot.vars.map((v) => text(v.label) || String(v.k)),
      // Beside the name of a slider stands its number. A name without enough room takes a second line.
      nameRoom = Math.min(560, (W - 2 * PAD - 56) / Math.max(1, sliderNames.length)) - 100,
      controlsAt = H - (roomFor(sliderNames, 25, 999) > nameRoom ? 126 : 96)
    const box = {
      left: Math.max(PAD + 62, PAD + 18 + roomFor(yNumbers, 25, 130), 40 + roomFor(plates, 30, 190)),
      right: W - 30 - Math.max(18, roomFor(curveNames, 31, 220)),
      top: 92,
      bottom: sliderNames.length ? controlsAt - 86 : H - 100,
    }
    const px = (x) => box.left + ((x - across.low) / wide) * (box.right - box.left),
      py = (y) => limit(box.bottom - ((y - up.low) / tall) * (box.bottom - box.top), -4000, 4000),
      isIn = (y) => y >= up.low - tall * 1e-6 && y <= up.high + tall * 1e-6

    // ---- What never moves: the axes and their names
    const svg = shape('svg', { class: 'sc-plane', viewBox: '0 0 ' + W + ' ' + H, 'aria-hidden': 'true' })
    view.stage.append(svg)
    const draw = (parent, name, attributes, content) => {
      const element = shape(name, attributes, content)
      parent.append(element)
      return element
    }
    const flat = (y) => 'M' + round(box.left) + ' ' + round(y) + 'H' + round(box.right),
      upright = (x) => 'M' + round(x) + ' ' + box.top + 'V' + box.bottom
    const numbers = [] // those at the axes
    const addTick = (x, y, side, shown) => {
      const attributes = { x: round(x), y: round(y), class: 'sc-plane-tick', 'text-anchor': side }
      numbers.push({ x, y, side, w: widthOf(shown) * 25, element: draw(svg, 'text', attributes, shown) })
    }
    yTicks.at.forEach((tick, i) => {
      draw(svg, 'path', { d: flat(py(tick)), class: 'sc-plane-grid' })
      addTick(box.left - 14, py(tick) + 8, 'end', yNumbers[i])
    })
    for (const tick of xTicks.at) {
      draw(svg, 'path', { d: upright(px(tick)), class: 'sc-plane-grid' })
      addTick(px(tick), box.bottom + 34, 'middle', across.isYear ? xText(tick) : tickText(tick, xTicks.step))
    }
    draw(svg, 'path', { d: flat(isIn(0) ? py(0) : box.bottom), class: 'sc-plane-axis' })
    const origin = 0 >= across.low && 0 <= across.high ? px(0) : box.left
    draw(svg, 'path', { d: upright(origin), class: 'sc-plane-axis' })
    // The words in the picture are for the eyes. This paragraph tells the same to people who hear it.
    const words = make('p', 'sc-hidden')
    view.stage.append(words)
    const add = (className, label) => {
      const element = named(make('div', className), label)
      element.setAttribute('aria-hidden', 'true')
      view.stage.append(element)
      return element
    }
    const yName = text(scene.y?.label)
    if (yName) place(add('sc-plane-name', yName), { x: PAD, y: 34 })
    if (xName)
      place(add('sc-plane-name sc-plane-across', xName), {
        x: box.left,
        y: box.bottom + 50,
        w: box.right - box.left,
      })

    // ---- What a step can show. Each thing knows how much of it is drawn so far, from 0 to 1.
    /**
     * A window that hides what lies outside the axes, with `room` for the width of a line or of a dot at their
     * ends. Its width uncovers a curve from left to right.
     */
    const windowIn = (parent, room = 5) => {
      const top = box.top - room,
        height = box.bottom - box.top + 2 * room,
        frame = draw(parent, 'svg', { y: top, height })
      frame.room = room
      frame.uncover = (from, to) => {
        const width = Math.max(0, to - from)
        frame.setAttribute('x', round(from))
        frame.setAttribute('width', round(width))
        frame.setAttribute('viewBox', [round(from), top, round(width), height].join(' '))
      }
      frame.uncover(box.left - room, box.right + room)
      return frame
    }
    const layers = Object.fromEntries(
      ['areas', 'curves', 'marks', 'dot'].map((name) => [name, draw(svg, 'g', { class: 'sc-plot-' + name })]),
    )
    const tones = new Map(plot.curves.map((curve, i) => [curve.k, view.tone(curve.label, i)]))
    const things = []
    for (const area of plot.areas) {
      const group = draw(layers.areas, 'g', { class: 'sc-plot-area' + tones.get(area.under) }),
        frame = windowIn(group)
      things.push({
        ...area,
        is: 'area',
        drawn: 0,
        parts: [group],
        frame,
        fill: draw(frame, 'path'),
        name: add('sc-plot-label sc-plot-inside', area.label),
      })
    }
    for (const curve of plot.curves) {
      const tone = tones.get(curve.k),
        group = draw(layers.curves, 'g', { class: 'sc-plot-curve sc-plot-' + curve.shape + tone }),
        ghost = draw(windowIn(group), 'path', { class: 'sc-plot-ghost' }),
        frame = windowIn(group, curve.shape === 'dots' ? 9 : 5)
      things.push({
        ...curve,
        is: 'curve',
        drawn: 0,
        parts: [group],
        frame,
        ghost,
        line: draw(frame, 'path', { class: 'sc-plot-line' }),
        pen: draw(group, 'circle', { r: 8, class: 'sc-plot-pen' }),
        name: add('sc-plot-label sc-plot-name' + tone, curve.label),
      })
    }
    for (const mark of plot.marks) {
      const group = draw(layers.marks, 'g', { class: 'sc-plot-mark' }),
        isPoint = Number.isFinite(mark.x) && (!!mark.on || Number.isFinite(mark.y))
      things.push({
        ...mark,
        is: 'mark',
        drawn: 1,
        parts: [group],
        line: draw(group, 'path', { class: isPoint ? 'sc-plot-lead' : 'sc-plot-rule' }),
        ring: draw(group, 'circle', { r: 9 }),
        name: add('sc-plot-label sc-plot-note', mark.label),
      })
    }
    for (const thing of things) thing.parts.push(thing.name)

    // ---- The dot, its value on both axes, and how steep the curve is there
    const plate = (parent) => {
      const group = draw(parent, 'g', { class: 'sc-plot-plate' })
      return {
        group,
        back: draw(group, 'rect', { rx: 8, height: 38 }),
        number: draw(group, 'text', { y: 28 }),
      }
    }
    const dot = {
      group: layers.dot,
      trace: draw(layers.dot, 'g', { class: 'sc-plot-trace' }),
      guide: draw(layers.dot, 'path', { class: 'sc-plot-guide' }),
      touch: draw(layers.dot, 'path', { class: 'sc-plot-tangent' }),
      halo: draw(layers.dot, 'circle', { r: 22, class: 'sc-plot-halo' }),
      point: draw(layers.dot, 'circle', { r: 11, class: 'sc-plot-point' }),
      slope: draw(layers.dot, 'text', { class: 'sc-plot-slope' }),
      x: plate(layers.dot),
      y: plate(layers.dot),
    }
    const plateWidth = (content) => widthOf(content) * 30 + 22
    function setPlate({ group, back, number: shown }, x, y, content, right) {
      const w = plateWidth(content)
      shown.textContent = content
      shown.setAttribute('x', round(w / 2))
      back.setAttribute('width', round(w))
      group.setAttribute('transform', 'translate(' + round(right ? x - w : x - w / 2) + ' ' + round(y) + ')')
    }
    /** The places of the numbers at which a mark stands that can be seen: the words are about them. */
    function markedNumbers(isLevel) {
      const marks = things.filter((thing) => thing.is === 'mark' && thing.name.classList.contains('sc-shown')),
        places = marks.map(({ at }) => (at.isPoint || at.isLevel === isLevel ? (isLevel ? at.y : at.x) : NaN))
      return numbers
        .filter((one) => (one.side === 'end') === isLevel)
        .map((one) => ({ w: one.w, at: isLevel ? one.y - 8 : one.x }))
        .filter((one) => places.some((place) => Math.abs(place - one.at) < 1))
    }
    /**
     * How far a value steps aside for such a number, which needs this much `room` between the two middles.
     * It steps no further than `most`, so that it still lies at its dot. Nearer than that the number goes, and
     * the value comes back to the middle, without a jump.
     */
    function stepAside(from, { at }, room, most) {
      const gap = Math.abs(from - at),
        way = Math.max(0, gap >= room - most ? room - gap : (most * gap) / (room - most))
      return from < at ? -way : way
    }

    // ---- From numbers to the picture
    // What is on the screen now. Steps and the learner change this, and render() draws it.
    const seen = { values: {}, ghost: null, dot: null, trace: null }
    const heightOf = (key, x, values = seen.values) => heightAt(plot.curve(key), x, values)

    function pathOf(pieces) {
      return pieces
        .map((piece) => 'M' + piece.map(([x, y]) => round(px(x)) + ' ' + round(py(y))).join('L'))
        .join('')
    }
    /** The pieces of a curve for these values of the sliders, in the order in which a pen draws them. */
    function piecesOf(curve, values) {
      if (curve.expr) return traceCurve((x) => heightAt(curve, x, values), across.low, across.high, tall)
      if (curve.shape === 'line') return [curve.points]
      if (curve.shape === 'dots') return curve.points.map((point) => [point, point])
      // The height stays until the next point, and then it jumps.
      const stairs = []
      for (const [x, y] of curve.points) {
        if (stairs.length) stairs.push([x, stairs.at(-1)[1]])
        stairs.push([x, y])
      }
      return [stairs]
    }
    /** Where a curve ends, or where it leaves the picture for good: there its name stands. */
    function endOf(pieces) {
      const points = pieces.flat()
      let i = points.length - 1
      while (i >= 0 && !(isIn(points[i][1]) && points[i][0] <= across.high && points[i][0] >= across.low)) i--
      if (i < 0) return null
      const [x, y] = points[i],
        next = points[i + 1]
      if (!next || next[0] === x || !Number.isFinite(next[1])) return { x: px(x), y: py(y), side: 0 }
      const edge = next[1] > y ? up.high : up.low,
        share = next[1] === y ? 0 : (edge - y) / (next[1] - y)
      return { x: px(x + (next[0] - x) * limit(share, 0, 1)), y: py(edge), side: next[1] > y ? 1 : -1 }
    }

    /**
     * A curve that jumps at its very end, as a saw does, ends where nobody looks for its name. It visibly
     * arrives where its last real stretch ends, so the name is placed there.
     */
    function arrivalOf(pieces) {
      const at = pieces.findLastIndex((piece) => px(piece.at(-1)[0]) - px(piece[0][0]) >= 12)
      if (at < 0) return pieces
      let stretch = pieces[at]
      // Measured points and stairs jump within one piece.
      while (stretch.length > 1 && stretch.at(-1)[0] === stretch.at(-2)[0]) stretch = stretch.slice(0, -1)
      const jump = Math.abs(py(pieces.at(-1).at(-1)[1]) - py(stretch.at(-1)[1]))
      return jump > 40 ? [...pieces.slice(0, at), stretch] : pieces
    }

    function render() {
      const names = []
      for (const thing of things) {
        if (thing.is === 'curve') {
          const pieces = piecesOf(thing, seen.values),
            { room } = thing.frame,
            edge = box.left - room + (box.right - box.left + 2 * room) * thing.drawn
          thing.line.setAttribute('d', pathOf(pieces))
          thing.frame.uncover(box.left - room, edge)
          const ghosted = seen.ghost && thing.expr && thing.drawn === 1
          thing.ghost.setAttribute('d', ghosted ? pathOf(piecesOf(thing, seen.ghost)) : '')
          const at = across.low + ((edge - box.left) / (box.right - box.left)) * wide,
            y = thing.shape === 'dots' ? NaN : heightOf(thing.k, at)
          const isDrawing = thing.drawn > 0 && thing.drawn < 1 && isIn(y)
          thing.pen.style.display = isDrawing ? '' : 'none'
          if (isDrawing) place2(thing.pen, px(at), py(y))
          const end = endOf(thing.shape === 'dots' ? pieces : arrivalOf(pieces))
          thing.name.style.visibility = end && thing.drawn > 0.98 ? '' : 'hidden'
          if (end) names.push({ thing, ...end })
        } else if (thing.is === 'area') {
          const from = px(thing.from),
            to = from + (px(thing.to) - from) * thing.drawn,
            xs = spread(thing.from, thing.to, 80)
          const top = xs.map((x) => [x, heightOf(thing.under, x)]).filter(([, y]) => Number.isFinite(y)),
            base = top.map(([x]) => [x, thing.above ? heightOf(thing.above, x) : limit(0, up.low, up.high)])
          const ring = [...top, ...base.reverse().filter(([, y]) => Number.isFinite(y))]
          thing.fill.setAttribute('d', ring.length > 2 ? pathOf([ring]) + 'Z' : '')
          thing.frame.uncover(from, to)
          const { at = (thing.from + thing.to) / 2, share = 0.5, w, h = 34 } = thing.words || {},
            { a, b } = edgesOf(thing, at, seen.values)
          // Where the area is too flat for its name, the name stands above it.
          const middle = b - a < h ? a - 8 - h / 2 : a + (b - a) * share
          place(thing.name, { x: px(at), y: middle, w })
          thing.spot = w ? { x: px(at) - w / 2, y: middle - h / 2, w, h } : null
          thing.name.style.opacity = thing.drawn > 0.9 ? '' : 0
        } else {
          const y = thing.on ? heightOf(thing.on, thing.x) : thing.y,
            isPoint = Number.isFinite(thing.x) && Number.isFinite(y),
            isShown = isPoint ? isIn(y) : !thing.on
          thing.ring.style.display = isPoint && isShown ? '' : 'none'
          const rule = Number.isFinite(y) ? flat(py(y)) : upright(px(thing.x))
          thing.line.setAttribute('d', isPoint || !isShown ? '' : rule)
          thing.name.style.visibility = isShown ? '' : 'hidden'
          if (isPoint) place2(thing.ring, px(thing.x), py(y))
          thing.at = {
            x: Number.isFinite(thing.x) ? px(thing.x) : box.right,
            y: Number.isFinite(y) ? py(y) : box.top,
            isPoint,
            isLevel: !isPoint && Number.isFinite(y),
          }
          if (thing.words) putNote(thing)
        }
      }
      setNames(names)
      renderDot()
    }
    const place2 = (circle, x, y) => {
      circle.setAttribute('cx', round(x))
      circle.setAttribute('cy', round(y))
    }
    /** The upper and the lower edge of an area at x, on the stage. */
    function edgesOf({ under, above }, x, values) {
      const inside = (y) => py(limit(Number.isFinite(y) ? y : 0, up.low, up.high)),
        ends = [inside(heightOf(under, x, values)), inside(above ? heightOf(above, x, values) : 0)]
      return { a: Math.min(...ends), b: Math.max(...ends) }
    }
    /** How wide words are in one line, and in two lines of about the same length. */
    function widthsOf(label, size) {
      const parts = label.split(' '),
        width = (from, to) => widthOf(parts.slice(from, to).join(' ')) * size,
        halves = parts.slice(1).map((_, i) => Math.max(width(0, i + 1), width(i + 1)))
      return { one: width(0), two: Math.min(...halves) + 4 }
    }
    /** The names of the curves stand at their ends, and move apart when they would touch. */
    function setNames(names) {
      names.sort((a, b) => a.y - b.y)
      const near = (a, b) => Math.abs(a.x - b.x) < 200
      for (const name of names) {
        const { one, two } = widthsOf(name.thing.label, 30),
          lines = one <= 220 ? 1 : two <= 220 ? 2 : 3
        name.w = Math.min(220, lines === 1 ? one : two)
        name.h = 2 + 32 * lines
        name.top = name.y - name.h / 2 + (name.side > 0 ? -24 : name.side < 0 ? -16 : 0)
      }
      names.forEach((name, i) => {
        for (const other of names.slice(0, i))
          if (near(name, other)) name.top = Math.max(name.top, other.top + other.h + 2)
      })
      // From below as well, so that the last one does not run into the numbers of the axis.
      for (let i = names.length - 1; i >= 0; i--) {
        const name = names[i],
          under = names.slice(i + 1).filter((other) => near(name, other))
        name.top = Math.min(
          name.top,
          ...[box.bottom + 8, ...under.map(({ top }) => top - 2)].map((y) => y - name.h),
        )
        // A curve that ends shortly before the edge has its name beside the axes, where nothing else is.
        const isNearEdge = name.x > box.left + (box.right - box.left) * 0.8,
          x = name.side > 0 ? name.x + 8 : (isNearEdge ? box.right : name.x) + 15
        name.thing.spot = { x: Math.min(x, W - 20 - name.w), y: name.top, w: name.w, h: name.h }
        place(name.thing.name, { x: name.thing.spot.x, y: name.top })
      }
    }

    /** What words should not hide: curves and lines as points, and the words of these things as boxes. */
    function crowdOf(values, here, others = things) {
      const points = plot.curves.flatMap((curve) => piecesOf(curve, values).flat()),
        ink = points.map(([x, y]) => [px(x), py(y)]),
        boxes = others.flatMap((thing) => thing.spot || [])
      const line = (x1, y1, x2, y2) => {
        const count = Math.min(200, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 8)) || 1
        for (const share of spread(0, 1, count)) ink.push([x1 + (x2 - x1) * share, y1 + (y2 - y1) * share])
      }
      if (isIn(0)) line(box.left, py(0), box.right, py(0))
      if (origin > box.left) line(origin, box.top, origin, box.bottom)
      for (const { is, at } of things) {
        if (is !== 'mark') continue
        if (at.isPoint) boxes.push({ x: at.x - 12, y: at.y - 12, w: 24, h: 24 })
        else if (at.isLevel) line(box.left, at.y, box.right, at.y)
        else line(at.x, box.top, at.x, box.bottom)
      }
      const x = here ? px(here.x) : NaN,
        y = here ? py(heightAt(plot.curve(here.curve), here.x, values)) : NaN
      if (Number.isFinite(y)) {
        line(x, y, x, box.bottom)
        line(x, y, box.left, y)
        boxes.push({ x: x - 22, y: y - 22, w: 44, h: 44 })
        const { dx, dy } = here.tangent ? towards(here, values) : { dx: NaN }
        if (Number.isFinite(dx)) line(x - dx, y - dy, x + dx, y + dy)
      }
      return { ink, boxes }
    }
    /** What it costs when one of two places hides the other. */
    const clash = (a, b) =>
      b.x < a.x + a.w + 6 && a.x < b.x + b.w + 6 && b.y < a.y + a.h + 4 && a.y < b.y + b.h + 4 ? 400 : 0
    /** How bad a place for words is. To hide other words is worst, and to leave the picture comes next. */
    function costOf(spot, { ink, boxes }) {
      const { x, y, w, h, extra = 0 } = spot,
        hides = ([a, b]) => a > x - 7 && a < x + w + 7 && b > y - 6 && b < y + h + 6
      const isOut = x < box.left + 4 || x + w > W - 20 || y < 40 || y + h > box.bottom - 2,
        isBeside = x + w > box.right
      return (
        ink.filter(hides).length * 3 +
        sum(boxes.map((box) => clash(spot, box))) +
        (isOut ? 1000 : isBeside ? 10 : 0) +
        extra
      )
    }
    /**
     * The number of one place for each of these words. Where two places are equally good, the first one
     * looks best. Any two words choose together, because one alone often cannot get out of the way.
     */
    function choose(spots, crowd) {
      const alone = spots.map((places) => places.map((spot, i) => costOf(spot, crowd) + i)),
        chosen = alone.map((costs) => costs.indexOf(Math.min(...costs)))
      for (let round = 0, isBetter = true; isBetter && round < 5; round++) {
        isBetter = false
        for (let i = 1; i < spots.length; i++)
          for (let j = 0; j < i; j++) {
            const rest = spots.map((places, k) => places[chosen[k]]).filter((_, k) => k !== i && k !== j),
              [a, b] = [i, j].map((n) =>
                alone[n].map((cost, p) => cost + sum(rest.map((other) => clash(spots[n][p], other)))),
              ),
              both = (p, q) => a[p] + b[q] + clash(spots[i][p], spots[j][q])
            for (const p of a.keys())
              for (const q of b.keys())
                if (both(p, q) < both(chosen[i], chosen[j])) {
                  chosen[i] = p
                  chosen[j] = q
                  isBetter = true
                }
          }
      }
      return chosen
    }

    /**
     * Where the words go: beside what they name, where they hide neither a curve nor other words. This is
     * looked up once for every step, because words that hop around cannot be read.
     */
    function findPlaces({ values, dot: here }) {
      const before = { ...seen }
      Object.assign(seen, { values, dot: null })
      render()
      const isCurve = (thing) => thing.is === 'curve',
        crowd = crowdOf(values, here, things.filter(isCurve)),
        named = things.filter((thing) => thing.label && !isCurve(thing)),
        spots = named.map((thing) => (thing.is === 'area' ? spotsInside(thing, values) : spotsBeside(thing)))
      if (here?.tangent) spots.push(spotsOfSlope(here, values))
      const chosen = choose(spots, crowd)
      dot.side = here?.tangent ? chosen.at(-1) : null
      named.forEach((thing, i) => {
        const { at, share, x, y, w, h } = spots[i][chosen[i]]
        thing.words =
          thing.is === 'area' ? { at, share, w, h } : { x: x - thing.at.x, y: y - thing.at.y, w, h }
      })
      Object.assign(seen, before)
    }
    /** Places for the name of an area: inside it, from the middle outwards, in one line or in two. */
    function spotsInside(area, values) {
      const { one, two } = widthsOf(area.label, 29)
      const inLines = (w, h) => {
        const reach = Math.min(((w / 2 + 9) / (box.right - box.left)) * wide, (area.to - area.from) / 2)
        return [4, 3, 5, 2, 6, 1, 7, 0, 8].flatMap((i) => {
          const at = area.from + reach + ((area.to - area.from - 2 * reach) * i) / 8,
            x = px(at) - w / 2,
            { a, b } = edgesOf(area, at, values)
          if (b - a < h) return { at, x, y: a - 8 - h, w, h, extra: 50 }
          const sides = [at - reach, at + reach].map((end) => edgesOf(area, end, values))
          return [0.5, 0.6, 0.4, 0.75, 0.25].map((share) => {
            const y = a + (b - a) * share - h / 2,
              // The middle looks best, and it is enough when no corner sticks out far.
              out = Math.max(0, ...sides.flatMap((side) => [side.a + 4 - y, y + h + 4 - side.b]))
            return { at, share, x, y, w, h, extra: out + Math.abs(share - 0.5) * 40 }
          })
        })
      }
      return [...inLines(one, 34), ...(two < one * 0.8 ? inLines(two, 64) : [])]
    }
    /** Places for the words of a mark: around its ring, or along its line. */
    function spotsBeside({ label, at }) {
      const { one, two } = widthsOf(label, 27),
        isLong = one > 250 && two < one,
        w = isLong ? two : one,
        h = isLong ? 62 : 34
      const around = (d) => [
        [10 + d, -h - d],
        [-w - 10 - d, -h - d],
        [10 + d, d],
        [-w - 10 - d, d],
        [-w / 2, -h - 10 - d],
        [-w / 2, 10 + d],
        [10 + d, -h / 2],
        [-w - 10 - d, -h / 2],
      ]
      const places = at.isPoint
        ? [8, 40, 80, 120].flatMap(around)
        : at.isLevel
          ? spread(-w - 8, box.left - box.right + 8, 8).flatMap((x) => [-h - 5, 7].map((y) => [x, y]))
          : spread(6, box.bottom - box.top - h - 8, 8).flatMap((y) => [11, -w - 11].map((x) => [x, y]))
      return places.map(([x, y]) => ({ x: at.x + x, y: at.y + y, w, h }))
    }
    function putNote(thing) {
      const { name, at, line } = thing,
        { x, y, w, h } = thing.words
      thing.spot = { x: at.x + x, y: at.y + y, w, h }
      place(name, { x: at.x + x, y: at.y + y, w })
      // The words end where the mark begins, or begin where it ends.
      name.style.textAlign = x >= 0 ? 'left' : x + w <= 0 ? 'right' : 'center'
      if (!at.isPoint || name.style.visibility) return
      // Words that had to go further away keep a thin line to their mark.
      const dx = limit(0, x, x + w),
        dy = limit(0, y, y + h),
        far = Math.hypot(dx, dy),
        along = (n) => round(at.x + (dx * n) / far) + ' ' + round(at.y + (dy * n) / far)
      if (far > 30) line.setAttribute('d', 'M' + along(15) + 'L' + along(far - 4))
    }

    function renderDot() {
      const { dot: here } = seen
      dot.group.style.display = here ? '' : 'none'
      for (const { element } of numbers) element.style.visibility = ''
      if (!here) return
      // On its way to another curve the dot leaves the one and lands on the other.
      const own = heightOf(here.curve, here.x),
        y = here.leaves ? own * here.mix + heightOf(here.leaves, here.x) * (1 - here.mix) : own
      const isShown = Number.isFinite(y) && isIn(y),
        cx = px(here.x),
        cy = py(y)
      for (const part of [dot.guide, dot.halo, dot.point, dot.y.group])
        part.style.display = isShown ? '' : 'none'
      const w = plateWidth(xText(here.x)),
        beside = ({ w: own }) => (w + own) / 2 + 3
      const plateX = cx + sum(markedNumbers(false).map((one) => stepAside(cx, one, beside(one), w / 2 - 12))),
        plateY = cy + sum(markedNumbers(true).map((one) => stepAside(cy, one, 31, 13)))
      setPlate(dot.x, plateX, box.bottom + 7, xText(here.x))
      // A number at an axis that the plate would cover in part is hidden.
      for (const one of numbers) {
        const isUp = one.side === 'end',
          free = isUp ? Math.abs(one.y - 8 - plateY) - 31 : Math.abs(one.x - plateX) - beside(one)
        if (free < -0.01 && (isShown || !isUp)) one.element.style.visibility = 'hidden'
      }
      const { slope } = towards(here, seen.values),
        isSteep = here.tangent > 0 && isShown && Number.isFinite(slope)
      input.value = here.x
      const height = Number.isFinite(y) ? 'height ' + figure(y, tall) : 'no height',
        told = [xText(here.x), height, isSteep && saySlope(slope)]
      input.setAttribute('aria-valuetext', told.filter(Boolean).join(', '))
      for (const part of [dot.touch, dot.slope]) part.style.display = isSteep ? '' : 'none'
      if (!isShown) return
      for (const part of [dot.halo, dot.point]) place2(part, cx, cy)
      setPlate(dot.y, box.left - 8, plateY - 19, figure(y, tall), true)
      const spot = round(cx) + ' ' + round(cy)
      dot.guide.setAttribute('d', 'M' + spot + 'V' + box.bottom + 'M' + spot + 'H' + round(box.left))
      if (isSteep) renderTangent(here, cx, cy)
    }
    /** Half of the tangent, as a way on the stage. */
    function towards(here, values) {
      const slope = slopeAt(plot.curve(here.curve), here.x, values, wide, tall),
        x = (box.right - box.left) / wide,
        y = (-slope * (box.bottom - box.top)) / tall,
        scale = 165 / Math.hypot(x, y)
      return { slope, dx: x * scale, dy: y * scale }
    }
    const saySlope = (slope) => slopeText(slope, (tall / wide) * 0.004)
    /** Places for the words of the slope: at the two ends of the tangent, and around the dot. */
    function spotsOfSlope(here, values) {
      const { slope, dx, dy } = towards(here, values),
        w = widthOf(saySlope(slope)) * 33,
        x = px(here.x),
        y = py(heightAt(plot.curve(here.curve), here.x, values)),
        spot = (left, top) => ({ x: left, y: top, w, h: 36 })
      return [
        spot(x + dx + 12, y + dy - 18),
        spot(x - dx - 12 - w, y - dy - 18),
        spot(x + 32, y + 22),
        spot(x + 32, y - 58),
        spot(x - 32 - w, y - 58),
        spot(x - 32 - w, y + 22),
      ]
    }
    /** The number of the best of these places. The one that is in use stays as long as it is good enough. */
    function sideOf(here, values) {
      const crowd = crowdOf(values, here),
        costs = spotsOfSlope(here, values).map((spot, i) => costOf(spot, crowd) + i),
        best = Math.max(0, costs.indexOf(Math.min(...costs)))
      return costs[dot.side] <= costs[best] + 30 ? dot.side : best
    }
    function renderTangent(here, cx, cy) {
      const { slope, dx, dy } = towards(here, seen.values),
        { x, y } = spotsOfSlope(here, seen.values)[dot.side || 0],
        end = (side) => round(cx + side * dx * here.tangent) + ' ' + round(cy + side * dy * here.tangent)
      dot.touch.setAttribute('d', 'M' + end(-1) + 'L' + end(1))
      dot.slope.textContent = saySlope(slope)
      dot.slope.setAttribute('x', round(x))
      dot.slope.setAttribute('y', round(y + 28))
      dot.slope.style.opacity = here.tangent
    }
    /** Without movement, a hollow dot and a thin line show where the dot came from. */
    function renderTrace() {
      dot.trace.replaceChildren()
      const { trace: from, dot: to } = seen
      if (!from || !to || !still()) return
      const x1 = px(from.x),
        y1 = py(heightOf(from.curve, from.x, from.values)),
        x2 = px(to.x),
        y2 = py(heightOf(to.curve, to.x))
      const far = Math.hypot(x2 - x1, y2 - y1)
      if (!(far > 50)) return
      const along = (n) => [x1 + ((x2 - x1) * n) / far, y1 + ((y2 - y1) * n) / far],
        [x, y] = along(far - 18)
      draw(dot.trace, 'circle', { r: 10, cx: round(x1), cy: round(y1) })
      draw(dot.trace, 'path', { d: 'M' + [...along(14), ...along(far - 30)].map(round).join(' ') })
      dot.trace.append(arrowHead({ x, y, angle: Math.atan2(y2 - y1, x2 - x1) }))
    }

    // ---- What the learner can move: the sliders, and the dot along its curve
    const exact = (step) => axis(0, wide, 200).step || step,
      snap = (n, low, high, step) =>
        limit(Number((Math.round((n - low) / step) * step + low).toPrecision(12)), low, high)
    let latest = -1,
      isHeld = false // the learner has moved something since this step
    /** The learner takes over: finish what the step began, and from then on follow the hand. */
    function take(change) {
      if (!isHeld) show(latest, true)
      isHeld = true
      seen.trace = null
      change()
      const state = plotState(scene, latest),
        isAway = Object.keys(state.values).some((k) => state.values[k] !== seen.values[k])
      if (seen.dot?.tangent) dot.side = sideOf(seen.dot, seen.values)
      seen.ghost = isAway ? state.values : null
      setSliders()
      render()
      renderTrace()
      words.textContent = plotWords(scene, { ...state, values: seen.values, dot: seen.dot }, up)
    }
    const input = make('input', 'sc-plot-x')
    Object.assign(input, { type: 'range', min: across.low, max: across.high, step: exact(wide / 100) })
    input.setAttribute('aria-label', 'Move the dot along the curve' + (xName ? ': ' + sayLabel(xName) : ''))
    input.addEventListener('input', () => {
      const x = number(input.value)
      take(() => seen.dot && (seen.dot.x = pointNear(plot.curve(seen.dot.curve), x)))
    })
    // A step of the slider is shorter than the way to the next measured point, and would snap straight back.
    const KEYS = { ArrowLeft: -1, ArrowDown: -1, PageDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: 1 }
    input.addEventListener('keydown', (event) => {
      const way = own(KEYS, event.key),
        curve = plot.curve(seen.dot?.curve)
      if (!way || curve?.shape !== 'dots') return
      event.preventDefault()
      const beyond = curve.points.map(([x]) => x).filter((x) => way * (x - seen.dot.x) > 0)
      if (beyond.length) take(() => seen.dot && (seen.dot.x = way > 0 ? beyond[0] : beyond.at(-1)))
    })
    const zone = draw(svg, 'rect', {
      x: round(box.left),
      y: box.top,
      width: round(box.right - box.left),
      height: box.bottom - box.top,
      class: 'sc-plot-zone',
    })
    let pulling = false
    const pull = (event) => {
      const edge = zone.getBoundingClientRect(),
        x = across.low + ((event.clientX - edge.left) / edge.width) * wide
      const near = (curve) => pointNear(curve, snap(x, across.low, across.high, exact(wide / 100)))
      take(() => seen.dot && (seen.dot.x = near(plot.curve(seen.dot.curve))))
    }
    zone.addEventListener('pointerdown', (event) => {
      if (!seen.dot) return
      pulling = true
      pull(event)
      zone.setPointerCapture(event.pointerId)
    })
    zone.addEventListener('pointermove', (event) => pulling && pull(event))
    for (const end of ['pointerup', 'pointercancel']) zone.addEventListener(end, () => (pulling = false))

    const sliders = plot.vars.map((v, i) => {
      const low = number(v.min),
        high = number(v.max),
        step = number(v.step) > 0 ? number(v.step) : (high - low) / 100
      const control = make('label', 'sc-control'),
        head = make('div', 'sc-control-head'),
        shown = make('b'),
        slider = make('input')
      head.append(named(make('span'), sliderNames[i]), shown)
      Object.assign(slider, { type: 'range', min: low, max: high, step })
      slider.setAttribute('aria-label', sayLabel(sliderNames[i]))
      slider.addEventListener('input', () => {
        const value = snap(number(slider.value), low, high, step)
        take(() => (seen.values[v.k] = value))
      })
      control.append(head, slider)
      return { v, control, shown, slider, written: sliderText({ ...v, step }, scene.steps) }
    })
    if (sliders.length) {
      const controls = make('div', 'sc-plot-controls')
      controls.append(...sliders.map(({ control }) => control))
      place(controls, { x: PAD, y: controlsAt, w: W - 2 * PAD })
      view.stage.append(controls)
    }
    function setSliders() {
      for (const { v, shown, slider, written } of sliders) {
        slider.value = seen.values[v.k]
        // The slider itself rounds to its steps.
        shown.textContent = written(seen.values[v.k]).replace('-', '−')
        slider.setAttribute('aria-valuetext', shown.textContent)
      }
    }
    view.stage.append(input)
    view.interactive = true

    // ---- The steps
    function show(step, instant) {
      latest = step
      const state = plotState(scene, step),
        { values, before } = state
      isHeld = false
      words.textContent = plotWords(scene, state, up)
      findPlaces(state)
      // What this step is about keeps its full colour. Everything else steps back.
      const lit = new Set(state.now),
        bentBy = Object.keys(values).filter((k) => before.values && before.values[k] !== values[k])
      if (state.moved) lit.add(state.dot.curve)
      for (const { is, k, under, above, expr } of things) {
        if (is === 'area' && lit.has(k)) for (const key of [under, above]) lit.add(key)
        if (is === 'curve' && namesOf(expr).some((name) => bentBy.includes(name))) lit.add(k)
      }
      const isNew = []
      for (const thing of things) {
        const on = state.on.has(thing.k)
        if (on && !thing.parts[0].classList.contains('sc-shown') && thing.is !== 'mark') thing.drawn = 0
        for (const part of thing.parts) {
          part.classList.toggle('sc-shown', on)
          part.classList.toggle('sc-current', state.now.has(thing.k))
          part.classList.toggle('sc-past', lit.size > 0 && !lit.has(thing.k))
        }
        if (on && thing.drawn < 1) isNew.push(thing)
      }
      const isVisible = state.dot && state.on.has(state.dot.curve)
      dot.group.classList.toggle('sc-current', state.moved)
      dot.group.classList.toggle('sc-past', lit.size > 0 && !lit.has(state.dot?.curve))
      for (const { v, control } of sliders)
        control.classList.toggle('sc-current', bentBy.includes(String(v.k)))
      input.disabled = !isVisible
      zone.classList.toggle('sc-plot-grab', !!isVisible)
      seen.ghost = before.values
      seen.trace = before.dot && isVisible ? { ...before.dot, values: before.values || values } : null

      const parts = []
      const from = { ...seen.values },
        bends = Object.keys(values).filter((k) => from[k] !== values[k])
      if (
        bends.length &&
        things.some((thing) => thing.is === 'curve' && thing.drawn > 0 && state.on.has(thing.k))
      )
        parts.push({
          lasts: motion.morph,
          paint: (t) => bends.forEach((k) => (seen.values[k] = blend(from[k], values[k], glide(t)))),
        })
      else seen.values = { ...values }
      const grow = (kind, lasts) => {
        const coming = isNew.filter((thing) => thing.is === kind).map((thing) => [thing, thing.drawn])
        if (coming.length)
          parts.push({
            lasts,
            paint: (t) => coming.forEach(([thing, drawn]) => (thing.drawn = blend(drawn, 1, glide(t)))),
          })
      }
      grow('curve', motion.morph + 200)
      const old = seen.dot,
        next = isVisible ? { ...state.dot, tangent: state.dot.tangent ? 1 : 0 } : null
      if (!next || !old) {
        seen.dot = null
        if (next)
          parts.push({
            lasts: motion.enter,
            paint: (t) => (seen.dot = t > 0 ? { ...next, tangent: next.tangent * t } : null),
          })
      } else {
        const leaves = old.curve === next.curve ? null : old.curve,
          start = { x: old.x, tangent: old.tangent }
        seen.dot = { ...next, ...start, leaves, mix: 0 }
        if (leaves || start.x !== next.x || start.tangent !== next.tangent)
          parts.push({
            lasts: motion.travel(px(next.x) - px(start.x)),
            paint(t) {
              const done = glide(t)
              Object.assign(seen.dot, {
                mix: done,
                x: pointNear(plot.curve(next.curve), blend(start.x, next.x, done)),
                tangent: blend(start.tangent, next.tangent, done),
              })
              if (t >= 1) seen.dot.leaves = null
            },
          })
        else seen.dot.leaves = null
      }
      grow('area', 700)
      inTurn(view, parts, instant, () => {
        setSliders()
        render()
      })
      renderTrace()
    }
    seen.values = { ...plotState(scene, -1).values }
    view.after = (now, instant, step) => show(step, instant)
  }
  Scenes.add('plot', { elements: ['curves', 'marks', 'areas'], draw: drawPlot, sliders: true })
})()
