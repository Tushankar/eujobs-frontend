import { config } from '../../config/env.js'
import { ENUMS, JOB_TYPES, SITE_LANGUAGES } from '../../config/enums.js'
import { LIMITS } from '../../config/limits.js'
import { AppError } from '../../lib/errors.js'
import { signedUrl } from '../../lib/files.js'
import { t } from '../../lib/i18n.js'
import { paginate } from '../../lib/pages.js'
import { matchesKeywords, searchText } from '../../lib/skills.js'
import { versionedCache } from '../../lib/writeVersions.js'
import { latestPosts } from '../blog/blog.service.js'
import { Company } from '../companies/companies.model.js'
import { publicCompanyDto } from '../companies/companies.service.js'
import { File } from '../files/files.model.js'
import { Job } from '../jobs/jobs.model.js'
import { agencyCard, agencyClients, haystack, isJobType, visibleFilter } from '../jobs/jobs.search.js'
import { jobFieldsDto } from '../jobs/jobs.service.js'
import { listFaqs } from '../meta/meta.service.js'
import { sectorNames } from '../meta/sectors.service.js'
import { landingReviews } from '../reviews/reviews.service.js'
import { User } from '../users/users.model.js'
import { activeSites, homeHost, jobOnSite, siteByHost } from '../meta/sites.service.js'
import { euBannerSettings, resolveHomepage, socialLinks } from './cms.service.js'

/*
 * The public landing page (no session): the newest visible jobs, live counts per work mode and employment type, the
 * candidate FAQs, the newest approved reviews and blog posts, and the footer's contact details (2026-11-13). Only what a job card already shows candidates is exposed. Logo links are signed for the logo's
 * owner, since there is no viewer; logo files are not access-logged (files.routes.js).
 */
const LATEST_JOBS = 6
const AGENCY_JOBS = 4

/*
 * perf 2026-11-24: both answers are the same for every visitor, so they are cached in-process for 60 s (signed logo links
 * live 10 to 15 minutes) and read again at once after a write to a model they show (lib/writeVersions.js). Candidate
 * headlines in the reviews and writes from other processes (seed scripts) show within the 60 s.
 */
const CACHE_MS = 60_000
const landingCache = versionedCache({
  models: ['User', 'Job', 'Company', 'File', 'AgencyClient', 'Faq', 'Review', 'BlogPost', 'Site', 'Sector', 'HomepageContent', 'HomepageTranslation'],
  ttlMs: CACHE_MS,
})
const publicJobsCache = versionedCache({ models: ['User', 'Job', 'Company', 'File', 'AgencyClient', 'Sector', 'Site'], ttlMs: CACHE_MS })

async function logoUrls(companies) {
  const files = await File.find({ _id: { $in: companies.map((company) => company.logoFileId).filter(Boolean) } })
  const byId = new Map(files.map((file) => [String(file._id), file]))
  return new Map(
    companies.map((company) => {
      const file = company.logoFileId && byId.get(String(company.logoFileId))
      return [String(company._id), file ? signedUrl(file, file.ownerId) : null]
    }),
  )
}

function countBy(jobs, field) {
  return Object.fromEntries(ENUMS[field].map((value) => [value, jobs.filter((job) => job[field] === value).length]))
}

/** 2026-11-24: open jobs per sector key (sectors without jobs are left out). */
function sectorCounts(jobs) {
  const counts = {}
  for (const job of jobs) if (job.sector) counts[job.sector] = (counts[job.sector] ?? 0) + 1
  return counts
}

/** GET /landing, per language and sector site (`site`: its host, 2026-11-24; cached, see above). */
export async function landing(language, host) {
  const site = await siteByHost(host)
  return landingCache.get(`${language}|${site?.host ?? ''}`, () => landingData(language, site))
}

/*
 * 2026-11-30: every language the site offers (SITE_LANGUAGES) is translated ahead of visitors, once at start-up and
 * again after an admin edits the English homepage copy, so a visitor never waits. Only missing or changed fields reach
 * the AI; the rest come from the database. Runs one language at a time, never two runs at once.
 */
const WARM_LANGUAGES = SITE_LANGUAGES.filter((language) => language !== 'en')
let warming = null
let warmAgain = false

export function warmLandingTranslations() {
  if (config.isTest) return
  if (warming) return void (warmAgain = true)
  warming = (async () => {
    do {
      warmAgain = false
      for (const language of WARM_LANGUAGES) {
        try {
          await landingData(language, null, { background: false })
        } catch (error) {
          console.error(`landing translation warm-up (${language}) failed: ${error.message}`)
        }
      }
    } while (warmAgain)
  })().finally(() => (warming = null))
}

async function landingData(language, site, { background = true } = {}) {
  const visible = await Job.find(
    await visibleFilter(),
    'title companyId employmentType sector workPreference experienceYears country location salary publishedAt visaSponsorship agency',
  ).sort({ publishedAt: -1 })
  // A sector site counts and lists only its own jobs.
  const jobs = site ? visible.filter((job) => jobOnSite(site, job)) : visible
  const latest = jobs.slice(0, LATEST_JOBS)
  // Phase 7 (2026-11-23): the newest agency jobs for the landing's own section (hidden there when none).
  const agencyJobs = jobs.filter((job) => job.agency).slice(0, AGENCY_JOBS)
  const shown = [...latest, ...agencyJobs]
  const companies = await Company.find({ _id: { $in: shown.map((job) => job.companyId) } }, 'displayName logoFileId')
  const [logos, clients, rawFaqs, reviews, posts, sectors] = await Promise.all([
    logoUrls(companies),
    agencyClients(shown),
    listFaqs('candidate', language),
    landingReviews(),
    latestPosts(language),
    sectorNames(),
  ])
  const counts = { workPreference: countBy(jobs, 'workPreference'), employmentType: countBy(jobs, 'employmentType'), sector: sectorCounts(jobs) }

  // Translate dynamic homepage items (FAQs, sector names, sector site hero) only when the DB doesn't already hold `language`.
  const extraEntries = []
  if (!['en', 'es', 'fr'].includes(language)) {
    for (const faq of rawFaqs) {
      if (faq.question) extraEntries.push({ key: `faq:${faq.id}:q`, text: faq.question })
      if (faq.answer) extraEntries.push({ key: `faq:${faq.id}:a`, text: faq.answer })
    }
    for (const key of Object.keys(counts.sector)) {
      const name = sectors.get(key)?.[language] ?? sectors.get(key)?.en
      if (name) extraEntries.push({ key: `sector:${key}`, text: name })
    }
    if (site) {
      if (site.title?.en) extraEntries.push({ key: `site:${site.host}:title`, text: site.title.en })
      if (site.text?.en) extraEntries.push({ key: `site:${site.host}:text`, text: site.text.en })
    }
  }

  const [{ cms, values, stats }, euBanner, social] = await Promise.all([resolveHomepage(language, extraEntries, { background }), euBannerSettings(), socialLinks()])
  const faqs = rawFaqs.map((faq) => ({
    ...faq,
    question: values.get(`faq:${faq.id}:q`) ?? faq.question,
    answer: values.get(`faq:${faq.id}:a`) ?? faq.answer,
  }))
  const translatedSectorNames = Object.fromEntries(
    Object.keys(counts.sector)
      .map((key) => [key, values.get(`sector:${key}`) ?? sectors.get(key)?.[language] ?? sectors.get(key)?.en])
      .filter(([, name]) => Boolean(name)),
  )
  const siteCopy = site
    ? {
        title: values.get(`site:${site.host}:title`) ?? site.title?.[language] ?? site.title?.en,
        text: values.get(`site:${site.host}:text`) ?? site.text?.[language] ?? site.text?.en,
      }
    : null

  const companyById = new Map(companies.map((company) => [String(company._id), company]))
  const row = (job) => {
    const company = companyById.get(String(job.companyId))
    return {
      id: String(job._id),
      title: job.title,
      company: { name: company?.displayName ?? '', logoUrl: logos.get(String(job.companyId)) ?? null },
      country: job.country,
      location: job.location ? { city: job.location.city, countryCode: job.location.countryCode } : null,
      employmentType: job.employmentType ?? null,
      workPreference: job.workPreference ?? null,
      experienceYears: job.experienceYears ?? null,
      visaSponsorship: Boolean(job.visaSponsorship),
      salary: job.salary?.min != null || job.salary?.max != null ? job.salary.toObject() : null,
      publishedAt: job.publishedAt,
      // The agency is the company; the client only where the agency shows it, as on /jobs.
      agency: agencyCard(job, clients),
    }
  }

  return {
    total: jobs.length,
    counts,
    // 2026-11-20: the /agencies page's live figures (open agency jobs, approved agencies).
    agencies: { jobs: jobs.filter((job) => job.agency).length, accounts: await User.countDocuments({ role: 'agency', status: 'active' }) },
    jobs: latest.map(row),
    agencyJobs: agencyJobs.map(row),
    faqs,
    reviews,
    posts,
    // 2026-12-02: the social links come from Admin › Website › Homepage, the email and phone from .env.
    contact: { ...config.contact, social },
    cms,
    // 2026-11-30: some copy is still English while its translation runs; the page asks again shortly.
    translating: stats.pending,
    // 2026-11-30: the EU banner's switch and link (its words are in `cms`).
    euBanner,
    sectorNames: translatedSectorNames,
    siteCopy,
  }
}

/** The words a location search matches: the city, the country in this language, or "Remote". */
function placeText(job, language, region) {
  const country = job.location?.countryCode
  return searchText([job.location?.city, country, country && region.of(country), job.country === 'REMOTE' && t(language, 'labels.workPreference.remote')].filter(Boolean).join(' '))
}

/** A public job as /jobs shows it: what a candidate reads (no saved, applied or match state). */
function publicJobDto(job, { companyById, logos, clients }, sites) {
  const company = companyById.get(String(job.companyId))
  return {
    ...jobFieldsDto(job),
    // 2026-11-24: the sector site this job's public page lives on (null: the main site), for its canonical link.
    homeHost: homeHost(job, sites),
    agency: agencyCard(job, clients),
    // The list only holds jobs of approved, active recruiters, so a verified company is one with a verification date.
    company: { ...publicCompanyDto(company, logos.get(String(job.companyId))), verified: Boolean(company.verifiedAt) },
  }
}

/** 2026-12-03: the places that have jobs and how many (the search form's place suggestions), remote ones together. */
function placeCounts(jobs) {
  const byKey = new Map()
  for (const job of jobs) {
    const remote = job.country === 'REMOTE'
    if (!remote && !job.location?.city) continue
    const key = remote ? 'REMOTE' : `${job.location.city}|${job.location.countryCode}`
    const entry = byKey.get(key) ?? { remote, city: remote ? null : job.location.city, countryCode: remote ? null : job.location.countryCode, count: 0 }
    entry.count += 1
    byKey.set(key, entry)
  }
  return [...byKey.values()].sort((a, b) => b.count - a.count)
}

/**
 * GET /landing/jobs (owner 2026-11-16): the public job list behind the landing page's job links, so signed-out visitors
 * browse without signing in. Keywords and place narrow the list and its tab counts; one work mode or employment type
 * picks the tab. 2026-12-03: one page of the list ("Show more" asks for the next), `total` the jobs of the list and
 * `counts.all` the "All jobs" tab; `places=1` adds the places that have jobs (unsearched).
 */
export async function publicJobs({ language, q, location, workPreference, employmentType, sector, visa, site: host, page = 1, pageSize = LIMITS.pages.feed, places }) {
  const [cachedData, site, sites] = await Promise.all([publicJobsCache.get('all', publicJobsData), siteByHost(host), activeSites()])
  const { sectors, companyById } = cachedData
  // 2026-11-24: a sector site lists only its own jobs.
  const jobs = site ? cachedData.jobs.filter((job) => jobOnSite(site, job)) : cachedData.jobs
  const company = (job) => companyById.get(String(job.companyId))
  // One formatter per call, not per job (perf 2026-11-24).
  const region = location && new Intl.DisplayNames([language], { type: 'region' })
  // Keywords, place and "sponsors a visa" narrow the list and its tab counts.
  const searched = jobs.filter(
    (job) => (!q || matchesKeywords(q, haystack(job, company(job), language, sectors))) && (!location || matchesKeywords(location, placeText(job, language, region))) && (!visa || job.visaSponsorship),
  )
  // 2026-11-24: one sector narrows the list like a tab; the sector counts come from the searched jobs of the current tab.
  const tabbed = searched.filter((job) => (!workPreference || job.workPreference === workPreference) && (!employmentType || isJobType(job, employmentType)))
  const listed = paginate(sector ? tabbed.filter((job) => job.sector === sector) : tabbed, { page, pageSize })
  return {
    ...listed,
    items: listed.items.map((job) => publicJobDto(job, cachedData, sites)),
    // 2026-11-20: "agency" counts every agency job (the Agency tab).
    counts: {
      all: searched.length,
      workPreference: countBy(searched, 'workPreference'),
      employmentType: Object.fromEntries(JOB_TYPES.map((type) => [type, searched.filter((job) => isJobType(job, type)).length])),
      sector: sectorCounts(tabbed),
    },
    ...(places && { places: placeCounts(jobs) }),
  }
}

/** GET /landing/jobs/:id (2026-12-03): one visible job of this site, for a `?job=` link to a job not on the pages loaded. */
export async function publicJob({ id, site: host }) {
  const [cachedData, site, sites] = await Promise.all([publicJobsCache.get('all', publicJobsData), siteByHost(host), activeSites()])
  const job = cachedData.jobs.find((item) => String(item._id) === id && (!site || jobOnSite(site, item)))
  if (!job) throw new AppError('NOT_FOUND')
  return publicJobDto(job, cachedData, sites)
}

/** What every /landing/jobs answer starts from (cached, see above): the visible jobs, newest first, with their companies, logos and agency clients. */
async function publicJobsData() {
  const [jobs, sectors] = await Promise.all([Job.find(await visibleFilter()).sort({ publishedAt: -1, _id: -1 }), sectorNames()])
  const companies = await Company.find({ _id: { $in: [...new Set(jobs.map((job) => String(job.companyId)))] } })
  const [logos, clients] = await Promise.all([logoUrls(companies), agencyClients(jobs)])
  return { jobs, sectors, companyById: new Map(companies.map((company) => [String(company._id), company])), logos, clients }
}
