import { config } from '../../config/env.js'
import { HIRING_ROLES } from '../../config/enums.js'
import { LIMITS } from '../../config/limits.js'
import { actorFor, recordAudit } from '../../lib/audit.js'
import { AppError, fieldError } from '../../lib/errors.js'
import { t } from '../../lib/i18n.js'
import { sendEmail } from '../../lib/mailer.js'
import { effectivePermissions } from '../admin/admin.service.js'
import { PipelineStage } from '../applications/applications.model.js'
import { File } from '../files/files.model.js'
import { notify } from '../notifications/notifications.service.js'
import { User } from '../users/users.model.js'
import { Company, KycDocument } from './companies.model.js'
import { companyDto, logoUrls } from './companies.service.js'
import { celebrate } from '../users/celebrations.js'

/*
 * Moderation › Account review (§3.12, M-165, OQ-2, P4-Q2): recruiters by status, the review detail and the
 * decisions. Decision emails always go out (M-095); every decision is audited (M-162).
 */
// P4-Q2: the decisions each status allows.
const ACTIONS = {
  pending_review: ['approved', 'rejected', 'suspended'],
  active: ['suspended'],
  suspended: ['approved'],
  rejected: [],
}
const RESULT_STATUS = { approved: 'active', rejected: 'rejected', suspended: 'suspended' }

// OD5, §3.4: created in the company's language on first approval, then user content (M-142).
const DEFAULT_STAGES = [
  { key: 'applied', tone: 'neutral', isEntry: true },
  { key: 'screening', tone: 'primary' },
  { key: 'shortlisted', tone: 'primary' },
  { key: 'interview', tone: 'primary' },
  { key: 'offer', tone: 'success' },
  { key: 'hired', tone: 'success' },
]

/** Suspending, and approving a suspended recruiter, also need `users.deactivate` (§3.13, OQ-2). */
export async function allowedActions(admin, status) {
  const permissions = await effectivePermissions(admin)
  return ACTIONS[status].filter((decision) => !(decision === 'suspended' || status === 'suspended') || permissions.has('users.deactivate'))
}

const row = (user, company, logoUrl = null) => ({
  id: String(user._id),
  role: user.role,
  fullName: user.fullName,
  email: user.email,
  status: user.status,
  company: company ? { id: String(company._id), legalName: company.legalName, displayName: company.displayName, countryCode: company.location?.countryCode ?? null, logoUrl } : null,
  submittedAt: company?.submittedAt ?? null,
  createdAt: user.createdAt,
})

/**
 * Pending review oldest first (by the company's submission, else the sign-up); the other statuses most recently
 * changed first. Recruiters or (2026-11-20) agencies. 2026-12-03: one page, sorted in Mongo.
 */
export async function listAccounts(admin, status, role = 'recruiter', { page = 1, pageSize = LIMITS.pages.pageSize } = {}) {
  const filter = { role, status }
  const total = await User.countDocuments(filter)
  const current = Math.min(page, Math.max(1, Math.ceil(total / pageSize)))
  const skip = (current - 1) * pageSize
  let users
  if (status === 'pending_review') {
    const ids = await User.aggregate([
      { $match: filter },
      { $lookup: { from: Company.collection.name, localField: '_id', foreignField: 'ownerUserId', as: 'company' } },
      { $project: { since: { $ifNull: [{ $arrayElemAt: ['$company.submittedAt', 0] }, '$createdAt'] } } },
      { $sort: { since: 1, _id: 1 } },
      { $skip: skip },
      { $limit: pageSize },
    ])
    const byId = new Map((await User.find({ _id: { $in: ids.map((entry) => entry._id) } })).map((user) => [String(user._id), user]))
    users = ids.map((entry) => byId.get(String(entry._id))).filter(Boolean)
  } else {
    users = await User.find(filter).sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(pageSize)
  }
  const found = await Company.find({ ownerUserId: { $in: users.map((user) => user._id) } })
  const companies = new Map(found.map((company) => [String(company.ownerUserId), company]))
  const logos = await logoUrls(found, admin._id)
  const items = users.map((user) => {
    const company = companies.get(String(user._id))
    return row(user, company, company && logos.get(String(company._id)))
  })
  return { items, total, page: current, pageSize }
}

/** Counts per status for the tab and the Moderation stats. */
export async function accountCounts(role = 'recruiter') {
  const counts = await User.aggregate([{ $match: { role, status: { $in: Object.keys(ACTIONS) } } }, { $group: { _id: '$status', count: { $sum: 1 } } }])
  return Object.fromEntries(Object.keys(ACTIONS).map((status) => [status, counts.find((count) => count._id === status)?.count ?? 0]))
}

async function recruiter(userId) {
  const user = await User.findOne({ _id: userId, role: { $in: HIRING_ROLES }, status: { $in: Object.keys(ACTIONS) } })
  if (!user) throw new AppError('NOT_FOUND')
  return user
}

/** §3.12: applicant, company record, contact checks, KYC files (opened through /admin/files), dates and history. */
export async function accountDetail(admin, userId) {
  const user = await recruiter(userId)
  return { ...(await accountRecord(admin, user)), actions: await allowedActions(admin, user.status) }
}

/** The review record of any recruiter (also the admin Recruiters detail page, M-161). */
export async function accountRecord(admin, user) {
  const company = await Company.findOne({ ownerUserId: user._id })
  const documents = company ? await KycDocument.find({ companyId: company._id }).sort({ uploadedAt: 1 }) : []
  const files = new Map((await File.find({ _id: { $in: documents.map((document) => document.fileId) } })).map((file) => [String(file._id), file]))
  const reviewers = new Map(
    (await User.find({ _id: { $in: (company?.reviewHistory ?? []).map((entry) => entry.by) } }, 'fullName')).map((reviewer) => [String(reviewer._id), reviewer.fullName]),
  )
  return {
    ...row(user, company),
    jobTitle: user.jobTitle ?? '',
    emailVerified: Boolean(user.emailVerifiedAt),
    phone: { e164: user.phone?.e164 ?? null, verified: Boolean(user.phone?.verifiedAt) },
    company: company ? await companyDto(company, admin._id) : null,
    documents: documents.map((document) => {
      const file = files.get(String(document.fileId))
      return { id: String(document._id), type: document.type, fileId: file ? String(file._id) : null, name: file?.originalName ?? null, mime: file?.mime ?? null, size: file?.size ?? null, uploadedAt: document.uploadedAt }
    }),
    history: (company?.reviewHistory ?? [])
      .map((entry) => ({ decision: entry.decision, reason: entry.reason ?? null, by: reviewers.get(String(entry.by)) ?? null, at: entry.at }))
      .reverse(),
  }
}

export async function createDefaultStages(company, language) {
  if (await PipelineStage.exists({ companyId: company._id })) return
  await PipelineStage.insertMany(
    DEFAULT_STAGES.map(({ key, tone, isEntry = false }, order) => {
      const name = t(language, `stages.${key}`)
      return { companyId: company._id, name, nameKey: name.toLocaleLowerCase(language), category: key, order, isEntry, tone }
    }),
  )
}

/** M-165, OQ-2: Approve, Reject (reason) or Suspend (reason, signs the recruiter out). */
export async function decideAccount(admin, userId, { decision, reason }) {
  const user = await recruiter(userId)
  if (!ACTIONS[user.status].includes(decision)) throw new AppError('CONFLICT', { params: { status: user.status } })
  if (!(await allowedActions(admin, user.status)).includes(decision)) throw new AppError('PERMISSION_DENIED', { params: { permission: 'users.deactivate' } })
  if (decision !== 'approved' && !reason) throw fieldError({ reason: 'required' })
  const company = await Company.findOne({ ownerUserId: user._id })
  const now = new Date()
  const previousStatus = user.status

  user.status = RESULT_STATUS[decision]
  if (decision === 'suspended') user.tokenVersion += 1
  await user.save()
  if (company) {
    if (decision === 'approved') company.verifiedAt ??= now
    company.reviewHistory.push({ decision, reason: reason || undefined, by: admin._id, at: now })
    await company.save()
    if (decision === 'approved') await createDefaultStages(company, user.language)
    // 2026-12-03: KYC files are kept for as long as the account exists (no 30-day deletion after the decision).
  }

  // 2026-11-20: agencies sign in at /agencies/login and keep their onboarding under /agency.
  const signIn = user.role === 'agency' ? '/agencies/login' : '/recruiter/sign-in'
  const link = `${config.clientOrigin}${decision === 'approved' ? signIn : `/${user.role}/onboarding/review`}`
  // P11b-Q1, Q14: approved opens the Overview; rejected and suspended the review page (shown once the account is active again).
  await notify(user, 'account_decided', { params: { decision }, target: { kind: 'page', id: decision === 'approved' ? 'overview' : 'review' } })
  if (decision === 'approved') await celebrate(user, 'account_approved')
  await sendEmail({
    type: `recruiter_${decision}`,
    // 2026-11-23: an agency's email speaks of its agency account and workspace.
    template: `${user.role === 'agency' ? 'agency' : 'recruiter'}_${decision}`,
    to: user.email,
    userId: user._id,
    language: user.language,
    params: { name: user.fullName, company: company?.legalName ?? '', reason: reason ?? '', link },
  })
  await recordAudit({
    type: previousStatus === 'suspended' ? 'moderation.account_reactivated' : `moderation.account_${decision}`,
    category: 'moderation',
    actor: actorFor(admin),
    target: { type: 'user', id: user._id },
    params: { name: user.fullName, company: company?.legalName, reason },
  })
}
