// The library dialog, import progress, and links shared with other apps.
if (book.title) {
  document.title = 'Cadence · ' + book.title
  document.querySelector('.bookname').textContent = book.title
  document.querySelector('.authors').textContent = book.author || book.pages + ' pages'
}
if (bridge) $('library').hidden = false
function openLibrary() {
  pause()
  send('library')
}
function shelf(books, current) {
  window.editions = books
  panel(
    'Cadence library',
    '<h2>Your library</h2><p class="summary">Drop a PDF or a repository folder here. Cadence keeps its own copy on this Mac.</p><div class="actions">' +
      btn('＋ Import PDF', "send('import')", 'solid') +
      btn('Open repository', "send('repo')") +
      btn('GitHub URL', 'githubForm()') +
      '</div>' +
      books
        .map(({ title, key, detail }, i) =>
          line(title, (key === current ? 'Open · ' : '') + detail, 'switchBook(' + i + ')'),
        )
        .join(''),
  )
}
function switchBook(i) {
  closePanel()
  pause()
  send('select', { key: window.editions[i].key })
}
function githubForm() {
  panel(
    'Codebase Cadence',
    '<h2>Study a public repository</h2><p>Download the default branch from GitHub. For a private project, choose its local folder.</p><input id="githubUrl" type="url" aria-label="Public GitHub repository" placeholder="https://github.com/owner/repo" style="width:100%;padding:12px;margin-top:18px"><div class="actions">' +
      btn('Open folder', "send('repo')") +
      btn('Download & study', 'importGithub()', 'solid') +
      '</div><p id="urlError"></p>',
  )
  $('githubUrl').focus()
}
function importGithub() {
  const url = $('githubUrl').value.trim()
  if (!url.startsWith('https://github.com/')) {
    $('urlError').textContent = 'Enter a public https://github.com/owner/repo URL.'
    return
  }
  send('github', { url })
}
function importing(status, code = false) {
  if (code && !$('importStatus'))
    panel(
      'Codebase Cadence',
      '<h2>Building your source tour</h2><p id="importStatus" class="summary"></p><div class="actions">' +
        btn('Cancel import', "send('cancelImport')") +
        '</div>',
    )
  if (!$('importStatus'))
    panel(
      'Adding a book',
      '<h2>Preparing your listening plan</h2><p id="importStatus" class="summary"></p><div class="actions">' +
        btn(
          'Use text recall for remaining tests',
          "send('quick');this.disabled=true;this.textContent='Text recall selected'",
        ) +
        btn('Cancel import', "send('cancelImport')") +
        '</div>',
    )
  $('importStatus').textContent = status
}

function shareMoment() {
  const q = cur()
  let location = 'PDF p. ' + q.p + ' · ' + q.sec,
    text = q.focus ? q.title + ' — ' + q.focus : q.t,
    suffix = ''
  if (dlg.open) {
    if (!book.code && $('panel').querySelector('.pdfpage')) {
      suffix = '/pdf/' + pageNo
      location = 'PDF p. ' + pageNo
      text = (pageText[pageNo] || location).slice(0, 600)
    } else if (book.code && $('sourceView') && showing?.lines) {
      suffix = '/file/' + showing.i + '/' + showing.n
      location = files[showing.i].path + ':' + showing.n + ' · snapshot ' + (book.revision || 'local')
      text =
        showing.lines
          .slice(Math.max(0, showing.n - 3), showing.n + 2)
          .join('\n')
          .slice(0, 1200) || location
    } else return
  } else if (book.code) {
    const r = sourceRef(q.p)
    location = files[r.file].path + ':' + r.line + ' · snapshot ' + (book.revision || 'local')
    const shown = [...$('stage').querySelectorAll('.listing code')].map((el) => el.textContent)
    if (shown.length) text += '\n\n' + shown.join('\n').slice(0, 1200)
  }
  pause()
  send('shareMoment', { location, text, position: S.i, segment: q.id, code: !!book.code, suffix })
}
function openMoment(position, id, suffix) {
  if (A[position]?.id !== id) return toast('This passage has changed. Check the original edition.')
  const [, kind, file, line] = suffix.split('/')
  if (
    (kind === 'pdf' && (book.code || +file < 1 || +file > pageCount)) ||
    (kind === 'file' && (!book.code || !files[+file] || +line < 1 || +line > files[+file].size))
  )
    return toast('Source unavailable in this snapshot.')
  pause()
  jump(position)
  if (kind === 'pdf') page(+file)
  if (kind === 'file') viewFile(+file, +line)
}
if (bridge) {
  $('save').insertAdjacentHTML(
    'afterend',
    '<button id="shareMoment" aria-label="Share moment" title="Share moment · ⇧⌘S" onclick="shareMoment()"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3m-5 5 5-5 5 5M6 10H4v11h16V10h-2"/></svg></button>',
  )
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.metaKey && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault()
        shareMoment()
      }
    },
    true,
  )
}
