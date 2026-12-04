import { signInWithForm } from '../lib/flows.js'

/** Temporary (2026-12-04): the search command palette on a short window, its keys and its phone layout. Deleted after the check. */
export default {
  name: 'ZZ search palette',
  viewports: ['D', 'M'],
  async run(ctx) {
    const settle = () => new Promise((resolve) => setTimeout(resolve, 700))
    const handle = await ctx.newPage()
    const { page } = handle
    await signInWithForm(page, ctx.webUrl, '/sign-in', ctx.seedCredentials.email('emma'), ctx.seedCredentials.password)
    // The owner's window is about 1366 x 660.
    const size = ctx.viewport === 'D' ? { width: 1366, height: 660 } : { width: 375, height: 667 }
    await page.setViewport(size)
    const measure = () =>
      page.evaluate(() => {
        const dialog = document.querySelector('[role="dialog"]')
        const box = dialog.getBoundingClientRect()
        const scrollers = [...dialog.querySelectorAll('*')].filter((element) => element.scrollHeight > element.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(element).overflowY))
        return {
          top: Math.round(box.top),
          bottom: Math.round(box.bottom),
          window: window.innerHeight,
          scrollers: scrollers.length,
          titleShown: Boolean(dialog.querySelector('h2')?.offsetParent),
          name: document.getElementById(dialog.getAttribute('aria-labelledby'))?.textContent,
          headings: [...dialog.querySelectorAll('section > p')].map((heading) => heading.innerText),
          rows: [...dialog.querySelectorAll('li button')].map((button) => button.textContent.trim()),
          active: dialog.querySelector('li button[aria-current]')?.textContent.trim(),
          focus: document.activeElement?.id,
        }
      })

    for (const theme of ['dark', 'light']) {
      await page.evaluate((value) => localStorage.setItem('lwm-pref-theme', value), theme)
      await page.reload({ waitUntil: 'networkidle0' })
      await settle()
      await page.click('header[data-workspace] button:has(kbd)')
      await page.waitForSelector('#global-search-input')
      await settle()
      const at = await measure()
      ctx.check(at.bottom <= at.window - 24 && at.top >= 12 && at.top <= 96 && at.scrollers <= 1, `${theme}: the palette fits the window with one scroller (${JSON.stringify(at)})`)
      ctx.check(!at.titleShown && at.name === 'Search anything' && at.focus === 'global-search-input', `${theme}: no title bar, still named, the field has the focus (${JSON.stringify(at)})`)
      ctx.check(at.headings.join(',') === 'JOBS,PROFILE,GROW,OTHER' && at.rows.length === 13 && at.active === 'Overview', `${theme}: grouped like the sidebar, first row highlighted (${JSON.stringify(at)})`)
      await handle.checkOverflow()
      await ctx.screenshot(page, `1-open-${theme}`)
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('#global-search-input'))
    }

    // Keys: Ctrl K opens, ↓ ↓ ↑ moves the highlight, End of list wraps, Enter opens the highlighted page.
    await page.keyboard.down('Control')
    await page.keyboard.press('k')
    await page.keyboard.up('Control')
    await page.waitForSelector('#global-search-input')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    ctx.check((await measure()).active === 'Find jobs', `two presses of ↓ highlight Find jobs (${(await measure()).active})`)
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp')
    const wrapped = await measure()
    ctx.check(wrapped.active === 'Help & resources', `↑ from the first row wraps to the last, which scrolls into view (${wrapped.active})`)
    await settle()
    await ctx.screenshot(page, '2-last-row')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => location.pathname === '/candidate/messages')

    // Typing filters to a flat list; Enter opens the first match.
    await page.click('header[data-workspace] button:has(kbd)')
    await page.waitForSelector('#global-search-input')
    await page.type('#global-search-input', 'ver')
    await settle()
    const typed = await measure()
    ctx.check(typed.headings.length === 0 && typed.rows.join(',') === 'Overview,CV & versions,Verification' && typed.active === 'Overview', `"ver" filters to a flat list (${JSON.stringify(typed.rows)})`)
    await ctx.screenshot(page, '3-typed')
    await page.type('#global-search-input', 'zzz')
    await settle()
    await ctx.screenshot(page, '4-empty')
    await page.click('[role="dialog"] form button')
    await page.waitForFunction(() => !document.querySelector('#global-search-input'))
    ctx.assertClean(handle.issues, 'candidate')
  },
}
