import puppeteer from 'puppeteer-core'
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
for (const lang of ['en', 'de', 'fr', 'es', 'pt']) for (const width of [320, 375]) {
  const ctx = await browser.createBrowserContext()
  const page = await ctx.newPage()
  await page.setViewport({ width, height: 800, isMobile: true, hasTouch: true })
  await page.evaluateOnNewDocument((c) => localStorage.setItem('lwm-pref-language', c), lang)
  await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' })
  const r = await page.evaluate(() => {
    const signIn = [...document.querySelectorAll('header a, header button, nav a')].find((el) => el.getClientRects().length && /Anmelden|Login|Connexion|Iniciar|Entrar|Sign/i.test(el.textContent))
    const box = (el) => el && el.getBoundingClientRect()
    const b = box(signIn)
    let parent = signIn?.parentElement, clipper = null
    while (parent && parent !== document.body) { const cs = getComputedStyle(parent); if (cs.overflow !== 'visible' || cs.overflowX !== 'visible') { clipper = parent; break } parent = parent.parentElement }
    const c = box(clipper)
    return { text: signIn?.textContent.trim(), btnRight: Math.round(b?.right), clipRight: Math.round(c?.right), cls: signIn?.className, rowCls: signIn?.parentElement?.className }
  })
  console.log(lang, width, JSON.stringify(r))
  await ctx.close()
}
await browser.close()
