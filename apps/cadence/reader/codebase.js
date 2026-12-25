// Extra screens for repository editions: source stops, file explorer, file practice, vLLM cache lab.
// Loaded only by repository editions. Source is inert text, rendered with esc().
S.drills ??= {}
S.predictions ??= {}
const number = (n) => n.toLocaleString('en-US')
const fileName = (i) => files[i].path.split('/').at(-1)
const sourceRef = (p) => book.refs[p]
const areas = [...new Set(files.map((f) => f.area))].sort()
const named = new Map()
files.forEach((f, i) =>
  f.symbols.forEach(([name, n]) => {
    if (!named.has(name)) named.set(name, [])
    named.get(name).push([i, n])
  }),
)
const fileDue = () => Object.keys(S.drills).filter((k) => S.drills[k].due <= today())
function fileSummary() {
  const due = fileDue().length
  return (
    number(Object.keys(S.drills).length) +
    ' / ' +
    number(files.length) +
    ' files practiced' +
    (due ? ' · ' + due + ' due' : '')
  )
}
document.body.classList.add('repository')
$('pdf').insertAdjacentHTML('beforebegin', '<button onclick="explore()" id="explorer">Files</button>')
function listing(lines, start, at, mask = false) {
  return (
    '<div class="listing">' +
    lines
      .map((s, k) => {
        const focus = start + k === at
        return (
          '<div class="' +
          (focus ? 'anchor' : '') +
          '"><i>' +
          (start + k) +
          '</i><code>' +
          (focus && mask ? '•••  Predict this line' : esc(s) || ' ') +
          '</code></div>'
        )
      })
      .join('') +
    '</div>'
  )
}
function drawCode(q, c, tag) {
  const { file, line: ln, start, excerpt } = sourceRef(q.p),
    path = files[file].path
  const first = S.i === 0,
    last = atBookEnd(),
    testNow = atFinalReview()
  const title = last
    ? bookComplete()
      ? 'Guided tour complete'
      : 'Final review complete'
    : testNow
      ? finalTitle
      : q.quiz
        ? 'Field test'
        : first
          ? 'Explore ' + book.title
          : q.sec
  const choices = q.options,
    picked = S.predictions[S.i]
  const label = first ? 'Codebase Cadence' : tag + ' · ' + (c.authored ? 'Request trace' : 'Source tour')
  let html = ''
  if (first) {
    html =
      '<section class="intro">' +
      landscape +
      '<div class="label">' +
      label +
      '</div><h1>' +
      esc(title) +
      '</h1><div class="facts">' +
      number(files.length) +
      ' files &nbsp; · &nbsp; ' +
      lastChapter +
      (lastChapter === 1 ? ' chapter' : ' chapters') +
      ' &nbsp; · &nbsp; ' +
      stopIds.length +
      ' source stops</div></section>' +
      '<div class="reading"><p>' +
      esc(q.t) +
      '</p><div class="row">' +
      btn('Browse files', 'explore()') +
      btn('View plan', 'week()') +
      '</div></div>'
  } else {
    html = '<div class="label">' + label + '</div><h2 class="codeTitle">' + esc(title) + '</h2>'
    if (q.quiz) {
      html +=
        '<div class="reading"><p>' +
        esc(last ? fileSummary() : testNow ? score(finalTest) : c.name) +
        '</p>' +
        (last ? btn('Practice a file', 'explore()') : btn('Open test', 'openTest()', 'solid')) +
        '</div>'
    } else {
      const prompt = q.t
      html += '<p class="cue">' + esc(prompt) + '</p>'
      if (q.focus) {
        const seq = [0, 1, 2].sort((a, b) => Math.sin(q.p * 27 + a) - Math.sin(q.p * 27 + b))
        html +=
          '<div class="predict">' +
          seq
            .map(
              (k) =>
                '<button ' +
                (picked != null ? 'disabled' : 'onclick="predict(' + k + ')"') +
                ' class="' +
                (picked != null && k === 0 ? 'right' : picked === k ? 'miss' : '') +
                '">' +
                esc(choices[k]) +
                '</button>',
            )
            .join('') +
          '</div>'
      }
      if (q.focus && picked != null)
        html +=
          '<p class="verdict" tabindex="-1">' +
          (picked === 0 ? 'Correct. ' : 'You chose ' + esc(choices[picked]) + '. Correct answer · ') +
          esc(choices[0]) +
          '<br>' +
          esc(A[S.i + 1].t) +
          '</p>'
      const shown = excerpt.slice()
      if (q.focus && picked == null && !c.authored && !q.branch)
        shown[ln - start] = q.focus.split('\n').at(-1)
      html +=
        '<div class="sourceBar"><button onclick="page()">' +
        esc(path) +
        ' · L' +
        ln +
        ' ↗</button>' +
        (bridge ? btn('Share', 'shareMoment()') : '') +
        (q.lab ? btn('Cache lab', 'cacheLab()', 'solid') : '') +
        '</div>' +
        listing(shown, start, ln, q.focus && picked == null && (c.authored || q.branch))
    }
  }
  $('stage').innerHTML = html
  $('trackName').textContent = first ? 'Orientation' : tag + '  ·  ' + c.name
  $('nextLook').innerHTML = icon('eye', 16) + ' Source stops'
  $('seek').min = c.at
  $('seek').max = Math.max(c.at + 1, end(q.ch) - 1)
  $('seek').disabled = first
  stats()
  side()
  controls()
  tick()
}
function predict(k) {
  S.predictions[S.i] = k
  save()
  draw()
  $('stage').querySelector('.verdict')?.focus()
}
function codeChapter(ch) {
  const c = C[ch],
    ids = stopIds.filter((i) => A[i].ch === ch)
  let body =
    '<h2>' +
    esc(c.name) +
    '</h2><p class="summary">' +
    esc(A[c.at].t) +
    '</p><div class="actions">' +
    btn('Listen', 'jump(' + c.at + ',true)', 'solid') +
    (ch ? btn('Field test', 'test(' + ch + ')') : '') +
    (!c.authored ? btn('Browse files', 'explore(undefined,' + areas.indexOf(c.name) + ')') : '') +
    '</div>'
  for (const i of ids) {
    const r = sourceRef(A[i].p)
    body += line((S.seen[i] ? '✓ ' : '') + A[i].title, fileName(r.file) + ' · L' + r.line, 'jump(' + i + ')')
  }
  panel(ch ? 'Chapter ' + ch : 'Codebase Cadence', body)
}
function codeStops(ch = -1) {
  const ids = stopIds.filter((i) => ch < 0 || A[i].ch === ch)
  panel(
    'Source stops',
    ids
      .map(
        (i) =>
          '<div id="stop' +
          i +
          '">' +
          line(
            (S.seen[i] ? '✓ ' : '') + A[i].title,
            'Ch ' + A[i].ch + ' · ' + sourceLabel(A[i].p),
            'jump(' + i + ')',
          ) +
          '</div>',
      )
      .join(''),
  )
  $('stop' + ids.find((i) => i >= S.i))?.scrollIntoView({ block: 'nearest' })
}
function codePlan(boundary) {
  const missed = A.findIndex((q, i) => !S.seen[i])
  const rows = days
    .slice(0, -1)
    .map((s, j) => {
      const e = days[j + 1],
        slice = A.slice(s, e),
        gap = slice.findIndex((q, k) => !S.seen[s + k])
      const t =
        (sec[e] - sec[s]) / S.rate +
        60 * slice.filter((q) => q.focus).length +
        300 * slice.filter((q) => q.quiz).length
      return line(
        'Day ' + (j + 1) + ' · Chapters ' + Math.max(1, A[s].ch) + '–' + A[e - 1].ch,
        mins(t) + ' est. · ' + progress(s, e) + '% heard',
        'jump(' + (gap < 0 ? s : s + gap) + ')',
      )
    })
    .join('')
  panel(
    'Listening plan',
    '<h2>' +
      (boundary ? 'Day complete' : bookComplete() ? 'Guided tour complete' : 'Your guided tour') +
      '</h2><p class="summary">' +
      (book.curated ? book.curated + ' chapters follow a vLLM request. ' : '') +
      'The automatic tour samples files by area. Estimates include a minute per stop and five per chapter test. File practice is separate.</p>' +
      rows +
      '<div class="actions">' +
      (missed >= 0 ? btn('First gap', 'jump(' + missed + ')') : '') +
      btn('Files', 'explore()') +
      (atBookEnd() || bookComplete()
        ? btn('Done', 'closePanel()', 'solid')
        : btn('Continue', 'closePanel();toggle()', 'solid')) +
      '</div>',
  )
}
function codeHelp() {
  panel(
    'Codebase Cadence',
    '<h2>Trace, predict, explain</h2><p>Press Space to listen. At a stop, choose a prediction and compare it with the source. Press Space again for the explanation. Use P to see the whole file, B to save a passage, R to replay and the arrows to step.</p><h3>Beyond the tour</h3><p>Files lets you search paths and symbols, follow names and practice individual files. Name matches suggest possible connections. Verify them in the code. Automatic exercises check literal source recall. The field tests include spoken explanations and offline alternatives.</p><h3>Snapshot</h3><p>' +
      esc(fileSummary()) +
      '. Skipped ' +
      esc(
        Object.entries(book.skipped)
          .map(([why, n]) => number(n) + ' ' + why)
          .join(', ') || 'none',
      ) +
      '.</p><div class="actions">' +
      btn('Browse files', 'explore()', 'solid') +
      '</div>',
  )
}
function cacheLab() {
  panel(
    'Prefix cache · whole blocks',
    '<h2>How much work survives?</h2><p>Assume a warm, identical prefix, complete 16-token blocks and no tighter limit. Predict what happens at 16, 17 and 32 tokens.</p><label class="slider">Prompt length<input id="length" type="range" min="1" max="80" value="17" oninput="cacheUpdate()"><b id="amount"></b></label><div id="blocks"></div><div class="feedback" id="cacheResult"></div><div class="actions">' +
      btn('Compare with test', 'page()') +
      btn('Back', 'closePanel()', 'solid') +
      '</div>',
  )
  cacheUpdate()
}
function cacheUpdate() {
  const n = +$('length').value,
    hit = Math.floor((n - 1) / 16) * 16
  $('amount').textContent = n
  $('blocks').innerHTML = Array.from(
    { length: n },
    (_, i) => '<i class="' + (i < hit ? 'used' : '') + '"></i>',
  ).join('')
  $('cacheResult').textContent =
    hit +
    ' reused · ' +
    (n - hit) +
    ' recomputed. Keep the final token for logits, then round ' +
    (n - 1) +
    ' down to a whole block.'
}

let matches = [],
  fileBack = null,
  scope = -1,
  query = '',
  offset = 0
function explore(text = '', area = -1, from = 0) {
  scope = area
  query = text
  offset = from
  panel(
    'Source index',
    '<h2>' +
      esc(book.title) +
      '</h2><div class="row"><span class="summary">' +
      fileSummary() +
      '</span>' +
      '<button id="practiceAction" class="solid" onclick="practiceNext()"></button>' +
      '</div><div class="filters"><input id="find" type="search" aria-label="File or symbol" placeholder="Search paths and symbols" value="' +
      esc(query) +
      '" oninput="filterFiles()"><select id="area" aria-label="Area" onchange="filterFiles()"><option value="-1">All areas</option>' +
      areas
        .map(
          (s, j) =>
            '<option value="' + j + '" ' + (area === j ? 'selected' : '') + '>' + esc(s) + '</option>',
        )
        .join('') +
      '</select></div><div id="results"></div>',
    true,
  )
  filterFiles(from)
  $('find').focus()
}
function filterFiles(from = 0) {
  query = $('find').value
  scope = +$('area').value
  offset = from
  const term = query.toLowerCase().trim()
  matches = []
  files.forEach((f, i) => {
    if (scope >= 0 && f.area !== areas[scope]) return
    if (!term || f.path.toLowerCase().includes(term)) matches.push([i, 1, ''])
    else {
      const sym =
        f.symbols.find(([s]) => s.toLowerCase() === term) ||
        f.symbols.find(([s]) => s.toLowerCase().includes(term))
      if (sym) matches.push([i, sym[1], sym[0]])
    }
  })
  const within = matches.filter(([i]) => S.drills[i]?.due <= today()).length
  const fresh = matches.some(([i]) => !S.drills[i])
  const due = fileDue().length
  $('practiceAction').disabled = !due && !fresh
  $('practiceAction').textContent = within
    ? 'Review ' + within + ' due'
    : fresh
      ? term || scope >= 0
        ? 'Practice matches'
        : Object.keys(S.drills).length
          ? 'Resume practice'
          : 'Start practice'
      : due
        ? 'Review ' + due + ' due elsewhere'
        : 'Nothing due'
  $('results').innerHTML =
    '<div class="row"><span>' +
    number(matches.length) +
    ' matches</span><div class="row">' +
    (offset ? btn('Previous', 'filterFiles(offset-30)') : '') +
    (offset + 30 < matches.length ? btn('Next 30', 'filterFiles(offset+30)') : '') +
    '</div></div>' +
    matches
      .slice(offset, offset + 30)
      .map(([i, n, s]) =>
        line(
          files[i].path,
          (S.drills[i] ? '✓ ' : '') + (s ? s + ' · L' + n : number(files[i].size) + ' lines'),
          'viewFile(' + i + ',' + n + ',backToIndex)',
        ),
      )
      .join('')
  dlg.scrollTop = 0
}
function backToIndex() {
  explore(query, scope, offset)
}
const chunks = new Map()
function loadSource(id, rows) {
  chunks.set(id, rows)
  if (chunks.size > 6) chunks.delete(chunks.keys().next().value)
}
async function sourceLines(i) {
  const id = files[i].chunk
  if (!chunks.has(id))
    await new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'source/' + id + '.js'
      script.onload = () => {
        script.remove()
        resolve()
      }
      script.onerror = () => {
        script.remove()
        reject(Error('Source unavailable'))
      }
      document.head.appendChild(script)
    })
  return chunks.get(id)[i - id].split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/)
}
function codeSource(p, back) {
  const ref = sourceRef(p)
  viewFile(ref.file, ref.line, back)
}
let showing, drill
async function viewFile(i, n = 1, back = null) {
  fileBack = back
  const f = files[i]
  showing = { i, n: clamp(n, 1, f.size) }
  panel(
    'Snapshot · ' + number(f.size) + ' lines',
    '<div class="sourcePath">' +
      esc(f.path) +
      '</div><div class="tools">' +
      (bridge ? btn('Share', 'shareMoment()') : '') +
      (back ? btn('‹ Back', 'fileBack()') : '') +
      btn('Files', 'explore()') +
      '<input type="number" aria-label="Line" min="1" max="' +
      f.size +
      '" value="' +
      showing.n +
      '" onchange="goLine(+this.value)">' +
      (f.symbols.length
        ? '<select aria-label="Jump to symbol" onchange="goLine(+this.value)"><option disabled selected>Symbols (' +
          f.symbols.length +
          ')</option>' +
          f.symbols
            .map(([s, k]) => '<option value="' + k + '">' + esc(s) + ' · ' + k + '</option>')
            .join('') +
          '</select>'
        : '') +
      (f.imports || f.users ? btn('Links', 'fileLinks()') : '') +
      (window.lessonFileButton?.(i) ?? '') + // lesson.js: an animated explanation of this file
      btn('Practice file', 'practice(showing.i)', 'solid') +
      '</div><div id="sourceView">Loading…</div><div id="related" class="tools"></div>',
    true,
  )
  const target = $('sourceView')
  try {
    const lines = await sourceLines(i)
    if (target !== $('sourceView')) return
    showing.lines = lines
    renderLines()
  } catch {
    target.textContent = 'Could not read this snapshot. Check the source folder in the edition.'
  }
}
function fileLinks() {
  const { i, n } = showing,
    back = fileBack
  fileBack = () => viewFile(i, n, back)
  const section = (name, ids = []) =>
    ids.length
      ? '<h3>' +
        name +
        ' · ' +
        ids.length +
        '</h3>' +
        ids
          .map((k) => line(files[k].path, number(files[k].size) + ' lines', 'viewFile(' + k + ',1,fileBack)'))
          .join('')
      : ''
  panel(
    'Literal imports',
    btn('‹ Back', 'fileBack()') +
      '<h2>' +
      esc(fileName(i)) +
      '</h2><p class="summary">Static path matches in this snapshot. Aliases, optional imports and runtime behavior can differ.</p>' +
      section('Imports', files[i].imports) +
      section('Imported by', files[i].users),
    true,
  )
}
function goLine(n) {
  viewFile(showing.i, n, fileBack)
}
function renderLines() {
  const { i, n, lines } = showing
  const begin = Math.max(1, n - 45),
    end = Math.min(files[i].size, n + 105)
  $('sourceView').innerHTML =
    (begin > 1 ? btn('↑ Earlier lines', 'goLine(' + (begin - 1) + ')') : '') +
    listing(lines.slice(begin - 1, end), begin, n) +
    (end < files[i].size ? btn('Later lines ↓', 'goLine(' + (end + 1) + ')') : '')
  const box = $('sourceView'),
    focus = box.querySelector('.anchor')
  box.scrollTop = focus.offsetTop - box.clientHeight * 0.3
  // Generated files can hold one enormous line. The word boundary keeps the search linear, and names
  // far along such a line are not nearby anyway.
  const calls =
    lines
      .slice(Math.max(n - 3, 0), n + 12)
      .map((l) => l.slice(0, 2000))
      .join('\n')
      .match(/\b[a-zA-Z_]\w*(?=\s*\()/g) || []
  const names = [...new Set(calls)].filter((s) => named.has(s)).slice(0, 6)
  $('related').innerHTML = names.length
    ? 'Definitions nearby' + names.map((s) => btn(esc(s), "definitions('" + s + "')")).join('')
    : ''
}
function definitions(s) {
  const { i, n } = showing,
    back = fileBack
  fileBack = () => viewFile(i, n, back)
  panel(
    'Name matches',
    btn('‹ Back', 'fileBack()') +
      '<h2>' +
      esc(s) +
      '</h2>' +
      named
        .get(s)
        .map(([j, k]) => line(files[j].path, 'L' + k, 'viewFile(' + j + ',' + k + ',fileBack)'))
        .join(''),
    true,
  )
}
function practiceNext() {
  const ids = matches.map(([i]) => i)
  const i =
    ids.find((j) => S.drills[j]?.due <= today()) ?? ids.find((j) => !S.drills[j]) ?? fileDue().map(Number)[0]
  if (i == null) {
    backToIndex()
    toast('Nothing due in this selection.')
    return
  }
  practice(i)
}
async function practice(i) {
  const f = files[i],
    attempts = S.drills[i]?.attempts || 0
  panel('File practice', '<div id="practice">Loading…</div>')
  const target = $('practice')
  let lines
  try {
    lines = await sourceLines(i)
  } catch {
    target.textContent = 'Source unavailable.'
    return
  }
  if (target !== $('practice')) return
  const cursor = S.drills[i]?.next || 0
  const symbols = f.symbols,
    pick = symbols[cursor % Math.max(symbols.length, 1)]
  const wordLine = lines.findIndex((l) => /[a-zA-Z_]\w{2,}/.test(l))
  const n = pick?.[1] || Math.max(1, (wordLine < 0 ? lines.findIndex((l) => l.trim()) : wordLine) + 1)
  const term =
    pick?.[0] || lines[n - 1].match(/[a-zA-Z_]\w{2,}/)?.[0] || lines[n - 1].trim().slice(0, 64) || ' '
  const start = Math.max(1, n - 3)
  const excerpt = lines.slice(start - 1, n + 5).map((line) => {
    if (line.length <= 600) return line
    const left = Math.max(0, line.indexOf(term) - 180)
    return (left ? '…' : '') + line.slice(left, left + 600) + (left + 600 < line.length ? '…' : '')
  })
  const question = pick ? 'Which symbol is declared here?' : 'What text belongs in the gap?'
  const alternatives = new Set(symbols.map(([s]) => s))
  for (const word of lines
    .slice(0, 100)
    .join(' ')
    .match(/[a-zA-Z_]\w{3,}/g) || [])
    alternatives.add(word)
  for (const word of ['prepare', 'initialize', 'configure']) alternatives.add(word)
  alternatives.delete(term)
  const options = [
    term,
    ...[...alternatives]
      .sort((a, b) => Math.abs(a.length - term.length) - Math.abs(b.length - term.length))
      .slice(0, 2),
  ]
  const order = [0, 1, 2].sort((a, b) => Math.sin(i + attempts + a) - Math.sin(i + attempts + b))
  drill = { i, n, attempts, options, cursor, start, excerpt }
  const masked = excerpt.map((l) => l.replaceAll(term, '____'))
  target.innerHTML =
    '<div class="sourcePath">' +
    esc(f.path) +
    '</div><p class="question">' +
    question +
    '</p>' +
    listing(masked, start, n) +
    order.map((k) => btn(esc(options[k]), 'scoreFile(' + k + ')', 'answer')).join('') +
    '<div class="actions">' +
    btn('Files', 'backToIndex()') +
    btn('Hear prompt', 'sayText(drill.prompt)') +
    '</div>'
  const related = f.imports?.slice(0, 3).map(fileName).join(', ')
  drill.prompt =
    fileName(i) +
    '. ' +
    (related ? 'Follow its imports to ' + related + '. ' : '') +
    question +
    ' ' +
    order.map((k) => options[k]).join('. ') +
    '.'
}
function scoreFile(k) {
  const { i, n, attempts, options } = drill
  const level = k === 0 ? (S.drills[i]?.level || 0) + 1 : 0
  S.drills[i] = { attempts: attempts + 1, level, due: today() + (level === 0 ? 1 : level === 1 ? 3 : 7) }
  // Preserve the failed symbol for tomorrow, and advance only on success.
  S.drills[i].next = S.drills[i].level ? drill.cursor + 1 : drill.cursor
  save()
  if (!matches.length && !query && scope < 0) {
    query = ''
    offset = 0
    scope = -1
    matches = files.map((_, j) => [j, 1, ''])
  }
  const local = matches.some(([j]) => !S.drills[j] || S.drills[j].due <= today())
  const next = local ? 'Next file' : fileDue().length ? 'Review due elsewhere' : ''
  panel(
    'File practice',
    '<h2 id="fileVerdict" tabindex="-1">' +
      (k === 0 ? 'Correct' : 'Revisit tomorrow') +
      '</h2><p class="sourcePath">' +
      esc(files[i].path) +
      ' · L' +
      n +
      '</p><p class="question">' +
      (k === 0 ? 'Answer · ' : 'You chose ' + esc(options[k]) + ' · Correct answer · ') +
      esc(options[0]) +
      '</p>' +
      listing(drill.excerpt, drill.start, n) +
      '<p>What changes here, and what depends on it?</p><div class="actions">' +
      btn('Inspect source', 'viewFile(drill.i,drill.n,backToIndex)') +
      btn('Files', 'backToIndex()') +
      (next ? btn(next, 'practiceNext()', 'solid') : '') +
      '</div>',
  )
  $('fileVerdict').focus()
}
