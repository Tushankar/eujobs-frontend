// TEMPORARY (2026-11-30): why the Admin › Website › Homepage screenshot is blank. Delete after use.
import { openAsAdmin } from '../lib/admins.js'
import { clickText } from '../lib/flows.js'

async function probe(page, label) {
  const info = await page.evaluate(() => {
    const input = document.querySelector('input[name="eu-banner-url"]') ?? document.querySelector('form input, form select')
    const rect = input?.getBoundingClientRect()
    const chain = []
    for (let node = input; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node)
      if (style.opacity !== '1' || style.visibility !== 'visible' || style.transform !== 'none' || style.contentVisibility !== 'visible' || style.display === 'none') {
        chain.push(`${node.tagName}.${String(node.className).slice(0, 60)} op=${style.opacity} vis=${style.visibility} tf=${style.transform} cv=${style.contentVisibility} anim=${style.animationName}`)
      }
    }
    const atCenter = document.elementFromPoint(innerWidth / 2, innerHeight / 2)
    return {
      scrollY: window.scrollY,
      docHeight: document.documentElement.scrollHeight,
      rect: rect && { top: Math.round(rect.top), left: Math.round(rect.left), w: Math.round(rect.width), h: Math.round(rect.height) },
      atCenter: atCenter && `${atCenter.tagName}.${String(atCenter.className).slice(0, 80)}`,
      chain,
      mainText: document.querySelector('main')?.innerText.slice(0, 200),
    }
  })
  console.log(`PROBE ${label}: ${JSON.stringify(info)}`)
}

export default {
  name: 'TMP Homepage blank',
  viewports: ['D'],
  async run(ctx) {
    const admin = await ctx.newPage()
    await openAsAdmin(ctx, admin, ctx.seedCredentials.email(), '/admin/website/homepage', ctx.seedCredentials.password)
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await probe(admin.page, 'loaded')
    await ctx.screenshot(admin.page, 'a-loaded')
    await clickText(admin.page, 'EU banner', 'button')
    await admin.page.waitForSelector('input[name="eu-banner-url"]')
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await probe(admin.page, 'expanded')
    await ctx.screenshot(admin.page, 'b-expanded')
    await admin.page.goto(`${ctx.webUrl}/admin/website/sites`, { waitUntil: 'networkidle0' })
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await ctx.screenshot(admin.page, 'c-sites')
  },
}
