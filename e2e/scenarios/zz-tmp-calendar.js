import { approvedAgency, dayFromToday, publishAgreement } from '../lib/agencies.js'
import { completeCandidate } from '../lib/applicants.js'
import { uploadAs } from '../lib/candidates.js'
import { fixture } from '../fixtures/make.js'
import { clickText, signInWithForm } from '../lib/flows.js'
import { jobBody, postJob } from '../lib/recruiters.js'
import { api, date, db, TEST_PASSWORD } from '../lib/testApi.js'

const NONE = { value: null, clause: null }

/** Temporary (2026-12-04): the calendar in the "End placement early" dialog on a short window, the grouped placement notice and the apply card. Deleted after the check. */
export default {
  name: 'ZZ calendar, notice, card',
  viewports: ['D', 'M'],
  async run(ctx) {
    const settle = (ms = 700) => new Promise((resolve) => setTimeout(resolve, ms))
    const expect = (ok, text) => ctx.check(ok, text)
    // Setup copied from P15-07: an agency with a candidate on a running placement.
        const agency = await approvedAgency('ZZCAL')
    await publishAgreement(agency.token)
    const company = (await api('/me', { token: agency.token })).body.company
    const acme = (await api('/agency/clients', { method: 'POST', token: agency.token, body: { name: 'Acme Ports' } })).body
    const terms = (start, end) => ({ clientId: acme.id, showClient: true, startDate: dayFromToday(start), endDate: dayFromToday(end), rate: { amountMinor: 1500, period: 'hour' } })
    const running = await postJob(agency.token, jobBody({ title: 'Packing Cover', agency: terms(0, 30) }))
    const nextJob = await postJob(agency.token, jobBody({ title: 'Night Shift Lead', agency: terms(40, 60) }))
    const contractJob = await postJob(agency.token, jobBody({ title: 'Dock Loader', agency: terms(70, 90) }), { draft: true })
    await uploadAs(agency.token, `/recruiter/jobs/${contractJob.id}/contract`, fixture('agency-agreement.pdf'), 'application/pdf')
    const confirmed = await api(`/recruiter/jobs/${contractJob.id}/contract/rules`, {
      method: 'PUT',
      token: agency.token,
      body: { exclusivity: { value: 'free', clause: null }, noticeDays: { value: 7, clause: 'Either party may end an Assignment by giving seven days of written notice.' }, coolingOffDays: NONE, maxWeeklyHours: NONE },
    })
    expect(confirmed.status === 200, `the job contract's rules are confirmed (${confirmed.status})`)
    await api(`/recruiter/jobs/${contractJob.id}/status`, { method: 'PATCH', token: agency.token, body: { status: 'published' } })

    const candidate = await completeCandidate('ZZCALC', { plus: false })
    const now = date(Date.now())
    await db('subscriptions', 'insertOne', { doc: { userId: { $oid: candidate.id }, planKey: 'plus', status: 'active', retrying: false, currency: 'GBP', amountMinor: 999, cancelAtPeriodEnd: false, source: 'stripe', startedAt: now, createdAt: now, updatedAt: now } })
    const joined = (await api(`/candidate/agencies/${company.id}/join`, { method: 'POST', token: candidate.token })).body
    await api(`/agency/talent/${joined.id}/accept`, { method: 'POST', token: agency.token })
    await api(`/candidate/agencies/memberships/${joined.id}/agree`, { method: 'POST', token: candidate.token, body: { version: 1 } })
    const [entry] = await db('pipelinestages', 'find', { filter: { companyId: { $oid: company.id }, isEntry: true } })
    const [hired] = await db('pipelinestages', 'find', { filter: { companyId: { $oid: company.id }, category: 'hired' } })
    await db('applications', 'insertOne', { doc: { candidateId: { $oid: candidate.id }, jobId: { $oid: running.id }, companyId: { $oid: company.id }, stageId: entry._id, status: 'applied', consentAt: now, appliedAt: now, history: [{ status: 'applied', at: now, actorType: 'candidate' }], createdAt: now, updatedAt: now } })
    const [application] = await db('applications', 'find', { filter: { candidateId: { $oid: candidate.id }, jobId: { $oid: running.id } } })
    const moved = await api(`/recruiter/applications/${application._id.$oid ?? application._id}/stage`, { method: 'PATCH', token: agency.token, body: { stageId: hired._id.$oid ?? hired._id } })
    expect(moved.status === 200, `hired on the running job (${moved.status})`)
    // ---- 1. The calendar of "End early" on the owner's short window ----
    const handle = await ctx.newPage()
    const { page } = handle
    await signInWithForm(page, ctx.webUrl, '/agencies/login', agency.email, TEST_PASSWORD)
    await page.evaluate(() => localStorage.setItem('lwm-pref-theme', 'dark'))
    await page.setViewport(ctx.viewport === 'D' ? { width: 1366, height: 514 } : { width: 375, height: 600 })
    await page.goto(`${ctx.webUrl}/agency/placements?tab=running`, { waitUntil: 'networkidle0' })
    await page.waitForSelector(`[data-placement="${candidate.fullName}"]`)
    await clickText(page, 'End early', `[data-placement="${candidate.fullName}"] button`)
    await page.waitForSelector('[data-date-picker="endDate"]')
    await settle()
    const before = await page.$eval('[data-date-picker="endDate"]', (button) => button.value)
    await page.click('[data-date-picker="endDate"]')
    await page.waitForSelector('[data-date-popover] [data-day]')
    await settle()
    const seen = await page.evaluate(() => {
      const popover = document.querySelector('[data-date-popover]')
      const box = popover.getBoundingClientRect()
      const days = [...popover.querySelectorAll('[data-day]')]
      // A day counts as visible when the element on top at its centre is the day itself.
      const onTop = days.filter((day) => {
        const rect = day.getBoundingClientRect()
        return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === day
      }).length
      return { top: Math.round(box.top), bottom: Math.round(box.bottom), left: Math.round(box.left), right: Math.round(box.right), window: [window.innerWidth, window.innerHeight], days: days.length, onTop, focus: document.activeElement?.dataset.day }
    })
    ctx.check(seen.top >= 8 && seen.bottom <= seen.window[1] - 8 && seen.left >= 8 && seen.right <= seen.window[0] - 8 && seen.days === 42 && seen.onTop === 42 && Boolean(seen.focus), `the whole calendar is inside the window and on top (${JSON.stringify(seen)})`)
    await ctx.screenshot(page, '1-calendar-open')
    // Escape closes the calendar only; the dialog stays.
    await page.keyboard.press('Escape')
    await settle(300)
    ctx.check(!(await page.$('[data-date-popover]')) && Boolean(await page.$('[data-date-picker="endDate"]')), 'Escape closes the calendar and keeps the dialog')
    // Keys pick a day three days later; a click on a day picks it; a click outside closes the calendar.
    await page.click('[data-date-picker="endDate"]')
    await page.waitForSelector('[data-date-popover] [data-day]')
    for (let index = 0; index < 3; index += 1) await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Enter')
    await settle(300)
    const after = await page.$eval('[data-date-picker="endDate"]', (button) => button.value)
    ctx.check(after === dayFromToday(3) && after !== before && !(await page.$('[data-date-popover]')), `three presses of the right arrow and Enter pick ${dayFromToday(3)} (${before} to ${after})`)
    await page.click('[data-date-picker="endDate"]')
    await page.waitForSelector('[data-date-popover] [data-day]')
    await page.click(`[data-date-popover] [data-day="${dayFromToday(5)}"]`)
    await settle(300)
    ctx.check((await page.$eval('[data-date-picker="endDate"]', (button) => button.value)) === dayFromToday(5), 'a click on a day picks it')
    await page.click('[data-date-picker="endDate"]')
    await page.waitForSelector('[data-date-popover]')
    await page.mouse.click(4, 4)
    await settle(400)
    await ctx.screenshot(page, '2-picked')
    await handle.checkOverflow()
    ctx.assertClean(handle.issues, 'agency')

    // ---- 2. The placement notice and the apply card on a job page (the seeded candidate) ----
    const emma = await ctx.newPage()
    await signInWithForm(emma.page, ctx.webUrl, '/sign-in', ctx.seedCredentials.email('emma'), ctx.seedCredentials.password)
    await emma.page.evaluate(() => localStorage.setItem('lwm-pref-theme', 'dark'))
    await emma.page.goto(`${ctx.webUrl}/candidate/applications`, { waitUntil: 'networkidle0' })
    await settle()
    const hrefs = await emma.page.$$eval('main a[href^="/candidate/jobs/"]', (links) => [...new Set(links.map((link) => link.getAttribute('href').split('?')[0]))])
    let locked = null
    for (const href of hrefs.slice(0, 10)) {
      await emma.page.goto(`${ctx.webUrl}${href}`, { waitUntil: 'networkidle0' })
      await settle()
      if (await emma.page.$('[data-lock-banner]')) {
        locked = href
        break
      }
    }
    ctx.check(Boolean(locked), `a job with a placement notice was found (${hrefs.join(', ')})`)
    const read = () =>
      emma.page.$eval('[data-lock-banner]', (banner) => ({
        rules: banner.querySelectorAll('[data-block]').length,
        holds: banner.querySelectorAll('[data-hold]').length,
        clausesOpen: banner.querySelectorAll('details[open]').length,
        clauses: banner.querySelectorAll('details').length,
        height: Math.round(banner.getBoundingClientRect().height),
        text: banner.innerText.replace(/\s+/g, ' ').slice(0, 400),
      }))
    const one = await read()
    ctx.check(one.rules === 1 && one.holds === 1 && one.clausesOpen === one.clauses, `one placement: one rule, one line, its clause open (${JSON.stringify(one)})`)
    await ctx.screenshot(emma.page, '3-notice-one')
    const card = await emma.page.evaluate(() => {
      const report = document.querySelector('aside [data-report="job"]')
      const section = report.closest('section')
      const left = (element) => Math.round(element.getBoundingClientRect().left)
      const actions = [...section.querySelector('h2').nextElementSibling.nextElementSibling.children].map((child) => child.getBoundingClientRect())
      return { padding: getComputedStyle(section).paddingTop, titleLeft: left(section.querySelector('h2')), flagLeft: left(report.querySelector('svg')), gaps: actions.slice(1).map((box, index) => Math.round(box.top - actions[index].bottom)) }
    })
    ctx.check(card.padding === '20px' && card.titleLeft === card.flagLeft && card.gaps.length > 0 && card.gaps.every((gap) => gap === 8), `the apply card is tight and the Report flag lines up with its title (${JSON.stringify(card)})`)
    await (await emma.page.$('aside')).screenshot({ path: `${ctx.runDir}/rail-${ctx.viewport}.png` })

    // Three placements under the same rule plus a second rule: the real answer of the check, with its block repeated
    // (the seed has one placement, so the extra ones are simulated here).
    await emma.page.setRequestInterception(true)
    emma.page.on('request', async (request) => {
      if (!request.url().includes('/candidate/placements/check')) return request.continue()
      const response = await fetch(request.url(), { headers: request.headers() })
      const body = await response.json()
      const [block] = body.blocks
      const later = (days) => new Date(Date.parse(block.freeFrom) + days * 86_400_000).toISOString().slice(0, 10)
      body.blocks = [
        { ...block, placementId: 'a'.repeat(24), freeFrom: later(40) },
        block,
        { ...block, placementId: 'b'.repeat(24), freeFrom: later(12) },
        { ...block, rule: 'exclusivity', value: 'no_other_agency_work', clause: 'The Worker shall not accept work through another agency during an Assignment.', freeFrom: later(40) },
      ]
      body.freeFrom = later(40)
      return request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    })
    await emma.page.reload({ waitUntil: 'networkidle0' })
    await settle()
    const many = await read()
    ctx.check(many.rules === 2 && many.holds === 4 && many.clausesOpen === 0 && many.clauses === 2, `several placements: each rule once, one line per placement, clauses folded (${JSON.stringify(many)})`)
    ctx.note(`notice height: one placement ${one.height}px, four blocks ${many.height}px`)
    await emma.checkOverflow()
    await ctx.screenshot(emma.page, '4-notice-many')
    await emma.page.click('[data-lock-banner] details summary')
    await settle(300)
    await ctx.screenshot(emma.page, '5-notice-clause-open')
  },
}
