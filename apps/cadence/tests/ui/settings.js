// The Tutor and Examiner Settings sheets: each provider offers its own models, asked from
// tests/fake_tutor.py. Nothing is saved, because UI tests keep the tutor in memory and this
// script cancels Examiner Settings. The API key mode is left out: it would use your Keychain.
;(async () => {
  const { wait, tell, assert, reply, offering, closed } = window.sheetTest
  /** The Model menu, once it offers this. */
  const showing = async (model) => (await offering(model)).menus.Model

  try {
    await wait(300)
    tell('tutorSettings')
    let menu = await showing('Opus 9')
    assert(menu.chosen === 'Default · Opus 9', 'the default says which model it is')
    assert(
      menu.titles.join() === 'Default · Opus 9,,Opus 9,Sonnet 9,Earlier versions,Opus 8,,Other…',
      'new models come first, then the earlier ones',
    )
    tell('snapSheet', { name: 'tutor-sheet' })
    tell('chooseSegment', { title: 'Off' })
    assert(!(await showing('—')).enabled, 'without a tutor there is no model')
    tell('chooseSegment', { title: 'ChatGPT' })
    await showing('GPT-8')
    tell('chooseInSheet', { menu: 'Model', title: 'GPT-8' })
    tell('pressInSheet', { button: 'Save' })
    await closed()
    assert((await reply('tutorModelNamed', 'tutorModel')) === 'GPT-8', 'the saved model is the one that writes')
    tell('tutorSettings')
    menu = await showing('GPT-9')
    assert(menu.chosen === 'GPT-8', 'the saved model is chosen when the sheet opens again')
    tell('pressInSheet', { button: 'Cancel' })
    await closed()

    tell('examSettings')
    assert(!(await showing('—')).enabled, 'Apple Intelligence has no choice of model')
    for (const [title, model] of [['ChatGPT', 'GPT-9'], ['Gemini', 'Gemini 9 (Low)'], ['Claude', 'Opus 9']]) {
      tell('chooseSegment', { title })
      menu = await showing(model)
      assert(menu.enabled && menu.chosen.startsWith('Default'), title + ' offers its own models for grading')
    }
    tell('snapSheet', { name: 'examiner-sheet' })
    tell('pressInSheet', { button: 'Cancel' })
    await closed()
    tell('report', { value: 'TEST COMPLETE' })
  } catch (error) {
    tell('report', { value: 'FAIL ' + error })
  }
  tell('done')
})()
