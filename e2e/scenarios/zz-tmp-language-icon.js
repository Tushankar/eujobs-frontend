import { signInWithForm } from '../lib/flows.js'

/** Temporary (2026-12-04): the Overview greeting's icon follows the time of day. Deleted after the check. */
export default {
  name: 'ZZ greeting icon by time',
  viewports: ['D'],
  async run(ctx) {
    const first = await ctx.newPage()
    await signInWithForm(first.page, ctx.webUrl, '/sign-in', ctx.seedCredentials.email('emma'), ctx.seedCredentials.password)
    await first.page.evaluate(() => localStorage.setItem('lwm-pref-theme', 'dark'))
    for (const [hour, part, word] of [
      [8, 'morning', 'Good morning'],
      [14, 'afternoon', 'Good afternoon'],
      [20, 'evening', 'Good evening'],
    ]) {
      // A tab of the same session whose clock reads `hour`.
      const handle = await ctx.newPage(first.page.browserContext())
      const { page } = handle
      await page.evaluateOnNewDocument((value) => {
        Date.prototype.getHours = () => value
      }, hour)
      await page.goto(`${ctx.webUrl}/candidate`, { waitUntil: 'networkidle0' })
      await page.waitForSelector('[data-day-icon]')
      await new Promise((resolve) => setTimeout(resolve, 900))
      const greeting = await page.$eval('[data-day-icon]', (icon) => ({ part: icon.dataset.dayIcon, text: icon.parentElement.textContent.trim(), paths: icon.innerHTML.length }))
      ctx.check(greeting.part === part && greeting.text.startsWith(word), `${hour}:00 shows the ${part} greeting and icon (${JSON.stringify(greeting)})`)
      const box = await (await page.$('[data-day-icon]')).boundingBox()
      await page.screenshot({ path: `${ctx.runDir}/greeting-${part}.png`, clip: { x: box.x - 180, y: box.y - 12, width: 230, height: 40 } })
      ctx.assertClean(handle.issues, part)
      await page.close()
    }
  },
}
