// The whole path of a question: Cadence and Voice -> Chief -> Overnight -> Chief or Memory.
// Started by run.sh, which passes the compiled MessageTool.swift. Uses the real message code, the real
// planner scripts, the real Memory library and the real benchmark runner, all in a temporary folder.
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { after, test } = require('node:test')
const { openPlanner } = require('./planner-page.js')

const repository = path.resolve(__dirname, '../..')
const messageTool = path.resolve(process.env.MESSAGE_TOOL)
const sampleID = '002363c82b'
const sample = path.join(repository, 'apps/overnight/tests/fixtures/runs', sampleID)
const pageLink = `cadence-moment://read/${'a'.repeat(64)}/4/752003d34a3ac5842a/pdf/1`
const codeLink = `cadence-moment://read/${'b'.repeat(64)}/7/0123456789abcdef01/file/0/3`

// Resolved, because the runner refuses paths with symlinks and macOS /var is one.
const workspace = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-test-')))
after(() => fs.rmSync(workspace, { recursive: true }))

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 90_000, ...options })
  if (result.error) throw result.error
  return result
}

/** One Mac user with empty inboxes, an empty run history and one small project to speed up. */
function createUser(name) {
  const root = path.join(workspace, name)
  const user = {
    home: path.join(root, 'home'),
    inboxes: path.join(root, 'home/Library/Application Support/Cadence Handoffs'),
    library: path.join(root, 'library.plist'),
    runs: path.join(root, 'runs'),
    project: path.join(root, 'Source Explorer'),
    contract: path.join(root, 'cases.json'),
  }
  fs.mkdirSync(path.dirname(user.inboxes), { recursive: true })
  fs.mkdirSync(user.project)
  fs.copyFileSync(path.join(sample, 'base.py'), path.join(user.project, 'core.py'))
  fs.copyFileSync(path.join(sample, 'cases.json'), user.contract)

  const env = { ...process.env, HOME: user.home, OE_RUNS: user.runs }
  const tool = (args, input) => {
    const result = run(messageTool, args, { input })
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.trim()
  }
  user.send = (fields) => {
    const message = {
      version: 1,
      id: randomUUID(),
      origin: 'Codebase Cadence',
      destination: 'chief',
      project: 'Symbol lookup',
      location: 'Sample · core.py line 3',
      text: 'A set alone loses duplicate positions.',
      date: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
      ...fields,
    }
    tool(['send', user.inboxes], JSON.stringify(message))
    return message
  }
  user.pending = (inbox) => JSON.parse(tool(['pending', user.inboxes, inbox]))
  user.clear = (inbox, id) => tool(['clear', user.inboxes, inbox, id])
  user.keepInMemory = () => Number(tool(['keep', user.inboxes, user.library]))
  user.ask = (project, question) => JSON.parse(tool(['ask', user.library, project, question]))
  user.oe = (...args) => run(path.join(repository, 'apps/overnight/oe'), args, { env })
  user.review = (answers) =>
    run(path.join(repository, 'Review Experiments.command'), [], { env, input: answers })
  user.openChief = () => openChief(user)
  return user
}

/** Chief with its storage in memory. `disk.full = true` makes every save fail. */
function openChief(user) {
  const disk = { full: false, saved: '' }
  const planner = openPlanner((op, value) => {
    switch (op) {
      case 'workspace':
        return 'personal'
      case 'load-personal':
        return disk.saved
      case 'save-personal':
        if (disk.full) return '!disk full'
        disk.saved = value
        return 'OK'
      case 'inbox':
        return JSON.stringify(user.pending('chief'))
      case 'inboxCount':
        return String(user.pending('chief').length)
      case 'ackInbox':
        user.clear('chief', value)
        return 'OK'
      case 'restoreInbox':
        user.send(JSON.parse(value))
        return 'OK'
      case 'passOn': {
        // The person presses the first button of the Share dialog without editing the text.
        const { target, moment, moments, ...request } = JSON.parse(value)
        const links = JSON.parse(moments)
        user.send({
          origin: 'Chief of Staff',
          destination: target,
          ...request,
          moment: links[0],
          moments: links,
        })
        return 'Sent'
      }
      default:
        return '!Unsupported operation ' + op
    }
  })
  return { ...planner, disk }
}

test('one note becomes an experiment, and its verdict goes to Memory once', () => {
  const user = createUser('single')
  const chief = user.openChief()
  const goal = 'Reduce lookup time by 20% while retaining every match'
  const note = user.send({ text: goal, moment: codeLink })
  assert.throws(() => user.send(note), /Already queued/, 'an ID is never overwritten')

  // Chief: save first, clear the inbox second.
  chief.press('shared')
  chief.disk.full = true
  assert.throws(() => chief.press('keepIdea', note.id), /disk full/)
  assert.equal(user.pending('chief').length, 1, 'a failed save keeps the message')
  chief.disk.full = false
  chief.press('keepIdea', note.id)
  assert.equal(user.pending('chief').length, 0)
  assert.equal(chief.items().length, 1)
  assert.equal(chief.scheduled().length, 0, 'an idea takes no time in the calendar')
  chief.press('undo')
  assert.deepEqual([user.pending('chief')[0].id, chief.items().length], [note.id, 0])
  chief.press('shared')
  chief.press('keepIdea', note.id)

  // Chief -> Overnight: the goal and the link travel, nothing else.
  chief.press('experiment', note.id)
  const [draft] = user.pending('overnight')
  assert.deepEqual(
    [draft.text, draft.project, draft.moment, draft.parent],
    [goal, note.project, codeLink, note.id],
  )

  // The same message arrives again after the item was finished.
  chief.press('done', note.id)
  user.send(note)
  chief.press('shared')
  chief.press('keepTask', note.id)
  assert.deepEqual(
    chief.items().map((item) => item.status),
    ['done'],
    'a second delivery neither duplicates nor reopens the item',
  )
  assert.equal(user.pending('chief').length, 0)

  // Overnight -> Memory. The second job is already closed, so the batch ends with an error.
  assert.match(user.oe('inbox').stdout, new RegExp(draft.id))
  const options = ['--spec', user.contract, '--return-to', 'memory']
  const job = user.oe('draft', draft.id, user.project, ...options).stdout.split(' ')[0]
  assert.match(job, /^[a-f0-9]{10}$/)
  assert.notEqual(user.oe('share', job, 'chief').status, 0, 'there is no verdict to share yet')
  fs.cpSync(sample, path.join(user.runs, sampleID), { recursive: true })
  const batch = user.oe('run', job, sampleID, '--approve')
  assert.notEqual(batch.status, 0)
  assert.match(batch.stderr, /closed run/)
  assert.match(user.oe('share', job, 'memory').stdout, /Already sent/)

  const [verdict] = user.pending('memory')
  assert.match(verdict.text, /fresh pairs/)
  assert.deepEqual([verdict.runID, verdict.moments], [job, [codeLink]])
  assert.equal(user.keepInMemory(), 1, 'keeping twice stores one document')
  assert.equal(user.pending('memory').length, 0)
  const source = fs.readFileSync(path.join(user.project, 'core.py'))
  assert.deepEqual(source, fs.readFileSync(path.join(sample, 'base.py')), 'the project is unchanged')
})

test('three sources become one idea, and the verdict returns to it and then to Memory', () => {
  const user = createUser('combined')
  const chief = user.openChief()
  user.send({
    origin: 'Universal Cadence',
    location: 'Indexing · p. 1',
    text: 'A position index.',
    moment: pageLink,
  })
  user.send({ moment: codeLink })
  const goal = 'Cut lookup time by 20%. Preserve duplicate positions and query order.'
  const voice = user.send({ origin: 'Voice-to-Work', location: 'Reviewed draft', text: `Goal\n${goal}` })

  chief.press('shared')
  chief.press('combine')
  chief.disk.full = true
  assert.equal(chief.submit(), 'disk full')
  assert.deepEqual(
    [user.pending('chief').length, chief.items().length],
    [3, 0],
    'a failed save loses nothing',
  )
  chief.disk.full = false
  assert.equal(chief.submit(), '')
  assert.deepEqual([user.pending('chief').length, chief.items().length], [0, 1])
  chief.press('undo')
  assert.deepEqual([user.pending('chief').length, chief.items().length], [3, 0], 'undo returns all three')
  chief.press('shared')
  chief.press('combine')
  assert.equal(chief.submit(), '')
  const [idea] = chief.items()
  assert.deepEqual([idea.id, idea.title, idea.sourceIDs.length], [voice.id, goal, 3])

  chief.press('experiment', idea.id)
  const [draft] = user.pending('overnight')
  assert.equal(draft.text, goal, 'the excerpts stay in Chief')
  assert.deepEqual(new Set(draft.moments), new Set([pageLink, codeLink]))
  assert.equal(draft.parent, idea.id)

  // Review Experiments: menu entry, project, contract, target, destination, create the plan, no RUN.
  const planned = user.review(`1\n${user.project}\n${user.contract}\n\n\ny\n\n`)
  assert.match(planned.stdout, /Target ≥20% less time · return to chief/)
  assert.match(planned.stdout, /Queued only/)
  const [job] = fs.readdirSync(user.runs).filter((name) => /^[a-f0-9]{10}$/.test(name))
  const state = () => fs.readFileSync(path.join(user.runs, job, 'state.json'), 'utf8')
  assert.equal(JSON.parse(state()).attempts, 0, 'nothing ran without RUN')
  assert.match(user.review('1\nRUN\n').stdout, /Report:/)
  assert.equal(JSON.parse(state()).status, 'adopt')

  // Lose the delivery, as if the runner had been killed right after the benchmark.
  const [sent] = user.pending('chief')
  user.clear('chief', sent.id)
  fs.rmSync(path.join(user.runs, job, 'sent-chief'))
  const before = state()
  assert.match(user.review('1\ny\n').stdout, /Delivery pending/)
  assert.equal(user.pending('chief')[0].id, sent.id, 'a retry is the same message')
  assert.equal(state(), before, 'a retry does not run the benchmark again')

  chief.press('shared')
  assert.match(chief.dialog(), /Attach to idea/)
  chief.press('attach', sent.id)
  const [answered] = chief.items()
  assert.equal(chief.items().length, 1)
  assert.deepEqual([answered.runID, answered.verdict], [job, sent.text])
  assert.notEqual(answered.status, 'done', 'a verdict does not complete the idea')

  chief.press('remember', idea.id)
  assert.equal(user.keepInMemory(), 1)
  const found = user.ask('Symbol lookup', 'What happened to lookup time?')
  assert.match(found.text, /fresh pairs/)
  assert.equal(found.run, job)
  assert.deepEqual(found.links, draft.moments)
})

test('the Swift and Python code accept the same source links', () => {
  const base = `cadence-moment://read/curated/0/752003d34a3ac5842a`
  const good = [base, pageLink, codeLink, `${base}/pdf/12345678`]
  const bad = [
    `${base}/../a`,
    `${base}/pdf/123456789`,
    `${base}/file/1`,
    `${base}?x=1`,
    `${base} `,
    base.replace('curated', 'c'.repeat(63)),
    base.replace('cadence-moment', 'https'),
    base.toUpperCase(),
  ]
  const links = [...good, ...bad]
  const swift = run(messageTool, ['valid-links'], { input: links.join('\n') + '\n' })
  const script = `
import json, sys
sys.path.insert(0, sys.argv[1])
import handoff
for link in json.load(sys.stdin):
    print(str(bool(handoff.RETURN_LINK.fullmatch(link))).lower())`
  const source = path.join(repository, 'apps/overnight/src')
  const python = run('/usr/bin/python3', ['-ISB', '-c', script, source], { input: JSON.stringify(links) })
  const expected = [...good.map(() => 'true'), ...bad.map(() => 'false')]
  assert.deepEqual(swift.stdout.trim().split('\n'), expected)
  assert.deepEqual(python.stdout.trim().split('\n'), expected, python.stderr)
})
