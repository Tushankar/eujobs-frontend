import { waitForPath } from '../lib/flows.js'

/** Temporary (2026-12-04): screenshots of the separated sign-ins for a visual check. Deleted after the check. */
export default {
  name: 'ZZ login split shots',
  viewports: ['D', 'M'],
  async run(ctx) {
    const handle = await ctx.newPage()
    const { page } = handle
    const settle = () => new Promise((resolve) => setTimeout(resolve, 700))

    for (const theme of ['light', 'dark']) {
      await page.goto(`${ctx.webUrl}/`, { waitUntil: 'networkidle0' })
      await page.evaluate((value) => localStorage.setItem('lwm-pref-theme', value), theme)
      await page.goto(`${ctx.webUrl}/`, { waitUntil: 'networkidle0' })
      await settle()
      await page.click('header [data-login-menu]')
      await page.waitForSelector('[data-login-choice]')
      await settle()
      await handle.checkOverflow()
      await ctx.screenshot(page, `1-header-menu-${theme}`)
      // Keyboard: the first row has the focus, the arrows move, Escape returns to the button.
      const first = await page.evaluate(() => document.activeElement?.dataset.loginChoice)
      await page.keyboard.press('ArrowDown')
      const second = await page.evaluate(() => document.activeElement?.dataset.loginChoice)
      await page.keyboard.press('Escape')
      const back = await page.evaluate(() => document.activeElement?.hasAttribute('data-login-menu'))
      ctx.check(first === 'candidate' && second === 'hiring' && back, `keyboard works in the menu (${first}, ${second}, ${back})`)

      // The floating bar's Login after scrolling; scrolling on closes the menu.
      await page.evaluate(() => window.scrollTo(0, 900))
      await settle()
      await page.click('[role="navigation"] [data-login-menu]')
      await page.waitForSelector('[data-login-choice]')
      await settle()
      await ctx.screenshot(page, `2-sticky-menu-${theme}`)
      await page.evaluate(() => window.scrollTo(0, 1200))
      await page.waitForFunction(() => !document.querySelector('[data-login-choice]'))

      for (const [name, path] of [
        ['3-sign-in-candidate', '/sign-in'],
        ['4-sign-in-recruiter', '/recruiter/sign-in'],
        ['4b-sign-in-agency', '/agencies/login'],
        ['5-sign-up-candidate', '/sign-up'],
        ['6-sign-up-recruiter', '/recruiter/sign-up'],
        ['7-sign-up-agency', '/agencies/signup'],
        ['8-sign-in-admin', '/admin/sign-in'],
      ]) {
        await page.goto(`${ctx.webUrl}${path}`, { waitUntil: 'networkidle0' })
        await settle()
        await handle.checkOverflow()
        await ctx.screenshot(page, `${name}-${theme}`)
      }
    }

    // Short laptop windows (owner's screenshot): a gap at the top, and the sign-in pages still fit without scrolling.
    if (ctx.viewport === 'D') {
      for (const [width, height] of [[1093, 577], [1280, 700]]) {
        await page.setViewport({ width, height })
        for (const path of ['/sign-in', '/recruiter/sign-in', '/agencies/login', '/admin/sign-in', '/sign-up']) {
          await page.goto(`${ctx.webUrl}${path}`, { waitUntil: 'networkidle0' })
          await settle()
          const fit = await page.evaluate(() => {
            const section = document.querySelector('input[name="email"]').closest('section')
            const top = section.firstElementChild.firstElementChild.getBoundingClientRect().top
            return { top: Math.round(top), scrolls: section.scrollHeight - section.clientHeight }
          })
          ctx.check(fit.top >= 20, `${path} at ${width}x${height}: ${fit.top}px above the first row`)
          if (path !== '/sign-up') ctx.check(fit.scrolls <= 0, `${path} at ${width}x${height} fits without scrolling (${fit.scrolls}px over)`)
          await ctx.screenshot(page, `0-short-${height}${path.replaceAll('/', '-')}`)
        }
      }
      await page.setViewport({ width: 1440, height: 900 })
    }

    // The sign-up tiles still flip between the recruiter and the agency form; the row leads to the candidate one.
    await page.goto(`${ctx.webUrl}/recruiter/sign-up`, { waitUntil: 'networkidle0' })
    const tiles = await page.$$eval('[role="radiogroup"] [role="radio"]', (els) => els.map((el) => el.textContent.trim()))
    ctx.check(tiles.join() === 'Recruiter,Agency', `the hiring sign-up offers Recruiter and Agency (${tiles.join(', ')})`)
    await page.click('[role="radiogroup"] [role="radio"]:last-child')
    await waitForPath(page, '/agencies/signup')
    await settle()
    await page.click('[data-portal-switch]')
    await waitForPath(page, '/sign-up')
    await settle()
    ctx.check(!(await page.$('[role="radiogroup"]')), 'the candidate sign-up has no tiles')
    await page.click('[data-portal-switch]')
    await waitForPath(page, '/recruiter/sign-up')

    // Spanish and French: the new texts exist (a missing key logs a console error, caught by assertClean).
    for (const language of ['es', 'fr']) {
      await page.evaluate((value) => localStorage.setItem('lwm-pref-language', value), language)
      for (const path of ['/', '/sign-in', '/recruiter/sign-in', '/sign-up', '/agencies/signup']) {
        await page.goto(`${ctx.webUrl}${path}`, { waitUntil: 'networkidle0' })
        await settle()
        if (path === '/') {
          await page.click('header [data-login-menu]')
          await page.waitForSelector('[data-login-choice]')
        }
        await handle.checkOverflow()
        await ctx.screenshot(page, `9-${language}${path.replaceAll('/', '-')}`)
      }
    }
    ctx.assertClean(handle.issues, 'login split shots')
  },
}
