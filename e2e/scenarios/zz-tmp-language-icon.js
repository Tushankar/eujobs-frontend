import { signInWithForm } from '../lib/flows.js'

/** Temporary (2026-12-04): the shell's custom icons in the header, the profile menu and the public nav. Deleted after the check. */
export default {
  name: 'ZZ shell icons shot',
  viewports: ['D', 'M'],
  async run(ctx) {
    const settle = () => new Promise((resolve) => setTimeout(resolve, 900))
    const handle = await ctx.newPage()
    const { page } = handle
    // The public nav's theme button uses the same sun and moon.
    await page.goto(`${ctx.webUrl}/`, { waitUntil: 'networkidle0' })
    await settle()
    await page.screenshot({ path: `${ctx.runDir}/public-nav-${ctx.viewport}.png`, clip: { x: 0, y: 0, width: ctx.viewport === 'D' ? 1440 : 375, height: 130 } })

    await signInWithForm(page, ctx.webUrl, '/sign-in', ctx.seedCredentials.email('emma'), ctx.seedCredentials.password)
    for (const theme of ['dark', 'light']) {
      await page.evaluate((value) => localStorage.setItem('lwm-pref-theme', value), theme)
      await page.reload({ waitUntil: 'networkidle0' })
      await settle()
      // No lucide icon is left among the header's actions (the search glass and the phone menu button stay lucide).
      const icons = await page.$$eval('header[data-workspace] > div:last-of-type svg', (svgs) =>
        svgs.filter((svg) => svg.getBoundingClientRect().width > 0).map((svg) => ({ lucide: /lucide/.test(svg.getAttribute('class') ?? ''), size: Math.round(svg.getBoundingClientRect().width) })),
      )
      ctx.check(icons.length >= 2 && icons.every((icon) => !icon.lucide), `${theme}: the header actions use the custom icons (${JSON.stringify(icons)})`)
      await handle.checkOverflow()
      const width = ctx.viewport === 'D' ? 1440 : 375
      await page.screenshot({ path: `${ctx.runDir}/header-${theme}-${ctx.viewport}.png`, clip: { x: Math.max(0, width - 560), y: 0, width: Math.min(560, width), height: 56 } })
    }
    // The same icons on the rows of the profile menu.
    await page.click('header[data-workspace] > div:last-of-type > :last-child button')
    await settle()
    await ctx.screenshot(page, 'profile-menu')
    // The notification panel still opens from the new bell.
    await page.keyboard.press('Escape')
    await page.click('header[data-workspace] button[aria-label*="otification"]')
    await settle()
    await ctx.screenshot(page, 'notifications')
    ctx.assertClean(handle.issues, 'candidate')
  },
}
