import { createRequire } from 'node:module'
import { join } from 'node:path'
import { openAsAdmin, systemRole } from '../lib/admins.js'
import { responseTo } from '../lib/flows.js'
import { SERVER_DIR } from '../lib/env.js'
import { ownerToken } from '../lib/recruiters.js'
import { api, db, uniqueEmail } from '../lib/testApi.js'

const { DateTime } = createRequire(join(SERVER_DIR, 'package.json'))('luxon')
const ZONE = 'Europe/Madrid'
const PERIODS = ['this_week', 'last_week', 'last_month']
const oid = (row) => row._id.$oid ?? row._id
const idOf = (value) => value?.$oid ?? value
const when = (value) => new Date(value?.$date ?? value)

/** The period's buckets in ZONE (Monday weeks; last month = its ISO weeks clipped to the month), as the server defines them. */
function buckets(period, now = DateTime.now().setZone(ZONE)) {
  if (period === 'last_month') {
    const start = now.startOf('month').minus({ months: 1 })
    const end = start.plus({ months: 1 })
    const list = []
    for (let cursor = start; cursor < end; ) {
      const next = DateTime.min(cursor.startOf('week').plus({ weeks: 1 }), end)
      list.push([cursor, next])
      cursor = next
    }
    return list
  }
  const start = now.startOf('week').minus({ weeks: period === 'last_week' ? 1 : 0 })
  return Array.from({ length: 7 }, (_, day) => [start.plus({ days: day }), start.plus({ days: day + 1 })])
}

const countIn = (dates, [from, to]) => dates.filter((date) => date >= from.toJSDate() && date < to.toJSDate()).length

/** 2026-11-30: the Dashboard's window for '7d' or '30d' in ZONE: the days up to today, today included. */
function dashboardWindow(period, now = DateTime.now().setZone(ZONE)) {
  const end = now.startOf('day').plus({ days: 1 })
  return [end.minus({ days: period === '7d' ? 7 : 30 }), end]
}

/** The Dashboard's period numbers from the test database (no app code): registrations, jobs published, applications, hires. */
async function expectedDashboard(country, period) {
  const [users, profiles, companies, jobs, applications] = await Promise.all(
    ['users', 'candidateprofiles', 'companies', 'jobs', 'applications'].map((name) => db(name, 'find', { filter: {} })),
  )
  const profileCountry = new Map(profiles.map((profile) => [idOf(profile.userId), profile.location?.countryCode]))
  const companyCountry = new Map(companies.map((company) => [idOf(company.ownerUserId), company.location?.countryCode]))
  const countryOf = (user) => (user.role === 'candidate' ? profileCountry.get(oid(user)) : companyCountry.get(oid(user)))
  const scopedJobs = jobs.filter((job) => !country || job.country === country)
  const jobIds = new Set(scopedJobs.map(oid))
  const scopedApplications = applications.filter((application) => !country || jobIds.has(idOf(application.jobId)))
  const window = dashboardWindow(period)
  const inWindow = (value) => value && countIn([when(value)], window) === 1
  const lastHired = (application) => (application.history ?? []).filter((entry) => entry.category === 'hired').at(-1)?.at
  return {
    registrations: users.filter((user) => ['candidate', 'recruiter', 'agency'].includes(user.role) && (!country || countryOf(user) === country) && inWindow(user.createdAt)).length,
    publishedJobs: scopedJobs.filter((job) => inWindow(job.publishedAt)).length,
    applications: scopedApplications.filter((application) => inWindow(application.appliedAt)).length,
    hires: scopedApplications.filter((application) => inWindow(lastHired(application))).length,
  }
}

/** Independent numbers from the test database (no app code), for all countries or one. */
async function expected(country) {
  const [users, profiles, companies, jobs, applications, enrollments, certificates, results, shortlist, conversations] = await Promise.all(
    ['users', 'candidateprofiles', 'companies', 'jobs', 'applications', 'enrollments', 'certificates', 'matchresults', 'shortlistentries', 'conversations'].map((name) =>
      db(name, 'find', { filter: {} }),
    ),
  )
  const profileCountry = new Map(profiles.map((profile) => [idOf(profile.userId), profile.location?.countryCode]))
  const companyCountry = new Map(companies.map((company) => [idOf(company.ownerUserId), company.location?.countryCode]))
  const countryOf = (user) => (user.role === 'candidate' ? profileCountry.get(oid(user)) : companyCountry.get(oid(user)))
  const people = users.filter((user) => ['candidate', 'recruiter'].includes(user.role) && (!country || countryOf(user) === country))
  const scopedJobs = jobs.filter((job) => !country || job.country === country)
  const jobIds = new Set(scopedJobs.map(oid))
  const published = scopedJobs.filter((job) => job.status === 'published')
  const live = applications.filter((application) => application.status !== 'withdrawn' && jobIds.has(idOf(application.jobId)))
  const means = published
    .map((job) => results.filter((result) => idOf(result.jobId) === oid(job)).map((result) => result.score).sort((a, b) => b - a).slice(0, 5))
    .filter((scores) => scores.length)
    .map((scores) => scores.reduce((sum, score) => sum + score, 0) / scores.length)
  const userIds = new Set(people.map(oid))
  const companyIds = new Set(companies.filter((company) => !country || company.location?.countryCode === country).map(oid))
  const listed = new Set(shortlist.map((entry) => `${idOf(entry.companyId)}:${idOf(entry.candidateId)}`))
  return {
    kpis: {
      candidateRegistrations: people.filter((user) => user.role === 'candidate').length,
      activeUsers: people.filter((user) => user.status === 'active').length,
      publishedJobs: published.length,
      applications: live.length,
      courseEnrollments: enrollments.filter((row) => !country || userIds.has(idOf(row.userId))).length,
      courseBadges: certificates.filter((row) => row.status === 'valid' && (!country || userIds.has(idOf(row.userId)))).length,
      averageRoleMatch: means.length ? `${Math.round(means.reduce((sum, mean) => sum + mean, 0) / means.length)}%` : '—',
    },
    roles: published.length,
    analytics: {
      shortlistConversion: live.length ? `${Math.round((live.filter((application) => listed.has(`${idOf(application.companyId)}:${idOf(application.candidateId)}`)).length / live.length) * 100)}%` : '—',
      recruiterAccounts: people.filter((user) => user.role === 'recruiter').length,
      companyRegistrations: companyIds.size,
      reviewedOutreach: conversations.filter((item) => item.startedBy === 'recruiter' && companyIds.has(idOf(item.companyId))).length,
    },
    series: Object.fromEntries(
      PERIODS.map((period) => [
        period,
        buckets(period).map((bucket) => [
          countIn(people.map((user) => when(user.createdAt)), bucket),
          countIn(applications.filter((application) => jobIds.has(idOf(application.jobId))).map((application) => when(application.appliedAt)), bucket),
        ]),
      ]),
    ),
  }
}

const dashboardKpi = (page, key) => page.$eval(`[data-kpi="${key}"] > p:nth-child(2)`, (element) => element.textContent.trim())
const waitForDashboardKpi = (page, key, text) =>
  page.waitForFunction((k, wanted) => document.querySelector(`[data-kpi="${k}"] > p:nth-child(2)`)?.textContent.trim() === wanted, { timeout: 15_000 }, key, text)
const kpiText = (page, key) => page.$eval(`[data-kpi="${key}"] section > p span`, (element) => element.textContent.trim())
const waitForKpi = (page, key, text) =>
  page.waitForFunction((k, wanted) => document.querySelector(`[data-kpi="${k}"] section > p span`)?.textContent.trim() === wanted, { timeout: 15_000 }, key, text)

/** The numbers a chart shows, from its accessible description ("Mon: 2 registrations, 1 applications; …"). */
async function chartPairs(page) {
  const label = await page.$eval('[data-activity-chart] [aria-label], [data-activity-chart][aria-label]', (element) => element.getAttribute('aria-label'))
  return [...label.matchAll(/(\d+) registrations, (\d+) applications/g)].map((match) => [Number(match[1]), Number(match[2])])
}

/**
 * P10-05 (§3.15, OQ-5, M-170 … M-177, M-138): the first admin page is the Dashboard (2026-11-30, it replaced the
 * Overview): its period numbers (registrations, jobs published, applications, hires) equal independent counts from
 * /_test/db over 30 and 7 days, for all countries and for GB; the owner sees every section. Analytics: every card and
 * the chart for this week and last month equal independent counts, with the country filter.
 */
export default {
  name: 'P10-05 Dashboard and Analytics',
  viewports: ['D', 'M'],
  async run(ctx) {
    // Recent platform activity names an invited admin's email: a long one (no break opportunity) must wrap inside the
    // card, not widen the page at 375 px (the overflow P10-05 M showed in 11c and task 9). Admins are not in the KPIs.
    const owner = await ownerToken()
    const longEmail = uniqueEmail(`recentactivity${ctx.viewport.toLowerCase()}`.repeat(2))
    const invited = await api('/admin/invitations', { method: 'POST', token: owner, body: { email: longEmail, fullName: 'Long Address', roleId: (await systemRole('Staff', owner)).id } })
    ctx.check(invited.status === 201, `invited an admin with a long email (${invited.status})`)

    const handle = await ctx.newPage()
    const { page } = handle
    await page.emulateTimezone(ZONE)
    await openAsAdmin(ctx, handle, ctx.seedCredentials.email(null), '/admin', ctx.seedCredentials.password)
    await page.waitForSelector('[data-recent-event="access.admin_invited"]')
    ctx.check(await page.$$eval('[data-recent-event]', (rows, email) => rows.some((row) => row.textContent.includes(email)), longEmail), 'Recent activity shows the long email')
    await handle.checkOverflow()

    // 2026-11-30: the Dashboard replaced the Overview. Each period number equals an independent count, for all
    // countries and for GB, over 30 and 7 days; the sections the owner may open are all there.
    ctx.check((await page.$eval('h1', (element) => element.textContent)).includes('Dashboard'), 'the first admin page is the Dashboard')
    const sections = await page.$$eval('[data-dashboard-section]', (elements) => elements.map((element) => element.id))
    ctx.check(JSON.stringify(sections) === JSON.stringify(['people', 'hiring', 'agencies', 'revenue', 'learning', 'ai', 'trust']), `the owner sees every section (${sections.join(', ')})`)
    for (const country of ['', 'GB']) {
      for (const period of ['30d', '7d']) {
        const loaded = responseTo(page, ['/api/v1/admin/dashboard?', `period=${period}`, ...(country ? [`country=${country}`] : [])])
        await page.goto(`${ctx.webUrl}/admin?period=${period}${country ? `&country=${country}` : ''}`, { waitUntil: 'networkidle0' })
        await loaded.catch(() => {})
        const want = await expectedDashboard(country, period)
        for (const [key, value] of Object.entries(want)) {
          const text = new Intl.NumberFormat('en-IE').format(value)
          await waitForDashboardKpi(page, key, text).catch(async () => ctx.check(false, `dashboard ${country || 'all'} ${period} ${key}: ${await dashboardKpi(page, key)} ≠ ${text}`))
        }
      }
      await handle.checkOverflow()
      await ctx.screenshot(page, `1-dashboard-${country || 'all'}`)
    }

    // The headline chart switches metric (Revenue needs finance.view, which the owner has).
    await page.click('[data-metric="revenue"]')
    await page.waitForSelector('[data-metric="revenue"][aria-pressed="true"]')
    await ctx.screenshot(page, '2-dashboard-revenue')

    // Analytics: the four cards and the chart, then a country.
    for (const country of ['', 'DE']) {
      const want = await expected(country)
      await page.goto(`${ctx.webUrl}/admin/analytics${country ? `?country=${country}` : ''}`, { waitUntil: 'networkidle0' })
      for (const [key, value] of Object.entries(want.analytics)) {
        const text = typeof value === 'number' ? String(value) : value
        await waitForKpi(page, key, text).catch(async () => ctx.check(false, `analytics ${country || 'all'} ${key}: ${await kpiText(page, key)} ≠ ${text}`))
      }
      await page.waitForSelector('[data-activity-chart="this_week"]')
      const shown = await chartPairs(page)
      ctx.check(JSON.stringify(shown) === JSON.stringify(want.series.this_week), `analytics ${country || 'all'} this week: ${JSON.stringify(shown)}`)
      await handle.checkOverflow()
      await ctx.screenshot(page, `3-analytics-${country || 'all'}`)
    }
    await page.goto(`${ctx.webUrl}/admin/analytics?view=line&period=last_month`, { waitUntil: 'networkidle0' })
    await page.waitForSelector('[data-activity-chart="last_month"] svg')
    ctx.check(JSON.stringify(await chartPairs(page)) === JSON.stringify(all.series.last_month), 'analytics last month, line view')
    await ctx.screenshot(page, '4-analytics-line-month')
    ctx.assertClean(handle.issues, 'overview and analytics')
  },
}
