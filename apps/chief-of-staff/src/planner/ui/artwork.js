'use strict'
// Drawings only: button icons, the logo and the landscape behind the first recommendation.

const iconPaths = {
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0',
  plan: 'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
  review: 'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z',
  plus: 'M5 12h14M12 5v14',
  down: 'm7 10 5 5 5-5',
  right: 'm9 6 6 6-6 6',
  play: 'M6 4l14 8-14 8z',
  sound: 'M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4',
  choice: 'M5 20V9m0 0L2 12m3-3 3 3m-3 6C5 12 18 13 18 4m-4 4 4-4 4 4',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
  later: 'M3 5l8 7-8 7m10-14 8 7-8 7',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 11v6m0-10v.5',
  undo: 'M3 10h11a6 6 0 0 1 0 12M9 4l-6 6 6 6',
  close: 'M6 6l12 12M6 18 18 6',
  check: 'm4 12 5 5L20 6',
  settings:
    'M3 7h8m5 0h5M3 17h3m5 0h10M16 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M11 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0',
  import: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
}

const svgIcon = (n) =>
  n ? `<svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d="${iconPaths[n]}"/></svg>` : ''

const logo =
  '<svg viewBox="0 0 36 36"><rect width="36" height="36" rx="11" fill="#145746"/><path fill="#f6e7b7" d="M18 4 21 15 32 18 21 21 18 32 15 21 4 18 15 15Z"/><path fill="#fff" d="M27 5 28 8 31 9 28 10 27 13 26 10 23 9 26 8Z"/></svg>'

// A fixed seed draws the same trees every time.
function landscape() {
  let seed = 421
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const ridge = (y, c, h, trees) => {
    let d = 'M-5 300'
    let t = ''
    for (let x = -5; x < 510; x += 3) {
      const a = y + Math.sin(x / 60 + h) * 18 + Math.cos(x / 29 + h) * 5 + rand() * 3 - (x - 340) * 0.26
      d += `L${x} ${a}`
      if (trees && rand() > 0.23) {
        const k = 2 + rand() * trees * (x / 500) ** 3
        t += `<path transform="translate(${x} ${a + 6}) scale(${k / 30})" d="M0 -37 -5 -20 -3 -22 -7 -13 -4 -15 -9 -4 -5 -6 -10 1 10 1 5 -6 9 -4 4 -15 7 -13 3 -22 5 -20Z"/>`
      }
    }
    return `<g fill="${c}"><path d="${d}V300Z"/>${t}</g>`
  }
  return (
    `<svg aria-hidden="true" viewBox="0 0 500 270" preserveAspectRatio="xMaxYMax slice"><defs>` +
    `<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#d4e7e1"/>` +
    `<stop offset=".55" stop-color="#f9eed0"/><stop offset="1" stop-color="#bddacc"/></linearGradient></defs>` +
    `<path fill="url(#sky)" d="M0 0h500v270H0z"/><circle cx="366" cy="96" r="47" fill="#f4bd73"/>` +
    `<path stroke="#fff7dc" stroke-width="3" stroke-linecap="round" d="M284 107h76m-16 7h29m28-42h78m-46-6h30"/>` +
    `${ridge(157, '#b2cec0', 2, 0)}${ridge(188, '#82af9f', 4, 9)}` +
    `<path fill="#d7e7d7" d="M0 183Q240 171 470 188L500 270H0Z"/>` +
    `<path stroke="#fff8d3" stroke-width="3" stroke-linecap="round" d="M345 192h40m-52 6h32m-6 7h23m-41 8h29m-51 10h35"/>` +
    `${ridge(239, '#477f70', 1, 32)}${ridge(274, '#245a50', 2, 72)}` +
    `<path fill="none" stroke="#386657" stroke-width="1.7" d="M255 72q7-2 10 3 2-6 9-7m9 14q5-2 8 2 1-4 7-6m-6-21q6-1 9 4 2-5 8-6"/>` +
    `</svg>`
  )
}
