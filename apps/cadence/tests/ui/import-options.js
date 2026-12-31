// The sheet that asks which branch of a repository to study and who explains it. Uses the real
// sheet in the real window, with a repository that has two branches and an uncommitted file.
//
// This script runs in every page, so it first works out where it is:
//   welcome page                     read the sheet, cancel it, then study without a guide
//   edition without a tutor          study the other branch, explained by ChatGPT
//   edition explained by ChatGPT     import it again, which opens the same edition
//   the same with a bookmark         the end
;(async () => {
  const { wait, tell, assert, reply, readSheet, sheetWhen, offering, says } = window.sheetTest
  const openSheet = () => {
    tell('offerFixture')
    return sheetWhen((sheet) => sheet, 'the sheet did not open')
  }
  const choose = async (menu, title) => {
    tell('chooseInSheet', { menu, title })
    const sheet = await readSheet()
    if (sheet.menus[menu].chosen !== title) throw Error(menu + ' does not offer ' + title)
    return sheet
  }
  // The page is replaced when the import is done.
  const importing = async () => {
    for (let i = 0; i < 300; i++) {
      await wait(200)
      if (document.body.innerText.includes('Couldn’t')) throw Error(document.body.innerText.slice(0, 300))
    }
    throw Error('import timed out')
  }
  const has = (path) => files.some((file) => file.path === path)

  // Take the place of the page's own function, which would ask the tutor at once.
  const started = []
  window.startWalkthrough = (...choice) => started.push(choice)

  try {
    await wait(300)
    if (typeof book === 'undefined') {
      let sheet = await openSheet()
      assert(says(sheet, 'Study fixture-repo'), 'the sheet names the repository')
      const { Branch, Depth, Model, 'Explained by': Guide } = sheet.menus
      assert(
        Branch.chosen === 'main' &&
          Branch.titles.join() === 'main,feature/second,Files on disk now, with uncommitted changes',
        'it lists the branches and the files on disk, with main chosen',
      )
      assert(Guide.titles.join() === 'Nobody,Claude,ChatGPT' && Guide.chosen === 'Nobody', 'nobody explains by default')
      assert(
        !Depth.enabled && !Model.enabled && says(sheet, 'Nothing is sent'),
        'without a guide there is no depth or model, and nothing is sent',
      )
      await choose('Explained by', 'ChatGPT')
      sheet = await offering('GPT-9')
      assert(
        sheet.menus.Model.chosen === 'Default · GPT-9' && !sheet.menus.Model.titles.includes('Secret'),
        'the models come from the guide, and the default one is named',
      )
      await choose('Explained by', 'Claude')
      sheet = await offering('Opus 9')
      assert(
        sheet.menus.Model.chosen === 'Default · Opus 9' && !sheet.menus.Model.titles.includes('GPT-9'),
        'another guide has other models',
      )
      await choose('Model', 'Sonnet 9')
      sheet = await choose('Depth', 'Thorough · every file that fits')
      assert(sheet.menus.Model.chosen === 'Sonnet 9', 'another depth keeps the model')
      assert(
        sheet.menus.Depth.enabled &&
          says(sheet, 'sends the text of this repository and its recent commit messages to Claude') &&
          says(sheet, 'billed separately'),
        'with a guide the sheet says what is sent, to whom and what it costs',
      )
      tell('snapSheet', { name: 'import-sheet' })
      tell('pressInSheet', { button: 'Cancel' })
      await wait(1500)
      assert(
        !(await readSheet()) && !(await reply('shelf', 'library')).length && document.getElementById('controls').hidden,
        'Cancel imports nothing',
      )
      sheet = await openSheet()
      assert(sheet.menus['Explained by'].chosen === 'Nobody', 'Cancel does not keep the guide as your tutor')
      tell('offerFixture') // ignored: this sheet stays the only one
      tell('pressInSheet', { button: 'Study' })
      return await importing()
    }

    // The app calls startWalkthrough when the page has loaded, a moment after this script starts.
    await wait(1000)
    if (!window.tutorLabel) {
      assert(book.code && !has('only_on_second.py') && !has('not_committed.py'), 'Study imports the chosen branch')
      assert(!started.length, 'without a guide no walkthrough starts')
      tell('github', { url: 'https://github.com/only-an-owner' })
      for (let i = 0; i < 50 && !$('panel').innerText.includes('Couldn’t'); i++) await wait(100)
      assert($('panel').innerText.includes('public repository URL'), 'a repository that cannot be read says why')
      closePanel()
      await openSheet()
      await choose('Branch', 'feature/second')
      await choose('Explained by', 'ChatGPT')
      await offering('GPT-8')
      await choose('Model', 'GPT-8')
      await choose('Depth', 'Thorough · every file that fits')
      // The app calls this before it starts the import, which replaces the page.
      window.updateTutor = (label) =>
        assert(label === 'ChatGPT', 'Study keeps the guide as your tutor and tells the open page')
      tell('pressInSheet', { button: 'Study' })
      return await importing()
    }

    assert(JSON.stringify(started) === '[["thorough",false]]', 'the walkthrough starts once the edition is open')
    if (S.marks[1]) {
      tell('report', { value: 'TEST COMPLETE' })
      return tell('done')
    }
    assert(has('only_on_second.py') && !has('not_committed.py'), 'the other branch is another edition')
    jump(1)
    mark()
    await openSheet()
    const sheet = await offering('GPT-9')
    assert(
      sheet.menus['Explained by'].chosen === 'ChatGPT' && sheet.menus.Model.chosen === 'GPT-8',
      'your tutor and its model are chosen from the start',
    )
    assert((await reply('tutorModelNamed', 'tutorModel')) === 'GPT-8', 'the page can name the model that writes')
    await choose('Branch', 'feature/second')
    await choose('Depth', 'Thorough · every file that fits')
    tell('pressInSheet', { button: 'Study' })
    await importing()
  } catch (error) {
    tell('report', { value: 'FAIL ' + error })
    tell('done')
  }
})()
