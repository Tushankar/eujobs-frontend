import { DateTime } from 'luxon'
import { HIRING_ROLES } from '../../config/enums.js'
import { costOf, monthRows, PROVIDERS, usageSettings, utcMonth } from '../../lib/usage.js'
import { AgencyMembership, AgencyPlacement } from '../agencies/agencies.model.js'
import { Application, PipelineStage } from '../applications/applications.model.js'
import { BlogPost } from '../blog/blog.model.js'
import { Company } from '../companies/companies.model.js'
import { Job } from '../jobs/jobs.model.js'
import { Certificate, Course, Enrollment } from '../learning/learning.model.js'
import { MatchResult } from '../matching/matching.model.js'
import { Sector } from '../meta/meta.model.js'
import { ModerationCase } from '../moderation/moderation.model.js'
import { NewsletterSubscriber } from '../newsletter/newsletter.model.js'
import { filteredPayments, payerCountries } from '../payments/payments.admin.js'
import { Payment, Subscription } from '../payments/payments.model.js'
import { isPaid, PAID_PLAN } from '../payments/payments.service.js'
import { Review } from '../reviews/reviews.model.js'
import { User } from '../users/users.model.js'
import { VerificationSubmission } from '../verification/verification.model.js'
import { AuditEvent } from './admin.model.js'
import { eventDto } from './admin.audit.js'
import { demandedSkills, scopeOf } from './admin.metrics.js'
import { effectivePermissions } from './admin.service.js'
import { filteredUsers } from './admin.users.js'

/*
 * Admin › Dashboard (2026-11-30): the whole platform on one page, area by area. Every number is counted from the
 * database for the chosen period (7 days, 30 days, 90 days or 12 months, in the admin's browser time zone) and compared
 * with the period of the same length just before it. A section is only computed and sent when the admin may open the
 * page it summarises (People = users.view, Jobs = jobs.view, the funnel = candidates.view, Revenue = finance.view,
 * Learning = learning.view, AI = ai.view, Trust = moderation.manage, Recent activity = audit.view, Website = content.view).
 * The country filter follows the same subjects as the Overview did; learning, AI and website numbers are platform-wide.
 */

const TOP_ROWS = 5
const TOP_SECTORS = 8
const TOP_SKILLS = 10
const TOP_AI_KINDS = 6
const RECENT_EVENTS = 6
const STARTING_SOON_DAYS = 14
const MATCH_BANDS = [0, 20, 40, 60, 80]

/* ---------- the period and its buckets ---------- */

/** The window ending today (inclusive) in `timeZone`, its buckets, and the window of the same length before it. */
export function dashboardRange(period, timeZone, now = DateTime.now()) {
  const today = now.setZone(timeZone).startOf('day')
  const tomorrow = today.plus({ days: 1 })
  let start
  let step
  if (period === '12m') {
    start = today.startOf('month').minus({ months: 11 })
    step = { months: 1 }
  } else if (period === '90d') {
    start = tomorrow.minus({ days: 91 })
    step = { days: 7 }
  } else {
    start = tomorrow.minus({ days: period === '7d' ? 7 : 30 })
    step = { days: 1 }
  }
  const end = period === '12m' ? today.startOf('month').plus({ months: 1 }) : tomorrow
  const buckets = []
  for (let cursor = start; cursor < end; cursor = cursor.plus(step)) buckets.push({ start: cursor, end: DateTime.min(cursor.plus(step), end) })
  const previousStart = period === '12m' ? start.minus({ months: 12 }) : start.minus(end.diff(start))
  const previous = []
  for (let cursor = previousStart; cursor < start; cursor = cursor.plus(step)) previous.push({ start: cursor, end: DateTime.min(cursor.plus(step), start) })
  return { today, start, end, previousStart, buckets, previous, unit: period === '12m' ? 'month' : period === '90d' ? 'week' : 'day' }
}

const inWindow = (date, from, to) => date && date >= from.toJSDate() && date < to.toJSDate()

/** How many of `dates` fall in each bucket. */
function perBucket(dates, buckets) {
  return buckets.map((bucket) => dates.filter((date) => inWindow(date, bucket.start, bucket.end)).length)
}

/** Sums of `entries` ({ at, amount }) per bucket. */
function sumPerBucket(entries, buckets) {
  return buckets.map((bucket) => entries.filter((entry) => inWindow(entry.at, bucket.start, bucket.end)).reduce((total, entry) => total + entry.amount, 0))
}

/** Local calendar dates ("YYYY-MM-DD", as placements store them) in each bucket. */
function perBucketDays(days, buckets) {
  return buckets.map((bucket) => {
    const from = bucket.start.toISODate()
    const to = bucket.end.toISODate()
    return days.filter((day) => day && day >= from && day < to).length
  })
}

const total = (values) => values.reduce((sum, value) => sum + value, 0)

/** `{ now, previous, values, previousValues }` of one dated series. */
function series(dates, range) {
  const values = perBucket(dates, range.buckets)
  const previousValues = perBucket(dates, range.previous)
  return { now: total(values), previous: total(previousValues), values, previousValues }
}

/* ---------- sections ---------- */

/** The headline numbers and the activity chart's series. */
async function overviewSection(range, scope, { finance }, country) {
  const window = { $gte: range.previousStart.toJSDate(), $lt: range.end.toJSDate() }
  const users = scope.userIds ? { _id: { $in: scope.userIds } } : {}
  const [registered, applications, hires, published, live, activeUsers, payments] = await Promise.all([
    User.find({ role: { $in: ['candidate', ...HIRING_ROLES] }, createdAt: window, ...users }, 'createdAt'),
    Application.find({ appliedAt: window, ...scope.application }, 'appliedAt'),
    Application.find({ history: { $elemMatch: { category: 'hired', at: window } }, ...scope.application }, 'history'),
    Job.find({ publishedAt: window, ...scope.job }, 'publishedAt'),
    Job.countDocuments({ status: 'published', ...scope.job }),
    User.countDocuments({ role: { $in: ['candidate', ...HIRING_ROLES] }, lastLoginAt: { $gte: range.start.toJSDate(), $lt: range.end.toJSDate() }, ...users }),
    finance ? filteredPayments({ status: 'paid', country }) : [],
  ])
  const hiredAt = hires.map((application) => application.history.filter((entry) => entry.category === 'hired').at(-1)?.at)
  const result = {
    activeUsers,
    livePublished: live,
    registrations: series(registered.map((user) => user.createdAt), range),
    applications: series(applications.map((application) => application.appliedAt), range),
    hires: series(hiredAt, range),
    publishedJobs: series(published.map((job) => job.publishedAt), range),
  }
  if (finance) result.revenue = revenueSeries(payments, range)
  return result
}

/** Paid amounts in the period's main currency (the one with the most revenue), with the other currencies listed apart. */
function revenueSeries(payments, range) {
  const entries = payments.filter((row) => row.paidAt).map((row) => ({ at: new Date(row.paidAt), amount: row.amountMinor, currency: row.currency }))
  const current = entries.filter((entry) => inWindow(entry.at, range.start, range.end))
  const byCurrency = new Map()
  for (const entry of current) byCurrency.set(entry.currency, (byCurrency.get(entry.currency) ?? 0) + entry.amount)
  const ranked = [...byCurrency].sort((a, b) => b[1] - a[1])
  const currency = ranked[0]?.[0] ?? entries.at(0)?.currency ?? null
  const own = entries.filter((entry) => entry.currency === currency)
  const values = sumPerBucket(own, range.buckets)
  const previousValues = sumPerBucket(own, range.previous)
  return {
    currency,
    now: total(values),
    previous: total(previousValues),
    values,
    previousValues,
    others: ranked.slice(1).map(([code, amountMinor]) => ({ currency: code, amountMinor })),
  }
}

/** Candidates, recruiters and agencies: new accounts per bucket, totals and candidate profile health. */
async function peopleSection(range, rows) {
  const roles = Object.fromEntries(
    ['candidate', 'recruiter', 'agency'].map((role) => {
      const joined = rows[role].map((row) => row.joinedAt)
      return [role, { total: rows[role].length, active: rows[role].filter((row) => row.status === 'active').length, ...series(joined, range) }]
    }),
  )
  const candidates = rows.candidate
  const count = (test) => candidates.filter(test).length
  return {
    roles,
    profiles: {
      total: candidates.length,
      verified: count((row) => row.verification.state === 'verified'),
      inReview: count((row) => row.verification.state === 'in_review'),
      complete: count((row) => row.completeness === 100),
      plus: count((row) => row.plan === 'plus'),
    },
  }
}

/** Job statuses, published jobs by sector and the most demanded skills; the application funnel with candidates.view. */
async function hiringSection(range, scope, language, { funnel }) {
  const closedWindow = { $gte: range.start.toJSDate(), $lt: range.end.toJSDate() }
  const [statuses, closed, bySector, sectors, skills] = await Promise.all([
    Job.aggregate([{ $match: scope.job }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Job.countDocuments({ closedAt: closedWindow, ...scope.job }),
    Job.aggregate([{ $match: { status: 'published', ...scope.job } }, { $group: { _id: '$sector', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
    Sector.find({}, 'key name'),
    demandedSkills({ status: 'published', ...scope.job }, TOP_SKILLS),
  ])
  const nameOf = new Map(sectors.map((sector) => [sector.key, sector.name?.[language] ?? sector.name?.en ?? sector.key]))
  const status = Object.fromEntries(statuses.map((row) => [row._id, row.count]))
  const result = {
    jobs: { published: status.published ?? 0, paused: status.paused ?? 0, draft: status.draft ?? 0, closedInPeriod: closed },
    sectors: bySector.slice(0, TOP_SECTORS).map((row) => ({ key: row._id ?? null, name: row._id ? (nameOf.get(row._id) ?? row._id) : null, count: row.count })),
    skills,
  }
  if (funnel) result.funnel = await funnelOf(range, scope)
  return result
}

/** Applications sent in the period, by every stage category they have reached (each counted once per category). */
async function funnelOf(range, scope) {
  const applications = await Application.find({ appliedAt: { $gte: range.start.toJSDate(), $lt: range.end.toJSDate() }, ...scope.application }, 'history')
  const categories = PipelineStage.schema.path('category').enumValues
  const reached = Object.fromEntries(categories.map((category) => [category, 0]))
  for (const application of applications) {
    const steps = new Set(['applied', ...application.history.map((entry) => entry.category).filter(Boolean)])
    for (const step of steps) if (step in reached) reached[step] += 1
  }
  return categories.map((category) => ({ category, count: reached[category] }))
}

/** Agency accounts, candidates on their books, live placements, placements started and ended, fill rate and the top agencies. */
async function agenciesSection(range, rows) {
  const agencies = rows.agency
  const ids = agencies.map((row) => row.id)
  const companies = await Company.find({ ownerUserId: { $in: ids } }, 'displayName ownerUserId')
  const companyIds = companies.map((company) => company._id)
  const [members, placements, jobs] = await Promise.all([
    AgencyMembership.aggregate([{ $match: { companyId: { $in: companyIds }, status: 'active' } }, { $group: { _id: '$companyId', count: { $sum: 1 } } }]),
    AgencyPlacement.find({ companyId: { $in: companyIds }, status: 'confirmed' }, 'companyId jobId startDate endDate endedEarlyOn'),
    Job.find({ companyId: { $in: companyIds }, agency: { $exists: true }, status: { $ne: 'draft' } }, 'companyId'),
  ])
  const today = range.today.toISODate()
  const soon = range.today.plus({ days: STARTING_SOON_DAYS }).toISODate()
  const endOf = (placement) => placement.endedEarlyOn ?? placement.endDate ?? null
  const isLive = (placement) => placement.startDate && placement.startDate <= today && (!endOf(placement) || endOf(placement) >= today)
  const ended = placements.map(endOf).filter((day) => day && day < today)
  const started = placements.map((placement) => placement.startDate).filter((day) => day && day <= today)
  const filledJobs = new Set(placements.map((placement) => String(placement.jobId)))
  const onBooksOf = new Map(members.map((row) => [String(row._id), row.count]))
  const perCompany = companies.map((company) => {
    const id = String(company._id)
    const own = placements.filter((placement) => String(placement.companyId) === id)
    const ownJobs = jobs.filter((job) => String(job.companyId) === id)
    return {
      id: String(company.ownerUserId),
      name: company.displayName,
      live: own.filter(isLive).length,
      onBooks: onBooksOf.get(id) ?? 0,
      jobs: ownJobs.length,
      filled: ownJobs.filter((job) => filledJobs.has(String(job._id))).length,
    }
  })
  return {
    accounts: { total: agencies.length, active: agencies.filter((row) => row.status === 'active').length, pendingReview: agencies.filter((row) => row.status === 'pending_review').length },
    onBooks: total(members.map((row) => row.count)),
    live: placements.filter(isLive).length,
    startingSoon: placements.filter((placement) => placement.startDate > today && placement.startDate <= soon).length,
    jobs: jobs.length,
    filledJobs: jobs.filter((job) => filledJobs.has(String(job._id))).length,
    started: { values: perBucketDays(started, range.buckets), previousValues: perBucketDays(started, range.previous) },
    ended: { values: perBucketDays(ended, range.buckets), previousValues: perBucketDays(ended, range.previous) },
    top: perCompany
      .filter((row) => row.live || row.onBooks || row.jobs)
      .sort((a, b) => b.live - a.live || b.onBooks - a.onBooks || a.name.localeCompare(b.name))
      .slice(0, TOP_ROWS),
  }
}

/** Revenue by source and per month (last 12), subscribers, billing interval, cancellations and failed payments. */
async function revenueSection(range, country, timeZone, currency) {
  const [paid, failed, subscriptions] = await Promise.all([
    filteredPayments({ status: 'paid', country }),
    // A failed renewal has no paidAt: it counts on the day it was recorded.
    Payment.find({ status: 'failed', kind: 'subscription', createdAt: { $gte: range.start.toJSDate(), $lt: range.end.toJSDate() } }, 'userId'),
    Subscription.find(),
  ])
  const active = subscriptions.filter(isPaid)
  const countries = country ? await payerCountries([...active.map((subscription) => subscription.userId), ...failed.map((payment) => payment.userId)].filter(Boolean)) : null
  const inCountry = (userId) => !country || countries.get(String(userId)) === country
  const scoped = active.filter((subscription) => inCountry(subscription.userId))
  const roleOfPlan = Object.fromEntries(Object.entries(PAID_PLAN).map(([role, plan]) => [plan, role]))
  const inPeriod = (row) => row.paidAt && inWindow(new Date(row.paidAt), range.start, range.end)
  const own = paid.filter((row) => row.currency === currency)
  const sourceOf = (row) => (row.kind === 'course' ? 'courses' : (row.payerRole ?? 'candidate'))
  const sources = ['recruiter', 'candidate', 'agency', 'courses'].map((source) => ({
    source,
    amountMinor: own.filter((row) => inPeriod(row) && sourceOf(row) === source).reduce((sum, row) => sum + row.amountMinor, 0),
  }))
  // The last 12 calendar months, whatever the period, in the main currency.
  const thisMonth = DateTime.now().setZone(timeZone).startOf('month')
  const months = Array.from({ length: 12 }, (_, index) => {
    const start = thisMonth.minus({ months: 11 - index })
    return { start, end: start.plus({ months: 1 }) }
  })
  const monthly = sumPerBucket(own.filter((row) => row.paidAt).map((row) => ({ at: new Date(row.paidAt), amount: row.amountMinor })), months)
  const mrr = scoped
    .filter((subscription) => subscription.currency === currency)
    .reduce((sum, subscription) => sum + (subscription.interval === 'year' ? Math.round(subscription.amountMinor / 12) : subscription.amountMinor), 0)
  const failedInPeriod = failed.filter((payment) => inCountry(payment.userId))
  return {
    currency,
    mrr,
    sources,
    months: months.map((month, index) => ({ start: month.start.toISODate(), amountMinor: monthly[index] })),
    subscribers: {
      total: scoped.length,
      ...Object.fromEntries(Object.keys(PAID_PLAN).map((role) => [role, scoped.filter((subscription) => roleOfPlan[subscription.planKey] === role).length])),
      yearly: scoped.filter((subscription) => subscription.interval === 'year').length,
      cancelling: scoped.filter((subscription) => subscription.cancelAtPeriodEnd).length,
    },
    failedPayments: failedInPeriod.length,
  }
}

/** Enrolments and certificates per bucket, and the courses most enrolled in during the period. */
async function learningSection(range) {
  const window = { $gte: range.previousStart.toJSDate(), $lt: range.end.toJSDate() }
  const [enrollments, certificates] = await Promise.all([
    Enrollment.find({ enrolledAt: window }, 'courseId enrolledAt completedAt'),
    Certificate.find({ issuedAt: window }, 'issuedAt'),
  ])
  const current = enrollments.filter((enrollment) => inWindow(enrollment.enrolledAt, range.start, range.end))
  const perCourse = new Map()
  for (const enrollment of current) {
    const row = perCourse.get(String(enrollment.courseId)) ?? { enrolled: 0, completed: 0 }
    row.enrolled += 1
    if (enrollment.completedAt) row.completed += 1
    perCourse.set(String(enrollment.courseId), row)
  }
  const top = [...perCourse].sort((a, b) => b[1].enrolled - a[1].enrolled).slice(0, TOP_ROWS)
  const courses = await Course.find({ _id: { $in: top.map(([id]) => id) } }, 'title')
  const titleOf = new Map(courses.map((course) => [String(course._id), course.title]))
  return {
    enrollments: series(enrollments.map((enrollment) => enrollment.enrolledAt), range),
    certificates: series(certificates.map((certificate) => certificate.issuedAt), range),
    top: top.map(([id, row]) => ({ id, title: titleOf.get(id) ?? null, ...row })),
  }
}

/** This month's AI spend against each provider's budget, spend by feature, and the match scores of the period's applications. */
async function aiSection(range, scope) {
  const month = utcMonth()
  const [settings, rows, applications] = await Promise.all([
    usageSettings(),
    monthRows(month, ['provider', 'model', 'kind']),
    Application.find({ appliedAt: { $gte: range.start.toJSDate(), $lt: range.end.toJSDate() }, ...scope.application }, 'jobId candidateId'),
  ])
  const priced = rows.map((row) => ({ ...row, cost: costOf(row, settings.prices) }))
  const providers = PROVIDERS.map((provider) => {
    const own = priced.filter((row) => row.provider === provider)
    const spend = own.reduce((sum, row) => sum + (row.cost ?? 0), 0)
    return { provider, spend, budget: settings.budgets[provider] ?? null, calls: own.reduce((sum, row) => sum + row.calls, 0) }
  })
  // By cost, then by calls (a model without a price still shows how much it is used).
  const byKind = new Map()
  for (const row of priced) {
    const entry = byKind.get(row.kind) ?? { kind: row.kind, provider: row.provider, cost: 0, calls: 0 }
    entry.cost += row.cost ?? 0
    entry.calls += row.calls
    byKind.set(row.kind, entry)
  }
  const kinds = [...byKind.values()]
    .filter((entry) => entry.kind && entry.calls > 0)
    .sort((a, b) => b.cost - a.cost || b.calls - a.calls)
    .slice(0, TOP_AI_KINDS)
  const results = applications.length
    ? await MatchResult.find({ jobId: { $in: applications.map((application) => application.jobId) }, candidateId: { $in: applications.map((application) => application.candidateId) } }, 'jobId candidateId score')
    : []
  const applied = new Set(applications.map((application) => `${application.jobId}:${application.candidateId}`))
  const scores = results.filter((result) => applied.has(`${result.jobId}:${result.candidateId}`)).map((result) => result.score)
  return {
    month,
    providers,
    kinds,
    match: {
      scored: scores.length,
      average: scores.length ? Math.round(total(scores) / scores.length) : null,
      bands: MATCH_BANDS.map((from, index) => ({ from, to: MATCH_BANDS[index + 1] ?? 100, count: scores.filter((score) => score >= from && (index === MATCH_BANDS.length - 1 ? score <= 100 : score < MATCH_BANDS[index + 1])).length })),
    },
  }
}

/** What waits for an admin: account reviews, verification checks, open reports and reviews to approve (with the oldest). */
async function trustSection(scope, rows) {
  const pending = [...rows.recruiter, ...rows.agency].filter((row) => row.status === 'pending_review')
  const [checks, oldestCheck, cases, oldestCase, reviews, oldestReview] = await Promise.all([
    VerificationSubmission.countDocuments({ status: 'in_review', resetAt: null, ...scope.user }),
    VerificationSubmission.findOne({ status: 'in_review', resetAt: null, ...scope.user }, 'submittedAt').sort({ submittedAt: 1 }),
    ModerationCase.aggregate([{ $match: { status: 'open' } }, { $group: { _id: '$targetType', count: { $sum: 1 } } }]),
    ModerationCase.findOne({ status: 'open' }, 'createdAt').sort({ createdAt: 1 }),
    Review.countDocuments({ status: 'pending' }),
    Review.findOne({ status: 'pending' }, 'createdAt').sort({ createdAt: 1 }),
  ])
  return {
    accountReviews: { total: pending.length, recruiter: pending.filter((row) => rows.recruiter.includes(row)).length, agency: pending.filter((row) => rows.agency.includes(row)).length },
    checks: { total: checks, oldest: oldestCheck?.submittedAt ?? null },
    reports: { total: total(cases.map((row) => row.count)), byType: Object.fromEntries(cases.map((row) => [row._id, row.count])), oldest: oldestCase?.createdAt ?? null },
    reviews: { total: reviews, oldest: oldestReview?.createdAt ?? null },
  }
}

/** Newsletter subscribers and blog posts. */
async function websiteSection(range) {
  const window = { $gte: range.start.toJSDate(), $lt: range.end.toJSDate() }
  const [confirmed, pending, confirmedInPeriod, unsubscribedInPeriod, published, publishedInPeriod] = await Promise.all([
    NewsletterSubscriber.countDocuments({ status: 'confirmed' }),
    NewsletterSubscriber.countDocuments({ status: 'pending' }),
    NewsletterSubscriber.countDocuments({ confirmedAt: window }),
    NewsletterSubscriber.countDocuments({ unsubscribedAt: window }),
    BlogPost.countDocuments({ status: 'published' }),
    BlogPost.countDocuments({ status: 'published', publishedAt: window }),
  ])
  return { subscribers: { confirmed, pending, confirmedInPeriod, unsubscribedInPeriod }, posts: { published, publishedInPeriod } }
}

/* ---------- the page ---------- */

/** GET /admin/dashboard?period&tz&country */
export async function dashboard(admin, { period, tz, country }) {
  const range = dashboardRange(period, tz)
  const can = await effectivePermissions(admin)
  const scope = await scopeOf(country)
  const finance = can.has('finance.view')
  const needRows = can.has('users.view') || can.has('moderation.manage')
  const [candidate, recruiter, agency] = needRows
    ? await Promise.all(['candidate', 'recruiter', 'agency'].map((role) => filteredUsers({ role, country })))
    : [[], [], []]
  const rows = { candidate, recruiter, agency }
  const overview = await overviewSection(range, scope, { finance }, country)
  const language = admin.language ?? 'en'
  const [people, hiring, agencies, revenue, learning, ai, trust, recent, website] = await Promise.all([
    can.has('users.view') ? peopleSection(range, rows) : null,
    can.has('jobs.view') ? hiringSection(range, scope, language, { funnel: can.has('candidates.view') }) : null,
    can.has('users.view') ? agenciesSection(range, rows) : null,
    finance ? revenueSection(range, country, tz, overview.revenue?.currency ?? null) : null,
    can.has('learning.view') ? learningSection(range) : null,
    can.has('ai.view') ? aiSection(range, scope) : null,
    can.has('moderation.manage') ? trustSection(scope, rows) : null,
    can.has('audit.view') ? AuditEvent.find().sort({ at: -1, _id: -1 }).limit(RECENT_EVENTS) : null,
    can.has('content.view') ? websiteSection(range) : null,
  ])
  return {
    period,
    timeZone: tz,
    unit: range.unit,
    start: range.start.toISODate(),
    end: range.end.minus({ days: 1 }).toISODate(),
    buckets: range.buckets.map((bucket) => bucket.start.toISODate()),
    overview,
    people,
    hiring,
    agencies,
    revenue,
    learning,
    ai,
    trust,
    recent: recent?.map(eventDto) ?? null,
    website,
  }
}
