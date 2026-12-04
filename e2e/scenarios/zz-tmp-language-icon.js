import { signInWithForm } from '../lib/flows.js'

/** Temporary (2026-12-04): the custom language icon in the header and the profile menu. Deleted after the check. */
export default {
  name: 'ZZ language icon shot',
  viewports: ['D'],
  async run(ctx) {
    const handle = await ctx.newPage()
    const { page } = handle
    await signInWithForm(page, ctx.webUrl, '/sign-in', ctx.seedCredentials.email('emma'), ctx.seedCredentials.password)
    for (const theme of ['dark', 'light']) {
      await page.evaluate((value) => localStorage.setItem('lwm-pref-theme', value), theme)
      await page.reload({ waitUntil: 'networkidle0' })
      await new Promise((resolve) => setTimeout(resolve, 900))
      const icon = await page.$$eval('header[data-workspace] button', (buttons) => {
        const svg = buttons.find((button) => button.textContent.trim() === 'English')?.querySelector('svg')
        return svg ? { paths: svg.querySelectorAll('path').length, size: svg.getBoundingClientRect().width, lucide: /lucide/.test(svg.getAttribute('class') ?? '') } : null
      })
      ctx.check(icon?.paths === 3 && icon.size === 18 && !icon.lucide, `${theme}: the language button shows the custom icon (${JSON.stringify(icon)})`)
      await page.screenshot({ path: `${ctx.runDir}/header-${theme}.png`, clip: { x: 880, y: 0, width: 560, height: 56 } })
    }
    // The same icon on the Language row of the profile menu.
    await page.click('header[data-workspace] > div:last-of-type > :last-child button')
    await new Promise((resolve) => setTimeout(resolve, 700))
    await ctx.screenshot(page, 'profile-menu')
    ctx.assertClean(handle.issues, 'candidate')
  },
}
