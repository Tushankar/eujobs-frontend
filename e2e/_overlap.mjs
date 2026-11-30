import puppeteer from 'puppeteer-core'
const [code, outDir] = process.argv.slice(2)
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
for (const [name, vp] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 375, height: 812, isMobile: true, hasTouch: true }]]) {
  const page = await browser.newPage()
  await page.setViewport(vp)
  await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' })
  await page.evaluate(() => [...document.querySelectorAll('button[aria-label="Language"]')].find((b) => b.getClientRects().length)?.click())
  await page.waitForSelector(`[role="option"] [lang="${code}"]`, { timeout: 8000 })
  await page.click(`[role="option"] [lang="${code}"]`)
  const seen = new Set()
  const t0 = Date.now()
  while (Date.now() - t0 < 6000) {
    const s = await page.evaluate(() => { const b = [...document.querySelectorAll('[data-public-language-picker]')].find((x) => x.getClientRects().length); return b ? `${b.getAttribute('aria-busy')}:${b.innerText.trim()}` : '-' })
    if (!seen.has(s)) { seen.add(s); console.log(name, `${Date.now() - t0}ms picker`, JSON.stringify(s)) }
    await new Promise((r) => setTimeout(r, 50))
  }
  await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)) } window.scrollTo(0, 0) })
  await new Promise((r) => setTimeout(r, 800))
  const report = await page.evaluate(() => {
    const out = { pageOverflowX: document.documentElement.scrollWidth - window.innerWidth, clipped: [], overlaps: [] }
    const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.opacity !== '0' }
    const leaves = [...document.querySelectorAll('main *, header *, nav *, footer *, section *, aside *')].filter((el) => vis(el) && el.children.length === 0 && el.textContent.trim().length > 1)
    for (const el of leaves) {
      const cs = getComputedStyle(el)
      if ((el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis' && cs.overflow !== 'visible') ) out.clipped.push(el.textContent.trim().slice(0, 50))
      const r = el.getBoundingClientRect()
      if (r.right > window.innerWidth + 1 || r.left < -1) out.clipped.push('OFFSCREEN: ' + el.textContent.trim().slice(0, 50))
    }
    // text boxes from interactive/heading elements that overlap each other
    const boxes = [...document.querySelectorAll('h1,h2,h3,h4,p,a,button,label,li > span')].filter((el) => vis(el) && el.textContent.trim() && !el.closest('[aria-hidden="true"]'))
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j]
      if (a.contains(b) || b.contains(a)) continue
      const p = a.getBoundingClientRect(), q = b.getBoundingClientRect()
      const w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top)
      if (w > 4 && h > 4) {
        const fixedA = getComputedStyle(a.closest('header,nav,[class*=sticky],[class*=Sticky]') ?? document.body).position
        out.overlaps.push(`${a.tagName}"${a.textContent.trim().slice(0, 30)}" × ${b.tagName}"${b.textContent.trim().slice(0, 30)}" (${Math.round(w)}x${Math.round(h)})`)
      }
    }
    out.overlaps = out.overlaps.slice(0, 25)
    out.clipped = [...new Set(out.clipped)].slice(0, 25)
    return out
  })
  console.log(name, JSON.stringify(report, null, 1))
  await page.screenshot({ path: `${outDir}/${code}-${name}.png`, fullPage: true })
  await page.close()
}
await browser.close()
