import ISO6391 from 'iso-639-1'
import { config } from '../../config/env.js'
import { ENUMS } from '../../config/enums.js'
import { AppError, fieldError } from '../../lib/errors.js'
import { interpolate, t } from '../../lib/i18n.js'
import { usageSettings } from '../../lib/usage.js'
import { versionedCache } from '../../lib/writeVersions.js'
import { Plan } from '../payments/payments.model.js'
import { chargeCurrency } from '../payments/currencies.js'
import { savingPercent } from '../payments/plans.stripe.js'
import { resolveEntries } from '../landing/cms.service.js'
import { Country, Faq, LegalDocument } from './meta.model.js'

/** An enabled country row, or VALIDATION_FAILED on `field` (M-135, M-139). */
export async function findEnabledCountry(code, field = 'country') {
  const country = await Country.findOne({ code, enabled: true })
  if (!country) throw fieldError({ [field]: 'invalid' })
  return country
}

/** Enabled countries in catalogue order (EU + UK, Remote, the world); names come from Intl.DisplayNames on the client (M-139). */
export async function listCountries() {
  const countries = await Country.find({ enabled: true }, 'code currency defaultLanguage isRemote isEu order').sort({ order: 1 })
  return countries.map(({ code, currency, defaultLanguage, isRemote, isEu }) => ({ code, currency, defaultLanguage, isRemote, isEu }))
}

const latestVersion = (doc) => LegalDocument.findOne({ doc, publishedAt: { $ne: null } }, 'version').sort({ publishedAt: -1 })

// perf 2026-11-24: GET /me reads these on every load; cached until a LegalDocument write here, or 60 s (seed runs elsewhere).
const legalVersions = versionedCache({ models: ['LegalDocument'], ttlMs: 60_000 })

/** The latest published Terms and Privacy versions (M-191, U22); null while none exists. */
export async function currentLegalVersions() {
  return {
    ...(await legalVersions.get('current', async () => {
      const [terms, privacy] = await Promise.all([latestVersion('terms'), latestVersion('privacy')])
      return { termsVersion: terms?.version ?? null, privacyVersion: privacy?.version ?? null }
    })),
  }
}

/** The current version of a legal text in `language`, falling back to English (M-191). */
export async function currentLegalDocument(doc, language) {
  const latest = await latestVersion(doc)
  if (!latest) throw new AppError('NOT_FOUND')
  const texts = await LegalDocument.find({ doc, version: latest.version, language: { $in: [language, 'en'] } })
  const text = texts.find((entry) => entry.language === language) ?? texts[0]
  const { version, title, bodyHtml, isDraft, publishedAt } = text
  return { doc, version, language: text.language, title, html: fillCompany(bodyHtml, text.language), isDraft, publishedAt, company: config.company }
}

const escapeHtml = (value) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])

/**
 * The `{{company.*}}` tokens of a legal text (seed/data/legal.js) filled from the server config: emails become mailto
 * links, and an empty value shows a "to be completed" marker the page styles, never an invented detail (2026-11-13).
 */
function fillCompany(html, language) {
  return html.replace(/\{\{company\.(\w+)\}\}/g, (token, key) => {
    const value = config.company[key]
    if (!value) return `<mark data-pending>${escapeHtml(t(language, 'labels.toBeCompleted'))}</mark>`
    const safe = escapeHtml(value)
    return key.toLowerCase().endsWith('email') ? `<a href="mailto:${safe}">${safe}</a>` : safe
  })
}

/** FAQs for one audience in one language (M-200). */
export async function listFaqs(audience, language) {
  const faqs = await Faq.find({ audiences: audience }).sort({ order: 1 })
  return faqs.map((faq) => ({ id: String(faq._id), question: faq.question[language] ?? faq.question.en, answer: faq.answer[language] ?? faq.answer.en }))
}

/** M-020: every ISO 639-1 code; names come from Intl.DisplayNames on the client. */
export function listLanguageCodes() {
  return ISO6391.getAllCodes().sort()
}

/** The charging currency of the signed-in user's header country (M-130; USD outside EU + UK, 2026-11-16), or null when anonymous. */
export async function userCurrency(user) {
  if (!user?.pickerCountry) return null
  const currency = (await Country.findOne({ code: user.pickerCountry }, 'currency'))?.currency
  return currency ? chargeCurrency(currency) : null
}

/** M-116, §3.22: one role's plans (Free then Plus; Free then Recruiter Plus), in one language, priced in `currency` (Free is 0; null where none). */
export async function listPlans(currency, language, role) {
  const plans = await Plan.find({ role })
  const { caps } = await usageSettings()
  // 2026-11-17: a plan with AI lists its daily AI uses from the admin's Usage settings (yearly billing gets more).
  const aiUses = (plan) => {
    const cap = plan.entitlements.includes('ai') && caps[plan.key]
    return cap ? [interpolate(t(language, 'labels.aiUses'), cap)] : []
  }
  const ordered = plans.sort((a, b) => ENUMS.planKey.indexOf(a.key) - ENUMS.planKey.indexOf(b.key))
  let translated = new Map()
  if (!['en', 'es', 'fr'].includes(language)) {
    const entries = ordered.flatMap((plan) => {
      const items = [{ key: `plan:${plan.key}:name`, text: plan.name.en }]
      plan.features.forEach((feature, index) => items.push({ key: `plan:${plan.key}:f:${index}`, text: feature.en }))
      const uses = aiUses(plan)
      if (uses.length) items.push({ key: `plan:${plan.key}:aiUses`, text: uses[0] })
      return items
    })
    translated = (await resolveEntries(language, entries)).values
  }
  return ordered.map((plan) => {
    const price = ['free', 'recruiter_free', 'agency_free'].includes(plan.key) ? { currency, amountMinor: 0 } : plan.prices.find((entry) => entry.currency === currency)
    // 2026-11-13: the yearly price while the admin offers it, and what it saves against 12 months.
    const yearly = plan.yearlyEnabled && price && plan.yearlyPrices.find((entry) => entry.currency === currency)
    const uses = aiUses(plan)
    return {
      key: plan.key,
      name: translated.get(`plan:${plan.key}:name`) ?? plan.name[language] ?? plan.name.en,
      features: [
        ...plan.features.map((feature, index) => translated.get(`plan:${plan.key}:f:${index}`) ?? feature[language] ?? feature.en),
        ...(uses.length ? [translated.get(`plan:${plan.key}:aiUses`) ?? uses[0]] : []),
      ],
      aiDailyUses: plan.entitlements.includes('ai') ? (caps[plan.key] ?? null) : null,
      interval: plan.interval,
      price: price ? { amountMinor: price.amountMinor, currency } : null,
      yearlyPrice: yearly ? { amountMinor: yearly.amountMinor, currency, savingPercent: savingPercent(price.amountMinor, yearly.amountMinor) } : null,
      entitlements: plan.entitlements,
    }
  })
}
