import puppeteer from 'puppeteer-core'
import { CHROME, seedCredentials } from './lib/env.js'
const BASE = 'http://localhost:5176'
const b = await puppeteer.launch({ executablePath: CHROME, headless: true })
const p = await b.newPage()
await p.setViewport({ width: 1359, height: 640 })
await p.goto(BASE + '/admin/sign-in', { waitUntil: 'networkidle2' })
await p.waitForSelector('input[name=email]'); await p.type('input[name=email]', seedCredentials.email())
await p.type('input[name=password]', seedCredentials.password)
await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle2' }).catch(() => {}), p.keyboard.press('Enter')])
await p.goto(BASE + '/admin/website/homepage', { waitUntil: 'networkidle2' })
await new Promise(r => setTimeout(r, 2500))
const dump = () => p.evaluate(() => {
  const body = document.querySelector('aside [class*=inspectorBody]')
  return [...body.querySelectorAll('*')].filter(e => e.style.opacity === '0' || e.style.transform).slice(0, 12).map(e => `${e.tagName}.${String(e.className).slice(0,30)} op=${e.style.opacity} tf=${e.style.transform} text=${e.innerText?.slice(0,30).replace(/\n/g,' ')}`)
})
console.log('before scroll', JSON.stringify(await dump(), null, 1))
await p.evaluate(() => { const b = document.querySelector('aside [class*=inspectorBody]'); b.scrollTop = b.scrollHeight })
await new Promise(r => setTimeout(r, 1500))
console.log('after inner scroll', JSON.stringify(await dump(), null, 1))
await p.screenshot({ path: process.argv[2] })
await b.close()
