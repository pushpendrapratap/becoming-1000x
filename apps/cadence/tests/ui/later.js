// An import that ends while you do something else can wait for days. What it asked for, here the offer of lessons
// for a new PDF, still comes when its edition is opened for the first time, even if the same PDF was imported again
// meanwhile. run.sh starts this twice, in a library that holds one repository. It runs in every page, so it first
// works out where it is:
//   repository, alone            import the PDF twice, choose Later each time and quit
//   repository, with the PDF     open the PDF
//   PDF                          the end
;(async () => {
  const { wait, tell, assert, reply } = window.sheetTest
  const end = () => {
    tell('report', { value: 'TEST COMPLETE' })
    tell('done')
  }
  try {
    await wait(300)
    if (!book.code) {
      assert(window.newPDF && dlg.open && $('panel').innerText.includes('lessons'), 'a new PDF offers lessons after a restart')
      return end()
    }
    const books = await reply('shelf', 'library')
    const pdf = books.find((entry) => !entry.detail.includes('files'))
    if (pdf) {
      tell('select', { key: pdf.key })
      await wait(5000)
      throw Error('the PDF was not opened')
    }
    for (const isNew of [true, false]) {
      // The second import ends within a second. A book whose panel is still open then would open at once.
      const original = window.importing
      if (!isNew)
        window.importing = (...status) => {
          original(...status)
          closePanel()
        }
      tell('importFixture')
      let banner = null
      for (let i = 0; i < 300 && !banner; i++) {
        await wait(200)
        const quick = [...document.querySelectorAll('#panel button')].find((b) => b.textContent.startsWith('Use text recall'))
        if (isNew && dlg.open && quick && $('importStatus').textContent.includes('Building')) {
          quick.click()
          closePanel()
        }
        banner = await reply('bannerRead', 'readBanner')
      }
      assert(banner?.includes('is ready'), 'the window says that the import has ended' + (isNew ? '' : ', also the second time'))
      tell('pressInBanner', { button: 'Later' })
      while (await reply('bannerRead', 'readBanner')) await wait(50)
    }
    end()
  } catch (error) {
    tell('report', { value: 'FAIL ' + error })
    tell('done')
  }
})()
