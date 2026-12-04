import { signInWithForm } from '../lib/flows.js'

/** Temporary (2026-12-04): screenshots of the sidebar glow for a visual check. Deleted after the check. */
export default {
  name: 'ZZ sidebar glow shots',
  viewports: ['D', 'M'],
  async run(ctx) {
    const settle = () => new Promise((resolve) => setTimeout(resolve, 900))
    for (const [role, signInPath, tag] of [
      ['candidate', '/sign-in', 'emma'],
      ['recruiter', '/recruiter/sign-in', 'sarah'],
      ['admin', '/admin/sign-in', undefined],
    ]) {
      const handle = await ctx.newPage()
      const { page } = handle
      await signInWithForm(page, ctx.webUrl, signInPath, ctx.seedCredentials.email(tag), ctx.seedCredentials.password)
      for (const theme of ['light', 'dark']) {
        await page.evaluate((value) => localStorage.setItem('lwm-pref-theme', value), theme)
        await page.reload({ waitUntil: 'networkidle0' })
        await settle()
        if (ctx.viewport === 'M') {
          await page.click('button[aria-controls="workspace-sidebar"]')
          await settle()
        }
        const background = await page.$eval('#workspace-sidebar', (sidebar) => getComputedStyle(sidebar).backgroundImage)
        ctx.check(background.includes('radial-gradient'), `${role} ${theme}: the sidebar has the glow (${background.slice(0, 60)})`)
        await handle.checkOverflow()
        await ctx.screenshot(page, `${role}-${theme}`)
        const sidebar = await page.$('#workspace-sidebar')
        await sidebar.screenshot({ path: `${ctx.runDir}/${role}-${theme}-${ctx.viewport}-sidebar.png` })
      }
      if (ctx.viewport === 'D' && role === 'admin') {
        await page.evaluate(() => localStorage.setItem('admin.sidebarCollapsed', '1'))
        await page.reload({ waitUntil: 'networkidle0' })
        await settle()
        await (await page.$('#workspace-sidebar')).screenshot({ path: `${ctx.runDir}/admin-dark-collapsed-sidebar.png` })
      }
      ctx.assertClean(handle.issues, role)
    }
  },
}
