import { signInWithForm } from '../lib/flows.js'

/** Temporary (2026-12-04): the "search first" header (design C) and the breadcrumb above the content. Deleted after the check. */
export default {
  name: 'ZZ header C shots',
  viewports: ['D', 'M'],
  async run(ctx) {
    const settle = () => new Promise((resolve) => setTimeout(resolve, 900))
    /** The header's parts as laid out: the search leads, the actions follow, the breadcrumb is in the page. */
    const measure = (page) =>
      page.evaluate(() => {
        const header = document.querySelector('header[data-workspace]')
        const box = (element) => element.getBoundingClientRect()
        const search = [...header.querySelectorAll('button')].find((button) => button.querySelector('kbd'))
        return {
          headerHeight: Math.round(box(header).height),
          crumbs: document.querySelectorAll('header [aria-current="page"], main > nav').length,
          contentTop: Math.round(box(document.querySelector('main').firstElementChild).top),
          searchLeft: Math.round(box(search).left),
          searchRight: Math.round(box(search).right),
          searchBorder: getComputedStyle(search).borderTopWidth,
          actionsLeft: Math.round(box(header.lastElementChild.previousElementSibling ?? header.lastElementChild).left),
          pageScroll: document.documentElement.scrollHeight - window.innerHeight,
        }
      })

    for (const [role, signInPath, tag, title] of [
      ['candidate', '/sign-in', 'emma', 'Overview'],
      ['recruiter', '/recruiter/sign-in', 'sarah', 'Overview'],
      ['admin', '/admin/sign-in', undefined, 'Dashboard'],
    ]) {
      const handle = await ctx.newPage()
      const { page } = handle
      await signInWithForm(page, ctx.webUrl, signInPath, ctx.seedCredentials.email(tag), ctx.seedCredentials.password)
      for (const theme of ['dark', 'light']) {
        await page.evaluate((value) => localStorage.setItem('lwm-pref-theme', value), theme)
        await page.reload({ waitUntil: 'networkidle0' })
        await settle()
        const at = await measure(page)
        ctx.check(at.headerHeight === 56 && at.crumbs === 0 && at.contentTop === 84 && (await page.title()).includes(title), `${role} ${theme}: 56px header, no breadcrumb, content 28px under it, tab title has "${title}" (${JSON.stringify(at)})`)
        ctx.check(at.searchBorder === '0px' && at.searchRight - at.searchLeft > 120, `${role} ${theme}: the flat search takes the free width (${JSON.stringify(at)})`)
        await handle.checkOverflow()
        await ctx.screenshot(page, `${role}-${theme}`)
      }

      // A narrow desktop window (the owner's is about 1100px wide): language and country stay in the bar.
      if (ctx.viewport === 'D' && role === 'candidate') {
        await page.setViewport({ width: 1100, height: 700 })
        await settle()
        const pills = await page.$$eval('header[data-workspace] button', (buttons) =>
          buttons.filter((button) => button.offsetParent && /English|United Kingdom/.test(button.textContent)).map((button) => button.textContent.trim()),
        )
        const narrow = await measure(page)
        ctx.check(pills.join(' | ') === 'English | United Kingdom' && narrow.searchRight - narrow.searchLeft > 120, `language and country show at 1100px (${pills.join(' | ')}; ${JSON.stringify(narrow)})`)
        await ctx.screenshot(page, 'candidate-1100-wide')
        await page.setViewport({ width: 1024, height: 700 })
        await settle()
        const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
        ctx.check(fits, 'nothing overflows sideways at 1024px')
        await ctx.screenshot(page, 'candidate-1024-wide')
        await page.setViewport({ width: 1440, height: 900 })
        await settle()
      }

      // The search still opens from a click on the field and from Ctrl K, and closes with Escape.
      await page.click('header[data-workspace] button:has(kbd)')
      await page.waitForSelector('[role="dialog"] input')
      await settle()
      await ctx.screenshot(page, `${role}-search-open`)
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('[role="dialog"] input'))
      await page.keyboard.down('Control')
      await page.keyboard.press('k')
      await page.keyboard.up('Control')
      await page.waitForSelector('[role="dialog"] input')
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('[role="dialog"] input'))

      // A message thread still fills the window exactly: the page itself does not scroll (desktop).
      if (role === 'recruiter') {
        await page.goto(`${ctx.webUrl}/recruiter/messages`, { waitUntil: 'networkidle0' })
        await settle()
        await ctx.screenshot(page, 'recruiter-inbox')
        const href = await page.$$eval('main a[href*="/recruiter/messages/"]', (links) => links[0]?.getAttribute('href'))
        ctx.check(Boolean(href), 'the seeded recruiter has a conversation')
        await page.goto(`${ctx.webUrl}${href}`, { waitUntil: 'networkidle0' })
        await settle()
        const thread = await measure(page)
        ctx.note(`thread page: ${JSON.stringify(thread)}`)
        if (ctx.viewport === 'D') ctx.check(thread.pageScroll <= 0, `the thread fills the window without page scroll (${JSON.stringify(thread)})`)
        await handle.checkOverflow()
        await ctx.screenshot(page, 'recruiter-thread')
      }
      ctx.assertClean(handle.issues, role)
    }
  },
}
