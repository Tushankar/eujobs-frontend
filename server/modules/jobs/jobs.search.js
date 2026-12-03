import { HIRING_ROLES } from '../../config/enums.js'
import { AppError } from '../../lib/errors.js'
import { t } from '../../lib/i18n.js'
import { paginate, rowCache } from '../../lib/pages.js'
import { matchesKeywords, searchText, skillOverlap, skillSet } from '../../lib/skills.js'
import { versionedCache } from '../../lib/writeVersions.js'
import { AgencyClient, AgencyMembership, AgencyPlacement } from '../agencies/agencies.model.js'
import { checkWith, targetOf } from '../agencies/lock.js'
import { Application } from '../applications/applications.model.js'
import { CandidateProfile } from '../candidates/candidates.model.js'
import { Company } from '../companies/companies.model.js'
import { logoUrls, publicCompanyDto } from '../companies/companies.service.js'
import { ProfileView } from '../discovery/discovery.model.js'
import { relevantPair, resultsBy } from '../matching/matching.service.js'
import { Country } from '../meta/meta.model.js'
import { sectorNames } from '../meta/sectors.service.js'
import { planState } from '../payments/payments.service.js'
import { User } from '../users/users.model.js'
import { Job, SavedJob } from './jobs.model.js'
import { agencyDto, jobFieldsDto } from './jobs.service.js'

/*
 * Candidate job browsing (§3.8, M-043, M-044, M-052, M-053 with U8, M-137, OD2, U25, P4-Q4). The header
 * country picks the view; every candidate sees the skill-overlap label (M-050). Plus candidates with matching consent
 * also see the score and label (C6) and get For you and Recommended ranked by score.
 */
const DAY_MS = 24 * 60 * 60 * 1000
// Phase 6 (owner 2026-11-23): For you lifts jobs of agencies the candidate is on the books of by this many score points (one skill unscored).
const AGENCY_LIFT = 5
// 2026-11-24: and jobs in the candidate's preferred sectors, by the same.
const SECTOR_LIFT = 5

// perf 2026-11-24: read on every job list, so cached until any User write (approval, suspension, company link) or 30 s.
const visibleIds = versionedCache({ models: ['User'], ttlMs: 30_000 })

/** M-044: companies whose recruiter is approved and not suspended (a copy: callers' filters own their arrays). */
async function visibleCompanyIds() {
  return [...(await visibleIds.get('all', () => User.distinct('companyId', { role: { $in: HIRING_ROLES }, status: 'active', companyId: { $ne: null } }).exec()))]
}

/** Published, not restricted (M-167), from an approved recruiter. */
export async function visibleFilter() {
  return { status: 'published', 'restricted.at': null, companyId: { $in: await visibleCompanyIds() } }
}

/**
 * OD2: the Remote view lists remote jobs; a country view lists the on-site and hybrid jobs located there. Worldwide
 * (owner 2026-11-16) lists every visible job.
 */
export const viewFilter = (country) => {
  if (country === 'WORLDWIDE') return {}
  return country === 'REMOTE' ? { country: 'REMOTE' } : { country, workPreference: { $in: ['on_site', 'hybrid'] } }
}
/** Views whose jobs pay in different currencies (owner 2026-11-16): no single view currency, no minimum salary. */
const MIXED_CURRENCIES = ['WORLDWIDE', 'REMOTE']

/** A candidate browses Worldwide until they pick Remote or a country (owner 2026-11-16); others use their picker. */
export const viewOf = (user) => (user.role === 'candidate' && user.jobsWorldwide !== false ? 'WORLDWIDE' : user.pickerCountry ?? 'REMOTE')

/** U25: a monthly salary counts ×12; P4-Q4: the top end of the range (the minimum when there is no maximum). */
const annualTop = (salary) => {
  const amount = salary?.max ?? salary?.min
  return amount == null ? null : amount * (salary.period === 'month' ? 12 : 1)
}

/** 2026-11-20: the job type filter; "agency" is every agency job, the others its employment type. */
export const isJobType = (job, type) => (type === 'agency' ? Boolean(job.agency) : job.employmentType === type)

/** 2026-11-20: the clients of these jobs' agency terms, by id. */
export async function agencyClients(jobs) {
  const ids = jobs.map((job) => job.agency?.clientId).filter(Boolean)
  return new Map(ids.length ? (await AgencyClient.find({ _id: { $in: ids } }, 'name nameKey linkedCompanyId')).map((client) => [String(client._id), client]) : [])
}

/** An agency job's terms with the client's name, or null where the agency keeps the client confidential. */
export function agencyCard(job, clients) {
  const fields = agencyDto(job.agency)
  if (!fields) return null
  const client = job.agency.showClient && clients.get(String(job.agency.clientId))
  return { ...fields, client: client ? { name: client.name } : null }
}

/**
 * Everything a card needs for these jobs and this candidate: companies, logos, profile skills, saved ids. The queries
 * that do not depend on each other run together (perf 2026-11-24); `cards: false` skips what only cards and For you's
 * order read (logos, verified owners, saved ids, memberships) for callers that only count.
 */
async function cardContext(user, jobs, { cards = true, memberships: withMemberships = cards } = {}) {
  const jobIds = jobs.map((job) => job._id)
  const agencyIds = [...new Set(jobs.filter((job) => job.agency).map((job) => String(job.companyId)))]
  const [{ companies, logos, activeOwners }, profile, saved, applied, clients, memberships, placements, { scored, results }] = await Promise.all([
    Company.find({ _id: { $in: [...new Set(jobs.map((job) => String(job.companyId)))] } }).then(async (companies) => {
      if (!cards) return { companies }
      const [logos, owners] = await Promise.all([
        logoUrls(companies, user._id),
        // Owner decision P10-Q8: "Verified company" while the company is approved and its recruiter is active (not suspended).
        User.find({ _id: { $in: companies.map((company) => company.ownerUserId) }, status: 'active' }, '_id'),
      ])
      return { companies, logos, activeOwners: new Set(owners.map((owner) => String(owner._id))) }
    }),
    CandidateProfile.findOne({ userId: user._id }, 'skills preferredSectors'),
    cards ? SavedJob.find({ candidateId: user._id, jobId: { $in: jobIds } }, 'jobId').then((entries) => new Set(entries.map((entry) => String(entry.jobId)))) : new Set(),
    Application.find({ candidateId: user._id, jobId: { $in: jobIds }, status: { $ne: 'withdrawn' } }, 'jobId status').then(
      (applications) => new Map(applications.map((application) => [String(application.jobId), { id: String(application._id), status: application.status }])),
    ),
    // 2026-11-20: agency jobs: the client, the candidate's membership with the agency and the placement rule check.
    agencyClients(jobs),
    withMemberships && agencyIds.length
      ? AgencyMembership.find({ candidateId: user._id, companyId: { $in: agencyIds } }, 'companyId status').then((entries) => new Map(entries.map((entry) => [String(entry.companyId), { id: String(entry._id), status: entry.status }])))
      : new Map(),
    AgencyPlacement.find({ candidateId: user._id, status: 'confirmed' }),
    (async () => {
      const scored = user.privacy?.matchingConsent && (await planState(user._id)).entitlements.includes('ai')
      return { scored, results: scored ? await resultsBy({ candidateId: user._id }, jobIds) : new Map() }
    })(),
  ])
  const byId = new Map(companies.map((company) => [String(company._id), company]))
  const verified = (company) => Boolean(company.verifiedAt) && activeOwners.has(String(company.ownerUserId))
  const lockOf = (job) => {
    if (!placements.length) return null
    const result = checkWith(placements, targetOf(job, clients.get(String(job.agency?.clientId)), byId.get(String(job.companyId))))
    return result.allowed ? null : { freeFrom: result.freeFrom }
  }
  const skills = profile?.skills ?? []
  // perf 2026-11-24: the sorts compare each job many times, so its overlap is worked out once (one skill set for all).
  const listed = skillSet(skills)
  const overlaps = new Map()
  const overlapOf = (job) => {
    const id = String(job._id)
    if (!overlaps.has(id)) overlaps.set(id, skillOverlap(skills, job, listed))
    return overlaps.get(id)
  }
  const result = (job) => results.get(String(job._id)) ?? null
  return {
    scored,
    company: (job) => byId.get(String(job.companyId)),
    overlap: overlapOf,
    // M-051: a score ≥ Good, or at least 1 required skill when the pair has no score (U8 for Free).
    relevant: (job) => relevantPair(job, { skills }, result(job), overlapOf(job)),
    // For you leaves out jobs applied to and agency jobs the candidate's placements block (the card's application and lock).
    hidden: (job) => applied.has(String(job._id)) || Boolean(job.agency && lockOf(job)),
    // Scored jobs first by score, then by overlap and recency (U8).
    byScore: (a, b) => (result(b)?.score ?? -1) - (result(a)?.score ?? -1) || overlapOf(b).matched.length - overlapOf(a).matched.length || newest(a, b),
    // Phase 6: For you's order, with jobs of the candidate's own agencies a little higher.
    forYou: (a, b) => {
      const lift = (job) => (job.agency && memberships.get(String(job.companyId))?.status === 'active' ? 1 : 0)
      const preferred = (job) => (job.sector && profile?.preferredSectors?.includes(job.sector) ? 1 : 0)
      const score = (job) => (result(job) ? result(job).score + AGENCY_LIFT * lift(job) + SECTOR_LIFT * preferred(job) : -1)
      const skillCount = (job) => overlapOf(job).matched.length + lift(job) + preferred(job)
      return score(b) - score(a) || skillCount(b) - skillCount(a) || newest(a, b)
    },
    card(job) {
      const company = byId.get(String(job.companyId))
      const { matched, total } = overlapOf(job)
      return {
        ...jobFieldsDto(job),
        company: { ...publicCompanyDto(company, logos.get(String(company._id))), verified: verified(company) },
        saved: saved.has(String(job._id)),
        // The candidate's own active application to this job (Phase 6); the Apply button reads it.
        application: applied.get(String(job._id)) ?? null,
        // M-052: one overlap definition and label for everyone.
        overlap: { matched, count: matched.length, total },
        match: result(job) ? { score: result(job).score, label: result(job).label ?? null } : null,
        agency: agencyCard(job, clients),
        // 2026-11-20: the candidate's membership with the job's agency, and the day their placements let them take it.
        ...(job.agency && { agencyMembership: memberships.get(String(job.companyId)) ?? null }),
        lock: lockOf(job),
      }
    },
  }
}

/** Job cards for any jobs of this candidate's (AI insights role picker, M-063). */
export async function jobCards(user, jobs) {
  const context = await cardContext(user, jobs)
  return jobs.map((job) => context.card(job))
}

/**
 * §3.6 keywords: title, company, skills, city, work mode, level or industry; labels in the user's language. `sectors`
 * (sectorNames()) adds the job's sector name in that language (2026-11-24).
 */
export function haystack(job, company, language, sectors) {
  const sector = job.sector && sectors?.get(job.sector)
  return searchText(
    [
      job.title,
      company.displayName,
      company.industry,
      sector && (sector[language] ?? sector.en),
      ...job.requiredSkills.map((skill) => skill.name),
      ...job.preferredSkills.map((skill) => skill.name),
      job.location?.city,
      job.workPreference && t(language, `labels.workPreference.${job.workPreference}`),
      job.level && t(language, `labels.jobLevel.${job.level}`),
    ].join(' '),
  )
}

const newest = (a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0)

/*
 * 2026-12-03 (every list pages): filters, keywords and the score sorts run in JS, so the whole ordered list of a
 * search (or For you) is kept per candidate and arguments until a write that can change it (or a minute); each page
 * then builds the cards of its own jobs only.
 */
const rankedJobs = rowCache(['Job', 'Company', 'User', 'CandidateProfile', 'Subscription', 'MatchResult', 'Application', 'AgencyPlacement', 'AgencyMembership', 'AgencyClient', 'Sector'])

/** Jobs by id in the order of `ids` (a job deleted since the list was kept is left out). */
async function jobsInOrder(ids) {
  const byId = new Map((await Job.find({ _id: { $in: ids } })).map((job) => [String(job._id), job]))
  return ids.map((id) => byId.get(id)).filter(Boolean)
}

/** One page of ordered job ids as this candidate's cards; without `paging`, all of them. */
async function cardPage(user, ids, paging = { page: 1, pageSize: Math.max(1, ids.length) }) {
  const { items, ...rest } = paginate(ids, paging)
  const jobs = await jobsInOrder(items)
  const context = await cardContext(user, jobs)
  return { items: jobs.map((job) => context.card(job)), ...rest }
}

/** GET /jobs: the view's jobs with filters and sort, a page at a time (2026-12-03). */
export async function searchJobs(user, { page, pageSize, ...query }) {
  const view = viewOf(user)
  const ids = await rankedJobs.get(`search:${user._id}:${view}:${user.language}:${JSON.stringify(query)}`, () => searchIds(user, view, query))
  const currency = MIXED_CURRENCIES.includes(view) ? null : ((await Country.findOne({ code: view }, 'currency'))?.currency ?? null)
  return { ...(await cardPage(user, ids, { page, pageSize })), view: { country: view, currency } }
}

/** The ids of every job of the search, in its order. */
async function searchIds(user, view, query) {
  const jobs = await Job.find({ ...(await visibleFilter()), ...viewFilter(view) })
  const [context, sectors] = await Promise.all([cardContext(user, jobs, { cards: false }), sectorNames()])
  const kept = jobs.filter((job) => {
    if (query.sector.length && !query.sector.includes(job.sector)) return false
    if (query.workPreference.length && !query.workPreference.includes(job.workPreference)) return false
    if (query.level.length && !query.level.includes(job.level)) return false
    if (query.employmentType.length && !query.employmentType.some((type) => isJobType(job, type))) return false
    if (query.placeId && job.location?.placeId !== query.placeId) return false
    if (query.visaSponsorship && !job.visaSponsorship) return false
    if (query.eligible && view === 'REMOTE' && job.remoteCountries.length && !job.remoteCountries.includes(query.eligible)) return false
    // Worldwide and Remote mix currencies (remote jobs pay in the recruiter's choice), so they have no minimum salary.
    if (query.salaryMin != null && !MIXED_CURRENCIES.includes(view) && !(annualTop(job.salary) >= query.salaryMin)) return false
    return !query.q || matchesKeywords(query.q, haystack(job, context.company(job), user.language, sectors))
  })
  const sorters = {
    recommended: context.byScore,
    newest,
    salary: (a, b) => (annualTop(b.salary) ?? -1) - (annualTop(a.salary) ?? -1) || newest(a, b),
  }
  return kept.sort(sorters[query.sort]).map((job) => String(job._id))
}

/**
 * M-053: Plus = jobs with a score ≥ Good, ranked; U8 (Free, and pairs without a score): at least 1 required skill.
 * `forYou` (the "For you" list and its Overview count): jobs the candidate applied to (not withdrawn, as the card's
 * Applied button, owner 2026-11-20) and agency jobs their placements block until a later day (phase 6, owner
 * 2026-11-23) are left out; jobs of agencies they are on the books of rank a little higher. AI insights and learning
 * keep the plain ranking (all of it); `page`/`pageSize` (GET /jobs/recommended, 2026-12-03) give one page.
 */
export async function recommendedJobs(user, { now = Date.now(), forYou = false, page, pageSize } = {}) {
  const ranked = await rankedRecommended(user, forYou)
  const list = await cardPage(user, ranked.ids, page ? { page, pageSize } : undefined)
  return { ...list, newThisWeek: thisWeek(ranked, now), byScore: ranked.byScore }
}

/** recommendedJobs' ids in order, their publication times and whether scores ranked them (kept, 2026-12-03). */
function rankedRecommended(user, forYou) {
  const view = viewOf(user)
  return rankedJobs.get(`${forYou ? 'forYou' : 'recommended'}:${user._id}:${view}`, async () => {
    const jobs = await Job.find({ ...(await visibleFilter()), ...viewFilter(view) })
    const context = await cardContext(user, jobs, { cards: false, memberships: forYou })
    const kept = jobs
      .filter(context.relevant)
      .sort(forYou ? context.forYou : context.byScore)
      .filter((job) => !forYou || !context.hidden(job))
    return { ids: kept.map((job) => String(job._id)), published: kept.map((job) => job.publishedAt?.getTime() ?? null), byScore: Boolean(context.scored) }
  })
}

// M-053: "+N this week" = published in the last 7 days.
const thisWeek = ({ published }, now) => published.filter((at) => at != null && at >= now - 7 * DAY_MS).length

export async function isVisible(job) {
  return Boolean(await Job.exists({ _id: job._id, ...(await visibleFilter()) }))
}

/** M-043: savers and applicants of a paused, closed or hidden job see it as no longer accepting; everyone else gets 404. */
export async function jobDetails(user, id) {
  const job = await Job.findById(id)
  if (!job || job.status === 'draft') throw new AppError('NOT_FOUND')
  const accepting = await isVisible(job)
  if (!accepting && !(await SavedJob.exists({ candidateId: user._id, jobId: job._id })) && !(await Application.exists({ candidateId: user._id, jobId: job._id }))) throw new AppError('NOT_FOUND')
  return { ...(await cardContext(user, [job])).card(job), accepting }
}

/** M-065: saved jobs, newest first, a page at a time (2026-12-03); jobs that stopped accepting stay listed with that state. */
export async function savedJobs(user, paging) {
  const entries = await SavedJob.find({ candidateId: user._id }, 'jobId').sort({ createdAt: -1, _id: -1 })
  const kept = new Set((await Job.find({ _id: { $in: entries.map((entry) => entry.jobId) }, status: { $ne: 'draft' } }, '_id')).map((job) => String(job._id)))
  const { items: ids, ...rest } = paginate(entries.map((entry) => String(entry.jobId)).filter((id) => kept.has(id)), paging)
  const jobs = await jobsInOrder(ids)
  const [visible, context] = await Promise.all([
    Job.find({ _id: { $in: ids }, ...(await visibleFilter()) }, '_id').then((rows) => new Set(rows.map((job) => String(job._id)))),
    cardContext(user, jobs),
  ])
  return { items: jobs.map((job) => ({ ...context.card(job), accepting: visible.has(String(job._id)) })), ...rest }
}

export async function saveJob(user, jobId) {
  const job = await Job.findById(jobId)
  if (!job || !(await isVisible(job))) throw new AppError('NOT_FOUND')
  await SavedJob.updateOne({ candidateId: user._id, jobId: job._id }, { $setOnInsert: { candidateId: user._id, jobId: job._id } }, { upsert: true })
}

export function unsaveJob(user, jobId) {
  return SavedJob.deleteOne({ candidateId: user._id, jobId })
}

/** GET /candidate/overview: Recommended jobs (M-053), saved jobs and profile views (M-184). */
export async function candidateOverview(user, now = Date.now()) {
  const [recommended, savedCount, last30, previous30] = await Promise.all([
    // 2026-12-03: the same kept list as For you, so the count and the list always agree.
    rankedRecommended(user, true),
    SavedJob.countDocuments({ candidateId: user._id }),
    ProfileView.countDocuments({ candidateId: user._id, at: { $gte: new Date(now - 30 * DAY_MS) } }),
    ProfileView.countDocuments({ candidateId: user._id, at: { $gte: new Date(now - 60 * DAY_MS), $lt: new Date(now - 30 * DAY_MS) } }),
  ])
  return { recommended: { count: recommended.ids.length, newThisWeek: thisWeek(recommended, now), byScore: recommended.byScore }, savedJobs: savedCount, profileViews: { last30, previous30 } }
}
