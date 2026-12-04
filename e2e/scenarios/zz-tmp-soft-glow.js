import { signInWithForm } from '../lib/flows.js'

/** Temporary (2026-12-04): the slight glow at the bottom of the sidebar, both themes. Deleted after the check. */
export default {
  name: 'ZZ soft sidebar glow',
  viewports: ['D', 'M'],
  async run(ctx) {
    const settle = () => new Promise((resolve) => setTimeout(resolve, 900))
    const handle = await ctx.newPage()
    const { page } = handle
    await signInWithForm(page, ctx.webUrl, '/sign-in', ctx.seedCredentials.email('emma'), ctx.seedCredentials.password)
    for (const theme of ['dark', 'light']) {
      await page.evaluate((value) => localStorage.setItem('lwm-pref-theme', value), theme)
      await page.reload({ waitUntil: 'networkidle0' })
      await settle()
      if (ctx.viewport === 'M') {
        await page.click('button[aria-controls="workspace-sidebar"]')
        await settle()
      }
      const background = await page.$eval('#workspace-sidebar', (sidebar) => getComputedStyle(sidebar).backgroundImage)
      ctx.check(background.includes('radial-gradient'), `${theme}: the sidebar has the glow (${background.slice(0, 70)})`)
      await handle.checkOverflow()
      const height = ctx.viewport === 'D' ? 900 : 812
      await page.screenshot({ path: `${ctx.runDir}/glow-${theme}-${ctx.viewport}.png`, clip: { x: 0, y: height - 330, width: 320, height: 330 } })
    }
    ctx.assertClean(handle.issues, 'candidate')
  },
}
