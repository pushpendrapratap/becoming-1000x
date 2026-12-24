// Gives Node tests the planner's source files. It lists no files itself: page.html is the only list.
// Tests in other folders use this too, for example tests/integration/ at the top of the repository.
//
//   sourceFiles   absolute paths of every planner script, in load order
//   fixtures      the demo day by name, the same object that src/bundle.py puts in the page as "files"
//   loadRules()   the functions of src/planner/rules/, which need no page
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const planner = path.join(__dirname, '../src/planner')
const demoDay = path.join(__dirname, '../resources/demo-day')

const page = fs.readFileSync(path.join(planner, 'page.html'), 'utf8')
const sourceFiles = [...page.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) =>
  path.join(planner, m[1]),
)

const fixtures = { calendar: fs.readFileSync(path.join(demoDay, 'Pilot.ics'), 'utf8') }
for (const name of fs.readdirSync(demoDay).filter((n) => n.endsWith('.json')))
  fixtures[path.basename(name, '.json')] = JSON.parse(fs.readFileSync(path.join(demoDay, name), 'utf8'))

function loadRules() {
  const rules = sourceFiles.filter((file) => path.basename(path.dirname(file)) === 'rules')
  const code = rules.map((file) => fs.readFileSync(file, 'utf8')).join('\n')
  const names = [...code.matchAll(/^(?:function|const) (\w+)/gm)].map((m) => m[1])
  return vm.compileFunction(`${code}\nreturn { ${names.join(', ')} }`)()
}

module.exports = { sourceFiles, fixtures, loadRules }
