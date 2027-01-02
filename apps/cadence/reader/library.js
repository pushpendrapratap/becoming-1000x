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
    '<h2>Study a public repository</h2><p>Cadence asks which branch before it downloads anything. For a private project, choose its local folder.</p><input id="githubUrl" type="url" aria-label="Public GitHub repository" placeholder="https://github.com/owner/repo" style="width:100%;padding:12px;margin-top:18px"><div class="actions">' +
      btn('Open folder', "send('repo')") +
      btn('Continue', 'importGithub()', 'solid') +
      '</div><p id="urlError"></p>',
  )
  $('githubUrl').focus()
}
function importGithub() {
  // As people type or copy it: with or without https:// and www. What follows the repository can name a
  // branch, which the importer then suggests.
  const url = $('githubUrl').value.trim().replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, 'https://github.com/')
  if (!/^https:\/\/github\.com\/[^/\s]+\/[^/\s]+/.test(url)) {
    $('urlError').textContent = 'Enter a public https://github.com/owner/repo URL.'
    return
  }
  send('github', { url })
}

// The app reports each step of an import here. Only the first one opens the panel. After that it belongs to
// you: close it or open something else, and the import goes on behind it. ⌘O brings it back.
const imports = {
  book: { title: 'Adding a book', heading: 'Preparing your listening plan', goesOn: 'The import goes on.', byAI: true },
  repository: { title: 'Codebase Cadence', heading: 'Building your source tour', goesOn: 'The import goes on.' },
  questions: {
    title: 'Tests', heading: 'Writing better questions', goesOn: 'The questions are still being written.', byAI: true,
    aside: 'You can close this and go on reading.',
  },
  tests: {
    title: 'Tests', heading: 'Your tutor writes the tests', goesOn: 'The tests are still being written.',
    aside: 'You can close this and go on reading. If you stop, the finished tests are kept.',
  },
}
let importKind = 'book',
  importNoted = false
function importing(status, kind) {
  // An app that was built before this page says only whether it is a repository.
  if (typeof kind === 'boolean') kind = kind ? 'repository' : 'book'
  // The app names the kind while it works. It leaves it out when you ask for the panel.
  const show = kind === undefined || /^(Opening PDF|Reading repository|Reading the questions)/.test(status)
  importKind = kind ?? importKind
  // byAI: Apple Intelligence writes questions, and the words of the book can take their place.
  const { title, heading, goesOn, aside, byAI } = imports[importKind]
  if (!dlg.open || !$('importStatus')) {
    if (!show) {
      if (!importNoted) toast(goesOn + ' Press ⌘O to see it.')
      importNoted = true
      return
    }
    importNoted = false
    cancelOral() // this panel replaces the recording controls, so the microphone must be off
    panel(
      title,
      '<h2>' + heading + '</h2><p id="importStatus" class="summary" role="status"></p>' +
        (aside ? '<p>' + aside + '</p>' : '') +
        '<div class="actions">' +
        (byAI
          ? btn(
              'Use text recall for remaining tests',
              "send('quick');this.disabled=true;this.textContent='Text recall selected'",
            )
          : '') +
        btn(aside ? 'Stop' : 'Cancel import', "importNoted=true;send('cancelImport')") +
        '</div>',
    )
  }
  $('importStatus').textContent = status
}

// What to do when `file` of this edition is missing or damaged.
function incompleteText(file) {
  // The importer cannot make the hand-made edition. It would add an ordinary book beside it.
  const handMade = !!window.location?.pathname.includes('/library/evals/')
  // `book` may be what is missing. The functions of codebase.js are there in every repository.
  const isCode = typeof codeChapter === 'function'
  const repair = isCode
    ? 'Importing the repository again changes nothing while this folder is there. If you have no backup, move the folder to the Trash and import the repository again. Your progress, lessons and recordings are in that folder too, so you then start at the beginning.'
    : handMade
      ? 'This course can also be repaired: open Terminal in the folder apps/cadence and run the line below with the PDF of the book. It keeps your progress and recordings.</p><p style="overflow-wrap:anywhere"><code>.venv/bin/python3 evals-edition/build_edition.py /path/to/book.pdf</code>'
      : 'A book can also be repaired: move ' +
        file +
        ' to the Trash and import the same PDF again. ' +
        (file === 'book.js'
          ? 'Cadence then makes the book again, and it starts at the beginning. Your progress, lessons and tests belong to the lost file, so they stay in the folder of the book under new names.'
          : /^(tests|rubrics|repairs|cases)/.test(file)
            ? 'Cadence then makes all questions again. Your answers to the old ones no longer count, and both stay in the folder of the book.'
            : 'Cadence then adds what is missing.')
  return (
    '<h2>This edition is incomplete</h2><p class="summary">Its file ' +
    file +
    ' is missing or damaged. Your progress is in a file of its own, and Cadence hasn’t changed it.</p><p style="margin-top:14px">Copy the whole folder of the edition again, or get it back from a backup such as Time Machine. ' +
    repair +
    '</p><div class="actions">' +
    btn('Show folder', "send('showProgress')") +
    (handMade || isCode ? '' : btn('Import PDF', "send('import')")) +
    '</div>'
  )
}
// app.js stopped because of that file, and no panel works without it. The app still can import and open
// other books, so here are simple versions of what it calls meanwhile.
function explainBroken(file) {
  $('panel').innerHTML =
    incompleteText(file) + '<div id="importStatus" role="status" style="margin-top:14px"></div><div id="otherBooks"></div>'
  const say = (text) => ($('importStatus').textContent = text)
  Object.assign(window, {
    toast: say,
    importing: say,
    closePanel: () => say(''),
    panel: (title, html) => ($('importStatus').innerHTML = html),
    shelf: (books, current) => {
      const others = books.filter(({ key }) => key !== current)
      $('otherBooks').innerHTML =
        (others.length ? '<h3>Your other books</h3>' : '') +
        others.map(({ title, key, detail }) => line(title, detail, "send('select',{key:'" + key + "'})")).join('')
    },
  })
  dlg.showModal()
  send('library')
}

// Signs of a badly read PDF, found by find_problems in import_pdf.py. Shown until you start
// listening, because it is better to know before spending hours on the book.
function showProblems() {
  // One or two bad pages are no reason to doubt the book. Problems that only name pages end with them.
  const named = book.problems.map((problem) => problem.match(/ pages? (\d+(, \d+)*)\.$/)?.[1].split(', '))
  const count = named.every(Boolean) ? new Set(named.flat()).size : Infinity
  const described = new Set([...alternatives.values()].map(slot => recordings[slot])
    .filter(track => track.image).map(track => track.p))
  const fixed = [...new Set(named.flat().map(Number))].filter(p => described.has(p))
  const [title, intro, advice] =
    count <= 2
      ? [
          count === 1 ? 'One page may sound wrong' : 'Two pages may sound wrong',
          '',
          'Cadence found no problems in the rest of the book. When you get there, press P to see the original page.',
        ]
      : [
          'Some of this may sound wrong',
          '<p class="summary">Cadence had trouble reading this PDF.</p>',
          'While you listen, press P to see the original page. Another copy of the book, such as a different PDF, may read better.',
        ]
  panel(
    'Check this book',
    '<h2 id="importProblems">' +
      title +
      '</h2>' +
      intro +
      book.problems.map((problem) => '<p>' + esc(problem) + '</p>').join('') +
      (fixed.length ? '<p>Playback uses a spoken description in place of the original scan text on PDF ' +
        fixed.join(', ') + '.</p>' : '') +
      '<p class="summary">' +
      advice +
      '</p><div class="actions">' +
      btn('Continue', window.newPDF ? "prepareBook('import')" : 'closePanel()', 'solid') +
      '</div>',
    false,
    true,
  )
}

// The importer had to make this book again (start_over in pipeline/edition.py). Its message is gone as soon
// as the book opens, so the book says it too, until you start listening.
function showSetAside() {
  panel(
    'Check this book',
    '<h2>This book was made again</h2><p class="summary">Its file book.js was missing. The new one starts at the beginning, because your place, answers and lessons counted the passages of the lost file.</p><p>Nothing was deleted. The folder of this book has the old files under new names:</p><p style="overflow-wrap:anywhere">' +
      book.setAside.map(esc).join('<br>') +
      '</p><p class="summary">If you get the old book.js back, for example from Time Machine, replace the new one with it and give these files their old names.</p><div class="actions">' +
      btn('Continue', book.problems?.length ? 'showProblems()' : 'closePanel()', 'solid') +
      btn('Show folder', "send('showProgress')") +
      '</div>',
    false,
    true,
  )
}

// Said once, about the answers that app.js has just set aside.
function showNewQuestions() {
  save()
  const { date, kept } = book.newQuestions
  const answered = Object.values(S.oldAnswers[date]).some((answers) => Object.keys(answers ?? {}).length)
  panel(
    'Check this book',
    '<h2>This book has new questions</h2><p class="summary">One of the files with its questions was missing, so all of them were made again.</p>' +
      (answered ? '<p>Your answers to the old questions no longer count. They are kept in progress.json.</p>' : '') +
      (kept.length
        ? '<p>The folder of this book still has the old questions, under new names:</p><p style="overflow-wrap:anywhere">' +
          kept.map(esc).join('<br>') +
          '</p>'
        : '') +
      '<div class="actions">' +
      btn('Continue', 'closePanel()', 'solid') +
      btn('Show folder', "send('showProgress')") +
      '</div>',
    false,
    true,
  )
}

// progress.json is there but damaged or locked. The app saves nothing until one of these is chosen.
function showUnreadable() {
  panel(
    'Progress',
    '<h2>Your progress can’t be read</h2><p class="summary">The file with your place, notes and test answers is damaged or can’t be opened. Cadence hasn’t changed it, and saves nothing until you decide.</p><p>To recover it, choose <b>Show file</b>, replace progress.json with a copy from a backup such as Time Machine, then choose <b>Try again</b>. <b>Start over</b> keeps the old file under another name.</p><div class="actions">' +
      btn('Try again', "send('reloadProgress')", 'solid') +
      btn('Show file', "send('showProgress')") +
      btn('Start over', "send('resetProgress')") +
      '</div>',
  )
}
function progressReset(name) {
  window.progressUnreadable = saveIssue = false
  $('saveWarning').innerHTML = ''
  $('saveWarning').hidden = true
  closePanel()
  save()
  toast('Started over. The old file is now ' + name)
}
// Without these the book can be heard, but its tests cannot be taken. app.js checks the other files.
const unread = brokenFile({ 'rubrics.js': () => rubrics, 'repairs.js': () => repairs, 'cases.js': () => caseBank })
if (window.progressUnreadable) showUnreadable()
else if (unread) panel('Cadence library', incompleteText(unread), false, true)
else if (book.setAside && !Object.keys(S.seen).length) showSetAside()
else if (hasNewQuestions) showNewQuestions()
else if (book.problems?.length && !Object.keys(S.seen).length) showProblems()
else if (window.newPDF) prepareBook('import')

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
  cancelOral()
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

// Editions imported before animated lessons or walkthroughs existed open with an older index.html,
// which does not name their scripts and styles. Those files are the reader's own data and are never
// rewritten, so add what is missing here. New editions get everything from pipeline/edition.py.
if (document.createElement) {
  // Like lessons, alternate narration is optional and local to this PDF.
  if (!book.code) {
    const script = document.createElement('script')
    script.src = 'listening.js'
    script.onload = () => {
      try {
        installListening(listening)
        if (dlg.open && $('panel').querySelector('#importProblems')) showProblems()
      } catch (error) {
        toast('Listening notes could not be read. Check listening.js for this edition.')
      }
    }
    document.head.appendChild(script)
  }
  const named = (file) => !!document.querySelector('script[src="../../' + file + '.js"]')
  const wanted = ['scenes', 'scenes-data', 'scenes-math', 'scenes-amounts', 'scenes-ideas', 'lesson', 'recall', 'today'],
    missing = wanted.filter((name) => !named(name))
  for (const name of missing)
    document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="../../' + name + '.css" />')
  if (book.code && !window.walkShelf) missing.push('walkthrough')
  if (!window.SourceAudit) missing.push('discovery-audit')
  if (!window.Discovery) {
    document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="../../discovery.css">')
    missing.push('discovery-source', 'discovery-visual', 'discovery-latency',
      'discovery-reason', 'discovery-plan', 'discovery')
  }
  for (const name of missing) {
    const script = document.createElement('script')
    script.src = '../../' + name + '.js'
    script.async = false // run in this order: lesson.js uses Scenes
    script.onerror = () => toast('Could not load ' + name + '.js. Check the reader folder.')
    document.head.appendChild(script)
  }
}
