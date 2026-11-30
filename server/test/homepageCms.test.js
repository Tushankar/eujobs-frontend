import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import { AuditEvent } from '../modules/admin/admin.model.js'
import { AiUsage, ApiUsage } from '../modules/ai/ai.model.js'
import { HomepageContent, HomepageTranslation } from '../modules/landing/cms.model.js'
import { Faq } from '../modules/meta/meta.model.js'
import { User } from '../modules/users/users.model.js'
import { seedCatalog } from '../seed/catalog.js'
import { aiStub } from './helpers/ai.js'
import { api, auth, createUser, useTestDb } from './helpers/index.js'

/*
 * Homepage CMS and token-saving stored AI translations:
 *   - Visitors can view /landing in any ISO 639-1 language (not just en/es/fr).
 *   - Translations are stored per field with the English sourceHash, so repeating requests cost 0 AI tokens
 *     and editing 1 CMS field re-translates ONLY that 1 changed field.
 *   - Admin manual edits are marked manual and never overwritten by AI.
 */
useTestDb([User, Faq, HomepageContent, HomepageTranslation, ApiUsage, AiUsage, AuditEvent])
before(() => seedCatalog())

const v1 = '/api/v1'
const owner = () => createUser({ role: 'admin', isOwner: true })

function installEchoTranslator() {
  aiStub.reply = (request) => {
    const items = JSON.parse(request.input)
    const tag = request.instructions.match(/Write every text value in (.+)\./)?.[1] ?? 'tr'
    return { items: items.map(({ key, text }) => ({ key, text: `[${tag}] ${text}` })) }
  }
}

describe('Homepage CMS & stored multi-language AI translations', () => {
  it('translates non-EU languages once, stores them in MongoDB, and spends 0 AI tokens on subsequent requests', async () => {
    aiStub.reset()
    installEchoTranslator()
    await Faq.create({
      audiences: ['candidate'],
      order: 1,
      question: { en: 'Can I apply globally?', es: '¿Puedo postular?', fr: 'Puis-je postuler ?' },
      answer: { en: 'Yes.', es: 'Sí.', fr: 'Oui.' },
    })

    // 2026-11-30: a visitor is answered at once in English while the language is translated in the background.
    const opened = await api().get(`${v1}/landing?language=ja`)
    assert.equal(opened.status, 200, JSON.stringify(opened.body))
    assert.equal(opened.body.translating, true)
    assert.equal(opened.body.cms.landing.hero.titleLead, 'Find a Dream Job')
    let first = opened
    for (let tries = 0; first.body.translating && tries < 50; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      first = await api().get(`${v1}/landing?language=ja`)
    }
    assert.equal(first.body.translating, false)
    assert.ok(first.body.cms.landing.hero.titleLead.startsWith('[Japanese] '))
    // The top of the page goes first, in its own small call.
    const heroCall = aiStub.calls.map((call) => JSON.parse(call.input).map((item) => item.key)).find((keys) => keys.includes('landing:hero.titleLead'))
    assert.ok(heroCall.length <= 12, heroCall.join(', '))
    assert.ok(heroCall.every((key) => key.startsWith('landing:hero.')), heroCall.join(', '))
    assert.equal(first.body.faqs[0].question, '[Japanese] Can I apply globally?')
    const callsAfterFirst = aiStub.calls.length
    assert.ok(callsAfterFirst >= 1)

    const stored = await HomepageTranslation.findOne({ scope: 'main', language: 'ja' }).lean()
    assert.ok(stored)
    assert.ok(Object.keys(stored.fields).length > 50)

    // Clear in-memory landingCache indirectly by creating a new CMS update? No — first test a fresh GET /landing?language=ja
    // directly via resolveHomepage (which reads MongoDB, bypassing landingCache).
    const { resolveHomepage } = await import('../modules/landing/cms.service.js')
    const callsBeforeRepeat = aiStub.calls.length
    const repeat = await resolveHomepage('ja')
    assert.equal(aiStub.calls.length, callsBeforeRepeat)
    assert.equal(repeat.stats.translated, 0)
    assert.ok(repeat.stats.cached > 50)
  })

  it('re-translates ONLY the single changed field when an admin updates English CMS copy', async () => {
    aiStub.reset()
    installEchoTranslator()
    const admin = await owner()

    // Seed stored Japanese translation first.
    await api().post(`${v1}/admin/content/homepage/translations/ja/translate`).set(auth(admin)).send({})
    const callsAfterSeed = aiStub.calls.length
    assert.ok(callsAfterSeed >= 1)

    // Edit ONE field in the English CMS.
    const updatedText = 'Build Your Global Career'
    const patch = await api()
      .patch(`${v1}/admin/content/homepage`)
      .set(auth(admin))
      .send({ fields: { 'landing:hero.titleLead': updatedText } })
    assert.equal(patch.status, 200, JSON.stringify(patch.body))
    assert.equal(patch.body.values['landing:hero.titleLead'], updatedText)
    assert.equal(patch.body.meta['landing:hero.titleLead'].status, 'custom')

    // Check English landing returns the new CMS headline with 0 AI calls.
    const callsBeforeEn = aiStub.calls.length
    const enRes = await api().get(`${v1}/landing?language=en`)
    assert.equal(enRes.body.cms.landing.hero.titleLead, updatedText)
    assert.equal(aiStub.calls.length, callsBeforeEn)

    // Now sync Japanese: ONLY 1 field must be sent to OpenAI, all other fields reused from MongoDB!
    const sync = await api().post(`${v1}/admin/content/homepage/translations/ja/translate`).set(auth(admin)).send({})
    assert.equal(sync.status, 200, JSON.stringify(sync.body))
    assert.equal(sync.body.stats.translated, 1)
    assert.ok(sync.body.stats.cached > 50)
    assert.equal(aiStub.calls.length, callsBeforeEn + 1)
    const sentItems = JSON.parse(aiStub.calls.at(-1).input)
    assert.deepEqual(sentItems, [{ key: 'landing:hero.titleLead', text: updatedText }])
    assert.equal(sync.body.values['landing:hero.titleLead'], `[Japanese] ${updatedText}`)
  })

  it('preserves manual admin translations and enforces content.view / content.manage', async () => {
    aiStub.reset()
    installEchoTranslator()
    const viewer = await createUser({ role: 'admin', adminAccess: { granted: ['content.view'] } })
    const editor = await createUser({ role: 'admin', adminAccess: { granted: ['content.view', 'content.manage'] } })

    assert.equal((await api().get(`${v1}/admin/content/homepage?language=de`).set(auth(viewer))).status, 200)
    assert.equal((await api().patch(`${v1}/admin/content/homepage`).set(auth(viewer)).send({ fields: { 'landing:hero.titleLead': 'Hi' } })).status, 403)

    const manualSave = await api()
      .patch(`${v1}/admin/content/homepage/translations/de`)
      .set(auth(editor))
      .send({ fields: { 'landing:hero.titleLead': 'Finde deinen Traumjob' } })
    assert.equal(manualSave.status, 200, JSON.stringify(manualSave.body))
    assert.equal(manualSave.body.meta['landing:hero.titleLead'].status, 'manual')

    // Translating missing German fields must NOT overwrite the manual field.
    const sync = await api().post(`${v1}/admin/content/homepage/translations/de/translate`).set(auth(editor)).send({})
    assert.equal(sync.status, 200)
    assert.equal(sync.body.values['landing:hero.titleLead'], 'Finde deinen Traumjob')
    assert.equal(sync.body.meta['landing:hero.titleLead'].status, 'manual')

    // A second sync costs 0 tokens (0 translated).
    const callsBefore = aiStub.calls.length
    const secondSync = await api().post(`${v1}/admin/content/homepage/translations/de/translate`).set(auth(editor)).send({})
    assert.equal(secondSync.body.stats.translated, 0)
    assert.equal(aiStub.calls.length, callsBefore)
  })
})
