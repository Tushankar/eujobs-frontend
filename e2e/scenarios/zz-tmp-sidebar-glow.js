import { onboardedCandidate } from '../lib/candidates.js'
import { signInWithForm } from '../lib/flows.js'
import { TEST_PASSWORD } from '../lib/testApi.js'

/** Temporary (2026-12-04): the sidebar glow and the fixed footer block, for a visual check. Deleted after the check. */
export default {
  name: 'ZZ sidebar glow shots',
  viewports: ['D', 'M'],
  async run(ctx) {
    const settle = () => new Promise((resolve) => setTimeout(resolve, 900))
    const free = await onboardedCandidate('Glow')
    /** Where the sidebar's parts sit, and whether the menu can scroll. */
    const measure = (page) =>
      page.evaluate(() => {
        const sidebar = document.querySelector('#workspace-sidebar')
        const [brand, scroller, footer] = sidebar.children
        const box = (element) => element?.getBoundingClientRect()
        return {
          height: window.innerHeight,
          brandTop: Math.round(box(brand).top),
          footerBottom: Math.round(box(footer).bottom),
          userBottom: Math.round(box(footer.lastElementChild).bottom),
          settingsTop: Math.round(box(footer.firstElementChild).top),
          promoBottom: Math.round(box(sidebar.querySelector('[data-promo]'))?.bottom ?? -1),
          scrollable: scroller.scrollHeight - scroller.clientHeight,
          sidebarScrolls: sidebar.scrollHeight - sidebar.clientHeight,
        }
      })
    for (const [role, signInPath, email, password] of [
      ['free', '/sign-in', free.email, TEST_PASSWORD],
      ['candidate', '/sign-in', ctx.seedCredentials.email('emma'), ctx.seedCredentials.password],
      ['recruiter', '/recruiter/sign-in', ctx.seedCredentials.email('sarah'), ctx.seedCredentials.password],
      ['admin', '/admin/sign-in', ctx.seedCredentials.email(), ctx.seedCredentials.password],
    ]) {
      const handle = await ctx.newPage()
      const { page } = handle
      await signInWithForm(page, ctx.webUrl, signInPath, email, password)
      const openDrawer = async () => {
        if (ctx.viewport !== 'M') return
        await page.click('button[aria-controls="workspace-sidebar"]')
        await settle()
      }
      for (const theme of ['light', 'dark']) {
        await page.evaluate((value) => localStorage.setItem('lwm-pref-theme', value), theme)
        await page.reload({ waitUntil: 'networkidle0' })
        await settle()
        await openDrawer()
        const background = await page.$eval('#workspace-sidebar', (sidebar) => getComputedStyle(sidebar).backgroundImage)
        ctx.check(background.includes('radial-gradient'), `${role} ${theme}: the sidebar has the glow (${background.slice(0, 60)})`)
        const at = await measure(page)
        ctx.check(at.brandTop === 0 && at.footerBottom === at.height && at.sidebarScrolls === 0, `${role} ${theme}: the footer sits on the bottom edge (${JSON.stringify(at)})`)
        if (role === 'free') ctx.check(at.settingsTop - at.promoBottom === 24, `free ${theme}: 24px between the upgrade card and Settings (${JSON.stringify(at)})`)
        await handle.checkOverflow()
        await ctx.screenshot(page, `${role}-${theme}`)
        await (await page.$('#workspace-sidebar')).screenshot({ path: `${ctx.runDir}/${role}-${theme}-${ctx.viewport}-sidebar.png` })
      }

      // A short window: the menu scrolls, the logo and the footer block do not move.
      const short = ctx.viewport === 'D' ? { width: 1093, height: 520 } : { width: 375, height: 520 }
      await page.setViewport(short)
      await page.reload({ waitUntil: 'networkidle0' })
      await settle()
      await openDrawer()
      const before = await measure(page)
      ctx.check(before.scrollable > 0, `${role}: the menu scrolls on a short window (${JSON.stringify(before)})`)
      await (await page.$('#workspace-sidebar')).screenshot({ path: `${ctx.runDir}/${role}-short-${ctx.viewport}-top.png` })
      await page.$eval('#workspace-sidebar', (sidebar) => sidebar.children[1].scrollTo(0, 9999))
      await settle()
      const after = await measure(page)
      ctx.check(
        after.brandTop === 0 && after.footerBottom === short.height && after.userBottom === short.height && after.settingsTop === before.settingsTop,
        `${role}: the footer block stays in place while the menu scrolls (${JSON.stringify({ before, after })})`,
      )
      await (await page.$('#workspace-sidebar')).screenshot({ path: `${ctx.runDir}/${role}-short-${ctx.viewport}-scrolled.png` })

      if (ctx.viewport === 'D' && role === 'admin') {
        await page.setViewport({ width: 1440, height: 900 })
        await page.evaluate(() => localStorage.setItem('admin.sidebarCollapsed', '1'))
        await page.reload({ waitUntil: 'networkidle0' })
        await settle()
        await (await page.$('#workspace-sidebar')).screenshot({ path: `${ctx.runDir}/admin-dark-collapsed-sidebar.png` })
      }
      ctx.assertClean(handle.issues, role)
    }
  },
}
