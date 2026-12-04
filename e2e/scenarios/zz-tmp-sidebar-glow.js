import { approvedAgency } from '../lib/agencies.js'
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
    const agency = await approvedAgency('Glow')
    for (const [role, signInPath, email, password, groups] of [
      ['free', '/sign-in', free.email, TEST_PASSWORD, 'Overview, Messages | JOBS: Find jobs, Applications, Agencies, Job alerts | PROFILE: My profile, CV & versions, Verification | GROW: AI insights, Learning'],
      ['candidate', '/sign-in', ctx.seedCredentials.email('emma'), ctx.seedCredentials.password],
      ['recruiter', '/recruiter/sign-in', ctx.seedCredentials.email('sarah'), ctx.seedCredentials.password, 'Overview, Messages | HIRING: Jobs, Applications, Hiring pipeline | TALENT: Find candidates, Shortlists | COMPANY: Company, Recruiter learning'],
      ['agency', '/agencies/login', agency.email, TEST_PASSWORD, 'Overview, Messages | HIRING: Jobs, Applications, Hiring pipeline | TALENT: Talent, Find candidates, Shortlists | BUSINESS: Clients, Placements, Agency page, Recruiter learning'],
      ['admin', '/admin/sign-in', ctx.seedCredentials.email(), ctx.seedCredentials.password, 'Dashboard | PEOPLE: Candidates, Recruiters, Agencies, Access management | HIRING: Jobs, Applications, Recruitment, Moderation | PLATFORM: Courses, Payments, AI & matching, Website | INSIGHTS: Analytics, Reports, Audit logs'],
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
        ctx.check(background === 'none', `${role} ${theme}: the sidebar has no glow (${background.slice(0, 60)})`)
        const at = await measure(page)
        ctx.check(at.brandTop === 0 && at.footerBottom === at.height && at.sidebarScrolls === 0, `${role} ${theme}: the footer sits on the bottom edge (${JSON.stringify(at)})`)
        if (groups) {
          // The menu as read on screen: headings in capitals, each followed by its items.
          const menu = await page.$eval('#workspace-sidebar nav', (nav) =>
            [...nav.children]
              .filter((child) => child.matches('p, a'))
              .map((child) => (child.matches('p') ? ` | ${child.innerText.trim()}: ` : `${child.getAttribute('aria-label')}, `))
              .join('')
              .replace(/, ( \||$)/g, '$1'),
          )
          ctx.check(menu === groups, `${role} ${theme}: the menu groups (${menu})`)
          const rows = await page.$$eval('#workspace-sidebar nav a', (links) => links.map((link) => Math.round(link.getBoundingClientRect().height)))
          ctx.check(rows.every((height) => height === 32), `${role} ${theme}: 32px menu rows (${rows.join(', ')})`)
        }
        if (role === 'free') {
          await page.$eval('#workspace-sidebar', (sidebar) => sidebar.children[1].scrollTo(0, 9999))
          const low = await measure(page)
          ctx.check(low.settingsTop - low.promoBottom === 24, `free ${theme}: 24px between the upgrade card and Settings (${JSON.stringify(low)})`)
          await (await page.$('#workspace-sidebar')).screenshot({ path: `${ctx.runDir}/free-${theme}-${ctx.viewport}-sidebar-scrolled.png` })
          await page.$eval('#workspace-sidebar', (sidebar) => sidebar.children[1].scrollTo(0, 0))
        }
        await handle.checkOverflow()
        await ctx.screenshot(page, `${role}-${theme}`)
        await (await page.$('#workspace-sidebar')).screenshot({ path: `${ctx.runDir}/${role}-${theme}-${ctx.viewport}-sidebar.png` })
      }

      // A short window: the menu scrolls, the logo and the footer block do not move.
      const short = ctx.viewport === 'D' ? { width: 1093, height: 420 } : { width: 375, height: 420 }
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
        // The icon rail: every icon is centred in the 72px sidebar, and the group headings are 1px lines.
        const rail = await page.$eval('#workspace-sidebar', (sidebar) => ({
          width: Math.round(sidebar.getBoundingClientRect().width),
          centres: [...sidebar.querySelectorAll('nav a')].map((link) => {
            const icon = link.firstElementChild.getBoundingClientRect()
            return Math.round(icon.left + icon.width / 2)
          }),
          lines: [...sidebar.querySelectorAll('nav p')].map((line) => Math.round(line.getBoundingClientRect().height)),
        }))
        ctx.check(rail.width === 72 && rail.centres.every((x) => x === 36) && rail.lines.every((height) => height === 1), `the icon rail is centred (${JSON.stringify(rail)})`)
        await page.screenshot({ path: `${ctx.runDir}/admin-dark-collapsed-sidebar.png`, clip: { x: 0, y: 0, width: 320, height: 900 } })
      }
      ctx.assertClean(handle.issues, role)
    }
  },
}
