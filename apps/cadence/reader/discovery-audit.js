// Keep three questions separate. What text survived import? What did a scene cite?
// Which qualifications should a reader compare with the tutor's explanation?
window.SourceAudit = (() => {
  const link = (label, action) => btn(label, 'SourceAudit.' + action, 'dc-link')
  const collapse = s => String(s || '').trim().replace(/\s+/g, ' ')
  const count = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's')
  const batch = 16
  let active, offset, gaps, shownRows
  let pending = false, legacy

  // Highlight literal clues for human review. A faithful paraphrase can use different words.
  function signals(text) {
    return new Set(text.toLowerCase().match(/\b(?:not|never|no|unless|except|only|if|may|might|must|cannot|without|assuming|approximately|under|provided|however|but)\b|[+−-]?\d+(?:\.\d+)?%?|[≤≥≠<>]=?/g) || [])
  }
  function compare(scene, source) {
    const explanation = scene.steps.map(step => step.say).join(' ')
    const spoken = signals(explanation)
    const missing = [...signals(source)].filter(s => !spoken.has(s))
    return '<p><b>Scene · ' + esc(scene.title) + '</b><br>' + esc(explanation) + '</p>' +
      (missing.length ? '<p class="sa-warn">Check the wording · ' + esc(missing.join(' · ')) +
        '<br>These clues in the source don’t appear literally in this narration.</p>' : '')
  }
  function evidence(lesson) {
    const cited = new Map()
    let issues = 0
    for (const scene of lesson?.scenes || []) {
      const r = scene.ref
      let key
      if (r?.checked && scene.sure !== 'inferred') {
        if (book.code) {
          if (Number.isInteger(r.file) && Number.isInteger(r.line) && r.line >= 1 && r.line <= files[r.file]?.size)
            key = r.file + '/' + r.line
        } else {
          const item = A[r.i]
          const quote = collapse(r.quote)
          if (Number.isInteger(r.i) && item && !generatedOpening(item) && item.p === r.p && !item.quiz && !item.focus &&
              quote && collapse(item.t).includes(quote)) key = r.i
        }
      }
      if (key == null) issues++
      else {
        if (!cited.has(key)) cited.set(key, [])
        cited.get(key).push(scene)
      }
    }
    return { cited, issues }
  }

  // The passages this lesson was written from. A lesson saved without them is
  // judged between the first and last passage it cites.
  function lessonItems(cited) {
    if (!active) return null
    const { from, to } = active.source || {}
    if (Number.isInteger(from) && Number.isInteger(to) && from < to) return { from, to }
    const keys = [...cited.keys()]
    return keys.length ? { from: Math.min(...keys), to: Math.max(...keys) + 1 } : null
  }

  function pdfRows(cited) {
    const audit = book.sourceAudit ?? legacy
    const rows = Array.from({ length: pageCount }, (_, i) => ({ page: i + 1, passages: [], notes: [] }))
    let added = 0
    let total = 0, textGaps = 0, scriptGaps = 0, lines = 0, unknown = 0
    let reordered = 0, watermarks = 0
    A.forEach((item, i) => {
      if (listeningNote(i) && rows[item.p - 1]) {
        rows[item.p - 1].notes.push(i)
        added++
      }
      if (generatedOpening(item) || item.quiz || item.focus || !rows[item.p - 1]) return
      total++
      rows[item.p - 1].passages.push(i)
    })
    const range = lessonItems(cited)
    for (const row of rows) {
      const data = audit?.[row.page - 1]
      // Problems may mean lost text. Notices are worth a look when comparing closely.
      const flags = [], notices = []
      if (row.notes.length) notices.push(count(row.notes.length, 'added recording'))
      if (Array.isArray(data?.lines) && Array.isArray(data.extracted) && Array.isArray(data.spoken)) {
        row.data = data
        const moved = data.reordered?.length || 0
        const excluded = data.watermarks?.length || 0
        const missing = data.lines.length - data.extracted.length - moved - excluded
        const silent = data.lines.length - data.spoken.length
        reordered += moved
        watermarks += excluded
        lines += data.lines.length
        textGaps += missing
        scriptGaps += silent
        if (missing) flags.push(missing + ' unmatched in page text')
        if (moved) flags.push('Check cell order')
        if (excluded) notices.push(count(excluded, 'excluded watermark'))
        if (silent) notices.push(silent + ' unmatched in narration')
        if (data.ocr) flags.push('OCR')
        if (data.unread) flags.push('Unread scan')
        if (!data.lines.length) flags.push('No embedded text')
        if (data.visual) notices.push('Check visuals')
      } else {
        unknown++
        if (!pending) flags.push('Line check unavailable')
      }
      if (range) {
        const skipped = row.passages.filter(i => i >= range.from && i < range.to && !cited.has(i))
        if (skipped.length) flags.push(skipped.length + ' uncited')
      }
      row.problems = flags
      row.flags = [...flags, ...notices]
    }
    const summary = (active ? '<b>' + cited.size + ' of ' + total +
      ' passages</b> have an exact primary quote in this lesson across the whole edition. ' : '') +
      (pending ? 'Checking the original PDF on this Mac… ' :
        unknown ? 'Line check unavailable on ' + count(unknown, 'page') + '. ' +
          (window.canAuditPDF ? 'Check the local PDF and reopen coverage to retry. ' : '') : '') +
      (legacy ? 'Older edition · Using saved page numbers. Cross-page passages and visual prompts may show extra gaps. Per-page OCR status is unknown. ' : '') +
      (added ? '<p><b>' + count(added, 'added recording') +
        '</b> · The line counts below compare the original script. Expand a page to hear its additions.</p>' : '') +
      (lines ? '<p>' + count(lines, 'embedded line') + ' · ' + count(textGaps, 'line') +
        ' unmatched in page text' +
        (reordered ? ' · ' + count(reordered, 'line') + ' in a different order' : '') +
        (watermarks ? ' · ' + count(watermarks, 'excluded watermark') : '') +
        ' · ' + count(scriptGaps, 'line') + ' unmatched in narration</p>' : '') +
      'An unmatched line may mean a layout change, a skipped header, code, or lost text. Inspect scans, formulas and images on the page.'
    return { rows, summary }
  }

  function pdfRow(row, cited) {
    const { page: p, data } = row
    let body = link('View original page ' + p + ' ↗', 'source(' + p + ')')
    for (const i of row.notes) {
      body += '<div class="sa-pair">' + link('Hear explanation', 'hear(' + i + ')') +
        link('Stop', 'stop()') + '<p>' + esc(listeningNote(i).t) + '</p></div>'
    }
    if (data?.lines.length) {
      const text = new Set(data.extracted), spoken = new Set(data.spoken)
      const moved = new Set(data.reordered), excluded = new Set(data.watermarks)
      body += '<ol>' + data.lines.map((line, i) => {
        const note = moved.has(i) ? 'Check cell order' : excluded.has(i) ? 'Watermark omitted' : ''
        const missing = [!note && !text.has(i) && 'page text', !spoken.has(i) && 'narration'].filter(Boolean)
        return '<li>' + esc(line) + (note ? ' <b class="sa-warn">' + note + '</b>' : '') +
          (missing.length ? ' <b class="sa-warn">No match in ' +
          missing.join(' or ') + '</b>' : '') + '</li>'
      }).join('') + '</ol>'
    }
    if (pageText[p]) body += '<details><summary>Extracted page text</summary><p>' + esc(pageText[p]) + '</p></details>'
    if (active) for (const i of row.passages) {
      const scenes = cited.get(i)
      body += '<div class="sa-pair"><b>' + (scenes ? 'Source passage' : 'No exact citation') +
        '</b><p>' + esc(A[i].t) + '</p>' + (scenes || []).map(s => compare(s, A[i].t)).join('') + '</div>'
    }
    return section('Page ' + p, row.flags, body)
  }

  function codeRows(cited) {
    let total = 0
    const rows = files.map((file, i) => {
      total += file.size
      return { file, i, lines: [], flags: [] }
    })
    for (const key of cited.keys()) {
      const [i, line] = key.split('/').map(Number)
      rows[i].lines.push(line)
    }
    for (const row of rows) {
      row.lines.sort((a, b) => a - b)
      const missing = row.file.size - row.lines.length
      if (missing && active) row.flags.push(missing + ' without anchors')
    }
    const summary = active ? '<b>' + cited.size + ' of ' + total +
      ' lines</b> are primary source anchors in this lesson. Other lines can appear as context. Check the snapshot before relying on a trace.' :
      count(files.length, 'file') + ' · ' + count(total, 'line') + ' in the imported snapshot. Open a lesson to check its anchors.'
    return { rows, summary: summary + ' Files outside the snapshot are outside this check.' }
  }
  function codeRow({ file, i, lines, flags }, cited) {
    const gaps = []
    let first = 1
    for (const n of [...lines, file.size + 1]) {
      if (first < n) gaps.push('L' + first + (n > first + 1 ? '–' + (n - 1) : ''))
      first = n + 1
    }
    let body = link('View file ↗', 'source(' + i + ',1)')
    if (active && gaps.length) body += '<p>Without primary anchors · ' + gaps.join(', ') + '</p>'
    for (const n of lines) {
      body += '<div class="sa-pair">' + link('Check line ' + n + ' ↗', 'source(' + i + ',' + n + ')') +
        cited.get(i + '/' + n).map(s => compare(s, '')).join('') + '</div>'
    }
    return section(esc(file.path), flags, body)
  }

  function section(label, flags, body) {
    return '<details class="dc-details sa-row"><summary>' + label +
      (flags.length ? ' · <span class="sa-warn">' + flags.join(' · ') + '</span>' : '') +
      '</summary>' + body + '</details>'
  }
  function render() {
    const { cited, issues } = evidence(active)
    const { rows, summary } = book.code ? codeRows(cited) : pdfRows(cited)
    const range = !book.code && lessonItems(cited)
    // While filtering a lesson, keep to the pages it was written from.
    const inLesson = row => !range || row.page >= A[range.from]?.p && row.page <= A[range.to - 1]?.p
    const filtered = !gaps ? rows
      : rows.filter(row => inLesson(row) && (gaps === 'all' ? row.flags : row.problems || row.flags).length)
    shownRows = filtered
    const shown = filtered.slice(offset, offset + batch)
    const issue = book.code ? ' without a checked primary anchor' : ' without an exact citation (absent or not an exact match)'
    lessonPanel('audit', 'Check coverage', '<section id="discovery">' +
      '<div class="dc-bar">' + link(active ? '‹ Lesson' : '‹ Practice map', 'back()') +
      (!pending && (active || !book.code) ? link(gaps ? 'Show all' : 'Only flagged rows', 'filter()') : '') +
      (!pending && gaps === true && !book.code ? link('Also show pages with notes', 'notices()') : '') + '</div>' +
      '<h2>' + esc(active?.title || 'Source coverage') + '</h2>' +
      '<p>' + summary + '</p>' + (issues ? '<p class="sa-warn">' + count(issues, 'scene') + issue + '.</p>' : '') +
      '<p class="summary">Text matches cannot verify meaning. Compare each claim, assumption and exception with the original. A short lesson can omit entire topics.</p>' +
      (active?.discovery ? '<p class="sa-warn">The tutor exercise is outside this check. Its formulas, reasoning and answer key may be wrong.</p>' : '') +
      shown.map(row => book.code ? codeRow(row, cited) : pdfRow(row, cited)).join('') +
      '<div class="dc-foot">' + (offset ? link('‹ Previous', 'move(-1)') : '') +
      (shown.length ? (offset + 1) + '–' + (offset + shown.length) + ' of ' + filtered.length : 'No flagged rows') +
      (offset + batch < filtered.length ? link('Next ›', 'move(1)') : '') +
      (!book.code && filtered.length > batch ? '<input type="number" class="sa-jump" min="1" max="' + pageCount +
        '" aria-label="Go to page" placeholder="Page" onchange="SourceAudit.jump(this.value)">' : '') + '</div></section>')
  }
  function rememberRows() {
    const open = [...dlg.querySelectorAll('.sa-row')].map(row => row.open)
    const scroll = dlg.scrollTop
    return () => {
      render()
      dlg.querySelectorAll('.sa-row').forEach((row, n) => { row.open = open[n] })
      dlg.scrollTop = scroll
    }
  }
  function source(i, line) {
    const back = rememberRows()
    if (book.code) viewFile(i, line, back)
    else page(i, back)
  }
  return {
    hear(i) { sayText(listeningNote(i).t) },
    stop() { stopSpeech() },
    open(lesson) {
      active = lesson
      gaps = false
      offset = 0
      // Open a lesson's coverage at the first page it cites.
      if (lesson && !book.code) {
        const first = Math.min(...[...evidence(lesson).cited.keys()].map(i => A[i].p))
        if (Number.isFinite(first)) offset = Math.floor((first - 1) / batch) * batch
      }
      if (!book.code && !book.sourceAudit && !legacy && !pending && window.canAuditPDF) {
        pending = true
        send('auditPDF')
      }
      render()
    },
    receive(report) {
      if (!pending) return
      pending = false
      try {
        const rows = JSON.parse(report)
        if (Array.isArray(rows) && rows.length === pageCount) legacy = rows
      } catch {
        // Keep access to the original and show the unavailable state until the next retry.
        legacy = undefined
      }
      if (L.view === 'audit') rememberRows()()
    },
    back() { if (active) watchLesson(active.id, { paused: true }); else Discovery.path() },
    move(n) { offset += n * batch; render() },
    filter() { gaps = !gaps; offset = 0; render() },
    notices() { gaps = 'all'; offset = 0; render() },
    jump(page) {
      const at = shownRows.findIndex(row => row.page >= Number(page))
      if (!page || !shownRows.length) return
      offset = Math.floor((at < 0 ? shownRows.length - 1 : at) / batch) * batch
      render()
    },
    source,
  }
})()
