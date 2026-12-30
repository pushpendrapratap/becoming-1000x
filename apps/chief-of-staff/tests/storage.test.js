// Checks the real file handling in src/WorkspaceStore.swift, without a window.
// Every operation runs in a new process, so nothing can pass by staying in memory.
// Run: node tests/storage.test.js
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { fixtures, loadRules } = require('./load-planner')

const app = path.join(__dirname, '..')
const build = path.join(app, 'build')
const tool = path.join(build, 'storage-cli')
fs.mkdirSync(build, { recursive: true })
assert(!fs.lstatSync(build).isSymbolicLink(), 'build must be a local directory')
execFileSync('swiftc', [
  '-module-cache-path',
  path.join(build, 'modules'),
  path.join(app, 'src/WorkspaceStore.swift'),
  path.join(__dirname, 'storage-cli.swift'),
  '-o',
  tool,
])

const parent = fs.mkdtempSync(path.join(build, 'storage-'))
// A failed assertion must not leave a new workspace behind on every run.
process.once('exit', () => fs.rmSync(parent, { recursive: true }))
const folder = path.join(parent, '.chief-data')
const ask = (op, input = '') => execFileSync(tool, [folder, op], { input, encoding: 'utf8', stdio: 'pipe' })

const state = loadRules().demoWorkspace(fixtures)
state.items[0].locked = true
const demo = JSON.stringify({ state, undo: [] })

assert.equal(ask('workspace'), 'demo')
assert.equal(ask('load-personal'), '')
assert.equal(ask('save-demo', demo), 'OK')
assert.equal(fs.statSync(folder).mode & 0o777, 0o700, 'only this user may open the data folder')
assert.equal(ask('save-personal', '{"state":{"goal":"Synthetic"}}'), 'OK')
assert.equal(ask('select', 'personal'), 'OK')
assert.equal(ask('workspace'), 'personal')
assert.equal(JSON.parse(ask('load-personal')).state.goal, 'Synthetic')
assert.equal(ask('clear-personal'), 'OK')
assert.equal(ask('load-personal'), '')
assert.equal(ask('load-demo'), demo)
assert.equal(ask('select', 'demo'), 'OK')
assert.equal(ask('workspace'), 'demo')

const damaged = path.join(folder, 'personal.json')
fs.writeFileSync(damaged, '')
assert.throws(() => ask('load-personal'), { status: 1 })
assert.equal(fs.statSync(damaged).size, 0)
fs.unlinkSync(damaged)
fs.symlinkSync('missing', damaged)
assert.throws(() => ask('load-personal'), { status: 1 })
assert(fs.lstatSync(damaged).isSymbolicLink())

console.log('PASS storage across separate processes')
