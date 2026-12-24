// Every offline case of the hand-made Evals edition: valid choices, hints, no lost draft, correct credit.
//   node tests/js/evals-cases.test.js      (needs no PDF)
const path = require('node:path')
const root = path.join(__dirname, '../..')
const fs = require('node:fs'),
  vm = require('node:vm'),
  assert = require('node:assert/strict')
let count = 0,
  steps = 0,
  checks = 0
for (let ch = 1; ch <= 13; ch++) {
  for (const [stage, id, index] of [
    ['repair', 0],
    ['repair', 1],
    ['repair', 2],
    ['initial', 3],
    ['probe', 3, 0],
    ['probe', 3, 1],
    ['probe', 3, 2],
    ['transfer', 3],
  ]) {
    let o = {
      stage,
      index,
      draft: 'original',
      covered: {},
      history: [],
      choice: id === 3 ? null : 1,
      missed: id !== 3,
    }
    for (let i = 0; i < (stage === 'transfer' ? 3 : index || 0); i++) o.covered[i] = 'prior credit'
    const key = ch + '-' + id
    const ctx = vm.createContext({
      book: {},
      finalTest: 13,
      finalTitle: 'Final release review',
      session: {},
      S: { oral: { [key]: o } },
      currentQuestion: () => ({ key, ch, id, q: 'Teach back', options: [] }),
      save() {},
      stopSpeech() {},
      sayText() {},
      btn: () => '',
      esc: String,
      panel() {},
      icon() {},
      bridge: true,
      document: { querySelector: () => ({ lastChild: {} }) },
      $: () => ({}),
      clearTimeout,
      clearInterval,
    })
    for (const file of [
      'evals-edition/questions/rubrics.js',
      'evals-edition/questions/repairs.js',
      'evals-edition/questions/cases.js',
      'reader/oral.js',
    ])
      vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), ctx)
    ctx.showCase()
    const sequence = ctx.caseSteps()
    assert.equal(sequence.length, stage === 'initial' ? 6 : 2)
    for (let i = 0; i < sequence.length; i++) {
      let item = sequence[i]
      assert(item.q && item.hint && item.choices[item.correct])
      assert.equal(new Set(item.choices).size, item.choices.length)
      ctx.chooseCase((item.correct + 1) % item.choices.length)
      assert.equal(o.localStep, i)
      assert(o.missed)
      assert.equal(o.draft, 'original')
      ctx.startOral()
      assert.equal(o.localStep, i)
      ctx.chooseCase(item.correct)
      checks++
    }
    assert.equal(o.history[0].unscoredDraft, 'original')
    assert.equal(
      o.stage,
      stage === 'initial' || index === 2 ? 'transfer' : stage === 'probe' ? 'probe' : 'passed',
    )
    if (stage === 'probe') assert.equal(Object.keys(o.covered).length, index + 1)
    if (stage === 'initial') assert.equal(Object.keys(o.covered).length, 3)
    count++
  }
}
console.log('PASS', count, 'offline routes,', checks, 'steps')
