// The sheet that comes before the first import on a Mac: who writes lessons, and who grades an
// answer that Apple Intelligence declines. Uses the real sheet with tests/fake_tutor.py, which
// starts out signed out. Your settings are not used: UI tests keep these choices in memory.
//
//   welcome page   every way to import asks first, Cancel saves nothing, then answer and import
//   edition        both answers arrived, and the next import does not ask again
;(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const tell = (op, data = {}) => window.webkit.messageHandlers.cadence.postMessage({ op, ...data })
  const assert = (ok, what) => {
    if (!ok) throw Error(what)
    tell('report', { value: 'PASS ' + what })
  }
  const readSheet = () =>
    new Promise((resolve, reject) => {
      window.sheetRead = resolve
      tell('readSheet')
      setTimeout(() => reject(Error('no answer to readSheet')), 5000)
    })
  /** The open sheet, or null for none, once `ready` accepts it. */
  const sheetWhen = async (ready, what) => {
    let sheet
    for (let i = 0; i < 100; i++) {
      sheet = await readSheet()
      if (ready(sheet)) return sheet
      await wait(100)
    }
    throw Error(what + ': ' + JSON.stringify(sheet))
  }
  const says = (sheet, text) => !!sheet?.texts.some((line) => line.includes(text))
  const isSetup = (sheet) => says(sheet, 'Set up Cadence')
  const count = (sheet, title) => sheet.buttons.filter((button) => button === title).length
  const closed = () => sheetWhen((sheet) => !sheet, 'the sheet stayed open')
  const press = (button) => tell('pressInSheet', { button })
  const choose = (title) => tell('chooseSegment', { title })

  try {
    await wait(300)
    if (typeof book === 'undefined') {
      assert(!(await readSheet()), 'nothing is asked before an import')
      const ways = [
        ['Import PDF', () => tell('import')],
        ['Open repository', () => tell('repo')],
        ['a GitHub address', () => tell('github', { url: 'https://github.com/example/example' })],
        ['a dropped folder', () => tell('offerFixture')],
      ]
      for (const [name, start] of ways) {
        start()
        const sheet = await sheetWhen(isSetup, name + ' did not ask')
        assert(says(sheet, 'Nothing is sent') && !count(sheet, 'Sign in…'), name + ' asks first, with nobody chosen')
        press('Cancel')
        await closed()
      }

      tell('offerFixture')
      await sheetWhen(isSetup, 'asked again after Cancel')
      choose('Claude')
      let sheet = await sheetWhen((s) => says(s, 'Not signed in yet'), 'the tutor is signed out')
      assert(count(sheet, 'Sign in…') === 1, 'signing in is offered beside the question')
      assert(
        says(sheet, 'Your own Claude or ChatGPT account') && !says(sheet, 'subscription'),
        'no plan is required: an API key works too',
      )
      assert(
        ['sends that part of the book', 'to Claude', 'never sent'].every((text) => says(sheet, text)),
        'choosing a tutor says what is sent and to whom',
      )
      choose('Ask ChatGPT')
      sheet = await sheetWhen((s) => count(s, 'Sign in…') === 2, 'the examiner is signed out')
      assert(
        says(sheet, 'Only if it declines') && says(sheet, 'criteria to ChatGPT') && count(sheet, 'Continue'),
        'the fallback says when it is used, and you can sign in later',
      )
      tell('snapSheet', { name: 'setup-signed-out' })

      tell('renameFixture', { from: 'fake_tutor.py', to: 'away.py' })
      sheet = await sheetWhen((s) => says(s, 'Not installed'), 'the helpers are gone')
      assert(
        count(sheet, 'Get Claude…') && count(sheet, 'Get ChatGPT…') && !count(sheet, 'Continue'),
        'a missing app is offered, and cannot be chosen yet',
      )
      tell('snapSheet', { name: 'setup-missing' })
      choose('Nobody')
      choose('Nobody else')
      sheet = await sheetWhen((s) => count(s, 'Continue'), 'nobody can always be chosen')
      assert(!says(sheet, 'Not installed'), 'with nobody chosen nothing has to be installed')
      choose('Claude')
      choose('Ask ChatGPT')
      tell('renameFixture', { from: 'away.py', to: 'fake_tutor.py' })
      await sheetWhen((s) => says(s, 'Not signed in yet'), 'the helpers are back')
      tell('renameFixture', { from: 'signed-out', to: 'api-key' })
      sheet = await sheetWhen((s) => count(s, 'Use my plan…') === 2, 'the API keys were noticed')
      assert(
        says(sheet, 'billed separately') && !says(sheet, '✓') && !says(sheet, 'uses your plan'),
        'a sign-in that is billed separately does not look like the plan',
      )
      tell('snapSheet', { name: 'setup-api-key' })
      tell('renameFixture', { from: 'api-key', to: 'signed-in' })
      sheet = await sheetWhen((s) => says(s, '✓ Signed in. Uses your plan.'), 'the sign-in was noticed')
      sheet = await sheetWhen((s) => !count(s, 'Use my plan…'), 'both are signed in')
      assert(count(sheet, 'Continue'), 'coming back from the sign-in updates the sheet')
      tell('snapSheet', { name: 'setup-signed-in' })
      press('Continue')

      sheet = await sheetWhen((s) => s?.menus['Explained by'], 'the import did not go on')
      assert(sheet.menus['Explained by'].chosen === 'Claude', 'the import goes on, with the tutor just chosen')
      press('Cancel')
      await closed()
      tell('repo')
      sheet = await sheetWhen((s) => s, 'no folder panel')
      assert(!isSetup(sheet), 'choosing a folder no longer asks')
      tell('closeSheet')
      await closed()
      tell('offerFixture')
      await sheetWhen((s) => s?.menus['Explained by'], 'the second import did not start')
      tell('chooseInSheet', { menu: 'Explained by', title: 'Nobody' })
      press('Study')
      for (let i = 0; i < 300; i++) {
        await wait(200)
        if (document.body.innerText.includes('Couldn’t')) throw Error(document.body.innerText.slice(0, 300))
      }
      throw Error('import timed out')
    }
    assert(window.tutorLabel === 'Claude', 'the tutor arrived in the edition')
    assert(window.examinerLabel === 'Apple → ChatGPT on refusal', 'the fallback for answers arrived in the edition')
    tell('report', { value: 'TEST COMPLETE' })
  } catch (error) {
    tell('report', { value: 'FAIL ' + error })
  }
  tell('done')
})()
