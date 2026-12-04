import { sideOf } from '../../config/enums.js'
import { AgencyMembership } from '../agencies/agencies.model.js'
import { currentAgreement } from '../agencies/agreements.service.js'
import { assertAllowed, hire, unhire } from '../agencies/placements.service.js'
import mongoose from 'mongoose'
import { AppError, fieldError } from '../../lib/errors.js'
import { signedUrl } from '../../lib/files.js'
import { findPage } from '../../lib/pages.js'
import { foldedRegex } from '../../lib/search.js'
import { skillOverlap } from '../../lib/skills.js'
import { candidateSummary, loadProfile } from '../candidates/candidates.service.js'
import { CandidateProfile } from '../candidates/candidates.model.js'
import { logoUrls } from '../companies/companies.service.js'
import { Company } from '../companies/companies.model.js'
import { CvVersion } from '../cv/cv.model.js'
import { noteCounts, recordActivity } from '../discovery/discovery.service.js'
import { File } from '../files/files.model.js'
import { interviewsByApplication, latestInterviews } from '../interviews/interviews.cards.js'
import { Job } from '../jobs/jobs.model.js'
import { isVisible, visibleFilter } from '../jobs/jobs.search.js'
import { notifyCompany } from '../notifications/notifications.service.js'
import { User } from '../users/users.model.js'
import { cancelStageEmail, scheduleNewApplicationsEmail, scheduleStageEmail } from './applications.emails.js'
import { ACTIVE_FILTER, Application, PipelineStage } from './applications.model.js'

/*
 * Applications (§3.4): the apply gate in one request (M-043, M-073, M-074), withdraw, the candidate's list with
 * dated history (M-075), the recruiter's table and board data (M-076, M-077), stage moves and rejection (M-070 …
 * M-072, M-090, OD5, U33). Stage management is in applications.pipeline.js, the Overview numbers in applications.stats.js.
 */

/** OD5: the candidate-visible status of a stage category. */
export const STATUS_OF_CATEGORY = {
  applied: 'applied',
  screening: 'under_review',
  shortlisted: 'under_review',
  interview: 'interview',
  offer: 'offer',
  hired: 'hired',
}

const historyEntry = (status, stage, actor, at = new Date()) => ({
  status,
  stageId: stage._id,
  stageName: stage.name,
  category: stage.category,
  at,
  actorId: actor._id,
  // Agencies act as the hiring side (2026-11-20).
  actorType: sideOf(actor.role),
})

/** The stage the application sits in; a removed one (after a withdrawal or rejection) lives on in the history (M-072). */
async function currentStage(application) {
  const last = application.history.at(-1)
  return (await PipelineStage.findById(application.stageId)) ?? { _id: last.stageId, name: last.stageName, category: last.category }
}

const place = (location) => (location?.placeId ? { countryCode: location.countryCode, city: location.city, placeId: location.placeId } : null)

/* ---------- candidate ---------- */

/** What the candidate sees: dated status steps (a move inside one status is not a step), the job and the CV used. */
async function candidateDtos(user, applications) {
  const jobs = await Job.find({ _id: { $in: applications.map((application) => application.jobId) } })
  const companies = await Company.find({ _id: { $in: jobs.map((job) => job.companyId) } })
  const logos = await logoUrls(companies, user._id)
  const visible = new Set((await Job.find({ _id: { $in: jobs.map((job) => job._id) }, ...(await visibleFilter()) }, '_id')).map((job) => String(job._id)))
  const versions = new Map((await CvVersion.find({ _id: { $in: applications.map((application) => application.cvVersionId) } }, 'number originalName fileId')).map((version) => [String(version._id), version]))
  const jobById = new Map(jobs.map((job) => [String(job._id), job]))
  const companyById = new Map(companies.map((company) => [String(company._id), company]))
  const interviews = await interviewsByApplication(user, applications.map((application) => application._id))
  // 2026-12-03: Apply again needs the candidate's other active applications, which may be on another page.
  const withdrawnJobs = applications.filter((application) => application.status === 'withdrawn').map((application) => application.jobId)
  const activeJobs = new Set(
    withdrawnJobs.length ? (await Application.distinct('jobId', { candidateId: user._id, jobId: { $in: withdrawnJobs }, status: { $ne: 'withdrawn' } })).map(String) : [],
  )

  return applications.map((application) => {
    const job = jobById.get(String(application.jobId))
    const company = companyById.get(String(job.companyId))
    const version = versions.get(String(application.cvVersionId))
    const steps = application.history.filter((entry, index, all) => index === 0 || entry.status !== all[index - 1].status).map(({ status, at }) => ({ status, at }))
    return {
      id: String(application._id),
      status: application.status,
      appliedAt: application.appliedAt,
      withdrawnAt: application.withdrawnAt ?? null,
      coverNote: application.coverNote ?? '',
      history: steps,
      // §3.23: the application's interviews, for its activity.
      interviews: interviews.get(String(application._id)) ?? [],
      cv: version ? { number: version.number, originalName: version.originalName, removed: !version.fileId } : null,
      // Withdrawn, the job still open and no other active application to it: Apply again (a new record).
      canReapply: application.status === 'withdrawn' && visible.has(String(job._id)) && !activeJobs.has(String(job._id)),
      job: {
        id: String(job._id),
        title: job.title,
        workPreference: job.workPreference ?? null,
        country: job.country ?? null,
        location: place(job.location),
        accepting: visible.has(String(job._id)),
        company: { id: String(company._id), displayName: company.displayName, logoUrl: logos.get(String(company._id)) ?? null },
      },
    }
  })
}

/**
 * GET /candidate/applications?status=&page=&pageSize= (2026-12-03): one page, newest first; `status` is one status or
 * `active` (not withdrawn or not selected). `counts` has every status over all the candidate's applications (the tabs).
 */
export async function listCandidateApplications(user, { status, page, pageSize }) {
  const own = { candidateId: user._id }
  const filter = status === 'active' ? { ...own, ...ACTIVE_FILTER } : { ...own, ...(status && { status }) }
  const [list, groups] = await Promise.all([
    findPage(Application, filter, { sort: { appliedAt: -1, _id: -1 }, page, pageSize }),
    Application.aggregate([{ $match: own }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
  ])
  const counts = Object.fromEntries(groups.map((group) => [group._id, group.count]))
  counts.all = groups.reduce((sum, group) => sum + group.count, 0)
  return { ...list, items: await candidateDtos(user, list.items), counts }
}

export async function getCandidateApplication(user, id) {
  const application = await Application.findOne({ _id: id, candidateId: user._id })
  if (!application) throw new AppError('NOT_FOUND')
  return (await candidateDtos(user, [application]))[0]
}

/** M-073: a CV version of the candidate that still has its file; the live one by default. */
async function applicationCv(user, profile, cvVersionId) {
  const id = cvVersionId ?? profile.liveCvVersionId
  const version = id && (await CvVersion.findOne({ _id: id, userId: user._id, fileId: { $ne: null } }, '_id'))
  if (!version) throw fieldError({ cvVersionId: 'invalid' })
  return version._id
}

/**
 * The apply gate (§3.4): the `apply` entitlement is checked by the route (PLAN_REQUIRED), then the completeness
 * checklist (PROFILE_INCOMPLETE with the missing items) and the job (JOB_NOT_ACCEPTING), all in this one request.
 */
export async function apply(user, { jobId, cvVersionId, coverNote, consent }) {
  const { completeness } = await candidateSummary(user)
  if (!completeness.complete) {
    throw new AppError('PROFILE_INCOMPLETE', { params: { missing: completeness.items.filter((item) => !item.done).map((item) => item.key) } })
  }
  const job = await Job.findById(jobId)
  if (!job || job.status === 'draft') throw new AppError('NOT_FOUND')
  if (!(await isVisible(job))) throw new AppError('JOB_NOT_ACCEPTING')
  // 2026-11-20: an agency placement's rules may keep the candidate from this job for now.
  await assertAllowed(user._id, job)

  if (!consent) throw fieldError({ consent: 'required' })
  const cvId = await applicationCv(user, await loadProfile(user._id), cvVersionId)
  if (await Application.exists({ candidateId: user._id, jobId, status: { $ne: 'withdrawn' } })) throw new AppError('CONFLICT', { params: { reason: 'applied' } })

  const stage = await PipelineStage.findOne({ companyId: job.companyId, isEntry: true })
  const now = new Date()
  let application
  try {
    application = await Application.create({
      candidateId: user._id,
      jobId: job._id,
      companyId: job.companyId,
      stageId: stage._id,
      cvVersionId: cvId,
      coverNote: coverNote || undefined,
      consentAt: now,
      appliedAt: now,
      history: [historyEntry('applied', stage, user, now)],
    })
  } catch (error) {
    // Two requests at once: the partial unique index (§4.3) lets only one through.
    if (error.code === 11000) throw new AppError('CONFLICT', { params: { reason: 'applied' } })
    throw error
  }
  await recordActivity({ companyId: job.companyId, candidateId: user._id, type: 'applied', params: { jobId: String(job._id), jobTitle: job.title } })
  await scheduleNewApplicationsEmail(job, now)
  await notifyCompany(job.companyId, 'application_new', { params: { candidate: user.fullName, job: job.title }, target: { kind: 'application', id: application._id } })
  return (await candidateDtos(user, [application]))[0]
}

/**
 * M-074, M-076: the record stays, as withdrawn; a pending status email is dropped. `notify: false` (2026-12-04) when
 * the candidate withdrew from the placement itself: the agency is told about that instead, once.
 */
export async function withdraw(user, id, { notify = true } = {}) {
  const application = await Application.findOne({ _id: id, candidateId: user._id })
  if (!application) throw new AppError('NOT_FOUND')
  if (application.status === 'withdrawn') throw new AppError('CONFLICT', { params: { status: application.status } })
  if (application.status === 'hired') await unhire(application)
  const now = new Date()
  application.status = 'withdrawn'
  application.withdrawnAt = now
  application.history.push(historyEntry('withdrawn', await currentStage(application), user, now))
  await application.save()
  await cancelStageEmail(application)
  const job = await Job.findById(application.jobId, 'title')
  await recordActivity({ companyId: application.companyId, candidateId: user._id, type: 'withdrawn', params: { jobId: String(job._id), jobTitle: job.title } })
  if (notify) await notifyCompany(application.companyId, 'application_withdrawn', { params: { candidate: user.fullName, job: job.title }, target: { kind: 'application', id: application._id } })
  return (await candidateDtos(user, [application]))[0]
}

/* ---------- recruiter ---------- */

const stageOf = (application, stages) => {
  const stage = stages.get(String(application.stageId))
  if (stage) return { id: String(stage._id), name: stage.name, category: stage.category, tone: stage.tone }
  // The stage was removed after the application left it (withdrawn or not selected): history keeps the name (M-072).
  const last = application.history.at(-1)
  return { id: null, name: last.stageName, category: last.category, tone: 'neutral' }
}

/**
 * 2026-11-23 (owner, agency journey): each applicant's membership of the agency's books, by candidate id, for the
 * agency's applications and pipeline (Hired needs an active membership with the current agreement agreed).
 */
async function agencyBooks(applications, jobById) {
  const agencyRows = applications.filter((application) => jobById.get(String(application.jobId))?.agency)
  if (!agencyRows.length) return new Map()
  const companyId = agencyRows[0].companyId
  const [memberships, current] = await Promise.all([
    AgencyMembership.find({ companyId, candidateId: { $in: agencyRows.map((application) => application.candidateId) } }, 'candidateId status acceptances'),
    currentAgreement(companyId),
  ])
  return new Map(
    memberships
      .filter((membership) => !['declined', 'ended'].includes(membership.status))
      .map((membership) => [
        String(membership.candidateId),
        {
          id: String(membership._id),
          status: membership.status,
          agreementPending: membership.status === 'active' && Boolean(current) && membership.acceptances.at(-1)?.version !== current.version,
        },
      ]),
  )
}

/**
 * Table and board rows: the candidate as a card, the job, the stage (M-069, M-077), the company's note count on the
 * candidate and every dated stage step, for the Hiring pipeline's candidate panel.
 */
async function recruiterDtos(viewer, applications) {
  const candidateIds = applications.map((application) => application.candidateId)
  const [users, profiles, jobs, stages, notes, interviews] = await Promise.all([
    User.find({ _id: { $in: candidateIds } }, 'fullName'),
    // Only the fields the rows read (perf 2026-11-24).
    CandidateProfile.find({ userId: { $in: candidateIds } }, 'userId photo headline yearsExperience workPreference skills'),
    Job.find({ _id: { $in: applications.map((application) => application.jobId) } }, 'title agency requiredSkills preferredSkills'),
    PipelineStage.find({ _id: { $in: applications.map((application) => application.stageId) } }),
    applications.length ? noteCounts(applications[0].companyId, candidateIds) : new Map(),
    latestInterviews(applications.map((application) => application._id)),
  ])
  const photos = new Map((await File.find({ _id: { $in: profiles.map((profile) => profile.photo?.fileId).filter(Boolean) } })).map((file) => [String(file._id), file]))
  const userById = new Map(users.map((user) => [String(user._id), user]))
  const profileById = new Map(profiles.map((profile) => [String(profile.userId), profile]))
  const jobById = new Map(jobs.map((job) => [String(job._id), job]))
  const stageById = new Map(stages.map((stage) => [String(stage._id), stage]))
  const booksOf = await agencyBooks(applications, jobById)

  return applications.map((application) => {
    const candidate = userById.get(String(application.candidateId))
    const profile = profileById.get(String(application.candidateId))
    const job = jobById.get(String(application.jobId))
    const photo = profile?.photo?.fileId && photos.get(String(profile.photo.fileId))
    return {
      id: String(application._id),
      status: application.status,
      appliedAt: application.appliedAt,
      coverNote: application.coverNote ?? '',
      stage: stageOf(application, stageById),
      history: application.history.map(({ status, stageName, at }) => ({ status, stageName, at })),
      noteCount: notes.get(String(application.candidateId)) ?? 0,
      // P11d-A6: the latest interview, shown on the card and used by the move prompts.
      interview: interviews.get(String(application._id)) ?? null,
      job: { id: String(job._id), title: job.title },
      // 2026-11-23: on an agency job, where the applicant stands on the agency's books (null on company jobs).
      books: job.agency ? (booksOf.get(String(application.candidateId)) ?? { id: null, status: 'none', agreementPending: false }) : null,
      candidate: {
        id: String(candidate._id),
        fullName: candidate.fullName,
        photoUrl: photo ? signedUrl(photo, viewer._id) : null,
        headline: profile?.headline ?? '',
        yearsExperience: profile?.yearsExperience ?? null,
        workPreference: profile?.workPreference ?? null,
        alignedSkills: profile ? skillOverlap(profile.skills, job).matched.length : 0,
      },
    }
  })
}

const APPLICATION_ORDER = { appliedAt: -1, _id: -1 }

/** 2026-12-03: the table search (candidate name or headline, job title), as ids for the Mongo filter. */
async function applicationSearch(scope, q) {
  const text = foldedRegex(q)
  const applicants = await Application.distinct('candidateId', scope)
  const [names, headlines, jobs] = await Promise.all([
    User.distinct('_id', { _id: { $in: applicants }, fullName: text }),
    CandidateProfile.distinct('userId', { userId: { $in: applicants }, headline: text }),
    Job.distinct('_id', { companyId: scope.companyId, title: text }),
  ])
  return [{ candidateId: { $in: [...names, ...headlines] } }, { jobId: { $in: jobs } }]
}

/** The page holding application `focusId` in this filter and order (a notification opens its row), else `page`. */
async function focusPage(filter, focusId, { page, pageSize }) {
  const focus = focusId && (await Application.findOne({ ...filter, _id: focusId }, 'appliedAt'))
  if (!focus) return page
  const before = await Application.countDocuments({ ...filter, $and: [{ $or: [{ appliedAt: { $gt: focus.appliedAt } }, { appliedAt: focus.appliedAt, _id: { $gt: focus._id } }] }] })
  return Math.floor(before / pageSize) + 1
}

/**
 * GET /recruiter/applications. Without a status filter the active applications (board and KPI definition, M-082);
 * `status` lists the withdrawn or not selected ones (M-076, M-090). `counts` follow the job filter only.
 * 2026-12-03: with `page` one table page (Applications, a job's applicants) searched by `q` in Mongo, and with
 * `focusId` the page holding that application; without it every row (the Hiring pipeline board needs a job's
 * whole list to build its columns).
 */
export async function listCompanyApplications(viewer, company, { jobId, stageId, status, q, focusId, page, pageSize }) {
  const scope = { companyId: company._id, ...(jobId && { jobId }) }
  const filter = status ? { ...scope, status } : { ...scope, ...ACTIVE_FILTER, ...(stageId && { stageId }) }
  if (q) filter.$or = await applicationSearch(scope, q)
  const [result, counts] = await Promise.all([
    page
      ? focusPage(filter, focusId, { page, pageSize }).then((target) => findPage(Application, filter, { sort: APPLICATION_ORDER, page: target, pageSize }))
      : Application.find(filter).sort(APPLICATION_ORDER).then((items) => ({ items, total: items.length, page: 1, pageSize: items.length })),
    // Aggregation does not cast ids as queries do.
    Application.aggregate([{ $match: { ...scope, ...(jobId && { jobId: new mongoose.Types.ObjectId(jobId) }) } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
  ])
  const countOf = (statuses) => counts.filter((entry) => statuses.includes(entry._id)).reduce((sum, entry) => sum + entry.count, 0)
  return {
    ...result,
    items: await recruiterDtos(viewer, result.items),
    counts: { active: countOf(['applied', 'under_review', 'interview', 'offer', 'hired']), not_selected: countOf(['not_selected']), withdrawn: countOf(['withdrawn']) },
  }
}

/** GET /recruiter/applications/:id: one row of this company, whatever its status (P11b-Q9). */
export async function companyApplication(viewer, company, id) {
  const application = await Application.findOne({ _id: id, companyId: company._id })
  if (!application) throw new AppError('NOT_FOUND')
  return (await recruiterDtos(viewer, [application]))[0]
}

async function ownApplication(company, id) {
  const application = await Application.findOne({ _id: id, companyId: company._id })
  if (!application) throw new AppError('NOT_FOUND')
  if (application.status === 'withdrawn') throw new AppError('CONFLICT', { params: { status: application.status } })
  return application
}

async function recordMove(user, application, type, params) {
  const job = await Job.findById(application.jobId, 'title')
  await recordActivity({ companyId: application.companyId, candidateId: application.candidateId, actorId: user._id, type, params: { jobId: String(job._id), jobTitle: job.title, ...params } })
}

/**
 * M-071, M-072, U33, OQ-6e: moves one application to a stage of this company; the status follows the stage
 * category (OD5). Choosing a stage again for a not selected application undoes the rejection.
 */
export async function moveToStage(user, company, id, stageId) {
  const application = await ownApplication(company, id)
  const stage = await PipelineStage.findOne({ _id: stageId, companyId: company._id })
  if (!stage) throw fieldError({ stageId: 'invalid' })
  if (String(application.stageId) === String(stage._id) && application.status !== 'not_selected') return (await recruiterDtos(user, [application]))[0]

  const status = STATUS_OF_CATEGORY[stage.category]
  // 2026-11-20: Hired on an agency job makes the placement; leaving Hired cancels one that has not started.
  if (status === 'hired' && application.status !== 'hired') await hire(application, await Job.findById(application.jobId))
  if (status !== 'hired' && application.status === 'hired') await unhire(application)
  application.stageId = stage._id
  application.status = status
  application.notSelectedAt = undefined
  application.rejectNotify = false
  application.history.push(historyEntry(status, stage, user))
  await application.save()
  await scheduleStageEmail(application)
  await recordMove(user, application, 'stage_changed', { stage: stage.name })
  return (await recruiterDtos(user, [application]))[0]
}

/** M-090, U33: not selected; the card leaves the board; the email (if chosen) waits the 10-minute undo window. */
export async function reject(user, company, id, { notify }) {
  const application = await ownApplication(company, id)
  if (application.status === 'not_selected') throw new AppError('CONFLICT', { params: { status: application.status } })
  if (application.status === 'hired') await unhire(application)
  const stage = await currentStage(application)
  const now = new Date()
  application.status = 'not_selected'
  application.notSelectedAt = now
  application.rejectNotify = notify
  application.history.push(historyEntry('not_selected', stage, user, now))
  await application.save()
  await scheduleStageEmail(application)
  await recordMove(user, application, 'rejected', { stage: stage.name })
  return (await recruiterDtos(user, [application]))[0]
}
