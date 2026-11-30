import puppeteer from 'puppeteer-core'
const [code, outDir, key] = process.argv.slice(2)
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
for (const [name, vp] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 375, height: 812, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }]]) {
  const ctx = await browser.createBrowserContext()
  const page = await ctx.newPage()
  await page.setViewport(vp)
  await page.evaluateOnNewDocument((k, c) => localStorage.setItem(k, c), key, code)
  await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' })
  await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 150)) } window.scrollTo(0, 0) })
  await new Promise((r) => setTimeout(r, 1000))
  const report = await page.evaluate(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.opacity !== '0' }
    const clipped = [], overlaps = []
    for (const el of document.querySelectorAll('body *')) {
      if (!vis(el) || el.children.length || el.textContent.trim().length < 2) continue
      const r = el.getBoundingClientRect()
      if (r.right > window.innerWidth + 1) clipped.push('OFFSCREEN ' + el.textContent.trim().slice(0, 40))
      const cs = getComputedStyle(el)
      if (el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible' && cs.textOverflow !== 'ellipsis') clipped.push('CUT ' + el.textContent.trim().slice(0, 40))
    }
    const boxes = [...document.querySelectorAll('h1,h2,h3,h4,p,a,button,label,span')].filter((el) => vis(el) && el.children.length === 0 && el.textContent.trim() && getComputedStyle(el).position !== 'absolute')
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j]
      if (a.contains(b) || b.contains(a)) continue
      const p = a.getBoundingClientRect(), q = b.getBoundingClientRect()
      const w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top)
      if (w > 3 && h > 3) overlaps.push(`"${a.textContent.trim().slice(0, 30)}" × "${b.textContent.trim().slice(0, 30)}" at y=${Math.round(p.top + scrollY)}`)
    }
    return { lang: document.documentElement.lang, overflowX: document.documentElement.scrollWidth - innerWidth, height: document.body.scrollHeight, clipped: [...new Set(clipped)].slice(0, 20), overlaps: overlaps.slice(0, 30) }
  })
  console.log(name, JSON.stringify(report, null, 1))
  const H = vp.height
  for (let y = 0, i = 0; y < report.height; y += H * 1.5, i++) {
    await page.screenshot({ path: `${outDir}/${code}-${name}-${String(i).padStart(2, '0')}.png`, clip: { x: 0, y, width: vp.width, height: Math.min(H * 1.5, report.height - y) }, captureBeyondViewport: true })
  }
  await ctx.close()
}
await browser.close()
