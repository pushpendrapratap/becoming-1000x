// Checks the colours of reader/theme.css: everything that is read has enough contrast, by day and
// by night, and no rule brings a colour of its own, which would stay bright on a dark page.
//
// Run with: node tests/js/theme.test.js

'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const reader = path.join(__dirname, '..', '..', 'reader')
const sheet = (name) => fs.readFileSync(path.join(reader, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const style = sheet('theme.css')

/** The names and values in the first block that follows `from`. */
function colours(css, from) {
  const start = css.indexOf(from)
  assert.ok(start >= 0, `theme.css has “${from}”`)
  const block = css.slice(css.indexOf('{', css.indexOf(':root', start)) + 1)
  return Object.fromEntries(
    [...block.slice(0, block.indexOf('}')).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])
  )
}
const light = colours(style, ':root')
const dark = { ...light, ...colours(style, '@media (prefers-color-scheme: dark)') }
const strong = '@media (prefers-contrast: more)'

function channels(colour) {
  const hex = colour.slice(1)
  const pairs = hex.length < 5 ? [...hex].map((digit) => digit + digit) : hex.match(/../g)
  return pairs.map((pair) => parseInt(pair, 16) / 255)
}
function luminance(colour) {
  const [r, g, b] = channels(colour).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a, b) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}

// What is written on what. 4.5 is the minimum for text, 3 for marks such as the focus ring.
const SURFACES = ['--paper', '--card', '--well', '--tint', '--warm', '--right', '--wrong']
const READ = {
  '--ink': SURFACES,
  '--muted': ['--paper', '--card', '--well', '--tint'],
  '--accent': ['--paper', '--card', '--well', '--tint', '--right'],
  '--warm-ink': ['--paper', '--card', '--warm'],
  '--alert': ['--paper', '--card', '--wrong'],
  '--on-solid': ['--solid', '--solid-over'],
  '--hero-ink': ['--hero'],
  '--hero-label': ['--hero'],
  '--on-dark': ['--side', '--forest', '--record', '--toast'],
  '--on-dark-soft': ['--side', '--forest'],
  '--mint': ['--side', '--forest'],
  '--gold': ['--side', '--forest'],
}
const SEEN = { '--focus': ['--paper', '--card', '--well'], '--focus-dark': ['--side', '--forest'], '--today': ['--paper'] }

for (const [name, theme] of Object.entries({ light, dark })) {
  for (const [pairs, least] of [[READ, 4.5], [SEEN, 3]])
    for (const [text, surfaces] of Object.entries(pairs))
      for (const surface of surfaces) {
        assert.ok(theme[text] && theme[surface], `${name}: ${text} and ${surface} exist`)
        const found = contrast(theme[text], theme[surface])
        assert.ok(found >= least, `${name}: ${text} on ${surface} is ${found.toFixed(2)}, below ${least}`)
      }
  // A raised surface has to differ from the page, or a field could not be found.
  assert.ok(contrast(theme['--line'], theme['--paper']) >= 1.25, `${name}: lines can be seen`)
}
assert.ok(luminance(dark['--paper']) < 0.02 && luminance(dark['--card']) > luminance(dark['--paper']))

// The same for the colours of code in a listing, also on the highlighted line.
const code = sheet('codebase.css')
function codeColours(from) {
  const block = code.slice(code.indexOf('.repository', code.indexOf(from)))
  return Object.fromEntries([...block.slice(0, block.indexOf('}')).matchAll(/(--cb-[\w-]+):\s*(#\w+);/g)].map((m) => [m[1], m[2]]))
}
for (const [theme, from] of [[light, '.repository'], [dark, '@media (prefers-color-scheme: dark)']]) {
  const named = codeColours(from)
  for (const text of [theme['--ink'], named['--cb-word'], named['--cb-string'], named['--cb-number'], named['--cb-comment']])
    for (const surface of [theme['--card'], named['--cb-mark']])
      assert.ok(contrast(text, surface) >= 4.5, `code ${text} on ${surface} is ${contrast(text, surface).toFixed(2)}`)
}

// People who ask the Mac for more contrast get it in both themes.
assert.ok(style.includes(strong))

// A misspelt or removed name would silently fall back to black or to nothing.
const sheets = fs.readdirSync(reader).filter((name) => name.endsWith('.css'))
const scripts = fs.readdirSync(reader).filter((name) => name.endsWith('.js'))
const named = new Set(
  [...sheets.map(sheet), ...scripts.map((name) => fs.readFileSync(path.join(reader, name), 'utf8'))]
    .flatMap((text) => [...text.matchAll(/(--[a-z][\w-]*)['"`]?\s*[:,]/g)].map((m) => m[1]))
)
for (const name of sheets)
  for (const [, used] of sheet(name).matchAll(/var\((--[\w-]+)\)/g))
    assert.ok(named.has(used), `${name} uses ${used}, which nothing sets`)

// These two are as bright by night as by day. Text on them needs a colour that does not change either.
for (const name of sheets)
  for (const [, chosen, block] of sheet(name).matchAll(/([^{}]+)\{([^{}]*)\}/g))
    if (/background(-color)?: var\(--(mint|gold)\)/.test(block))
      assert.ok(/[;\s]color:/.test(block) || / i$/.test(chosen.trim()), `${name}: ${chosen.trim()} can be read at night`)

// One place for colours. Sheets whose pictures are dark by day and by night have their own names.
const ordinary = ['style', 'codebase', 'lesson', 'discovery', 'discovery-reason', 'recall', 'today']
for (const name of ordinary.map((sheet) => sheet + '.css')) {
  // codebase.css names the colours of code, which are checked above.
  const rules = sheet(name).replace(/--cb-[\w-]+:[^;]+;/g, '')
  const own = [...rules.matchAll(/#[0-9a-f]{3,8}\b|\bwhite\b(?!-)/gi)].map((m) => m[0])
  // A shadow is black in both themes.
  const bright = own.filter((colour) => !/^#000([0-9a-f]|000([0-9a-f]{2})?)?$/i.test(colour))
  assert.deepEqual(bright, [], `${name} uses the names of theme.css`)
}

console.log('PASS theme: contrast by day and by night, and one place for colours')
