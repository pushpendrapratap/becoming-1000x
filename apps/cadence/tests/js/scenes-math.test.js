// Checks reader/scenes-math.js without a browser: how a formula is understood, set and read aloud, where the
// terms of a derivation come from, what a plot shows after each step, and what the learner can move. How it
// looks has to be judged by eye, with tests/lessons/demo.html and the scenes of tests/lessons/math.json.
//
// Run with: node tests/js/scenes-math.test.js

'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { fakePage } = require('./fake-page')

const root = path.join(__dirname, '..', '..')
const source = path.join(root, 'reader', 'scenes-math.js')
const page = fakePage()
globalThis.Scenes = require(path.join(root, 'reader', 'scenes.js'))
const before = { globals: Object.keys(globalThis), scenes: Object.keys(Scenes), kit: Object.keys(Scenes.kit) }
require(source)
const { math, mathTree, mathWords, widthOf } = Scenes.kit

const samples = JSON.parse(fs.readFileSync(path.join(root, 'tests', 'lessons', 'math.json'), 'utf8'))
const [growth, valley, stone, penguin] = samples.scenes
const [fullPlot, fullDerivation] = samples.largest

// A scene that cannot be drawn says so in the console and on the stage. Here that is a failure.
const problems = []
console.error = (problem) => problems.push(String(problem))
function draw(scene) {
  const host = document.createElement('div')
  page.body.replaceChildren(host)
  const view = Scenes.draw(host, scene, { open() {}, images: () => [] })
  return { ...view, host, all: (selector) => host.querySelectorAll(selector) }
}
/** Random numbers that are the same in every run, so that a failure can be repeated. */
function numbersFrom(seed) {
  return (below) => {
    seed = (seed * 48271) % 2147483647
    return seed % below
  }
}

// ---- A formula as a tree

/** A tree on one line: {a / b} is a fraction, √{x} a root, x^{2} a power, and [m] a word that stands upright. */
const flat = (node) => {
  if (node.is) return node.is === 'words' ? '[' + node.text + ']' : node.text
  if (node.row) return node.row.map(flat).join(' ')
  if (node.group) return node.open + flat(node.group) + node.close
  if (node.over) return '{' + flat(node.over) + ' / ' + flat(node.under) + '}'
  if (node.root) return '√{' + flat(node.root) + '}'
  if (node.on) return node.mark + '{' + flat(node.on) + '}'
  return flat(node.base) + (node.sub ? '_{' + flat(node.sub) + '}' : '') + (node.sup ? '^{' + flat(node.sup) + '}' : '')
} // prettier-ignore
const trees = {
  // Products, and names that are words
  'x + 3 = 7': 'x + 3 = 7',
  '2*x - 1': '2 · x − 1',
  'mc^2': 'm c^{2}',
  mgh: 'm g h',
  'speed = distance/time': 'speed = {distance / time}',
  // Powers and indices
  'e^(-k t)': 'e^{− k t}',
  'x^-1': 'x^{− 1}',
  'x²': 'x^{2}',
  'x^2^3': 'x^{2^{3}}',
  'x_1^2 + v_max': 'x_{1}^{2} + v_{max}',
  'sin(x)^2': 'sin (x)^{2}',
  // Fractions. a/2g can be read in two ways, so it stays as it was written.
  '(a + b)/c': '{a + b / c}',
  '2x/3': '{2 x / 3}',
  '1/2mv^2': '{1 / 2} m v^{2}',
  'a/2g': 'a / 2 g',
  'a/b/c': '{{a / b} / c}',
  // Roots, distances, sums, limits and arrows
  'sqrt(x) + sqrt 2': '√{x} + √{2}',
  'abs(x - 1)': '|x − 1|',
  'sum_(i=1)^n i': '∑_{i = 1}^{n} i',
  'sum = 12': 'sum = 12',
  'sum x_i + log sum_i x_i': '∑ x_{i} + log ∑_{i} x_{i}',
  'real sum for n = 1: 1': 'real sum for n = 1 : 1',
  'sum of x = total sum': 'sum of x = total sum',
  'int_a^b f(x) dx': '∫_{a}^{b} f (x) d x',
  'lim_(x->0) 1/x': 'lim_{x → 0} {1 / x}',
  'vec(v) + hat(x) + bar(y) + dot(z)': '→{v} + ^{x} + ‾{y} + ˙{z}',
  // Greek letters, also those with a name of two letters, and signs
  'A = pi r^2': 'A = π r^{2}',
  'alpha + mu - Omega': 'α + μ − Ω',
  'Delta v/Delta t': '{Δ v / Δ t}',
  'a <= b >= c != d ~ e': 'a ≤ b ≥ c ≠ d ≈ e',
  'a -> inf => c +- 2': 'a → ∞ ⇒ c ± 2',
  '1,000.50 + .5': '1,000.50 + .5',
  // Units stand upright after a number. In algebra the same letters are quantities.
  '25 m/s': '25 [m] [/] [s]',
  '90 km/h = (90000 m)/(3600 s)': '90 [km] [/] [h] = {90000 [m] / 3600 [s]}',
  'd = 20 m/s * 5 s': 'd = 20 [m] [/] [s] · 5 [s]',
  'A = pi (3 m)^2': 'A = π (3 [m])^{2}',
  'E = 3 m g h': 'E = 3 m g h',
  'E = 1/2 m (g t)^2': 'E = {1 / 2} m (g t)^{2}',
  'h = v^2/(2 g)': 'h = {v^{2} / 2 g}',
  // Words
  '"any words" = 1': '[any] [words] = 1',
  'If it rains, the street is wet.': '[If] [it] [rains,] [the] [street] [is] [wet.]',
  '$5 + 3%': '[$] 5 + 3 [%]',
  // What is no formula stays as it is
  '[0, 1)': '[0 , 1)',
  '((a': '( ( a',
  'a/ + ^2': 'a / + ^ 2',
  '<b>x</b>': '< b > x < / b >',
  '': '',
}
for (const [line, tree] of Object.entries(trees)) assert.equal(flat(mathTree(line)), tree, line)
console.log('PASS ' + Object.keys(trees).length + ' formulas are understood, from powers to units')

// Each of these was once drawn as something that the text does not say.
const faithful = (rule, cases) => {
  for (const [line, tree] of Object.entries(cases)) assert.equal(flat(mathTree(line)), tree, line)
  console.log('PASS ' + rule)
}
faithful('a slash stays in the line where a name or a quantity goes on beyond it', {
  'margin = net income / total revenue': 'margin = net income / total revenue',
  'ROI = net profit/cost of investment': 'ROI = net profit / cost of investment',
  'v = 240 km / 3 h': 'v = 240 [km] / 3 [h]',
  '100 MB / 4 s': '100 [MB] / 4 [s]',
  'speed = distance / time': 'speed = {distance / time}',
  'net/total': '{net / total}',
  'cost/speed exp(-t)': '{cost / speed} exp (− t)', // a function is no second word of a name
})
faithful('with spaces around the slash, all of a product stands over it', {
  'F = G m M / r^2': 'F = {G m M / r^{2}}',
  'P = n R T / V': 'P = {n R T / V}',
  '60 beats / min': '{60 beats / min}',
  'x = y - m c / d': 'x = y − {m c / d}',
  'a b/c': 'a {b / c}',
  '1 / 2 m v^2': '{1 / 2} m v^{2}',
  // What stands in brackets, a sum, an integral and the d of dx say where the product under the bar ends.
  '1 / n sum_(i=1)^n x_i': '{1 / n} ∑_{i = 1}^{n} x_{i}',
  'int 1 / x dx': '∫ {1 / x} d x',
  'd / dx (x^2) = 2 x': '{d / d x} (x^{2}) = 2 x',
  'dy / du du / dx': '{d y / d u} {d u / d x}',
  'E = 1 / (4 pi epsilon_0) q / r^2': 'E = {1 / 4 π ε_{0}} {q / r^{2}}',
  '1 / (n - 1) sum_i x_i': '{1 / n − 1} ∑_{i} x_{i}',
  'f = 1 / sqrt(2 pi) e^(-x^2 / 2)': 'f = {1 / √{2 π}} e^{− {x^{2} / 2}}',
  'C dV / dt R': '{C d V / d t} R',
  'Delta y / Delta x (x - a)': '{Δ y / Δ x} (x − a)',
})
faithful('a line that can be read in two ways stays as it was written', {
  'a / b c / d': 'a / b c / d',
  'G M / (R + h)^2 m': 'G M / (R + h)^{2} m',
  '1 / (1 + r) (1 + g)': '1 / (1 + r) (1 + g)',
  '1 / f(x) g(x)': '1 / f (x) g (x)',
  'm / (2 k) T': 'm / (2 k) T',
  '1 / [A] k': '1 / [A] k',
  'F / dx y': 'F / d x y',
  'K = [C]^c [D]^d / [A]^a [B]^b': 'K = [C]^{c} [D]^{d} / [A]^{a} [B]^{b}',
  // The d of dm^3, of dL and of "de" is not that of dx, and a row sum is no sum sign.
  'c = 0.5 mol / 0.25 dm^3': 'c = 0.5 [mol] / 0.25 d m^{3}',
  'glucose = 180 mg / 2 dL': 'glucose = 180 [mg] / 2 d L',
  'vitesse = distance / temps de chute': 'vitesse = distance / temps d e chute',
  'weight = score / row sum': 'weight = score / row sum',
  // Without spaces, too, an amount is not torn apart.
  '0.2 mol/0.5 dm^3': '0.2 [mol] / 0.5 d m^{3}',
  '12 apples/3 children': '12 apples / 3 children',
  'income/total revenue': 'income / total revenue',
  '2x/3y': '2 x / 3 y',
  'a = 9 km/3': 'a = 9 [km] / 3',
  '0.5 price/cost': '0.5 {price / cost}', // the same value in both ways
  // And a name keeps the brackets that touch it.
  'r = V/gain(s, a) t / n': 'r = V / gain (s , a) {t / n}',
  'y / neg-log(x_1)': '{y / neg-log (x_{1})}',
})
faithful('an x is the letter x, because only the tutor knows when it means times', {
  '3 x mod 7 = 1': '3 x mod 7 = 1',
  "f'(x) = 2 x when x > 0": 'f ′ (x) = 2 x when x > 0',
  '12 x dollars = 96 dollars': '12 x dollars = 96 dollars',
  'after x hours = 60 x': 'after x hours = 60 x',
  'x^3 - x = (x - 1) x (x + 1)': 'x^{3} − x = (x − 1) x (x + 1)',
  '(x + 3)^2 = x^2 + 2 x 3 + 3^2': '(x + 3)^{2} = x^{2} + 2 x 3 + 3^{2}',
  'work = 5 N x distance': 'work = 5 N x distance',
  // But it does not begin what stands over a bar, where a times sign would belong to nothing.
  'score = part x 100 / total': 'score = part x {100 / total}',
  'memory = 2 x layers x batch / 1e9': 'memory = 2 x layers x {batch / 1e9}',
  'F = k x / m': 'F = {k x / m}',
  'y = sum_i x y_i / n': 'y = ∑_{i} {x y_{i} / n}',
})
faithful('a hyphen that touches a word is a hyphen, and between letters it is a minus', {
  'half-life = ln(2)/k': 'half-life = {ln (2) / k}',
  'year-over-year': 'year-over-year',
  'x-axis': 'x-axis',
  'x-y': 'x − y',
  'mc-mr': 'm c − m r',
  'x_i-mean': 'x_{i} − mean',
  'gain - cost': 'gain − cost',
})
faithful('after a number a hyphen joins a measure, and F1-score is one name', {
  '5-year survival = alive / diagnosed': '5 [-] year survival = {alive / diagnosed}',
  'F1-score / 2': '{F 1 [-] score / 2}',
  'F_1-score': 'F_{1} [-] score',
  'F₁-score': 'F_{1} [-] score',
  'keep = 1-dropout': 'keep = 1 − dropout',
  'error = 1-score': 'error = 1 − score',
  '2 * 1-score': '2 · 1 − score',
  '5 - year': '5 − year',
  // A root is no part of a name. A function can be one, so its hyphen stays what was written.
  'mean-sqrt(var)': 'mean − √{var}',
  'angle = arc-sin(x)': 'angle = arc-sin (x)',
  'loss = neg-log(p)': 'loss = neg-log (p)',
  'p = soft-max(z)': 'p = soft-max (z)',
  'log-sum-exp(z)': 'log-sum-exp (z)',
  'range = max-min': 'range = max − min',
  // A slash behind a name could divide only its last part, so it stays.
  'half-life/2': 'half-life / 2',
  'half-life^2/2': 'half-life^{2} / 2',
  'bits = size-log(n)/2': 'bits = size-log (n) / 2',
  'half-life / 2': '{half-life / 2}',
  't/half-life': '{t / half-life}',
})
faithful('brackets that hold two words and are divided or multiplied hold a difference', {
  '(new-old)/old': '{new − old / old}',
  'margin = (price-cost) / price': 'margin = {price − cost / price}',
  'rate * (new-old)': 'rate · (new − old)',
  '(price-cost)(units-returns)': '(price − cost) (units − returns)',
  'w + rate * (goal-guess) * x': 'w + rate · (goal − guess) · x',
  '100(new-old)/old': '{100 (new − old) / old}',
  '(cross-entropy)': '(cross-entropy)',
  'H (cross-entropy) = 2': 'H (cross-entropy) = 2',
  // Behind an amount they hold a remark.
  'T(n) = O(n^2) (worst-case)': 'T (n) = O (n^{2}) (worst-case)',
  'H(p, q) (cross-entropy)': 'H (p , q) (cross-entropy)',
  'p = 0.05 (two-sided) / 2': 'p = {0.05 (two-sided) / 2}',
})
faithful('a remark in brackets stays with its name', {
  'margin = profit (before tax) / revenue': 'margin = {profit (before tax) / revenue}',
  'revenue (pre-tax)/sales': '{revenue (pre-tax) / sales}',
  'net profit (before tax) / revenue': 'net profit (before tax) / revenue',
  'area = height (a + b)/2': 'area = height {a + b / 2}',
  'max_x (2 x)/(1 + x)': 'max_{x} {2 x / 1 + x}', // no remark, because max_x is no name
  'lim_(x -> 0) (sin x)/x': 'lim_{x → 0} {sin x / x}',
})
faithful('max_tokens is a name, and max_x is an operator with an index', {
  'room = max_tokens - used': 'room = max_tokens − used',
  'room = max_tokens-used': 'room = max_tokens − used',
  'gap = log_loss f(x)': 'gap = log_loss f (x)',
  'log_file_path': 'log_file_path',
  'sum_total / n': '{sum_total / n}',
  'sum_of_squares / n': '{sum_of_squares / n}',
  'sum_i x_i': '∑_{i} x_{i}',
  'int_max - 1': 'int_max − 1',
  'log_b x': 'log_{b} x',
  'max_(x in S) f(x)': 'max_{x in S} f (x)',
  'max_theta L': 'max_{θ} L',
  // An upper limit, a function such as Q(s, a) or the p^2 of a sum can only be what the operator is for.
  '1 - sum_classes p^2': '1 − ∑_{classes} p^{2}',
  'V = max_action Q(s, a)': 'V = max_{action} Q (s , a)',
  'int_start^end v(t) dt': '∫_{start}^{end} v (t) d t',
  'sum_first^last n': '∑_{first}^{last} n',
  // Everything else can stand beside a name as well.
  'max_tokens per request': 'max_tokens per request',
  'max_retries exceeded -> stop': 'max_retries exceeded → stop',
  'max_tokens (reply) <= 4096': 'max_tokens (reply) ≤ 4096',
  'max_tokens 4096': 'max_tokens 4096',
  'log_loss (test) > log_loss (train)': 'log_loss (test) > log_loss (train)',
  'layers max_len d_model': 'layers max_len d_{model}',
  'prod_cost (1 + margin)': 'prod_cost (1 + margin)',
  'depth = max_depth log(n)': 'depth = max_depth log (n)',
  'memory = max_len^2 * heads': 'memory = max_len^{2} · heads',
  'var = sum_squared^2 / n': 'var = {sum_squared^{2} / n}',
  'growth = int_rate^2': 'growth = int_rate^{2}',
  '2 * max_tokens': '2 · max_tokens',
})
faithful('a unit has no index', {
  'F = 3 m_1 + 2 m₂': 'F = 3 m_{1} + 2 m_{2}',
  'a = 4 N/m_1': 'a = 4 {N / m_{1}}',
  'V = 5 m^3': 'V = 5 [m]^{3}',
})
faithful('a number may have a power of ten, and a logarithm takes its base into a power', {
  '8e-9 * n': '8e-9 · n',
  '2.5E+6': '2.5E+6',
  '2 e^x': '2 e^{x}',
  'n^log_2(3)': 'n^{log_{2} (3)}',
  'n ^ log2(3)': 'n^{log_{2} (3)}',
  'n^log_b(a)': 'n^{log_{b} (a)}',
})
faithful('only Latin and Greek letters are multiplied, and words from right to left keep their order', {
  'का बल': 'का बल',
  '速度 = 距離': '速度 = 距離',
  'السرعة = المسافة الكلية / الزمن': 'السرعة = {المسافة الكلية / الزمن}',
  'كل إنسان فان': '[كل إنسان فان]',
  '"قوة الجذب" = F': '[قوة الجذب] = F',
})

// Whatever a tutor writes, no letter, no number and no sign may get lost on the way. Brackets, slashes and ^
// can turn into a fraction or a power, so they are not counted.
{
  const next = numbersFrom(7),
    parts = ['a', 'b', 'x', ' x ', 'yz', 'speed', 'K', '7', '42', '0.5', ' ', ' ', '+', '<', '!', ',', '%', '^', '_', '/', '(', ')', '[', '{', '}', '√', '²', '₁'] // prettier-ignore
  const usual = { '²': '2', '₁': '1', '×': 'x' },
    counted = (line) => [...line].map((c) => usual[c] || c).filter((c) => /[a-zK\d.+<!,%]/.test(c)).sort().join('') // prettier-ignore
  for (let i = 0; i < 4000; i++) {
    const line = Array.from({ length: 1 + next(14) }, () => parts[next(parts.length)]).join('')
    const pieces = math(line).textContent
    assert.equal(counted(pieces), counted(line), JSON.stringify(line) + ' became ' + JSON.stringify(pieces))
    // A formula that could not be read comes back as plain words, and then its signs are no signs.
    if (line.includes('+')) assert.match(JSON.stringify(mathTree(line)), /"sign"/, 'not read: ' + line)
  }
}
console.log('PASS 4000 random lines keep every letter, number and sign')

// And no picture may say something else than the text. Each of these formulas is made together with its value.
// Then the value is read off the tree, as a person reads it off the picture: a bar divides all that stands over
// it by all that stands under it, and a sum or a limit is taken of all that follows up to the next + or −.
// Every second one is written loosely, as in "0.5 mol / 0.25 dm^3": only a person knows where its halves end. There
// the slash may stay in the line, and it divides all that stands before it by all that stands behind it.
{
  const next = numbersFrom(11),
    pick = (from) => from[next(from.length)]
  // A name as it is written, and as it stands in the tree. Each has a value of its own.
  const letters = { ...Object.fromEntries([...'abcknpqrtvwxyzBGMPQRT'].map((letter) => [letter, letter])), x_1: 'x_{1}', v_0: 'v_{0}', m_1: 'm_{1}', alpha: 'α', theta: 'θ' }, // prettier-ignore
    long = ['price', 'cost', 'speed', 'income', 'half-life', 'break-even', 'max_tokens', 'log_size', 'sum_squared'],
    more = 'd m e L mol mg km apples net total row sum temps chute after hours left reply worst-case two-sided neg-log'.split(' '), // prettier-ignore
    values = new Map([...Object.values(letters), ...long, ...more].map((name, i) => [name, 1.3 + ((i * 41) % 97) / 13])) // prettier-ignore
  // What a function or a sum makes of a value. None of them is linear, so a factor on the wrong side shows.
  const functions = { sin: 2, cos: 3, ln: 5, exp: 7 },
    operators = { '∑': 11, '∏': 13, '∫': 17, lim: 19, max: 23, argmin: 29 },
    written = ['sum_(i=1)^n', 'sum_i', 'prod_(i=1)^n', 'int_0^1', 'lim_(x->0)', 'max_x', 'max_(theta)', 'argmin_w'],
    symbols = { sum: '∑', prod: '∏', int: '∫' },
    change = (size, value) => size + size * Math.cbrt(value)

  // ---- Making one: { t: its text, v: its value }
  const amount = () => {
    const kind = next(7)
    if (!kind) return { ...pick([{ t: '2', v: 2 }, { t: '100', v: 100 }, { t: '0.5', v: 0.5 }]), isNumber: true } // prettier-ignore
    if (kind < 3) return ((name) => ({ t: name, v: values.get(name), isWord: true }))(pick(long))
    return ((name) => ({ t: name, v: values.get(letters[name]) }))(pick(Object.keys(letters)))
  }
  // A name with a hyphen does not stand in brackets alone, because (new-old)/old is a difference.
  const inBrackets = (made) => (/^[a-z]+-[a-z]+$/.test(made.t) ? made : { t: '(' + made.t + ')', v: made.v })
  const factor = (depth) => {
    const kind = next(9)
    if (kind === 0 && depth) return inBrackets(sumOf(depth - 1))
    if (kind === 1) {
      const name = pick([...Object.keys(functions), 'neg-log']),
        of = depth ? sumOf(depth - 1) : amount()
      // The page does not know this function. To it, that is a name with something in brackets behind it.
      if (name === 'neg-log') return { t: name + '(' + of.t + ')', v: values.get(name) * of.v, isWord: true }
      return { t: name + '(' + of.t + ')', v: change(functions[name], of.v) }
    }
    const made = amount()
    return kind === 2 ? { ...made, t: made.t + '^2', v: made.v ** 2 } : made
  }
  /** One after the other. Before a number, between two words and behind max_tokens people write a times sign. */
  const times = (a, b) => {
    if (!a) return b
    const isWritten = b.isNumber || (a.isWord && b.isWord) || /[a-z]{3}_[a-z]+$/.test(a.t) || (a.isClosed && b.t.startsWith('(')) || !next(5) // prettier-ignore
    return { ...b, t: a.t + (isWritten ? ' * ' : ' ') + b.t, v: a.v * b.v }
  }
  function product(depth) {
    let made = null
    for (let i = next(3); i >= 0; i--) made = times(made, factor(depth))
    return made
  }
  /** What a person takes for one amount, however it is written: with its unit, with a name of several words, … */
  const loose = () => {
    const number = () => pick(['2', '100', '0.25']),
      unit = () => pick(['mol', 'mg', 'km', 'apples', 'dm^3', 'dL']),
      parts = pick([
        () => [number(), unit()],
        () => [number(), unit()],
        () => pick(['net income', 'total cost', 'row sum', 'temps de chute']).split(' '),
        () => ['[B]^2', pick(['[G]', '[M]^3'])],
        () => ['after', 'x', 'hours'],
        () => [number(), 'x', pick(['apples', '100', 'left'])],
        () => [pick(['(a + 2)', 'sin(t)', '0.25']), pick(['(worst-case)', '(two-sided)'])],
        () => [pick(['max_tokens', 'log_size']), pick(['left', '(reply)', '100', 'v_0'])],
      ])()
    const known = { 'dm^3': ['d', 'm', 'm', 'm'], dL: ['d', 'L'], de: ['d', 'e'], '[B]^2': ['B', 'B'], '[M]^3': ['M', 'M', 'M'], '[G]': ['G'] } // prettier-ignore
    const valueOf = (name) => values.get(name) ?? values.get(letters[name]) ?? Number(name),
      of = (part) =>
        part === '(a + 2)' ? values.get('a') + 2
        : part === 'sin(t)' ? change(functions.sin, values.get('t'))
        : (known[part] || [part.replace(/[()]/g, '')]).reduce((made, name) => made * valueOf(name), 1) // prettier-ignore
    return { t: parts.join(' '), v: parts.reduce((made, part) => made * of(part), 1) }
  }
  const looseTerm = () => {
    const [over, under] = [loose(), loose()]
    return next(3) ? { t: over.t + ' / ' + under.t, v: over.v / under.v } : over
  }
  /** The derivative of something, or an integral with its dx. Both say themselves where their parts end. */
  const rateOrArea = (depth) => {
    const [by, of] = [pick(['dx', 'dt']), pick(['dy', 'dv'])],
      worth = (two) => values.get(two[0]) * values.get(two[1])
    if (next(2)) return { t: of + ' / ' + by, v: worth(of) / worth(by) }
    const over = factor(0),
      under = factor(0)
    return { t: 'int_0^1 ' + over.t + ' / ' + under.t + ' ' + by, v: change(operators['∫'], (over.v / under.v) * worth(by)) } // prettier-ignore
  }
  /** A half in brackets has any number of factors, and one without them has one. */
  const half = (depth) => {
    const made = next(2) ? factor(0) : depth && next(2) ? sumOf(depth - 1) : product(0)
    return next(2) || /[ /]/.test(made.t) ? inBrackets(made) : made
  }
  function term(depth, isLoose) {
    if (isLoose && next(2)) return looseTerm()
    if (!next(12)) return rateOrArea(depth)
    let made = next(2) ? product(depth) : null,
      isOpen = false // after "a / b" with spaces, another factor could stand under the bar as well
    for (let i = next(3); i > 0 && !isOpen; i--) {
      const over = half(depth),
        under = half(depth),
        isWide = next(2)
      // A number over brackets is clear, as in 1 / (4 pi) q, as long as no more brackets follow.
      const isClosed = isWide && !made && /^[\d.]+$/.test(over.t) && under.t.startsWith('(')
      isOpen = isWide && !isClosed
      made = times(made, { ...under, isNumber: over.isNumber, isWord: over.isWord, t: over.t + (isWide ? ' / ' : '/') + under.t, v: over.v / under.v }) // prettier-ignore
      made.isClosed = isClosed
      // The next one starts with a times sign where this one ends with a word.
      made.isWord = under.isWord
      // "half-life/2" could mean only half of the life, and in "12 apples/3" the apples belong to their number.
      const left = made.t.slice(0, -under.t.length - 1)
      if (!isWide && /([a-z]-[a-z]+|\d \w{3,})(\^2)?( ?\(.*\))?$/.test(left)) return term(depth)
    }
    if (made && next(4)) return made
    const operator = pick(written),
      name = operator.split('_')[0],
      of = term(Math.max(0, depth - 1))
    const applied = { t: operator + ' ' + of.t, v: change(operators[symbols[name] || name], of.v) }
    return made ? times(made, applied) : applied
  }
  function sumOf(depth, isLoose) {
    let made = term(depth, isLoose)
    for (let i = [0, 0, 1, 2][next(4)]; i > 0; i--) {
      const other = term(depth, isLoose),
        isLess = next(2)
      made = { t: made.t + (isLess ? ' - ' : ' + ') + other.t, v: made.v + (isLess ? -other.v : other.v) }
    }
    return made
  }

  // ---- Reading one. Whatever this does not know has no value, such as a times sign that nobody wrote.
  const nameOf = (node) => (node.base || node).text,
    isOperator = (node) => Object.hasOwn(operators, nameOf(node) || '') && (!!node.base || !/^\p{L}/u.test(node.text))
  let slashes = 0 // those that were left in the line
  function read(node) {
    if (node.is === 'number') return Number(node.text)
    if (node.is) return values.get(node.text) ?? NaN
    if (node.group) return read(node.group)
    if (node.over) return read(node.over) / read(node.under)
    if (node.sup) return read({ ...node, sup: undefined }) ** read(node.sup)
    if (node.base) return node.sub ? (values.get(flat(node)) ?? NaN) : read(node.base)
    if (node.call) return change(functions[nameOf(node.row[0])], read(node.row[1]))
    return readRow(node.row)
  }
  function readRow(row) {
    const at = row.findLastIndex((node) => /^[+−]$/.test(node.text))
    if (at > 0) return readRow(row.slice(0, at)) + (row[at].text === '+' ? 1 : -1) * readRow(row.slice(at + 1))
    let value = 1
    for (const [i, node] of row.entries()) {
      if (isOperator(node)) return value * change(operators[nameOf(node)], readRow(row.slice(i + 1)))
      if (node.text === '/') return ++slashes && value / readRow(row.slice(i + 1))
      if (node.text !== '·') value *= read(node)
    }
    return value
  }

  const wrong = []
  let count = 0
  while (count < 6000) {
    const isLoose = count % 2 === 1,
      { t, v } = sumOf(1, isLoose)
    // A lesson has no longer lines, words without any sign are a sentence, and nothing is divided by x - x.
    if (t.length > 80 || /^[\p{L}\s-]+$/u.test(t) || !Number.isFinite(v)) continue
    count++
    slashes = 0
    const found = read(mathTree(t)),
      isRight = Math.abs(found - v) <= 1e-9 * Math.max(1, Math.abs(v))
    if (!isRight || (slashes && !isLoose)) wrong.push(t + '   became   ' + flat(mathTree(t)))
  }
  assert.equal(wrong.length, 0, wrong.length + ' formulas say something else:\n' + wrong.sort((a, b) => a.length - b.length).slice(0, 12).join('\n')) // prettier-ignore
}
console.log('PASS 6000 random formulas keep their value')

// ---- A formula on the page, and read aloud
{
  /** The tags of an element and of what it contains. */
  const tags = (element) => {
    const inside = element.children.filter((child) => child.tagName !== '#text').map(tags)
    return element.tagName + (inside.length ? '(' + inside.join(' ') + ')' : '')
  }
  // "Case: value" keeps its space, and the ratio 3:1 has none.
  assert.equal(tags(math('n = 1: 2')), 'math(mrow(mi mo mn mo mspace mn))')
  assert.equal(tags(math('3:1')), 'math(mrow(mn mo mn))')
  // Two bars with hardly anything between them would look like one.
  const between = [...math('dy/du du/dx').children[0].children].find(({ tagName }) => tagName === 'mspace')
  assert.ok(parseFloat(between.getAttribute('width')) >= 0.25)
  const formula = math('x^2 + 1/2')
  assert.equal(tags(formula), 'math(mrow(msup(mi mn) mo mfrac(mn mn)))')
  assert.deepEqual(
    [formula.className, formula.getAttribute('displaystyle'), formula.getAttribute('aria-label')],
    ['sc-math', 'true', 'x squared plus 1 half'],
  )
  assert.equal(tags(math('sum_(i=1)^n i')), 'math(mrow(munderover(mo mrow(mi mo mn) mi) mspace mi))')
  // Anything gives one element that shows the text, and never an error.
  for (const odd of [null, undefined, {}, [], 42, '', '   ', '('.repeat(290), 'x^'.repeat(140) + 'x', 'word '.repeat(2000)]) {
    const element = math(odd)
    assert.equal(element.tagName, 'math')
    assert.ok(mathTree(odd), 'the parser alone knows what to do with it')
    if (typeof odd === 'string') assert.equal(element.textContent.replace(/\s/g, ''), odd.replace(/[\s^]/g, ''))
    assert.equal(typeof mathWords(odd), 'string')
  } // prettier-ignore
  assert.equal(math('<img src=x onerror=alert(1)>').children.length, 1, 'markup is only text')
}
const spoken = {
  'x^2 + y^3 - z^n': 'x squared plus y cubed minus z to the power of n',
  'x^(n + 1) - 1': 'x to the power of n plus 1, minus 1',
  'x = (-b +- sqrt(b^2 - 4 a c))/(2 a)':
    'x equals minus b plus or minus the square root of b squared minus 4 a c, all over 2 a',
  'a/(b + c)': 'a over all of b plus c',
  'a b/c d': 'a times b over c, times d',
  '3/4 - 5/12': '3 quarters minus 5 over 12',
  'f(x) = b (c + d)': 'f of x equals b open bracket c plus d close bracket',
  'lim_(x->0) sin(x)/x = 1': 'the limit as x goes to 0 of sine of x over x equals 1',
  'sum_(i=1)^n i': 'the sum from i equals 1 to n of i',
  'vec(F) = m vec(a)': 'vector F equals m vector a',
  'abs(x - 1) <= 5': 'the absolute value of x minus 1, is at most 5',
  'v = 25 m/s': 'v equals 25 m per s',
  'A = pi r^2': 'A equals pi r squared',
  'All humans are mortal': 'All humans are mortal',
  'margin = net income / total revenue': 'margin equals net income over total revenue',
  'half-life = max_tokens': 'half-life equals max tokens',
  '5-year survival': '5 year survival',
}
for (const [line, said] of Object.entries(spoken)) assert.equal(mathWords(line), said, line)
console.log('PASS a formula becomes one MathML element, whatever it is, and can be read aloud')

// ---- A derivation: what stays, what is new and where it came from
{
  const linesOf = (...texts) => Scenes.derivation({ lines: texts.map((text, i) => ({ k: 'l' + i, text })) })
  /** The new pieces of a line. One that came from somewhere else has the number of that line behind it. */
  const fresh = (line) =>
    line.leaves.filter((leaf) => leaf.changed).map((leaf) => leaf.text + (leaf.from ? '@' + leaf.from[0] : '')).join(' ') // prettier-ignore
  const kept = (line) => line.leaves.filter((leaf) => leaf.from && !leaf.changed).map((leaf) => leaf.text).join(' ') // prettier-ignore
  const cases = {
    algebra: [
      ['x + 5 = 7', 'x = 7 - 5', 'x = 2'],
      ['− 5@0', '2'], // the five changes sides, and the two was worked out
      ['x = 7', 'x ='],
    ],
    physics: [
      ['E = 1/2 m v^2', 'v = g t', 'E = 1/2 m (g t)^2'],
      ['', '( g@1 t@1 )'], // a second fact starts anew, and then it is put into the first one
      ['v =', 'E = 1 2 m 2'],
    ],
    units: [
      ['90 km/h', '= (90000 m)/(3600 s)', '= 25 m/s'],
      ['90000 m 3600 s', '25 /'],
      ['', '= m s'],
    ],
    interest: [
      ['A = P (1 + r)^n', 'A = 1000 (1 + 0.05)^2', 'A = 1102.50'],
      ['1000 0.05 2', '1102.50'],
      ['A = ( 1 + )', 'A ='],
    ],
    logic: [
      ['All humans are mortal', 'Socrates is a human', 'Socrates is mortal'],
      ['', 'mortal@0'],
      ['', 'Socrates is'],
    ],
    'one and many': [
      ['1 hour gives 12 bowls', '6 baskets cost 12 bowls', '1 basket costs 2 bowls'],
      ['6 baskets cost', '1 2'],
      ['12 bowls', 'basket costs bowls'],
    ],
  }
  for (const [name, [texts, changed, stays]] of Object.entries(cases)) {
    const lines = linesOf(...texts).slice(1)
    assert.deepEqual(lines.map(fresh), changed, name + ': what is new')
    assert.deepEqual(lines.map(kept), stays, name + ': what stays')
  }
  assert.deepEqual(linesOf(...cases.physics[0]).map((line) => line.starts), [true, true, false]) // prettier-ignore
  // A number that was worked out is new, although an equal one stood there. A number that came over is not.
  assert.equal(fresh(linesOf('x = 4 - 2', 'x = 2')[1]), '2')
  assert.equal(fresh(linesOf('2 x = 4', 'x = 2')[1]), '2')
  assert.equal(fresh(linesOf('x - 5 = 0', 'x = 5')[1]), '5@0')
  assert.equal(
    fresh(linesOf('y = (a) (b)', 'y = (a b)')[1]),
    '( )',
    'a bracket never moves without its partner',
  )
  assert.equal(fresh(linesOf('y = x^2', 'x = sqrt(y)')[1]), 'x@0 y@0', 'the two sides change places')
  const [, moved] = linesOf('x + 5 = 7', 'x = 7 - 5')
  assert.deepEqual(moved.uses, [[0, 2], [0, 1], [0, 2]], 'the plus and the five above turn into something else') // prettier-ignore
  assert.equal(linesOf('x = 1', 'x^2 = 1')[1].why, '')
  // A reason is made of words, but a quantity looks the same in it as in the lines.
  const reasonOf = (formula, why) => Scenes.derivation({ lines: [{ text: formula, why }] })[0].why
  assert.equal(reasonOf('x = 1', 'because x^2 = 1'), 'because x² = 1')
  assert.equal(reasonOf('d = v_0^2/(2 mu g)', 'divide by mu g, and v_0 stays'), 'divide by μ g, and v₀ stays')
  assert.equal(reasonOf('x = 1', 'not one iota is left, nor mu, v_max or snake_case'), 'not one iota is left, nor mu, v_max or snake_case') // prettier-ignore
  assert.equal(reasonOf('S_k = k * k', 'S_n is a sum, so put k * k for S_k'), 'Sₙ is a sum, so put k · k for Sₖ')
  assert.equal(reasonOf('x = 1', 'S_(k+1) grows like 2^(n - 1) or x^k'), 'Sₖ₊₁ grows like 2ⁿ⁻¹ or xᵏ')
  assert.equal(reasonOf('x = 1', 'file_x, T_b and S_(a/b) are *not* changed'), 'file_x, T_b and S_(a/b) are *not* changed') // prettier-ignore
}
{
  // What is supposed or observed starts anew: nothing leads to it, glides into it or is taken for it.
  const linesOf = (...lines) => Scenes.derivation({ lines })
  const after = (second) => linesOf({ text: 'x + 1 = 5' }, { text: 'x = 5 - 1', ...second })[1]
  for (const second of [{ given: true }, ...['suppose so', 'Assume it', 'given x', 'Let x be four', 'now test the start'].map((why) => ({ why }))]) {
    const line = after(second)
    assert.equal(line.starts, true, JSON.stringify(second))
    assert.deepEqual([line.leaves.filter((leaf) => leaf.from || leaf.changed), line.used, line.moves], [[], [], []])
  } // prettier-ignore
  for (const why of ['let us take one away', 'letting go of one', 'assumed no more', 'take one from both sides'])
    assert.equal(after({ why }).starts, false, why)
  assert.equal(after({ given: 'no' }).starts, false)

  // Whole terms light up, and only whole terms get an arrow.
  const lit = (line) => line.leaves.filter((leaf) => leaf.lit).map((leaf) => leaf.text).join(' ') // prettier-ignore
  const used = (lines, n) => lines[n].used.map(([at, i]) => lines[at].leaves[i].text).join(' ')
  const odd = linesOf(...['S_k = k^2', 'S_(k+1) = k^2 + 2k + 1', 'S_(k+1) = (k + 1)^2'].map((text) => ({ text })))
  assert.equal(lit(odd[1]), 'S k + 1 + 2 k + 1', 'the k of 2k lights up with its 2, and the index with its S')
  assert.equal(lit(odd[2]), '( k + 1 ) 2', 'a bracket lights up with its exponent')
  assert.equal(used(odd, 2), 'k 2 + 2 k', 'k^2 and 2k are taken whole')
  const exponent = odd[2].leaves.at(-1)
  assert.equal(exponent.from, null, 'the 2 of k^2 does not fly over to the 2 of (k + 1)^2')
  for (const line of odd) assert.deepEqual(line.moves, [])
  const moves = (a, b) => linesOf({ text: a }, { text: b })[1].moves.map(({ to }) => to)
  assert.deepEqual(moves('x + 5 = 7', 'x = 7 - 5'), [], 'a lone number gets no arrow of its own')
  assert.deepEqual(moves('y + 2a = 7', 'y = 7 - 2a'), [[4, 5]], 'a product keeps its arrow')
  const power = linesOf({ text: 'y + a^2 = 7' }, { text: 'y = 7 - a^2' })[1]
  assert.deepEqual([power.moves.map(({ to }) => to), power.leaves.at(-1).from], [[[4, 5]], [0, 3]], 'a power moves with its exponent') // prettier-ignore

  // On the page: no arrow leads to a given line, and the words say that it starts anew.
  const view = draw({
    kind: 'derive',
    lines: [
      { k: 'a', text: 'x = 1', why: 'one fact' },
      { k: 'b', text: 'x = 2', why: 'another', given: true },
      { k: 'c', text: 'x = 3', why: 'suppose so' },
      { k: 'd', text: 'x = 4', why: 'and then' },
    ],
    steps: [{ show: ['a', 'b', 'c', 'd'] }],
  })
  view.apply(0, true)
  assert.equal(view.all('.sc-derived-bend').length, 1)
  const heard = view.all('.sc-hidden').map((p) => p.textContent).join(' ') // prettier-ignore
  assert.match(heard, /New start: x equals 2, another/)
  assert.doesNotMatch(heard, /New start: x equals [134]/)
  view.destroy()
}
{
  const at = (scene, step) => Object.values(Scenes.deriveState(scene, step))
  assert.deepEqual([-1, 0, 1, 2, 3].map((step) => at(stone, step)), [[0, -1], [1, 0], [2, 1], [3, 2], [4, 3]]) // prettier-ignore
  assert.deepEqual(at(penguin, 99), [3, 2], 'a step that does not exist shows the last one')
  assert.deepEqual(at({ lines: 'none', steps: null }, 3), [0, -1])
}
console.log(
  'PASS terms of a derivation stay, change sides or are new, in algebra, physics, units, money and logic',
)

// ---- A plot after each step, always worked out from the start
{
  const at = (step) => Scenes.plotState(growth, step)
  assert.deepEqual(at(-1), { on: new Set(), now: new Set(), values: { rate: 3 }, dot: null, moved: false, before: { values: null, dot: null } }) // prettier-ignore
  assert.deepEqual([...at(4).on].sort(), ['flat', 'gain', 'grow', 'ten'])
  assert.deepEqual([at(2).values, at(3).values, at(5).values], [{ rate: 3 }, { rate: 5 }, { rate: 5 }])
  assert.deepEqual(at(3).before.values, { rate: 3 }, 'the step that bends a curve knows what it was before')
  assert.equal(at(4).before.values, null, 'and the next one has forgotten it')
  assert.deepEqual(at(5).dot, { curve: 'grow', x: 30, tangent: true, step: 5 })
  const walk = (step) => Scenes.plotState(valley, step)
  assert.deepEqual(
    [2, 3, 4].map((step) => walk(step).dot.x),
    [0.7, 2.2, 3.2],
  )
  assert.equal(walk(3).before.dot.x, 0.7, 'the dot comes from where the last step left it')
  // Odd values: outside the axis, no number, no such curve.
  const odd = { ...growth, steps: [{ at: { curve: 'grow', x: 99 }, set: { rate: 99 } }, { at: { curve: 'no', x: 1 } }, { at: { curve: 'flat', x: 'four' } }] } // prettier-ignore
  const last = Scenes.plotState(odd, 2)
  assert.deepEqual([last.dot.curve, last.dot.x, last.values], ['grow', 40, { rate: 8 }])
  const start = (value) => Scenes.plotState({ vars: [{ k: 'a', min: 1, max: 2, value }] }, -1).values.a
  assert.deepEqual([start(9), start(-9), start('1.5'), start('odd'), start(undefined)], [2, 1, 1.5, 1, 1])
}
for (const { about, x, y, curves, marks, areas, vars, steps, low, high } of samples.ranges) {
  const scene = {
    x: { min: x[0], max: x[1] },
    y,
    curves: curves.map((curve, i) => ({
      k: 'c' + (i + 1),
      [typeof curve === 'string' ? 'expr' : 'points']: curve,
    })),
    marks,
    areas,
    vars,
    steps,
  }
  const range = Scenes.plotRange(scene),
    near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b))
  assert.ok(near(range.low, low) && near(range.high, high), about + ': ' + JSON.stringify(range))
}
console.log(
  'PASS a plot after each step, and ' + samples.ranges.length + ' heights that the Python side finds as well',
)

// ---- A curve is not drawn where it has no value, and jumps without a line
{
  const pieces = (height, from = -2, to = 2, tall = 10) => Scenes.traceCurve(height, from, to, tall)
  const pole = pieces((x) => (x === 0 ? NaN : 1 / x))
  assert.equal(pole.length, 2, '1/x has two branches')
  assert.ok(pole[0].every(([x]) => x < 0) && pole[1].every(([x]) => x > 0))
  const [log] = pieces((x) => (x > 0 ? Math.log(x) : NaN))
  assert.ok(log[0][0] > 0 && log[0][0] < 1e-9, 'ln x begins right at zero, and not at the next sample')
  assert.equal(pieces(Math.floor, 0.5, 3.5).length, 4, 'a staircase is in one piece for every step')
  assert.equal(pieces((x) => 1000 * x).length, 1, 'a steep curve is still one curve')
  assert.equal(pieces((x) => Math.atan(200 * x)).length, 1, 'and so is a sudden rise')
  assert.deepEqual(
    pieces(() => NaN),
    [],
    'no value at all',
  )
}
console.log('PASS curves have gaps where they have no value')

// ---- Every way through a scene ends in the same picture

/** What can be seen on a stage, as text. What is hidden may still be as it was when it was hidden. */
function look(element) {
  const { classes, style, attributes } = element,
    waits = ['curve', 'area', 'mark', 'label'].some((name) => classes.has('sc-plot-' + name)) ||
      ['', '-why', '-arrows'].some((name) => classes.has('sc-derived' + name)) // prettier-ignore
  if ((waits && !classes.has('sc-shown')) || style.display === 'none' || style.visibility === 'hidden')
    return ''
  const isInput = element.tagName === 'input',
    // A padding that changes with every movement makes WebKit draw tall brackets anew.
    styles = Object.entries(style).filter(([name, value]) => name !== 'paddingRight' && value !== '')
  if (isInput && element.disabled) return 'a slider that is off'
  return JSON.stringify([element.tagName, [...classes].sort(), Object.entries(attributes).sort(), styles.sort(), element.words, isInput && String(element.value), element.children.map(look)]) // prettier-ignore
}
for (const calm of [false, true]) {
  page.calm = calm
  for (const scene of [...samples.scenes, ...samples.largest]) {
    const { host, apply, destroy } = draw(scene),
      steps = [...scene.steps.keys()],
      name = (how, step) => `${scene.title}: ${how}, step ${step + 1}` + (calm ? ', calm' : '')
    apply(-1, true)
    const first = look(host),
      wanted = steps.map((step) => (apply(step, true), look(host)))
    assert.equal(
      new Set([first, ...wanted]).size,
      steps.length + 1,
      scene.title + ': every step shows something new',
    )
    for (const step of steps.toReversed()) assert.equal((apply(step, true), look(host)), wanted[step], name('back', step)) // prettier-ignore
    for (const from of steps)
      for (const to of steps) {
        apply(from, true)
        assert.equal((apply(to, true), look(host)), wanted[to], name('from ' + (from + 1), to))
      }
    apply(-1, true)
    assert.equal(look(host), first, name('back to the start', -1))
    for (const step of steps) {
      apply(step)
      if (calm) assert.equal(page.waiting, 0, name('nothing moves', step))
      else if (step === 0) assert.notEqual(look(host), wanted[0], name('it is on its way', step))
      page.later(2500) // no step may take longer than this
      assert.equal(page.waiting, 0, name('at rest', step))
      assert.equal(look(host), wanted[step], name('played', step))
    }
    apply(-1, true)
    for (const step of steps) (apply(step), page.later(120)) // faster than anything can arrive
    page.later(2500)
    assert.equal(look(host), wanted.at(-1), name('in a hurry', steps.at(-1)))
    destroy()
    assert.deepEqual(problems.splice(0), [], scene.title)
  }
}
console.log('PASS played, in a hurry, backwards and by a jump, a scene ends in the same picture')

// Without movement, a thin arrow shows where the dot came from.
{
  const traces = [false, true].map((calm) => {
    page.calm = calm
    const { all, apply } = draw(valley)
    apply(2, true)
    apply(3, true)
    return all('.sc-plot-trace')[0].children.length
  })
  page.calm = false
  assert.deepEqual(traces, [0, 3])
}
console.log('PASS with less motion, a trace takes the place of the movement')

// ---- The learner moves the dot and the sliders
{
  const { host, all, apply } = draw(growth),
    dot = all('.sc-plot-x')[0],
    slider = all('input').find((input) => input !== dot),
    move = (input, value) => ((input.value = String(value)), input.fire('input')),
    shown = () => [dot.getAttribute('aria-valuetext'), all('.sc-plot-slope')[0].textContent, slider.value]
  apply(4, true)
  assert.equal(dot.disabled, true, 'there is no dot yet')
  apply(5)
  move(dot, 20) // in the middle of the movement
  assert.equal(page.waiting, 0, 'nothing pulls the dot out of the hand')
  // 1000 × 1.05^20 = 2653, and it grows by ln(1.05) × 2653 = 129 a year.
  assert.deepEqual(shown(), ['20, height 2,653, slope 129', 'slope 129', 5])
  move(slider, 7)
  assert.deepEqual(
    shown(),
    ['20, height 3,870, slope 262', 'slope 262', 7],
    'the dot stays where the learner put it',
  )
  assert.equal(
    all('.sc-plot-ghost').filter((ghost) => ghost.getAttribute('d')).length,
    2,
    'a ghost shows the lesson',
  )
  move(slider, 7.3)
  assert.equal(slider.value, 7.5, 'a slider moves in its steps')
  apply(4, true)
  apply(5, true)
  assert.deepEqual(shown(), ['30, height 4,322, slope 211', 'slope 211', 5], 'the next step takes over again')

  // The dot can be pulled along the curve itself. The small page says that the picture is 100 wide.
  const zone = all('.sc-plot-zone')[0]
  Object.assign(zone, { setPointerCapture() {} })
  zone.fire('pointermove', { clientX: 10 })
  assert.match(shown()[0], /^30,/, 'pointing at it is not enough')
  zone.fire('pointerdown', { clientX: 50, pointerId: 1 })
  assert.match(shown()[0], /^20,/)
  zone.fire('pointermove', { clientX: 500, pointerId: 1 })
  assert.match(shown()[0], /^40,/, 'it stops at the end of the axis')
  zone.fire('pointerup')
  zone.fire('pointermove', { clientX: 10 })
  assert.match(shown()[0], /^40,/)
  assert.ok(host.querySelectorAll('input').every((input) => input.getAttribute('aria-label')))
}
console.log('PASS the learner can take over the dot and the sliders, and a step takes them back')

// ---- The number that a picture is calculated with is the one that it shows
{
  const { all, apply } = draw({
    kind: 'plot',
    x: { label: 'seconds', min: 0, max: 4 },
    curves: [{ k: 'fall', expr: 'g/2 * x^2' }],
    vars: [{ k: 'g', label: 'gravity', min: 1, max: 12, value: 9.8, step: 0.2 }],
    steps: [{ say: 'Earth.' }, { say: 'Mars.', set: { g: 3.7 } }],
  })
  const slider = all('input').find((input) => !input.className.includes('sc-plot-x')),
    shown = () => [all('.sc-control-head')[0].children[1].textContent, slider.getAttribute('aria-valuetext')]
  apply(0, true)
  assert.deepEqual(shown(), ['9.8', '9.8'])
  // A browser would put the thumb at 3.8, the next position of the slider.
  Object.defineProperty(slider, 'value', { get: () => 3.8, set() {} })
  apply(1, true)
  assert.deepEqual(shown(), ['3.7', '3.7'])
}
console.log('PASS a slider shows and says the number in use, also between two of its steps')

{
  const { all, apply } = draw({
    kind: 'plot',
    x: { label: 'hours', min: 0, max: 8 },
    y: { label: 'points' },
    curves: [{ k: 'm', shape: 'dots', points: [[1, 40], [2, 52], [5, 71], [8, 90]] }],
    marks: [{ k: 'here', label: 'here', on: 'm', x: 3.4 }, { k: 'there', label: 'there', on: 'm', x: 2 }, { k: 'end', label: 'end', on: 'm', x: 8 }],
    steps: [{ say: 'x', show: ['m', 'here', 'there', 'end'] }, { say: 'x', at: { curve: 'm', x: 3.4 } }],
  })
  apply(0, true)
  const [here, there] = all('.sc-plot-mark').map((mark) => mark.querySelectorAll('circle')[0]),
    place = (ring) => ['cx', 'cy'].map((name) => ring.getAttribute(name))
  assert.ok(place(there).every(Number.isFinite) || place(there).every(Boolean))
  assert.deepEqual(place(here), place(there), 'a mark of a saved lesson goes to the nearest measurement')
  // The window around the curve leaves room for the whole dot where the axes end, here in the upper right corner.
  const [x, y, w] = ['x', 'y', 'width'].map((name) => Number(all('.sc-plot-dots')[0].querySelectorAll('svg')[1].getAttribute(name))), // prettier-ignore
    last = place(all('.sc-plot-mark')[2].querySelectorAll('circle')[0]).map(Number)
  assert.ok(x + w - last[0] >= 8 && last[1] - y >= 8, [x + w - last[0], last[1] - y].join())
  const dot = all('.sc-plot-x')[0],
    said = () => dot.getAttribute('aria-valuetext'),
    move = (x) => ((dot.value = String(x)), dot.fire('input'))
  apply(1, true)
  assert.equal(said(), '2, height 52', 'a step points between two measurements')
  move(3.6)
  assert.equal(said(), '5, height 71')
  move(0)
  assert.equal(said(), '1, height 40', 'before the first point there is nothing')
  dot.fire('keydown', { key: 'ArrowRight' })
  assert.equal(said(), '2, height 52', 'an arrow key goes to the next point')
  dot.fire('keydown', { key: 'ArrowRight' })
  dot.fire('keydown', { key: 'ArrowLeft' })
  assert.equal(said(), '2, height 52')
  Object.assign(all('.sc-plot-zone')[0], { setPointerCapture() {} }).fire('pointerdown', { clientX: 80 })
  assert.equal(said(), '5, height 71', 'and so does a pull along the curve')
}
console.log('PASS the dot of a measured curve stands only where something was measured')

{
  const { all, apply } = draw({
    kind: 'plot',
    x: { label: 'bytes', min: 0, max: 1e9 },
    curves: [{ k: 't', expr: 'x / 1e8' }],
    steps: [{ say: 'x', at: { curve: 't', x: 5e8, tangent: true } }],
  })
  apply(0, true)
  assert.equal(all('.sc-plot-slope')[0].textContent, 'slope 0.00000001')
}
console.log('PASS a rising line never has the slope 0')

// ---- People who hear a scene get what it shows so far, and no more
{
  const told = (scene) => {
    const { host, all, apply } = draw(scene)
    return [...scene.steps.keys()].map((step) => {
      apply(step, true)
      const stage = all('.sc-stage')[0],
        id = stage?.getAttribute('aria-describedby'),
        described =
          id && [...host.all()].find((element) => element.getAttribute('id') === id || element.id === id)
      return (described || all('.sc-hidden').at(-1)).textContent
    })
  }
  const [first, second] = told(stone)
  assert.equal(first, 'm g h equals 1 half m v squared, the height turns into speed')
  assert.equal(second, first + '. g h equals 1 half v squared, divide both sides by m')
  const plots = told(growth)
  assert.equal(plots[0], 'years in the bank from 0 to 40. euros from 0 to 8,000. Curve interest is paid out: from 1,000 at 0 to 2,200 at 40') // prettier-ignore
  assert.ok(
    !/stays in|ten years|interest on interest|dot/.test(plots[0]),
    'what comes later is not given away',
  )
  assert.match(plots[1], /Curve interest stays in: from 1,000 at 0 to 3,262 at 40/)
  assert.match(plots[2], /ten years: at 10/)
  assert.match(
    plots[4],
    /to 7,040 at 40.*the area between interest stays in and interest is paid out from 0 to 40/,
  )
  assert.match(plots[5], /The dot is on interest stays in at 30$/)
  assert.match(told(valley)[1], /Curve true error: from 11.24 at 0 to 8.84 at 6, lowest 1 at 3.2/)
  // The labels on the stage are for the eyes only, so nothing is heard twice or too early.
  const { all } = draw(growth)
  assert.ok(all('.sc-plot-label').every((label) => label.getAttribute('aria-hidden') === 'true'))
  // 1990 is a year, and 1,990 would be a number of things.
  const since = { ...growth, x: { label: 'year', min: 1990, max: 2020 } }
  assert.match(Scenes.plotWords(since, Scenes.plotState(since, 0)), /^year from 1990 to 2020\. /)
  // Near a pole there is no highest or lowest place, only the edge of the picture where the curve leaves it.
  const pole = { kind: 'plot', x: { min: -2, max: 2 }, curves: [{ k: 'a', label: 'share', expr: '1/x' }], steps: [{ say: 'a', show: ['a'] }] } // prettier-ignore
  assert.equal(
    Scenes.plotWords(pole, Scenes.plotState(pole, 0)).split('. ')[2],
    'Curve share: from −0.5 at −2 to 0.5 at 2, leaves the picture at the top near 0.03, leaves the picture at the bottom near −0.03',
  )
}
console.log('PASS a scene can be heard, step by step')

// ---- The value of the dot makes way for the number at which a mark stands
{
  const marks = [{ k: 'm', label: 'Her own cost', x: 2 }, { k: 'half', label: 'Half', y: 0.5 }, { k: 'later', label: 'Later', x: 1 }] // prettier-ignore
  const at = (x) => ({ at: { curve: 'gain', x } })
  const view = draw({
    kind: 'plot',
    title: 't',
    x: { label: 'price', min: 0.5, max: 2.5 },
    y: { label: 'gain', min: -0.6, max: 1.6 },
    curves: [{ k: 'gain', label: 'gain', expr: '2 - x' }],
    marks,
    steps: [{ show: ['gain', 'm', 'half'], ...at(1.9) }, ...[1.96, 2, 1.61, 1.05].map(at)],
  })
  const number = (shown) => view.all('.sc-plane-tick').find((tick) => tick.textContent === shown),
    isSeen = (shown) => number(shown).style.visibility !== 'hidden'
  /** The left and right edge, and the upper and lower one, of a value beside an axis. */
  const plate = (n) => {
    const group = view.all('.sc-plot-plate')[n],
      [x, y] = group.getAttribute('transform').match(/-?[\d.]+/g).map(Number)
    return { left: x, right: x + Number(group.children[0].getAttribute('width')), top: y, bottom: y + 38 }
  }
  const dotAt = () => Number(view.all('.sc-plot-point')[0].getAttribute('cx'))

  view.apply(0, true)
  assert.ok(isSeen('2.0'), 'the number of the mark stays')
  const two = Number(number('2.0').getAttribute('x')) - (widthOf('2.0') * 25) / 2
  assert.ok(plate(0).right <= two, `and nothing covers it: ${plate(0).right} ≤ ${two}`)
  assert.ok(plate(0).right >= dotAt() + 8, 'the value still lies under its dot')
  view.apply(1, true)
  assert.ok(!isSeen('2.0'), 'very near it, only one of the two has room')
  view.apply(2, true)
  const middle = (plate(0).left + plate(0).right) / 2
  assert.ok(Math.abs(middle - dotAt()) < 0.5, 'at the mark itself, the value says it')
  view.apply(3, true)
  assert.ok(isSeen('0.5'), 'the same holds for a level')
  assert.ok(plate(1).top >= Number(number('0.5').getAttribute('y')) + 2)
  view.apply(4, true)
  assert.ok(!isSeen('1.0'), 'a mark that is not there yet keeps no number')
}
console.log('PASS the value of the dot makes way for the number of a mark')

// ---- The worst case: as many things as the checker lets pass, with names as long as it asks for
{
  /** The boxes of all names that can be seen. Where they stand is worked out from the widths of letters. */
  const boxesOf = (all) =>
    all('.sc-plot-label')
      .filter((element) => element.classes.has('sc-shown') && element.style.visibility !== 'hidden')
      .map((element) => {
        const isInside = element.classes.has('sc-plot-inside'),
          whole =
            widthOf(element.textContent) * (isInside ? 29 : element.classes.has('sc-plot-note') ? 27 : 30),
          [x, y, most = 220] = ['left', 'top', 'width'].map((side) => parseFloat(element.style[side] ?? NaN) || undefined), // prettier-ignore
          w = Math.min(most, whole),
          h = 31 * Math.ceil(whole / (most + 1))
        // The name of an area is placed by its middle.
        return { name: element.textContent, w, h, x: isInside ? x - w / 2 : x, y: isInside ? y - h / 2 : y }
      })
  function checkNames(all, about) {
    const boxes = boxesOf(all),
      isApart = (a, b) => a.x + a.w <= b.x + 2 || b.x + b.w <= a.x + 2 || a.y + a.h <= b.y + 2 || b.y + b.h <= a.y + 2 // prettier-ignore
    for (const a of boxes) {
      for (const b of boxes) assert.ok(a === b || isApart(a, b), `${about}: “${a.name}” covers “${b.name}”`)
      const isOn = a.x >= 0 && a.y >= 0 && a.x + a.w <= Scenes.width && a.y + a.h <= Scenes.height
      assert.ok(isOn, `${about}: “${a.name}” leaves the stage`)
    }
    return boxes.length
  }
  // Three curves, four marks, two areas and two sliders with names on two lines, and then a tangent.
  const { all, apply } = draw(fullPlot)
  for (const step of fullPlot.steps.keys()) {
    apply(step, true)
    checkNames(all, 'step ' + (step + 1))
  }
  assert.equal(checkNames(all, 'at the end'), 9)
  // Three curves that end at one place, at the top of the picture and at its bottom.
  for (const expr of ['x', '10 - x']) {
    const curves = ['a', 'b', 'c'].map((k) => ({
      k,
      label: k + ' name that is as long as it can be here',
      expr,
    }))
    const together = draw({
      kind: 'plot',
      x: { min: 0, max: 10 },
      curves,
      steps: [{ show: ['a', 'b', 'c'] }],
    })
    together.apply(0, true)
    assert.equal(checkNames(together.all, expr), 3)
  }
  // A saw drops to zero at the very end. Its name stands where its last tooth arrives, and not down there.
  for (const shape of [{ expr: 'x - gap * floor(x / gap)' }, { points: [[0, 0], [500, 500], [500, 0], [1000, 500], [1000, 0]] }]) {
    const saw = draw({
      kind: 'plot',
      x: { min: 0, max: 1000 },
      y: { min: 0, max: 1000 },
      curves: [{ k: 'read', label: 'read after a crash', ...shape }],
      vars: shape.expr ? [{ k: 'gap', min: 100, max: 1200, value: 1000 }] : [],
      steps: [{ show: ['read'] }],
    })
    saw.apply(0, true)
    const name = saw.all('.sc-plot-name')[0],
      arrives = shape.expr ? 120 : 300
    assert.ok(parseFloat(name.style.top) < arrives, `the name stands at ${name.style.top}, ${JSON.stringify(shape)}`)
  } // prettier-ignore
  // Seven lines with fractions and roots, and reasons of 70 letters. Their sizes need a browser to be seen.
  const lines = Scenes.derivation(fullDerivation)
  assert.equal(lines.length, 7)
  assert.ok(lines.every((line) => line.why.length >= 65))
  assert.deepEqual(problems.splice(0), [])
}
console.log('PASS the fullest plot has room for all its names')

// ---- Fields that are missing or odd: what can be drawn is drawn, and nothing breaks
{
  const say = [{ say: 'a' }],
    line = { k: 'a', expr: 'x' }
  const odd = [
    { kind: 'plot' },
    { kind: 'plot', x: null, y: 5, curves: 'no', steps: say },
    { kind: 'plot', curves: [null, {}, { k: 'a' }, { k: 'b', expr: 'x +' }, { k: 'c', expr: 5 }, { k: 'd', points: [1, [2], ['x', 1], [1, null]] }], steps: [{ show: ['b', 'c'] }, { at: { curve: 'b', x: 2, tangent: true } }] },
    { kind: 'plot', x: { min: 5, max: 1 }, curves: [{ k: 'a', expr: '1/0' }], marks: [null, { k: 'm' }, { k: 'n', x: 3 }, { k: 'o', x: '4', y: 'zz', on: 'a' }], areas: [{}, { k: 'z', under: 'a' }], steps: [{ show: ['a', 'n', 'o', 'z'] }, { at: { curve: 'a', x: '3' } }, { at: {} }, { at: 7 }, null, { set: null }, { set: { q: 3 } }] },
    { kind: 'plot', x: { min: 0, max: 1e-9 }, curves: [line], vars: [null, { k: '(' }, { k: '(', min: 0, max: 1 }, { k: 'b', min: '0', max: '2', value: '1' }], steps: [{ show: ['a'] }, { set: { '(': 1, b: 2 }, at: { curve: 'a', x: 5e-10, tangent: true } }] },
    { kind: 'plot', x: { min: -1e300, max: 1e300 }, curves: [{ k: 'a', expr: 'x * 1e10' }], steps: [{ show: ['a'], at: { curve: 'a', x: 0, tangent: true } }] },
    { kind: 'plot', x: { label: { a: 1 } }, y: { label: ['x'] }, curves: [{ ...line, label: { b: 1 } }, line], marks: [{ k: 'a', label: null, x: 2, on: 'a' }], steps: [{ show: ['a'] }, { at: { curve: 'a', x: 99, tangent: 'yes' } }] },
    { kind: 'plot', curves: [{ k: 'constructor', label: 'toString', expr: 'x' }], vars: [{ k: '__proto__', min: 0, max: 1 }], steps: [{ show: ['constructor', 'toString'] }] },
    { kind: 'derive' },
    { kind: 'derive', lines: 'no', steps: say },
    { kind: 'derive', lines: [null, {}, { k: 'a' }, { text: 'x = 1' }, { k: 'b', text: 5 }, { k: 'c', text: '((((', why: 7 }, { k: 'd', text: { a: 1 } }], steps: [{ show: ['b'] }, null, { show: 'c' }, { show: [null, {}] }] },
    { kind: 'derive', lines: [{ k: 'a', text: 'x = 1' }, { k: 'a', text: 'x = 2', why: 'the same key twice' }], steps: [{ show: ['a'] }] },
    { kind: 'derive', lines: [{ k: 'constructor', text: 'a + '.repeat(60), why: 'on and '.repeat(40) }, { k: 'b', text: '<img src=x onerror=alert(1)>', why: '<b>no</b>' }], steps: [{ show: ['constructor'] }, { show: ['b'] }] },
  ] // prettier-ignore
  for (const scene of odd) {
    const name = JSON.stringify(scene).slice(0, 120),
      { host, apply, destroy } = draw(scene)
    for (const step of [-1, 0, 1, 6, 3, 99, -1]) {
      apply(step)
      page.later(700)
    }
    for (const input of host.querySelectorAll('input'))
      for (const end of ['min', 'max']) ((input.value = input[end]), input.fire('input'))
    page.later(2500)
    assert.deepEqual([problems.splice(0), page.waiting], [[], 0], name)
    assert.equal(look(host).match(/.{0,60}(NaN|undefined|Infinity|\[object).{0,20}/)?.[0], undefined, name)
    assert.equal(host.querySelectorAll('img').length + host.querySelectorAll('b').filter((b) => b.textContent === 'no').length, 0) // prettier-ignore
    destroy()
  }
}
console.log('PASS scenes with missing and odd fields are drawn as far as they can be')

// ---- The file keeps to itself
{
  const added = (now, then) => now.filter((key) => !then.includes(key)).sort()
  assert.deepEqual(added(Object.keys(globalThis), before.globals), [], 'no global name is added')
  assert.deepEqual(added(Object.keys(Scenes), before.scenes), ['derivation', 'deriveState', 'plotRange', 'plotState', 'plotWords', 'traceCurve']) // prettier-ignore
  assert.deepEqual(added(Object.keys(Scenes.kit), before.kit), ['math', 'mathTree', 'mathWords'])
  const code = fs.readFileSync(source, 'utf8')
  assert.ok(!/\beval\s*\(|\bFunction\s*\(|innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(code))
}
console.log('PASS scenes-math.js adds no global name and never turns text into code or HTML')
