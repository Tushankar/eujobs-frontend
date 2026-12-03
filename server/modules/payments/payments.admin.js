import { HIRING_ROLES } from '../../config/enums.js'
import { csvAmount } from '../../lib/csv.js'
import { AppError } from '../../lib/errors.js'
import { t } from '../../lib/i18n.js'
import { findPage } from '../../lib/pages.js'
import { foldedRegex } from '../../lib/search.js'
import { CandidateProfile } from '../candidates/candidates.model.js'
import { Company } from '../companies/companies.model.js'
import { User } from '../users/users.model.js'
import { Payment, Subscription } from './payments.model.js'
import { isPaid, PAID_PLAN, paymentDto } from './payments.service.js'

/*
 * Admin › Payments (M-122, M-123, U34, P10-Q5 … Q7): every row of `payments`, Stripe and seeded, newest first.
 * A payment's country is the payer's (P10-Q6): a candidate's profile country, a recruiter's company country.
 * View only: no admin subscription actions in v1 (§8).
 */

/** userId → country code, for candidates and recruiters. */
export async function payerCountries(userIds) {
  const [profiles, users] = await Promise.all([
    CandidateProfile.find({ userId: { $in: userIds } }, 'userId location'),
    User.find({ _id: { $in: userIds }, role: { $in: HIRING_ROLES } }, 'companyId'),
  ])
  const companies = await Company.find({ _id: { $in: users.map((user) => user.companyId) } }, 'location')
  const companyCountry = new Map(companies.map((company) => [String(company._id), company.location?.countryCode]))
  const countries = new Map(profiles.map((profile) => [String(profile.userId), profile.location?.countryCode]))
  for (const user of users) countries.set(String(user._id), companyCountry.get(String(user.companyId)))
  return countries
}

const rowDto = (payment, countries) => ({
  ...paymentDto(payment),
  payerId: payment.userId ? String(payment.userId) : null,
  payerName: payment.payerName ?? null,
  payerRole: payment.payerRole ?? null,
  payerCountry: countries.get(String(payment.userId)) ?? null,
  failureReason: payment.failureReason ?? null,
  source: payment.source,
})

/** The payers whose country (as payerCountries reads it) is `country`: candidates by profile, hiring users by company. */
async function payersIn(country) {
  const [profiled, companies] = await Promise.all([CandidateProfile.distinct('userId', { 'location.countryCode': country }), Company.distinct('_id', { 'location.countryCode': country })])
  const [candidates, hiring] = await Promise.all([
    User.distinct('_id', { _id: { $in: profiled }, role: { $nin: HIRING_ROLES } }),
    User.distinct('_id', { role: { $in: HIRING_ROLES }, companyId: { $in: companies } }),
  ])
  return [...candidates, ...hiring]
}

const SORT = { paidAt: -1, _id: -1 }

/** 2026-12-03: every filter runs in Mongo, so the table pages with skip/limit. */
async function paymentFilter({ q, status, payer, kind, source, country }) {
  const filter = { ...(status && { status }), ...(payer && { payerRole: payer }), ...(kind && { kind }), ...(source && { source }) }
  if (country) filter.userId = { $in: await payersIn(country) }
  if (q) {
    const text = foldedRegex(q)
    filter.$or = [{ reference: text }, { payerName: text }, { itemName: text }]
  }
  return filter
}

/** Rows with their payer country (P10-Q6). */
async function rowsOf(payments) {
  const countries = await payerCountries(payments.map((payment) => payment.userId).filter(Boolean))
  return payments.map((payment) => rowDto(payment, countries))
}

/** Every matching row: the export, the Dashboard and Analytics. */
export async function filteredPayments(query) {
  return rowsOf(await Payment.find(await paymentFilter(query)).sort(SORT))
}

export async function listPayments(query) {
  const page = await findPage(Payment, await paymentFilter(query), { sort: SORT, ...query })
  return { ...page, items: await rowsOf(page.items) }
}

/** M-123: the row with its Stripe references and, for a plan payment, the payer's subscription status and period. */
export async function paymentDetail(id) {
  const payment = await Payment.findById(id)
  if (!payment) throw new AppError('NOT_FOUND')
  const [row] = await rowsOf([payment])
  const subscription = payment.kind === 'subscription' && payment.userId ? await Subscription.findOne({ userId: payment.userId }) : null
  return {
    ...row,
    stripe: { invoiceId: payment.stripe?.invoiceId ?? null, subscriptionId: payment.stripe?.subscriptionId ?? null, paymentIntentId: payment.stripe?.paymentIntentId ?? null },
    subscription: subscription && {
      status: subscription.status,
      paid: isPaid(subscription),
      retrying: subscription.retrying,
      currency: subscription.currency,
      amountMinor: subscription.amountMinor,
      currentPeriodStart: subscription.currentPeriodStart ?? null,
      currentPeriodEnd: subscription.currentPeriodEnd ?? null,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
    },
  }
}

/** Per-currency totals, largest first (U34: the client shows at most 3 lines, then "+n more"). */
function perCurrency(entries) {
  const totals = new Map()
  for (const { currency, amountMinor } of entries) totals.set(currency, (totals.get(currency) ?? 0) + amountMinor)
  return [...totals].map(([currency, amountMinor]) => ({ currency, amountMinor })).sort((a, b) => b.amountMinor - a.amountMinor)
}

const ROLES = Object.keys(PAID_PLAN)
const roleOfPlan = Object.fromEntries(Object.entries(PAID_PLAN).map(([role, plan]) => [plan, role]))
/** `{ total, candidate, recruiter }` counts of `items` by `roleOf` (P11c-Q8). */
const countByRole = (items, roleOf) => ({ total: items.length, ...Object.fromEntries(ROLES.map((role) => [role, items.filter((item) => roleOf(item) === role).length])) })

/**
 * P10-Q7: all-time cards that follow only the country filter. Collected = paid rows (refunds excluded); Active
 * subscribers = paid subscriptions (U38); MRR = their monthly amounts per currency (yearly ÷ 12); Failed renewals = failed rows.
 * P11c-Q8: the plan cards are split by role (Plus = candidates, Recruiter Plus = recruiters).
 */
export async function paymentStats({ country }) {
  const rows = await filteredPayments({ country })
  const subscriptions = (await Subscription.find()).filter(isPaid)
  const countries = await payerCountries(subscriptions.map((subscription) => subscription.userId))
  const active = country ? subscriptions.filter((subscription) => countries.get(String(subscription.userId)) === country) : subscriptions
  return {
    collected: perCurrency(rows.filter((row) => row.status === 'paid')),
    activeSubscribers: countByRole(active, (subscription) => roleOfPlan[subscription.planKey]),
    mrr: Object.fromEntries(
      ROLES.map((role) => [
        role,
        perCurrency(
          active
            .filter((subscription) => roleOfPlan[subscription.planKey] === role)
            // 2026-11-13: a yearly plan counts a twelfth of its price each month.
            .map(({ currency, amountMinor, interval }) => ({ currency, amountMinor: interval === 'year' ? Math.round(amountMinor / 12) : amountMinor })),
        ),
      ]),
    ),
    failedRenewals: countByRole(
      rows.filter((row) => row.status === 'failed' && row.kind === 'subscription'),
      (row) => row.payerRole,
    ),
  }
}

/** OQ-6d: headers and labels in the admin's language. */
export function exportRows(rows, language) {
  const label = (key) => t(language, `labels.${key}`)
  return [
    t(language, 'csv.payments'),
    ...rows.map((row) => [
      row.reference,
      new Date(row.paidAt).toISOString(),
      row.payerName ?? '',
      row.payerRole ? label(`payerRole.${row.payerRole}`) : '',
      row.itemName ?? '',
      label(`paymentKind.${row.kind}`),
      csvAmount(row.amountMinor),
      row.currency,
      row.method ? [row.method.brand ?? row.method.type, row.method.last4].filter(Boolean).join(' ') : '',
      label(`paymentStatus.${row.status}`),
      row.failureReason ?? '',
      label(`paymentSource.${row.source}`),
    ]),
  ]
}
