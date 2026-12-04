import { AppError, fieldError } from '../../lib/errors.js'
import { paginate, rowCache } from '../../lib/pages.js'
import { dailyJobs } from '../../jobs/scheduler.js'
import { Company } from '../companies/companies.model.js'
import { logoUrls } from '../companies/companies.service.js'
import { Job } from '../jobs/jobs.model.js'
import { skillOverlap } from '../../lib/skills.js'
import { CandidateProfile } from '../candidates/candidates.model.js'
import { agencyClients } from '../jobs/jobs.search.js'
import { resultsBy } from '../matching/matching.service.js'
import { User } from '../users/users.model.js'
import { AgencyClient, AgencyMembership, AgencyPlacement } from './agencies.model.js'
import { currentAgreement } from './agreements.service.js'
import { tellAgency, tellCandidate } from './agencies.notify.js'
import { agreedAgreement } from './books.service.js'
import { RULES, rulesDto } from './contracts.js'
import { addDays, checkTarget, checkWith, effectiveEnd, hoursOf, jobTarget, phaseOf, targetOf, today } from './lock.js'

/*
 * 2026-11-20: placements. Hired on an agency job creates a confirmed placement; a re-hire is offered and confirmed when
 * the candidate accepts. Both need the candidate on the agency's books with the current agreement agreed, and pass the
 * rule check (lock.js). Leaving Hired cancels a placement that has not started; a started one is ended by the agency
 * (an earlier end date) or by the candidate's notice.
 * 2026-12-04: the candidate withdraws from a placement that has not started (it is cancelled: it never starts, blocks
 * nothing and has no cooling-off); notice is for a placement that is running.
 */

/** PLACEMENT_LOCKED with the blocks (rule, clause, source, free-from day), when the check does not allow the job. */
export async function assertAllowed(candidateId, job, options) {
  const result = await checkTarget(candidateId, await jobTarget(job), options)
  if (!result.allowed) throw new AppError('PLACEMENT_LOCKED', { params: { blocks: result.blocks, freeFrom: result.freeFrom } })
}

/** The candidate is on the agency's books and agreed to its current agreement (CONFLICT names what is missing). */
async function assertOnBooks(companyId, candidateId) {
  const [membership, current] = await Promise.all([AgencyMembership.findOne({ companyId, candidateId }, 'status acceptances'), currentAgreement(companyId)])
  if (membership?.status !== 'active') throw new AppError('CONFLICT', { params: { reason: 'not_on_books' } })
  if (!current || membership.acceptances.at(-1)?.version !== current.version) throw new AppError('CONFLICT', { params: { reason: 'agreement_pending' } })
}

/** Each rule from the job's confirmed contract, else the agreement version agreed to, else the default exclusivity. */
async function placementRules(job, candidateId) {
  return rulesFrom(job, await agreedAgreement(job.companyId, candidateId))
}

/** The rules from the job's confirmed contract, else `agreement`, else the default exclusivity, with their sources. */
export function rulesFrom(job, agreement) {
  const contract = job.agency.contract?.confirmedAt ? job.agency.contract.rules : null
  const rules = {}
  const sources = {}
  for (const name of RULES) {
    const from = [
      ['contract', contract?.[name]],
      ['agreement', agreement?.rules?.[name]],
    ].find(([, rule]) => rule?.value != null)
    if (from) {
      rules[name] = { value: from[1].value, clause: from[1].clause ?? undefined }
      sources[name] = from[0]
    } else if (name === 'exclusivity') {
      // The default: no other agency job while this one runs.
      rules[name] = { value: 'no_other_agency_work' }
      sources[name] = 'default'
    } else rules[name] = { value: null }
  }
  return { rules, sources, agreementVersion: agreement?.version }
}

/** A placement's fields from its job. */
export async function fromJob(job, candidateId) {
  const client = await AgencyClient.findById(job.agency.clientId)
  return {
    companyId: job.companyId,
    candidateId,
    jobId: job._id,
    client: client ? { clientId: client._id, name: client.name, nameKey: client.nameKey, linkedCompanyId: client.linkedCompanyId } : undefined,
    startDate: job.agency.startDate,
    endDate: job.agency.endDate,
    hoursPerWeek: hoursOf(job),
  }
}

/* ---------- the pipeline (applications.service.js) ---------- */

/** Moving an application to Hired on an agency job: the checks, then a confirmed placement. */
export async function hire(application, job) {
  if (!job.agency) return
  await assertOnBooks(job.companyId, application.candidateId)
  await assertAllowed(application.candidateId, job)
  const now = new Date()
  await AgencyPlacement.create({
    ...(await fromJob(job, application.candidateId)),
    ...(await placementRules(job, application.candidateId)),
    applicationId: application._id,
    status: 'confirmed',
    confirmedAt: now,
    decidedAt: now,
  })
  const agency = await Company.findById(job.companyId, 'displayName')
  await tellCandidate(application.candidateId, 'placement_confirmed', { agency: agency?.displayName ?? '', job: job.title, date: job.agency.startDate })
}

/** Leaving Hired: a placement that has not started is cancelled; a started one keeps the stage (CONFLICT). */
export async function unhire(application) {
  const placement = await AgencyPlacement.findOne({ applicationId: application._id, status: 'confirmed' })
  if (!placement) return
  if (today() >= placement.startDate) throw new AppError('CONFLICT', { params: { reason: 'placement_started' } })
  placement.status = 'cancelled'
  placement.decidedAt = new Date()
  await placement.save()
}

/* ---------- DTOs ---------- */

async function placementDtos(placements, viewerId, { candidate = false } = {}) {
  const [jobs, companies, candidates] = await Promise.all([
    Job.find({ _id: { $in: placements.map((placement) => placement.jobId) } }, 'title agency.rate agency.showClient'),
    Company.find({ _id: { $in: placements.map((placement) => placement.companyId) } }, 'displayName logoFileId'),
    User.find({ _id: { $in: placements.map((placement) => placement.candidateId) } }, 'fullName'),
  ])
  const jobOf = new Map(jobs.map((job) => [String(job._id), job]))
  const companyOf = new Map(companies.map((company) => [String(company._id), company]))
  const nameOf = new Map(candidates.map((user) => [String(user._id), user.fullName]))
  const logos = await logoUrls(companies, viewerId)
  return placements.map((placement) => {
    const job = jobOf.get(String(placement.jobId))
    const company = companyOf.get(String(placement.companyId))
    const confirmed = placement.status === 'confirmed'
    const phase = confirmed ? phaseOf(placement) : null
    // 2026-11-20 (phase 5): a candidate's open offer keeps a confidential client hidden until they accept.
    const hideClient = candidate && placement.status === 'offered' && job?.agency?.showClient === false
    return {
      id: String(placement._id),
      status: placement.status,
      phase,
      job: { id: String(placement.jobId), title: job?.title ?? null },
      agency: { id: String(placement.companyId), displayName: company?.displayName ?? null, logoUrl: logos.get(String(placement.companyId)) ?? null },
      candidate: { id: String(placement.candidateId), name: nameOf.get(String(placement.candidateId)) ?? null },
      client: placement.client?.name && !hideClient ? { id: String(placement.client.clientId), name: placement.client.name } : null,
      startDate: placement.startDate,
      endDate: placement.endDate,
      effectiveEnd: confirmed ? effectiveEnd(placement) : null,
      hoursPerWeek: placement.hoursPerWeek,
      rate: job?.agency?.rate?.amountMinor ? { amountMinor: job.agency.rate.amountMinor, currency: job.agency.rate.currency, period: job.agency.rate.period } : null,
      rules: placement.rules ? rulesDto(placement.rules) : null,
      sources: placement.sources ? Object.fromEntries(RULES.map((name) => [name, placement.sources[name] ?? null])) : null,
      noticeGivenOn: placement.noticeGivenOn ?? null,
      endedEarlyOn: placement.endedEarlyOn ?? null,
      previousId: placement.previousId ? String(placement.previousId) : null,
      // 2026-11-30: the application it came from, so the candidate's Applications page can show the placement.
      applicationId: placement.applicationId ? String(placement.applicationId) : null,
      createdAt: placement.createdAt,
    }
  })
}

const dtoOf = async (placement, viewerId) => (await placementDtos([placement], viewerId))[0]

// A list's filter: offers (open offers), upcoming, running or over (confirmed, by date).
function filtered(placements, view) {
  if (!view) return placements
  if (view === 'offered') return placements.filter((placement) => placement.status === 'offered')
  return placements.filter((placement) => placement.status === 'confirmed' && phaseOf(placement) === view)
}

/* ---------- the agency ---------- */

/*
 * 2026-12-03: the views split by the effective end (notice, earlier end) in JS, so an agency's open placements are read
 * once per day and kept until a placement is written; each page filters and slices them.
 */
const agencyLists = rowCache(['AgencyPlacement'])
const VIEWS = ['running', 'upcoming', 'offered', 'over']

/**
 * GET /agency/placements?view=&page=: newest start first, paged (2026-12-03), with counts per view. An over row names
 * the jobs that person already holds or was offered here (`heldJobIds`), so a re-hire leaves them out.
 */
export async function agencyPlacements(user, company, { view, page = 1, pageSize = 20 } = {}) {
  const day = today()
  const placements = await agencyLists.get(`${company._id}:${day}`, () => AgencyPlacement.find({ companyId: company._id, status: { $in: ['offered', 'confirmed'] } }).sort({ startDate: -1, createdAt: -1, _id: -1 }).exec())
  const viewOf = (placement) => (placement.status === 'offered' ? 'offered' : phaseOf(placement, day))
  const counts = Object.fromEntries(VIEWS.map((name) => [name, 0]))
  for (const placement of placements) counts[viewOf(placement)] += 1
  const result = paginate(view ? placements.filter((placement) => viewOf(placement) === view) : placements, { page, pageSize })
  const items = await placementDtos(result.items, user._id)
  // Phase 6: a running placement that ends within the agency's alert window shows what fits that person next (only the page's rows).
  const alertDay = addDays(day, AGENCY_ENDS_SOON_DAYS)
  for (const [index, placement] of result.items.entries()) {
    if (placement.status === 'confirmed' && phaseOf(placement, day) === 'running' && effectiveEnd(placement) <= alertDay) items[index].next = await nextFitsOf(placement)
    if (viewOf(placement) === 'over') {
      const held = placements.filter((other) => String(other.candidateId) === String(placement.candidateId))
      items[index].heldJobIds = [...new Set(held.map((other) => String(other.jobId)))]
    }
  }
  return { ...result, items, counts }
}

async function ownPlacement(company, id) {
  const placement = await AgencyPlacement.findOne({ _id: id, companyId: company._id })
  if (!placement) throw new AppError('NOT_FOUND')
  return placement
}

/** POST /agency/placements/:id/end { endDate }: a running or upcoming placement ends earlier (today at the soonest). */
export async function endEarly(user, company, id, endDate) {
  const placement = await ownPlacement(company, id)
  if (placement.status !== 'confirmed' || phaseOf(placement) === 'over') throw new AppError('CONFLICT', { params: { status: placement.status } })
  if (endDate < today() || endDate < placement.startDate || endDate >= effectiveEnd(placement)) throw fieldError({ endDate: 'invalid' })
  placement.endedEarlyOn = endDate
  await placement.save()
  const job = await Job.findById(placement.jobId, 'title')
  await tellCandidate(placement.candidateId, 'placement_ended_early', { agency: company.displayName, job: job?.title ?? '', date: effectiveEnd(placement) })
  return dtoOf(placement, user._id)
}

/** An offer of `job` (published, the agency's own) to a candidate on the books; the checks run now and again on accept. */
async function offer(user, company, job, candidateId, previousId) {
  if (await AgencyPlacement.exists({ candidateId, jobId: job._id, status: { $in: ['offered', 'confirmed'] } })) throw new AppError('CONFLICT', { params: { reason: 'already_placed' } })
  await assertOnBooks(company._id, candidateId)
  await assertAllowed(candidateId, job)
  const placement = await AgencyPlacement.create({ ...(await fromJob(job, candidateId)), ...(previousId && { previousId }), status: 'offered' })
  await tellCandidate(candidateId, 'placement_offered', { agency: company.displayName, job: job.title })
  return dtoOf(placement, user._id)
}

async function publishedAgencyJob(company, jobId) {
  const job = await Job.findOne({ _id: jobId, companyId: company._id, status: 'published', agency: { $ne: null } })
  if (!job) throw fieldError({ jobId: 'invalid' })
  return job
}

/**
 * POST /agency/placements/:id/rehire { jobId }: after a placement is over, the agency offers the same person another of
 * its published agency jobs (its dates, rate and contract).
 */
export async function offerRehire(user, company, id, jobId) {
  const previous = await ownPlacement(company, id)
  if (previous.status !== 'confirmed' || phaseOf(previous) !== 'over') throw new AppError('CONFLICT', { params: { reason: 'not_over' } })
  return offer(user, company, await publishedAgencyJob(company, jobId), previous.candidateId, previous._id)
}

/** POST /agency/placements/offer { jobId, candidateId } (phase 6): an offer straight to someone on the books. */
export async function offerPlacement(user, company, { jobId, candidateId }) {
  return offer(user, company, await publishedAgencyJob(company, jobId), candidateId)
}

/*
 * Phase 6: what fits a person next. The agency's own published agency jobs starting on or after `freeFrom`, that the
 * person may take (rule check) and was not offered yet, best match first (the stored score, else required-skill overlap).
 */
const NEXT_FITS = 3

async function nextFits(companyId, candidateId, freeFrom, confirmed) {
  const [jobs, taken, profile] = await Promise.all([
    Job.find({ companyId, status: 'published', 'agency.startDate': { $gte: freeFrom } }),
    AgencyPlacement.find({ candidateId, status: { $in: ['offered', 'confirmed'] } }, 'jobId'),
    CandidateProfile.findOne({ userId: candidateId }, 'skills'),
  ])
  const takenIds = new Set(taken.map((placement) => String(placement.jobId)))
  const open = jobs.filter((job) => !takenIds.has(String(job._id)))
  if (!open.length) return []
  const [clients, results] = await Promise.all([agencyClients(open), resultsBy({ candidateId }, open.map((job) => job._id))])
  const overlap = (job) => skillOverlap(profile?.skills ?? [], job).matched.length
  return open
    .filter((job) => checkWith(confirmed, targetOf(job, clients.get(String(job.agency.clientId)))).allowed)
    .map((job) => ({ job, result: results.get(String(job._id)) ?? null }))
    .sort((a, b) => (b.result?.score ?? -1) - (a.result?.score ?? -1) || overlap(b.job) - overlap(a.job) || a.job.agency.startDate.localeCompare(b.job.agency.startDate))
    .slice(0, NEXT_FITS)
    .map(({ job, result }) => ({
      id: String(job._id),
      title: job.title,
      startDate: job.agency.startDate,
      endDate: job.agency.endDate,
      match: result ? { score: result.score, label: result.label ?? null } : null,
    }))
}

/** The next fits of a confirmed placement: jobs from the day after it really ends. */
async function nextFitsOf(placement) {
  const confirmed = await AgencyPlacement.find({ candidateId: placement.candidateId, status: 'confirmed' })
  return nextFits(placement.companyId, placement.candidateId, addDays(effectiveEnd(placement), 1), confirmed)
}

/** POST /agency/placements/:id/withdraw: an offer the candidate has not answered. */
export async function withdrawOffer(user, company, id) {
  const placement = await ownPlacement(company, id)
  if (placement.status !== 'offered') throw new AppError('CONFLICT', { params: { status: placement.status } })
  placement.status = 'withdrawn'
  placement.decidedAt = new Date()
  await placement.save()
  const job = await Job.findById(placement.jobId, 'title')
  await tellCandidate(placement.candidateId, 'placement_offer_withdrawn', { agency: company.displayName, job: job?.title ?? '' })
  return dtoOf(placement, user._id)
}

/* ---------- the candidate ---------- */

const PHASE_ORDER = { running: 0, upcoming: 1, over: 2 }

/**
 * GET /candidate/placements?view=&page=&pageSize=: the candidate's offers and placements, one page (2026-12-03).
 * `view=confirmed` lists every placement grouped running, upcoming, over (so a page keeps the groups in order);
 * `counts` has the offers, the placements and each phase over all of them (the tabs and group headings).
 */
export async function myPlacements(user, { view, page, pageSize }) {
  const all = await AgencyPlacement.find({ candidateId: user._id, status: { $in: ['offered', 'confirmed'] } }).sort({ startDate: -1, createdAt: -1, _id: -1 })
  const confirmed = all.filter((placement) => placement.status === 'confirmed')
  const counts = { offered: all.length - confirmed.length, confirmed: confirmed.length, running: 0, upcoming: 0, over: 0 }
  for (const placement of confirmed) counts[phaseOf(placement)] += 1
  const listed = view === 'confirmed' ? confirmed.toSorted((a, b) => PHASE_ORDER[phaseOf(a)] - PHASE_ORDER[phaseOf(b)]) : filtered(all, view)
  const { items: placements, ...rest } = paginate(listed, { page, pageSize })
  // An offer shows the rules that would apply if accepted now (phase 5: read before accepting); nothing is saved.
  const offers = placements.filter((entry) => entry.status === 'offered')
  const jobs = new Map((await Job.find({ _id: { $in: offers.map((offer) => offer.jobId) } })).map((job) => [String(job._id), job]))
  for (const placement of offers) {
    const job = jobs.get(String(placement.jobId))
    if (job) placement.set(await placementRules(job, user._id))
  }
  return { ...rest, items: await placementDtos(placements, user._id, { candidate: true }), counts }
}

async function myPlacement(user, id) {
  const placement = await AgencyPlacement.findOne({ _id: id, candidateId: user._id })
  if (!placement) throw new AppError('NOT_FOUND')
  return placement
}

/** POST /candidate/placements/:id/accept: a re-hire offer, if the books, the agreement and the rule check allow it. */
export async function acceptOffer(user, id) {
  const placement = await myPlacement(user, id)
  if (placement.status !== 'offered') throw new AppError('CONFLICT', { params: { status: placement.status } })
  const job = await Job.findById(placement.jobId)
  if (!job || job.status !== 'published') throw new AppError('JOB_NOT_ACCEPTING')
  await assertOnBooks(placement.companyId, user._id)
  await assertAllowed(user._id, job)
  // The job's terms as they are now.
  const now = new Date()
  placement.set({ ...(await fromJob(job, user._id)), ...(await placementRules(job, user._id)), status: 'confirmed', confirmedAt: now, decidedAt: now })
  await placement.save()
  await tellAgency(placement.companyId, 'placement_offer_answered', { candidate: user.fullName, job: job.title, decision: 'accepted' })
  return dtoOf(placement, user._id)
}

export async function declineOffer(user, id) {
  const placement = await myPlacement(user, id)
  if (placement.status !== 'offered') throw new AppError('CONFLICT', { params: { status: placement.status } })
  placement.status = 'declined'
  placement.decidedAt = new Date()
  await placement.save()
  const job = await Job.findById(placement.jobId, 'title')
  await tellAgency(placement.companyId, 'placement_offer_answered', { candidate: user.fullName, job: job?.title ?? '', decision: 'declined' })
  return dtoOf(placement, user._id)
}

/**
 * POST /candidate/placements/:id/withdraw (2026-12-04): out of a placement that has not started. It is cancelled, so
 * it never starts, its rules block no other job and no cooling-off follows; the application it came from (none for a
 * re-hire) is withdrawn with it, and the agency is told once, by the placement's own notification.
 */
export async function withdrawPlacement(user, id) {
  const placement = await myPlacement(user, id)
  if (placement.status !== 'confirmed') throw new AppError('CONFLICT', { params: { status: placement.status } })
  if (phaseOf(placement) !== 'upcoming') throw new AppError('CONFLICT', { params: { reason: 'placement_started' } })
  placement.status = 'cancelled'
  placement.cancelledBy = 'candidate'
  placement.decidedAt = new Date()
  await placement.save()
  if (placement.applicationId) {
    // Loaded here: applications.service.js imports this module.
    const { withdraw } = await import('../applications/applications.service.js')
    // An application already withdrawn (CONFLICT) or gone needs nothing more.
    await withdraw(user, placement.applicationId, { notify: false }).catch((error) => {
      if (!['CONFLICT', 'NOT_FOUND'].includes(error.code)) throw error
    })
  }
  const job = await Job.findById(placement.jobId, 'title')
  await tellAgency(placement.companyId, 'placement_withdrawn', { candidate: user.fullName, job: job?.title ?? '', date: placement.startDate })
  return dtoOf(placement, user._id)
}

/**
 * POST /candidate/placements/:id/notice: once, from today; the placement ends after the notice period. Only for a
 * placement that is running (2026-12-04): before its first day the candidate withdraws instead, since notice on a
 * placement that starts in a month gave it a "last day" before its first.
 */
export async function giveNotice(user, id) {
  const placement = await myPlacement(user, id)
  if (placement.status !== 'confirmed' || phaseOf(placement) === 'over') throw new AppError('CONFLICT', { params: { status: placement.status } })
  if (phaseOf(placement) === 'upcoming') throw new AppError('CONFLICT', { params: { reason: 'not_started' } })
  if (placement.noticeGivenOn) throw new AppError('CONFLICT', { params: { reason: 'notice_given' } })
  placement.noticeGivenOn = today()
  await placement.save()
  const job = await Job.findById(placement.jobId, 'title')
  await tellAgency(placement.companyId, 'placement_notice_given', { candidate: user.fullName, job: job?.title ?? '', date: effectiveEnd(placement) })
  return dtoOf(placement, user._id)
}

/** GET /candidate/placements/check?jobId=: whether the candidate may take a job now, and what blocks it. */
export async function checkJob(user, jobId) {
  const job = await Job.findOne({ _id: jobId, status: { $ne: 'draft' } })
  if (!job) throw new AppError('NOT_FOUND')
  const result = await checkTarget(user._id, await jobTarget(job))
  if (!job.agency) return result
  /*
   * 2026-11-23 (owner: "before applying it does not show if I am eligible or what the job's rules are"): the rules a
   * placement on this job would follow (as placementRules: the job's contract, else the agreement the candidate agreed
   * to, else the agency's current one, which they would accept on joining), and where they stand with the agency.
   */
  const [agreed, current, membership] = await Promise.all([
    agreedAgreement(job.companyId, user._id),
    currentAgreement(job.companyId),
    AgencyMembership.findOne({ companyId: job.companyId, candidateId: user._id }, 'status acceptances'),
  ])
  const { rules, sources } = rulesFrom(job, agreed ?? current)
  const status = membership && !['declined', 'ended'].includes(membership.status) ? membership.status : 'none'
  return {
    ...result,
    rules: Object.fromEntries(RULES.map((name) => [name, { value: rules[name].value ?? null, clause: rules[name].clause ?? null, source: sources[name] ?? null }])),
    books: {
      status,
      agreementVersion: current?.version ?? null,
      // On the books but the agency published a newer version since: they accept it before a placement.
      agreementPending: status === 'active' && Boolean(current) && membership.acceptances.at(-1)?.version !== current.version,
    },
  }
}

/*
 * Daily (phase 5): a placement starting tomorrow, and one ending in 3 days (its effective end, so a notice or an
 * earlier end is reminded too). Each day is reminded once; a new end date is reminded again.
 */
const ENDS_SOON_DAYS = 3
// Phase 6: the agency hears 7 days before the effective end, with the jobs that fit the person next.
const AGENCY_ENDS_SOON_DAYS = 7

/** The agency's ending-soon alert for one placement whose effective end is `endsOn`. */
async function alertAgency(placement, endsOn) {
  // Marked first, so a failing notice is not sent twice.
  await AgencyPlacement.updateOne({ _id: placement._id }, { remindedAgencyEndOn: endsOn })
  const [job, candidate, next] = await Promise.all([Job.findById(placement.jobId, 'title'), User.findById(placement.candidateId, 'fullName'), nextFitsOf(placement)])
  await tellAgency(placement.companyId, 'placement_ending_soon', {
    candidate: candidate?.fullName ?? null,
    job: job?.title ?? '',
    date: endsOn,
    next: next.length,
    jobs: next.map((entry) => entry.title),
    variant: next.length ? 'fits' : 'none',
  })
}

export async function sendPlacementReminders() {
  const tomorrow = addDays(today(), 1)
  const endsOn = addDays(today(), ENDS_SOON_DAYS)
  const agencyEndsOn = addDays(today(), AGENCY_ENDS_SOON_DAYS)
  const placements = await AgencyPlacement.find({ status: 'confirmed', $or: [{ startDate: tomorrow, remindedStartOn: null }, { endDate: { $gte: endsOn }, startDate: { $lte: agencyEndsOn } }] })
  for (const placement of placements) {
    if (effectiveEnd(placement) === agencyEndsOn && placement.remindedAgencyEndOn !== agencyEndsOn) await alertAgency(placement, agencyEndsOn)
    const due = [
      placement.startDate === tomorrow && !placement.remindedStartOn && { type: 'placement_starts_soon', date: tomorrow, mark: { remindedStartOn: tomorrow } },
      effectiveEnd(placement) === endsOn && placement.remindedEndOn !== endsOn && { type: 'placement_ends_soon', date: endsOn, mark: { remindedEndOn: endsOn } },
    ].filter(Boolean)
    if (!due.length) continue
    const [job, agency] = await Promise.all([Job.findById(placement.jobId, 'title'), Company.findById(placement.companyId, 'displayName')])
    for (const reminder of due) {
      // Marked first, so a failing notice is not sent twice.
      await AgencyPlacement.updateOne({ _id: placement._id }, reminder.mark)
      await tellCandidate(placement.candidateId, reminder.type, { agency: agency?.displayName ?? '', job: job?.title ?? '', date: reminder.date })
    }
  }
}

dailyJobs.push({ name: 'placement-reminders', hour: 8, run: sendPlacementReminders })
