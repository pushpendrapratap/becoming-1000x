// Extra screens for repository editions: source stops, file explorer, file practice, vLLM cache lab.
// Loaded only by repository editions. Source is inert text, rendered with esc().
// A new edition of a repository starts with the practice of the files that did not change.
S.drills ??= { ...book.drills }
S.predictions ??= {}
const number = (n) => n.toLocaleString('en-US')
const fileName = (i) => files[i].path.split('/').at(-1)
const sourceRef = (p) => book.refs[p]
const areas = [...new Set(files.map((f) => f.area))].sort()
// Where each name is declared. Built when first needed: a large repository has 100,000 of them, and
// listening needs none.
let namedMap
function named() {
  if (namedMap) return namedMap
  namedMap = new Map()
  files.forEach((f, i) =>
    f.symbols.forEach(([name, n]) => {
      if (!namedMap.has(name)) namedMap.set(name, [])
      namedMap.get(name).push([i, n])
    }),
  )
  return namedMap
}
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
// The longest line that is shown at once. Generated and minified files have lines of megabytes.
const LONG_LINE = 2000
/** A function that colours the lines of a file, in order, as safe HTML. */
function colouring(path = '') {
  const name = path.split('/').at(-1).toLowerCase(),
    suffix = name.includes('.') ? name.split('.').pop() : name
  const grammar = typeof Scenes !== 'undefined' && Scenes.kit?.grammar
  if (!grammar || /^(md|mdx|rst|txt|csv|tsv|log|license)$/.test(suffix)) return esc
  const language = { pyi: 'py', bash: 'sh', zsh: 'sh', ksh: 'sh', cmake: 'make' }[suffix] || suffix
  const pieces = grammar(language)
  return (text) =>
    pieces(text)
      .map(([look, piece]) => (look ? '<span class="cb-' + look + '">' + esc(piece) + '</span>' : esc(piece)))
      .join('')
}
/** colouring() for lines from `start` on. A comment or a long string may have opened above them. */
function colouringFrom(path, lines, start) {
  const colour = colouring(path)
  // Far down a large file, starting fresh is enough.
  if (start < 3000) for (const text of lines.slice(0, start - 1)) colour(text.slice(0, LONG_LINE))
  return colour
}
/** colour comes from colouringFrom(). reveal: offer the rest of long lines. */
function listing(lines, start, at, mask = false, colour = esc, reveal = false) {
  return (
    '<div class="listing">' +
    lines
      .map((s, k) => {
        const focus = start + k === at
        const long = s.length > LONG_LINE
        return (
          '<div class="' +
          (focus ? 'anchor' : '') +
          '"><i>' +
          (start + k) +
          '</i><code>' +
          (focus && mask ? '•••  Predict this line' : colour(long ? s.slice(0, LONG_LINE) : s) || ' ') +
          (long
            ? reveal
              ? ' <button class="more" onclick="wholeLine(this, ' +
                (start + k) +
                ')">… show all ' +
                number(s.length) +
                ' characters</button>'
              : ' …'
            : '') +
          '</code></div>'
        )
      })
      .join('') +
    '</div>'
  )
}
function wholeLine(button, n) {
  button.parentElement.textContent = showing.lines[n - 1]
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
  let html = '',
    drawListing = null // the listing, in the colours that it is given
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
      drawListing = (colour) => listing(shown, start, ln, q.focus && picked == null && (c.authored || q.branch), colour)
      html +=
        '<div class="sourceBar"><button onclick="page()">' +
        esc(path) +
        ' · L' +
        ln +
        ' ↗</button>' +
        (bridge ? btn('Share', 'shareMoment()') : '') +
        (q.lab ? btn('Cache lab', 'cacheLab()', 'solid') : '') +
        '</div>' +
        drawListing(colouring(path))
    }
  }
  $('stage').innerHTML = html
  recolour(drawListing, file, start)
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
/** A listing that begins inside a comment or a long string has other colours, which the lines above tell. */
async function recolour(drawListing, file, start) {
  const box = drawListing && start > 1 && $('stage').querySelector('.listing')
  if (!box) return
  let lines
  try {
    lines = await sourceLines(file)
  } catch {
    return // the listing came with the book and is complete; "↗" above it says that the file is missing
  }
  const better = drawListing(colouringFrom(files[file].path, lines, start))
  if (box.isConnected && better !== drawListing(colouring(files[file].path))) box.outerHTML = better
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
  const skipped = Object.entries(book.skipped || {})
  const latin = book.skipped?.['read as Latin-1']
  const left = skipped.filter(([why]) => why !== 'read as Latin-1')
  // Editions made before the names were kept only have the totals.
  const names = (book.skippedFiles || []).filter(([, why]) => why !== 'read as Latin-1')
  panel(
    'Codebase Cadence',
    '<h2>Trace, predict, explain</h2><p>Press Space to listen. At a stop, choose a prediction and compare it with the source. Press Space again for the explanation. Use P to see the whole file, B to save a passage, N to write a note about it, / to search the files, R to replay and the arrows to step.</p><h3>Beyond the tour</h3><p>Files lets you search paths, symbols and the text inside files, follow names and practice individual files. Name matches suggest possible connections. Verify them in the code. Automatic exercises check literal source recall. The field tests include spoken explanations and offline alternatives.</p><h3>In a lesson</h3><p>Space &nbsp; Play and pause, or go on<br>← / → &nbsp; The sentence before and after<br>↑ / ↓ &nbsp; The scene before and after<br>1 2 3 &nbsp; Choose an answer<br>M &nbsp; Voice on or off<br>C &nbsp; Text below the picture on or off<br>T &nbsp; The whole text, with a search<br>F &nbsp; Cinema: only the picture and its text<br>D &nbsp; Read the exact details aloud<br>Return &nbsp; At the end, start what comes next<br>? &nbsp; These keys<br>Esc &nbsp; Leave the cinema, then the lesson</p><h3>Snapshot</h3><p>' +
      esc(fileSummary()) +
      '. Skipped ' +
      esc(left.map(([why, n]) => number(n) + ' ' + why).join(', ') || 'none') +
      '.' +
      (latin
        ? ' ' + number(latin) + ' files were not UTF-8 and were read as Latin-1, so some letters may be wrong.'
        : '') +
      '</p>' +
      (names.length
        ? '<details><summary>Which files were skipped</summary><ul class="skippedFiles">' +
          names.map(([path, why]) => '<li>' + esc(path) + ' · ' + esc(why) + '</li>').join('') +
          '</ul></details>'
        : '') +
      '<div class="actions">' +
      btn('Browse files', 'explore()', 'solid') +
      '</div>',
  )
}
function cacheLab() {
  panel(
    'Prefix cache · whole blocks',
    '<h2>How much work survives?</h2><p>Assume a warm, identical prefix, complete 16-token blocks and no tighter limit. Predict what happens at 16, 17 and 32 tokens.</p><label class="slider">Prompt length<input id="length" type="range" min="1" max="80" value="17" oninput="cacheUpdate()"><b id="amount"></b></label><div id="blocks"></div><div class="feedback" id="cacheResult" role="status"></div><div class="actions">' +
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
// One lowercase line of path and symbols per file, so that typing skips most files at once.
let haystacks
function filterFiles(from = 0) {
  query = $('find').value
  scope = +$('area').value
  offset = from
  const term = query.toLowerCase().trim()
  haystacks ??= files.map((f) => (f.path + '\n' + f.symbols.map(([s]) => s).join('\n')).toLowerCase())
  matches = []
  files.forEach((f, i) => {
    if (scope >= 0 && f.area !== areas[scope]) return
    if (term && !haystacks[i].includes(term)) return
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
    ' matches in paths and symbols</span><div class="row">' +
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
      .join('') +
    (term.length > 2 ? '<div id="inside">' + insideFiles(term) + '</div>' : '')
  dlg.scrollTop = 0
}
function backToIndex() {
  explore(query, scope, offset)
}

// ---- Text inside files

const MOST_HITS = 200
let found = null // the last search inside files, kept so that coming back from a file shows it again
function insideFiles(term) {
  if (found?.term !== term || found.scope !== scope)
    return btn('Search inside files', 'searchInside()', 'ghost')
  const { hits, searched, total, failed, done } = found
  return (
    '<h3>Inside files</h3><p class="summary" role="status">' +
    (done
      ? number(hits.length) +
        (hits.length === MOST_HITS ? ' matches, the most shown. Type more to narrow it.' : ' matches')
      : 'Searching ' + number(searched) + ' of ' + number(total) + ' files…') +
    (failed ? ' ' + number(failed) + ' files could not be read.' : '') +
    '</p>' +
    hits
      .map(([i, n, text]) =>
        btn(
          '<span>' + esc(files[i].path) + ' · L' + n + '</span><code>' + esc(text) + '</code>',
          'viewFile(' + i + ',' + n + ',backToIndex)',
          'line hit',
        ),
      )
      .join('') +
    (done ? '' : btn('Stop', 'stopSearch()'))
  )
}
function stopSearch() {
  if (found) found.done = true
  $('inside').innerHTML = insideFiles(found.term)
}
async function searchInside() {
  const term = $('find').value.toLowerCase().trim(),
    target = $('inside')
  const wanted = files.map((_, i) => i).filter((i) => scope < 0 || files[i].area === areas[scope])
  const search = (found = { term, scope, hits: [], searched: 0, total: wanted.length, failed: 0, done: false })
  let chunk, rows, shown
  for (const i of wanted) {
    // The query or the panel changed, or Stop was pressed.
    if (search !== found || search.done || target !== $('inside')) break
    if (files[i].chunk !== chunk) {
      chunk = files[i].chunk
      rows = await chunkRows(chunk, false).catch(() => null)
      if (search !== found || target !== $('inside')) break
      if (Date.now() - (shown || 0) > 300) {
        shown = Date.now()
        target.innerHTML = insideFiles(term)
      }
    }
    search.searched++
    if (!rows) {
      search.failed++
      continue
    }
    const text = rows[i - chunk]
    if (!text.toLowerCase().includes(term)) continue
    for (const [k, value] of text.split(LINE_BREAK).entries()) {
      const at = value.toLowerCase().indexOf(term)
      if (at < 0) continue
      const left = Math.max(0, at - 60)
      search.hits.push([i, k + 1, (left ? '…' : '') + value.slice(left, left + 200).trim()])
      if (search.hits.length >= MOST_HITS) break
    }
    if (search.hits.length >= MOST_HITS) break
  }
  if (search !== found) return
  search.done = true
  if (target === $('inside')) target.innerHTML = insideFiles(term)
}

const chunks = new Map(), // the few source files read last
  arriving = new Map()
const LINE_BREAK = /\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/
// Called by each source/<id>.js. A search reads every chunk and must not push out the ones in use.
function loadSource(id, rows) {
  const job = arriving.get(id)
  if (!job || job.keep) {
    chunks.set(id, rows)
    if (chunks.size > 6) chunks.delete(chunks.keys().next().value)
  }
  job?.resolve(rows)
}
function chunkRows(id, keep) {
  if (chunks.has(id)) return Promise.resolve(chunks.get(id))
  let job = arriving.get(id)
  if (!job) {
    job = { keep }
    job.promise = new Promise((resolve, reject) => {
      job.resolve = resolve
      const script = document.createElement('script')
      script.src = 'source/' + id + '.js'
      const finished = () => {
        script.remove()
        arriving.delete(id)
        reject(Error('Source unavailable')) // does nothing when the rows arrived
      }
      script.onload = script.onerror = finished
      document.head.appendChild(script)
    })
    arriving.set(id, job)
  }
  job.keep ||= keep
  return job.promise
}
async function sourceLines(i) {
  const id = files[i].chunk
  return (await chunkRows(id, true))[i - id].split(LINE_BREAK)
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
      '<input id="lineNumber" type="number" aria-label="Line" min="1" max="' +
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
      '</div><div id="sourceView" tabindex="-1">Loading…</div><div id="related" class="tools"></div>',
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
const MOST_LISTED = 30
/** Rows of files, the nearest first: this file's imports, then its area, then the rest. */
function fileList(title, rows, detail, all) {
  const { i } = showing,
    imports = new Set(files[i].imports)
  const near = ([k]) => (k === i ? 0 : imports.has(k) ? 1 : files[k].area === files[i].area ? 2 : 3)
  const sorted = [...rows].sort((a, b) => near(a) - near(b))
  return (
    (title ? '<h3>' + title + ' · ' + number(rows.length) + '</h3>' : '') +
    sorted
      .slice(0, all ? rows.length : MOST_LISTED)
      .map(([k, n]) => line(files[k].path, detail(k, n), 'viewFile(' + k + ',' + n + ',fileBack)'))
      .join('') +
    (!all && rows.length > MOST_LISTED
      ? btn('Show all ' + number(rows.length), 'showAll()')
      : '')
  )
}
// Keeps the way back while the list is drawn again with everything in it.
function listPanel(draw) {
  const { i, n } = showing,
    back = fileBack
  fileBack = () => viewFile(i, n, back)
  showing.draw = draw
  draw(false)
}
function showAll() {
  showing.draw(true)
}
function fileLinks() {
  const { i } = showing
  listPanel((all) => {
    const section = (name, ids = []) =>
      ids.length
        ? fileList(
            name,
            ids.map((k) => [k, 1]),
            (k) => number(files[k].size) + ' lines',
            all,
          )
        : ''
    panel(
      'Links between files',
      btn('‹ Back', 'fileBack()') +
        '<h2>' +
        esc(fileName(i)) +
        '</h2><p class="summary">Matched from import lines, and in Swift from type names. Aliases, optional imports and runtime behavior can differ.</p>' +
        section('Imports', files[i].imports) +
        section('Imported by', files[i].users),
      true,
    )
  })
}
function definitions(s) {
  listPanel((all) => {
    panel(
      'Name matches',
      btn('‹ Back', 'fileBack()') +
        '<h2>' +
        esc(s) +
        '</h2>' +
        fileList('', named().get(s), (k, n) => 'L' + n, all),
      true,
    )
  })
}
/** Moves within the open file without drawing the panel again, so that focus stays where it was. */
function goLine(n, focus = false) {
  if (!showing.lines || !$('sourceView')) return viewFile(showing.i, n, fileBack)
  showing.n = clamp(n || 1, 1, files[showing.i].size)
  $('lineNumber').value = showing.n
  renderLines()
  if (focus) $('sourceView').focus()
}
function renderLines() {
  const { i, n, lines } = showing
  const begin = Math.max(1, n - 45),
    end = Math.min(files[i].size, n + 105)
  const colour = colouringFrom(files[i].path, lines, begin)
  $('sourceView').innerHTML =
    (begin > 1 ? btn('↑ Earlier lines', 'goLine(' + (begin - 1) + ', true)') : '') +
    listing(lines.slice(begin - 1, end), begin, n, false, colour, true) +
    (end < files[i].size ? btn('Later lines ↓', 'goLine(' + (end + 1) + ', true)') : '')
  const box = $('sourceView'),
    focus = box.querySelector('.anchor')
  box.scrollTop = focus.offsetTop - box.clientHeight * 0.3
  // Generated files can hold one enormous line. The word boundary keeps the search linear, and names
  // far along such a line are not nearby anyway.
  const calls =
    lines
      .slice(Math.max(n - 3, 0), n + 12)
      .map((l) => l.slice(0, LONG_LINE))
      .join('\n')
      .match(/\b[a-zA-Z_]\w*(?=\s*\()/g) || []
  // The rarest names say the most about this place. __init__ is declared everywhere.
  const nearby = [...new Set(calls)]
    .filter((s) => !s.startsWith('__') && named().has(s))
    .sort((a, b) => named().get(a).length - named().get(b).length)
    .slice(0, 6)
  $('related').innerHTML = nearby.length
    ? 'Definitions nearby' + nearby.map((s) => btn(esc(s), "definitions('" + s + "')")).join('')
    : ''
}
// Older editions list these words as declarations. They are types and keywords.
const NOT_NAMES = new Set(
  'mut uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t size_t float double int bool char void auto torch std const scalar_t T'.split(
    ' ',
  ),
)
const symbolsOf = (i) => files[i].symbols.filter(([s]) => !NOT_NAMES.has(s))
/** The file that teaches most of those not practiced yet: the ones the tour showed, then this
    chapter's, code before settings and tests, and the most used first. */
function nextFresh(ids) {
  const seen = new Set(stopIds.filter((i) => S.seen[i]).map((i) => sourceRef(A[i].p).file))
  const area = C[cur().ch]?.name
  const rank = (i) => {
    const f = files[i]
    return [
      Number(seen.has(i)),
      Number(symbolsOf(i).length > 0),
      Number(!/(^|\/)(\.|tests?\/|docs?\/|bench|examples?\/)/.test(f.path)),
      Number(f.area === area),
      f.users?.length || 0,
      f.symbols.length,
    ]
  }
  let best, top
  for (const i of ids) {
    if (S.drills[i]) continue
    const own = rank(i)
    // Equal ranks keep the order of the list, which is by path.
    const more = top ? own.findIndex((value, k) => value !== top[k]) : 0
    if (!top || (more >= 0 && own[more] > top[more])) [best, top] = [i, own]
  }
  return best
}
function practiceNext() {
  const ids = matches.map(([i]) => i)
  const i = ids.find((j) => S.drills[j]?.due <= today()) ?? nextFresh(ids) ?? fileDue().map(Number)[0]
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
  const symbols = symbolsOf(i),
    pick = symbols[cursor % Math.max(symbols.length, 1)]
  const wordLine = lines.findIndex((l) => /[a-zA-Z_]\w{2,}/.test(l))
  const n = pick?.[1] || Math.max(1, (wordLine < 0 ? lines.findIndex((l) => l.trim()) : wordLine) + 1)
  const term =
    pick?.[0] || lines[n - 1].match(/[a-zA-Z_]\w{2,}/)?.[0] || lines[n - 1].trim().slice(0, 64) || ' '
  const start = Math.max(1, n - 3)
  // A short name such as q or id must not blank the same letters inside other words.
  const gap = /^\w+$/.test(term) ? new RegExp('(?<![\\w$])' + term + '(?![\\w$])', 'g') : term
  const excerpt = lines.slice(start - 1, n + 5).map((line) => {
    if (line.length <= 600) return line
    const left = Math.max(0, (typeof gap === 'string' ? line.indexOf(term) : line.search(gap)) - 180)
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
  drill = { i, n, attempts, options, cursor, start, excerpt, lines }
  const masked = excerpt.map((l) => l.replaceAll(gap, '____'))
  target.innerHTML =
    '<div class="sourcePath">' +
    esc(f.path) +
    '</div><p class="question">' +
    question +
    '</p>' +
    listing(masked, start, n, false, colouringFrom(f.path, lines, start)) +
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
  const before = S.drills[i]
  // Practicing early does not postpone a review, as for the chapter questions.
  const early = k === 0 && before?.due > today()
  const level = k === 0 ? (before?.level || 0) + (early ? 0 : 1) : 0
  const due = early ? before.due : today() + daysUntilReview(level)
  // Preserve the failed symbol for tomorrow, and advance only on success.
  S.drills[i] = { attempts: attempts + 1, level, due, next: k === 0 ? drill.cursor + 1 : drill.cursor }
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
      listing(drill.excerpt, drill.start, n, false, colouringFrom(files[i].path, drill.lines, drill.start)) +
      '<p>What changes here, and what depends on it?</p><div class="actions">' +
      btn('Inspect source', 'viewFile(drill.i,drill.n,backToIndex)') +
      btn('Files', 'backToIndex()') +
      (next ? btn(next, 'practiceNext()', 'solid') : '') +
      '</div>',
  )
  $('fileVerdict').focus()
}
