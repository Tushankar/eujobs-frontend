import { signInWithForm } from '../lib/flows.js'

/** Temporary (2026-12-04): the paid plan under the name in the sidebar and the profile menu. Deleted after the check. */
export default {
  name: 'ZZ plan badge look',
  viewports: ['D'],
  async run(ctx) {
    const settle = () => new Promise((resolve) => setTimeout(resolve, 900))
    for (const [role, path, tag, plan] of [
      ['candidate', '/sign-in', 'emma', 'Plus'],
      ['recruiter', '/recruiter/sign-in', 'sarah', 'Recruiter Plus'],
    ]) {
      const handle = await ctx.newPage()
      const { page } = handle
      await signInWithForm(page, ctx.webUrl, path, ctx.seedCredentials.email(tag), ctx.seedCredentials.password)
      for (const theme of ['dark', 'light']) {
        await page.evaluate((value) => localStorage.setItem('lwm-pref-theme', value), theme)
        await page.reload({ waitUntil: 'networkidle0' })
        await settle()
        const badge = await page.$eval('aside [data-plan-badge]', (element) => {
          const style = getComputedStyle(element)
          return { text: element.innerText.trim(), border: style.borderTopWidth, background: style.backgroundColor, fits: element.scrollWidth <= element.parentElement.clientWidth, lucide: /lucide/.test(element.querySelector('svg').getAttribute('class') ?? '') }
        })
        ctx.check(badge.text === plan && badge.border === '0px' && badge.background === 'rgba(0, 0, 0, 0)' && badge.fits && !badge.lucide, `${role} ${theme}: the plan is a plain crown and name that fits (${JSON.stringify(badge)})`)
        await page.screenshot({ path: `${ctx.runDir}/sidebar-${role}-${theme}.png`, clip: { x: 0, y: 760, width: 260, height: 140 } })
      }
      await page.click('header[data-workspace] > div:last-of-type > :last-child button')
      await settle()
      await page.screenshot({ path: `${ctx.runDir}/menu-${role}.png`, clip: { x: 1110, y: 50, width: 290, height: 130 } })
      ctx.assertClean(handle.issues, role)
    }
  },
}
