import puppeteer from 'puppeteer-core'
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
for (const [lang, width] of [['es', 375], ['es', 320]]) {
  const ctx = await browser.createBrowserContext()
  const page = await ctx.newPage()
  await page.setViewport({ width, height: 800, isMobile: true, hasTouch: true })
  await page.evaluateOnNewDocument((c) => localStorage.setItem('lwm-pref-language', c), lang)
  await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' })
  console.log(lang, width, await page.evaluate(() => {
    const actions = document.querySelector('[class*="headerActions"]')
    const header = actions.parentElement
    const w = (el) => Math.round(el.getBoundingClientRect().width)
    const cs = getComputedStyle(header)
    return JSON.stringify({ header: w(header), pad: cs.paddingLeft + '/' + cs.paddingRight, gap: cs.gap, children: [...header.children].map((c) => `${c.className.split('_')[1] || c.tagName}:${w(c)}:${getComputedStyle(c).display}`), actions: [...actions.children].map((c) => `${(c.className.baseVal ?? c.className).split('_')[1] || c.tagName}:${w(c)}`) })
  }))
  await ctx.close()
}
await browser.close()
