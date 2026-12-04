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
        const crumb = document.querySelector('main nav [aria-current="page"]')
        return {
          headerHeight: Math.round(box(header).height),
          crumbInHeader: Boolean(header.querySelector('[aria-current="page"]')),
          crumb: crumb?.textContent.trim(),
          crumbTop: crumb ? Math.round(box(crumb).top) : null,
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
        ctx.check(at.headerHeight === 60 && !at.crumbInHeader && at.crumb === title && at.crumbTop > 60, `${role} ${theme}: 60px header, breadcrumb "${title}" in the page (${JSON.stringify(at)})`)
        ctx.check(at.searchBorder === '0px' && at.searchRight - at.searchLeft > 120, `${role} ${theme}: the flat search takes the free width (${JSON.stringify(at)})`)
        await handle.checkOverflow()
        await ctx.screenshot(page, `${role}-${theme}`)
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
