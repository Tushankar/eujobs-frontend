import puppeteer from 'puppeteer-core'
const out = process.argv[2]
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
for (const lang of ['lt', 'de', 'en']) for (const width of [950, 1100, 1366, 1440]) {
  const ctx = await browser.createBrowserContext(); const page = await ctx.newPage()
  await page.setViewport({ width, height: 800 })
  await page.evaluateOnNewDocument((c) => localStorage.setItem('lwm-pref-language', c), lang)
  await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0', timeout: 90000 })
  await page.waitForFunction(() => !document.querySelector('[data-public-language-picker][aria-busy="true"]'), { timeout: 90000 }).catch(() => console.log('  (still translating)'))
  await new Promise((r) => setTimeout(r, 800))
  const header = await page.evaluate(() => {
    const h = document.querySelector('[data-hero-header]'), nav = h.querySelector('nav > div'), brand = h.querySelector('a'), actions = h.lastElementChild
    const n = nav.getBoundingClientRect(), b = brand.getBoundingClientRect(), a = actions.getBoundingClientRect()
    const more = nav.querySelector('[data-nav-more]')
    return { items: nav.querySelectorAll('[data-nav-item]').length, more: getComputedStyle(more).visibility !== 'hidden' ? more.textContent : null, clearOfLogo: n.left >= b.right, clearOfActions: n.right <= a.left, overflow: nav.scrollWidth > nav.clientWidth + 1 }
  })
  await page.evaluate(() => window.scrollTo(0, 900)); await new Promise((r) => setTimeout(r, 900))
  const sticky = await page.evaluate(() => {
    const bar = document.querySelector('[role="navigation"][class*="bar"]'); if (!bar) return null
    const r = bar.getBoundingClientRect(), track = bar.children[1]
    return { items: track.querySelectorAll('[data-nav-item]').length, inViewport: r.left >= 0 && r.right <= innerWidth, trackOverflow: track.scrollWidth > track.clientWidth + 1 }
  })
  console.log(lang, width, 'header', JSON.stringify(header), 'sticky', JSON.stringify(sticky))
  if (lang === 'lt' && width === 1366) {
    await page.evaluate(() => window.scrollTo(0, 0)); await new Promise((r) => setTimeout(r, 600))
    const more = await page.$('[data-hero-header] [data-nav-more]')
    if (more) { await more.click(); await new Promise((r) => setTimeout(r, 300)) }
    await page.screenshot({ path: `${out}/nav-lt-1366.png`, clip: { x: 0, y: 0, width: 1366, height: 330 } })
  }
  await ctx.close()
}
await browser.close()
