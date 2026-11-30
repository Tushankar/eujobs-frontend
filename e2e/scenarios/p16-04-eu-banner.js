import { openAsAdmin } from '../lib/admins.js'
import { clickText, fill, waitForText } from '../lib/flows.js'

const BAND = 'aside[class*="band"]'
const DEFAULT_URL = 'https://eu-careers.europa.eu/en'

/** The band's link and words on a public page, or null when it is not shown. */
async function readBand(page, url) {
  await page.goto(url, { waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-hero-header]')
  return page.$eval(BAND, (band) => ({ href: band.querySelector('a').href, target: band.querySelector('a').target, text: band.innerText })).catch(() => null)
}

/**
 * P16-04 (owner 2026-11-30): the EU flag band under the public nav links to EU Careers in a new tab and can be closed
 * (remembered in the browser). Admin › Website › Homepage › EU banner turns it off and changes its link.
 */
export default {
  name: 'P16-04 EU banner',
  viewports: ['D', 'M'],
  async run(ctx) {
    // 1. A visitor sees it on the home page and on /pricing, and can close it.
    const visitor = await ctx.newPage(null)
    const { page } = visitor
    const home = await readBand(page, `${ctx.webUrl}/`)
    ctx.check(home?.href === DEFAULT_URL && home.target === '_blank', `the home page band opens EU Careers in a new tab (${home?.href})`)
    ctx.check(home?.text.includes('Browse EU Careers'), 'the band names EU Careers')
    await visitor.checkOverflow()
    await ctx.screenshot(page, '1-home-band')
    ctx.check(Boolean(await readBand(page, `${ctx.webUrl}/pricing`)), 'the band shows on /pricing too')
    await page.click(`${BAND} button`)
    ctx.check(!(await page.$(BAND)), 'closing hides the band')
    ctx.check(!(await readBand(page, `${ctx.webUrl}/`)), 'it stays closed in this browser')
    ctx.assertClean(visitor.issues, 'visitor')

    // 2. Admin › Website › Homepage › EU banner: off, then on with another link.
    const admin = await ctx.newPage()
    await openAsAdmin(ctx, admin, ctx.seedCredentials.email(), '/admin/website/homepage', ctx.seedCredentials.password)
    // Scroll down with the wheel as a person would: a jump past the cards leaves them waiting for their scroll reveal
    // (useWorkspaceMotion), and the screenshot would show an empty page.
    for (let step = 0; step < 40; step++) {
      const top = await admin.page.evaluate(() => [...document.querySelectorAll('button')].find((button) => button.innerText.includes('EU banner'))?.getBoundingClientRect().top ?? 0)
      if (top < 400) break
      await admin.page.mouse.move(800, 400)
      await admin.page.mouse.wheel({ deltaY: 300 })
      await new Promise((resolve) => setTimeout(resolve, 120))
    }
    await clickText(admin.page, 'EU banner', 'button')
    await admin.page.waitForSelector('input[name="eu-banner-url"]')
    ctx.check((await admin.page.$eval('input[name="eu-banner-url"]', (input) => input.value)) === DEFAULT_URL, 'the link field shows EU Careers')
    await admin.checkOverflow()
    await new Promise((resolve) => setTimeout(resolve, 900))
    await ctx.screenshot(admin.page, '2-admin-eu-banner')

    await fill(admin.page, 'input[name="eu-banner-url"]', 'http://example.com')
    await clickText(admin.page, 'Save banner settings', 'button')
    await waitForText(admin.page, 'Check this value.')
    await fill(admin.page, 'input[name="eu-banner-url"]', DEFAULT_URL)
    await admin.page.click('button[role="switch"][aria-label="Show the EU banner on public pages"]')
    await clickText(admin.page, 'Save banner settings', 'button')
    await waitForText(admin.page, 'EU banner settings saved.')

    const fresh = await ctx.newPage(null)
    ctx.check(!(await readBand(fresh.page, `${ctx.webUrl}/`)), 'switched off: a new visitor sees no band')

    const other = 'https://eu-careers.europa.eu/fr'
    await admin.page.click('button[role="switch"][aria-label="Show the EU banner on public pages"]')
    await fill(admin.page, 'input[name="eu-banner-url"]', other)
    await clickText(admin.page, 'Save banner settings', 'button')
    await waitForText(admin.page, 'EU banner settings saved.')
    // GET /landing is browser-cached for a minute, so another new visitor.
    const later = await ctx.newPage(null)
    ctx.check((await readBand(later.page, `${ctx.webUrl}/blog`))?.href === other, 'switched on with the new link')
    ctx.assertClean(later.issues, 'later visitor')

    // Back to the default for the next viewport.
    await fill(admin.page, 'input[name="eu-banner-url"]', DEFAULT_URL)
    await clickText(admin.page, 'Save banner settings', 'button')
    await waitForText(admin.page, 'EU banner settings saved.')
    ctx.assertClean(fresh.issues, 'fresh visitor')
    ctx.assertClean(admin.issues, 'admin')
  },
}
