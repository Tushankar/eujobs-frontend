import { signInWithForm } from '../lib/flows.js'

/** Temporary (2026-12-04): the job page's apply card (spacing, Report link alignment). Deleted after the check. */
export default {
  name: 'ZZ job rail card',
  viewports: ['D', 'M'],
  async run(ctx) {
    const settle = () => new Promise((resolve) => setTimeout(resolve, 800))
    const handle = await ctx.newPage()
    const { page } = handle
    await signInWithForm(page, ctx.webUrl, '/sign-in', ctx.seedCredentials.email('emma'), ctx.seedCredentials.password)
    await page.evaluate(() => localStorage.setItem('lwm-pref-theme', 'dark'))
    await page.goto(`${ctx.webUrl}/candidate/applications`, { waitUntil: 'networkidle0' })
    await settle()
    let hrefs = await page.$$eval('main a[href^="/candidate/jobs/"]', (links) => [...new Set(links.map((link) => link.getAttribute('href').split('?')[0]))])
    if (!hrefs.length) {
      await page.goto(`${ctx.webUrl}/candidate/jobs`, { waitUntil: 'networkidle0' })
      await settle()
      hrefs = await page.$$eval('main a[href^="/candidate/jobs/"]', (links) => [...new Set(links.map((link) => link.getAttribute('href').split('?')[0]))])
    }
    ctx.check(hrefs.length > 0, 'a job link was found')
    let applied = false
    for (const href of hrefs.slice(0, 10)) {
      await page.goto(`${ctx.webUrl}${href}`, { waitUntil: 'networkidle0' })
      await settle()
      applied = await page.evaluate(() => Boolean(document.querySelector('aside [data-report="job"]')) && document.querySelector('aside').innerText.includes('Application sent'))
      if (applied) break
    }
    ctx.note(`applied job page: ${applied} (${page.url()})`)
    const card = await page.evaluate(() => {
      const section = document.querySelector('aside [data-report="job"]').closest('section')
      const left = (element) => Math.round(element.getBoundingClientRect().left)
      const box = section.getBoundingClientRect()
      const report = section.querySelector('[data-report="job"]')
      const buttons = [...section.querySelectorAll('button')].filter((button) => button !== report)
      return {
        height: Math.round(box.height),
        padding: getComputedStyle(section).paddingTop,
        titleLeft: left(section.querySelector('h2')),
        flagLeft: left(report.querySelector('svg')),
        buttonGaps: buttons.slice(1).map((button, index) => Math.round(button.getBoundingClientRect().top - buttons[index].getBoundingClientRect().bottom)),
        reportBottomGap: Math.round(box.bottom - report.getBoundingClientRect().bottom),
      }
    })
    ctx.check(card.padding === '20px' && card.titleLeft === card.flagLeft && card.buttonGaps.every((gap) => gap === 8), `the card is tight and the Report flag lines up with the title (${JSON.stringify(card)})`)
    await handle.checkOverflow()
    await (await page.$('aside')).screenshot({ path: `${ctx.runDir}/rail-dark-${ctx.viewport}.png` })
    await page.evaluate(() => localStorage.setItem('lwm-pref-theme', 'light'))
    await page.reload({ waitUntil: 'networkidle0' })
    await settle()
    await (await page.$('aside')).screenshot({ path: `${ctx.runDir}/rail-light-${ctx.viewport}.png` })
    ctx.assertClean(handle.issues, 'candidate')
  },
}
