import { t } from '../../lib/i18n.js'
import { findPage } from '../../lib/pages.js'
import { foldedRegex } from '../../lib/search.js'
import { Application } from '../applications/applications.model.js'
import { Company } from '../companies/companies.model.js'
import { logoUrlsById } from '../companies/companies.service.js'
import { Job } from '../jobs/jobs.model.js'
import { User } from '../users/users.model.js'

/*
 * Admin › Applications (M-206, P10-Q14): every application, newest first, with the candidate-facing status; filtered
 * by status, the job's country (M-138) and a search in candidate, job and company; paged in Mongo (2026-12-03);
 * audited export.
 */
const SORT = { appliedAt: -1, _id: -1 }

async function applicationFilter({ q, status, country }) {
  const filter = { ...(status && { status }) }
  if (country) filter.jobId = { $in: await Job.distinct('_id', { country }) }
  if (q) {
    const text = foldedRegex(q)
    const [candidates, jobs, companies] = await Promise.all([User.distinct('_id', { fullName: text }), Job.distinct('_id', { title: text }), Company.distinct('_id', { displayName: text })])
    filter.$or = [{ candidateId: { $in: candidates } }, { jobId: { $in: jobs } }, { companyId: { $in: companies } }]
  }
  return filter
}

/** The table rows of these applications: candidate name, job title and country, company name. */
async function rowsOf(applications) {
  const [users, companies, jobs] = await Promise.all([
    User.find({ _id: { $in: applications.map((application) => application.candidateId) } }, 'fullName'),
    Company.find({ _id: { $in: applications.map((application) => application.companyId) } }, 'displayName'),
    Job.find({ _id: { $in: applications.map((application) => application.jobId) } }, 'title country'),
  ])
  const jobOf = new Map(jobs.map((job) => [String(job._id), job]))
  const nameOf = new Map(users.map((user) => [String(user._id), user.fullName]))
  const companyOf = new Map(companies.map((company) => [String(company._id), company.displayName]))
  return applications.map((application) => {
    const job = jobOf.get(String(application.jobId))
    return {
      id: String(application._id),
      candidate: { id: String(application.candidateId), name: nameOf.get(String(application.candidateId)) ?? null },
      job: { id: String(application.jobId), title: job?.title ?? null, country: job?.country ?? null },
      company: companyOf.get(String(application.companyId)) ?? null,
      companyId: String(application.companyId),
      appliedAt: application.appliedAt,
      status: application.status,
    }
  })
}

/** Every matching row, for the export. */
export async function filteredApplications(query) {
  return rowsOf(await Application.find(await applicationFilter(query)).sort(SORT))
}

/** One table page, each row with its company logo for the viewing admin. */
export async function listApplications(admin, query) {
  const page = await findPage(Application, await applicationFilter(query), { sort: SORT, ...query })
  const rows = await rowsOf(page.items)
  const logos = await logoUrlsById(rows.map((row) => row.companyId), admin._id)
  return { ...page, items: rows.map((row) => ({ ...row, companyLogoUrl: logos.get(row.companyId) ?? null })) }
}

/** OQ-6d: headers and the status label in the admin's language. */
export function exportRows(rows, language) {
  return [
    t(language, 'csv.applications'),
    ...rows.map((row) => [row.candidate.name ?? '', row.job.title ?? '', row.company ?? '', row.job.country ?? '', row.appliedAt.toISOString(), t(language, `labels.applicationStatus.${row.status}`)]),
  ]
}
