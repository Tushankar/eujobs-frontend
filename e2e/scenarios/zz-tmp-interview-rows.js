import { signInWithForm } from '../lib/flows.js'
import { date, db } from '../lib/testApi.js'

/** Temporary (2026-12-04): an application's interviews as rows in the activity modal. Deleted after the check. */
export default {
  name: 'ZZ interview rows',
  viewports: ['D', 'M'],
  async run(ctx) {
    const settle = (ms = 700) => new Promise((resolve) => setTimeout(resolve, ms))
    // The seeded candidate has one booked interview; more are added as real records: cancelled before a time was
    // picked, cancelled after booking (phone), offered (in person) and completed.
    const [booked] = await db('interviews', 'find', { filter: { status: 'confirmed' } })
    ctx.check(Boolean(booked), 'the seed has a booked interview')
    const { _id, ...base } = booked
    const hour = 60 * 60 * 1000
    const startAt = Date.parse(booked.startAt.$date ?? booked.startAt)
    for (const extra of [
      { status: 'cancelled', mode: 'video', startAt: undefined, confirmedAt: undefined },
      { status: 'cancelled', mode: 'phone', minutes: 60, startAt: date(startAt - 30 * hour) },
      { status: 'offered', mode: 'in_person', startAt: undefined, confirmedAt: undefined },
      { status: 'completed', mode: 'link', minutes: 30, startAt: date(startAt - 200 * hour) },
    ]) {
      const doc = { ...base, ...extra }
      for (const key of Object.keys(doc)) if (doc[key] === undefined) delete doc[key]
      await db('interviews', 'insertOne', { doc })
    }

    const handle = await ctx.newPage()
    const { page } = handle
    await signInWithForm(page, ctx.webUrl, '/sign-in', ctx.seedCredentials.email('emma'), ctx.seedCredentials.password)
    for (const theme of ['dark', 'light']) {
      await page.evaluate((value) => localStorage.setItem('lwm-pref-theme', value), theme)
      await page.goto(`${ctx.webUrl}/candidate/applications`, { waitUntil: 'networkidle0' })
      await settle()
      // Open each application's activity until the one with interviews shows.
      const ids = await page.$$eval('[data-application]', (buttons) => buttons.map((button) => button.dataset.application))
      let found = false
      for (const id of ids) {
        await page.click(`[data-application="${id}"]`)
        await page.waitForSelector('[role="dialog"]')
        await settle()
        found = Boolean(await page.$('[data-application-interviews]'))
        if (found) break
        await page.keyboard.press('Escape')
        await settle(400)
      }
      ctx.check(found, 'an application with interviews was found')
      const rows = await page.$$eval('[data-interview-row]', (links) =>
        links.map((link) => ({ status: link.dataset.interviewRow, text: link.innerText.replace(/\s+/g, ' ').trim(), height: Math.round(link.getBoundingClientRect().height), href: link.getAttribute('href') })),
      )
      ctx.note(`${theme}: ${rows.map((row) => `[${row.text}]`).join(' ')}`)
      ctx.check(rows.length === 5 && rows.every((row) => row.href.includes('/candidate/messages/') && row.href.includes('?card=')), `${theme}: five rows, each opening its card (${rows.length})`)
      ctx.check(rows.some((row) => row.status === 'cancelled' && row.text === 'Video call Cancelled'), `${theme}: a cancelled interview without a time reads "Video call" + its badge`)
      await handle.checkOverflow()
      await ctx.screenshot(page, `interviews-${theme}`)
      const list = await page.$('[data-application-interviews]')
      await list.scrollIntoView()
      await settle(300)
      await list.screenshot({ path: `${ctx.runDir}/rows-${theme}-${ctx.viewport}.png` })
      await page.keyboard.press('Escape')
      await settle(400)
    }
    // A row opens the interview in the thread.
    await page.click('[data-application]')
    await page.waitForSelector('[data-interview-row]')
    await page.click('[data-interview-row="confirmed"]')
    await page.waitForFunction(() => location.pathname.startsWith('/candidate/messages/') && location.search.includes('card='))
    ctx.assertClean(handle.issues, 'candidate')
  },
}
