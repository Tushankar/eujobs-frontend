import { actorFor, recordAudit } from '../../lib/audit.js'
import { generate, hashOf } from '../../lib/ai.js'
import { fieldError } from '../../lib/errors.js'
import { CMS_FIELD_KEYS, CMS_SECTIONS, defaultHash, defaultMasterFields, defaultTranslation, EU_CAREERS_URL, SOCIAL_DEFAULTS, unflattenCms } from './cms.defaults.js'
import { HomepageContent, HomepageTranslation } from './cms.model.js'

/*
 * Homepage CMS and incremental AI translation store.
 * Every translated field stores the SHA-256 hash of its English source text (`sourceHash`). When an admin edits
 * one English field, only that changed field's hash mismatches and gets re-translated once per language; every
 * unchanged field (and any manually edited translation) stays stored in MongoDB and costs 0 AI tokens.
 */
const DEFAULT_SCOPE = 'main'
// 2026-11-30: small chunks, all sent at once, each saved as soon as it answers. The first chunk is smaller and holds the
// top of the page (sector-site hero, hero, nav, EU banner), so a visitor sees the top translated first (~2 s).
const FIRST_CHUNK_SIZE = 12
const TRANSLATE_BATCH_SIZE = 20
// Ranked by page section (`landing:hero.*` before `landing:nav.*`, ...), so keys that are not editable fields still sort
// with their section; other namespaces and FAQs come last.
const SECTION_ORDER = new Map(CMS_SECTIONS.map((section, index) => [section.id, index + 1]))
const pageRank = (key) => (key.startsWith('site:') ? 0 : (SECTION_ORDER.get(key.match(/^landing:([^.]+)\./)?.[1]) ?? SECTION_ORDER.size + 1))
const toDbKey = (key) => key.replaceAll('.', '·')
const TRANSLATION_PROMPT = {
  kind: 'homepage_translation',
  schema: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: { key: { type: 'string' }, text: { type: 'string' } },
          required: ['key', 'text'],
          additionalProperties: false,
        },
      },
    },
    required: ['items'],
    additionalProperties: false,
  },
  instructions: [
    'Translate each website UI string in `items` into the target language, keeping natural, concise marketing/UI tone.',
    'Copy each `key` verbatim.',
    'Keep every placeholder such as {{brand}}, {{count}}, {{year}}, {{example}}, {{q}}, {{page}}, {{pages}}, {{value}}, {{amount}}, {{period}}, {{client}}, {{start}}, {{end}}, {{city}}, {{country}}, {{plan}} and every XML-like tag such as <brand>...</brand> completely intact and untranslated inside the sentence.',
    'If a string is a brand/social name (e.g. Facebook, LinkedIn, Instagram), keep it as-is.',
  ].join('\n'),
}

const tokensOf = (text) =>
  [...String(text).matchAll(/\{\{\s*([\w.]+)[^}]*\}\}|<\/?(\w+)\s*\/?>/g)]
    .map((match) => match[1] ?? `<${match[2]}>`)
    .sort()
    .join(' ')

const inFlight = new Map()

/** Master English CMS copy (built-in defaults merged with any admin overrides). */
export async function getMasterFields(scope = DEFAULT_SCOPE) {
  const defaults = defaultMasterFields()
  const doc = await HomepageContent.findOne({ scope }).lean()
  if (!doc?.fields) return defaults
  const merged = { ...defaults }
  for (const key of CMS_FIELD_KEYS) {
    const value = doc.fields[toDbKey(key)] ?? doc.fields[key]
    if (typeof value === 'string' && value.trim()) merged[key] = value
  }
  return merged
}

/** One AI call: the chunk's keys whose translation came back with every placeholder intact. */
async function translateChunk(language, chunk, user) {
  const out = new Map()
  try {
    const response = await generate({
      kind: TRANSLATION_PROMPT.kind,
      user,
      language,
      cacheKey: null,
      model: 'fast',
      instructions: TRANSLATION_PROMPT.instructions,
      input: chunk.map(({ key, text }) => ({ key, text })),
      schema: TRANSLATION_PROMPT.schema,
      charge: false,
    })
    const sourceTokens = new Map(chunk.map(({ key, text }) => [key, tokensOf(text)]))
    for (const item of response?.items ?? []) {
      const text = String(item.text ?? '').trim()
      if (!text || !sourceTokens.has(item.key)) continue
      if (tokensOf(text) !== sourceTokens.get(item.key)) continue
      out.set(item.key, text)
    }
  } catch {
    // AI unavailable or paused: the other chunks still count, the page falls back to English for these keys.
  }
  return out
}

/** `misses` in page order, split into the small first chunk and then TRANSLATE_BATCH_SIZE chunks. */
function chunksOf(misses) {
  const ordered = [...misses].sort((a, b) => pageRank(a.key) - pageRank(b.key))
  const chunks = [ordered.slice(0, FIRST_CHUNK_SIZE)]
  for (let i = FIRST_CHUNK_SIZE; i < ordered.length; i += TRANSLATE_BATCH_SIZE) chunks.push(ordered.slice(i, i + TRANSLATE_BATCH_SIZE))
  return chunks
}

/*
 * Translates `misses` once and stores them. Identical miss sets share one run (many visitors opening a new language
 * together); a run that leaves fields untranslated keeps visitor requests from retrying for RETRY_AFTER_MS, so a
 * field the AI keeps getting wrong does not spend tokens on every visit.
 */
const RETRY_AFTER_MS = 10 * 60_000
const lastShortfall = new Map()

function translateMisses({ scope, language, misses, user }) {
  const runKey = `${scope}|${language}|${hashOf(misses.map((miss) => `${miss.key}:${miss.sourceHash}`).join('|'))}`
  const existing = inFlight.get(runKey)
  if (existing) return existing
  const promise = (async () => {
    const fresh = new Map()
    // The language's document exists before the chunks save into it at the same time (two upserts would collide).
    await HomepageTranslation.updateOne({ scope, language }, { $set: { updatedBy: user?._id ?? null } }, { upsert: true })
    await Promise.all(
      chunksOf(misses).map(async (chunk) => {
        const done = await translateChunk(language, chunk, user)
        const sets = {}
        for (const miss of chunk) {
          const text = done.get(miss.key)
          if (!text) continue
          fresh.set(miss.key, text)
          sets[`fields.${toDbKey(miss.key)}`] = { text, sourceHash: miss.sourceHash, manual: false }
        }
        if (Object.keys(sets).length) await HomepageTranslation.updateOne({ scope, language }, { $set: sets })
      }),
    )
    if (fresh.size < misses.length) lastShortfall.set(`${scope}|${language}`, Date.now())
    else lastShortfall.delete(`${scope}|${language}`)
    return fresh
  })().finally(() => inFlight.delete(runKey))
  inFlight.set(runKey, promise)
  return promise
}

/**
 * Resolves `entries` (`[{ key, text }]`) in `language` from the stored MongoDB cache, translating ONLY keys that are
 * missing or whose `sourceHash` changed since last stored. Returns `{ values: Map<key, text>, stats, statuses }`.
 * `background` (visitors, 2026-11-30): answers at once with English for the missing keys and translates them after;
 * `stats.pending` says a translation is running, so the page asks again.
 */
export async function resolveEntries(language, entries, { scope = DEFAULT_SCOPE, autoTranslate = true, overwriteManual = false, user = null, background = false } = {}) {
  const values = new Map()
  const statuses = new Map()
  if (language === 'en') {
    for (const { key, text } of entries) {
      values.set(key, text)
      statuses.set(key, 'master')
    }
    return { values, statuses, stats: { total: entries.length, cached: entries.length, translated: 0, pending: false } }
  }

  const storedDoc = await HomepageTranslation.findOne({ scope, language }).lean()
  const storedFields = storedDoc?.fields ?? {}
  const misses = []
  let cachedCount = 0

  for (const { key, text: sourceText } of entries) {
    const sourceHash = hashOf(sourceText)
    const entry = storedFields[toDbKey(key)] ?? storedFields[key]
    if (entry?.manual && !overwriteManual && entry.text) {
      values.set(key, entry.text)
      statuses.set(key, 'manual')
      cachedCount += 1
    } else if (entry?.text && entry.sourceHash === sourceHash && !overwriteManual) {
      values.set(key, entry.text)
      statuses.set(key, entry.manual ? 'manual' : 'ai')
      cachedCount += 1
    } else if (!overwriteManual && (language === 'es' || language === 'fr') && defaultHash(key) === sourceHash && defaultTranslation(language, key)) {
      values.set(key, defaultTranslation(language, key))
      statuses.set(key, 'default')
      cachedCount += 1
    } else {
      misses.push({ key, text: sourceText, sourceHash })
      // Tentative fallback until AI completes (or if AI is unavailable).
      values.set(key, entry?.text || defaultTranslation(language, key) || sourceText)
      statuses.set(key, entry?.text ? 'stale' : 'missing')
    }
  }

  let translatedCount = 0
  let pending = false
  if (misses.length && autoTranslate && background) {
    pending = Date.now() - (lastShortfall.get(`${scope}|${language}`) ?? 0) > RETRY_AFTER_MS
    if (pending) translateMisses({ scope, language, misses, user }).catch(() => {})
  } else if (misses.length && autoTranslate) {
    const translated = await translateMisses({ scope, language, misses, user })
    for (const miss of misses) {
      const text = translated.get(miss.key)
      if (text) {
        values.set(miss.key, text)
        statuses.set(miss.key, 'ai')
        translatedCount += 1
      }
    }
  }

  return { values, statuses, stats: { total: entries.length, cached: cachedCount, translated: translatedCount, pending } }
}

/**
 * Resolves the full Homepage CMS bundle + any extra dynamic homepage entries (FAQs, sector names, site hero copy)
 * for `GET /landing?language=...`.
 */
export async function resolveHomepage(language, extraEntries = [], options = {}) {
  const scope = options.scope ?? DEFAULT_SCOPE
  const master = await getMasterFields(scope)
  const cmsEntries = Object.entries(master).map(([key, text]) => ({ key, text }))
  const allEntries = [...cmsEntries, ...extraEntries]
  const { values, stats } = await resolveEntries(language, allEntries, options)

  const cmsFlat = {}
  for (const key of Object.keys(master)) cmsFlat[key] = values.get(key) ?? master[key]
  return { cms: unflattenCms(cmsFlat), values, stats }
}

/** 2026-11-30: the EU banner's switch and link (on, to EU Careers, until an admin changes them). */
export async function euBannerSettings(scope = DEFAULT_SCOPE) {
  const doc = await HomepageContent.findOne({ scope }, 'euBanner').lean()
  return { enabled: doc?.euBanner?.enabled ?? true, url: doc?.euBanner?.url || EU_CAREERS_URL }
}

/** 2026-12-02: every social network's link ('' = hidden), placeholders until an admin saves real ones. */
export async function socialLinks(scope = DEFAULT_SCOPE) {
  const doc = await HomepageContent.findOne({ scope }, 'socialLinks').lean()
  return Object.fromEntries(Object.entries(SOCIAL_DEFAULTS).map(([key, fallback]) => [key, doc?.socialLinks?.[key] ?? fallback]))
}

/* ---------- Admin › Website › Homepage ---------- */

const MAX_CMS_VALUE = 2000

function validateFields(fields, { allowEmpty = false } = {}) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw fieldError({ fields: 'invalid' })
  const cleaned = {}
  for (const [key, raw] of Object.entries(fields)) {
    if (!CMS_FIELD_KEYS.has(key)) throw fieldError({ [key]: 'invalid' })
    const value = String(raw ?? '').trim()
    if (!value && !allowEmpty) throw fieldError({ [key]: 'required' })
    if (value.length > MAX_CMS_VALUE) throw fieldError({ [key]: 'too_long' }, { max: MAX_CMS_VALUE })
    cleaned[key] = value
  }
  return cleaned
}

/** Admin view of the Homepage CMS in `language` (`en` = master; any other ISO code = stored/default translation). */
export async function adminGetCms({ scope = DEFAULT_SCOPE, language = 'en' } = {}) {
  const [master, contentDoc, translationDocs] = await Promise.all([
    getMasterFields(scope),
    HomepageContent.findOne({ scope }).lean(),
    HomepageTranslation.find({ scope }, 'language fields updatedAt').lean(),
  ])
  const defaults = defaultMasterFields()
  const entries = Object.entries(master).map(([key, text]) => ({ key, text }))
  const { values, statuses } = await resolveEntries(language, entries, { scope, autoTranslate: false })

  const meta = {}
  for (const key of Object.keys(master)) {
    if (language === 'en') {
      const saved = contentDoc?.fields?.[toDbKey(key)] ?? contentDoc?.fields?.[key]
      const customized = Boolean(saved && saved !== defaults[key])
      meta[key] = { status: customized ? 'custom' : 'default' }
    } else {
      meta[key] = { status: statuses.get(key) ?? 'missing' }
    }
  }

  const valuesObj = Object.fromEntries(Object.keys(master).map((key) => [key, values.get(key) ?? master[key]]))
  const languages = [...new Set(['en', 'es', 'fr', ...translationDocs.map((doc) => doc.language)])].sort()

  return {
    scope,
    language,
    euBanner: await euBannerSettings(scope),
    socialLinks: await socialLinks(scope),
    sections: CMS_SECTIONS,
    master,
    values: valuesObj,
    meta,
    languages,
    updatedAt: contentDoc?.updatedAt ?? null,
  }
}

/** Updates master English CMS copy; unchanged fields keep their existing translation hashes across all languages. */
export async function adminUpdateMaster(admin, fields, scope = DEFAULT_SCOPE) {
  const cleaned = validateFields(fields)
  const defaults = defaultMasterFields()
  const sets = {}
  const unsets = {}
  for (const [key, value] of Object.entries(cleaned)) {
    const dbKey = toDbKey(key)
    if (value === defaults[key]) unsets[`fields.${dbKey}`] = 1
    else sets[`fields.${dbKey}`] = value
  }
  const update = { $set: { updatedBy: admin._id, ...sets } }
  if (Object.keys(unsets).length) update.$unset = unsets
  await HomepageContent.updateOne({ scope }, update, { upsert: true })
  await recordAudit({
    type: 'content.homepage_updated',
    category: 'content',
    actor: actorFor(admin),
    target: { type: 'homepage_cms', id: admin._id },
    params: { count: Object.keys(cleaned).length },
  })
  return adminGetCms({ scope, language: 'en' })
}

/** Turns the EU banner on or off and sets its link (2026-11-30). */
export async function adminUpdateEuBanner(admin, { enabled, url }, scope = DEFAULT_SCOPE) {
  await HomepageContent.updateOne({ scope }, { $set: { euBanner: { enabled, url }, updatedBy: admin._id } }, { upsert: true })
  await recordAudit({
    type: 'content.homepage_updated',
    category: 'content',
    actor: actorFor(admin),
    target: { type: 'homepage_cms', id: admin._id },
    params: { count: 1 },
  })
  return euBannerSettings(scope)
}

/** Saves the social links (2026-12-02); an empty link hides that network's icon. */
export async function adminUpdateSocialLinks(admin, links, scope = DEFAULT_SCOPE) {
  await HomepageContent.updateOne({ scope }, { $set: { socialLinks: links, updatedBy: admin._id } }, { upsert: true })
  await recordAudit({
    type: 'content.homepage_updated',
    category: 'content',
    actor: actorFor(admin),
    target: { type: 'homepage_cms', id: admin._id },
    params: { count: Object.keys(links).length },
  })
  return socialLinks(scope)
}

/** Saves manual admin edits for `language`, marking changed keys `manual: true` so AI never overwrites them. */
export async function adminUpdateTranslation(admin, language, fields, scope = DEFAULT_SCOPE) {
  if (language === 'en') return adminUpdateMaster(admin, fields, scope)
  const cleaned = validateFields(fields)
  const master = await getMasterFields(scope)
  const existing = (await HomepageTranslation.findOne({ scope, language }).lean())?.fields ?? {}
  const sets = {}
  for (const [key, value] of Object.entries(cleaned)) {
    const dbKey = toDbKey(key)
    const prev = existing[dbKey] ?? existing[key]
    // Only mark manual if the admin actually changed the value from what was already stored/cached.
    const currentShown = prev?.text ?? (defaultHash(key) === hashOf(master[key]) ? defaultTranslation(language, key) : null) ?? ''
    if (value === currentShown && prev) continue
    sets[`fields.${dbKey}`] = { text: value, sourceHash: hashOf(master[key]), manual: true }
  }
  if (Object.keys(sets).length) {
    await HomepageTranslation.updateOne({ scope, language }, { $set: { ...sets, updatedBy: admin._id } }, { upsert: true })
    await recordAudit({
      type: 'content.homepage_translation_updated',
      category: 'content',
      actor: actorFor(admin),
      target: { type: 'homepage_cms', id: admin._id },
      params: { language, count: Object.keys(sets).length },
    })
  }
  return adminGetCms({ scope, language })
}

/** Runs AI translation ONLY for missing or stale fields in `language`, preserving all cached & manual fields. */
export async function adminTranslateLanguage(admin, language, { overwriteManual = false, scope = DEFAULT_SCOPE } = {}) {
  if (language === 'en') return { ...(await adminGetCms({ scope, language: 'en' })), stats: { total: CMS_FIELD_KEYS.size, cached: CMS_FIELD_KEYS.size, translated: 0 } }
  const master = await getMasterFields(scope)
  const entries = Object.entries(master).map(([key, text]) => ({ key, text }))
  const { stats } = await resolveEntries(language, entries, { scope, autoTranslate: true, overwriteManual, user: admin })
  if (stats.translated > 0) {
    await recordAudit({
      type: 'content.homepage_translated',
      category: 'content',
      actor: actorFor(admin),
      target: { type: 'homepage_cms', id: admin._id },
      params: { language, translated: stats.translated, cached: stats.cached },
    })
  }
  return { ...(await adminGetCms({ scope, language })), stats }
}
