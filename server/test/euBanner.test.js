import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import { AuditEvent } from '../modules/admin/admin.model.js'
import { HomepageContent, HomepageTranslation } from '../modules/landing/cms.model.js'
import { Faq } from '../modules/meta/meta.model.js'
import { User } from '../modules/users/users.model.js'
import { seedCatalog } from '../seed/catalog.js'
import { api, auth, createUser, useTestDb } from './helpers/index.js'

/*
 * 2026-11-30: the EU flag band under the public nav. On by default, linking to EU Careers; admins with content.manage
 * turn it off or change the (https) link; its words are Homepage CMS fields in every bundled language.
 */
useTestDb([User, Faq, HomepageContent, HomepageTranslation, AuditEvent])
before(() => seedCatalog())

const v1 = '/api/v1'

describe('EU banner', () => {
  it('is on by default, links to EU Careers, and its words are CMS fields in en/es/fr', async () => {
    const en = await api().get(`${v1}/landing?language=en`)
    assert.equal(en.status, 200, JSON.stringify(en.body))
    assert.deepEqual(en.body.euBanner, { enabled: true, url: 'https://eu-careers.europa.eu/en' })
    assert.equal(en.body.cms.landing.euBanner.link, 'Browse EU Careers')
    const fr = await api().get(`${v1}/landing?language=fr`)
    assert.equal(fr.body.cms.landing.euBanner.link, 'Voir EU Careers')

    const admin = await createUser({ role: 'admin', isOwner: true })
    const cms = await api().get(`${v1}/admin/content/homepage`).set(auth(admin))
    assert.deepEqual(cms.body.euBanner, { enabled: true, url: 'https://eu-careers.europa.eu/en' })
    assert.deepEqual(
      cms.body.sections.find((section) => section.id === 'euBanner').fields.map((field) => field.key),
      ['landing:euBanner.text', 'landing:euBanner.link', 'landing:euBanner.note'],
    )
  })

  it('lets content.manage turn it off and change the link (https only); content.view cannot', async () => {
    const viewer = await createUser({ role: 'admin', adminAccess: { granted: ['content.view'] } })
    const editor = await createUser({ role: 'admin', adminAccess: { granted: ['content.view', 'content.manage'] } })
    const body = { enabled: false, url: 'https://eu-careers.europa.eu/fr' }

    assert.equal((await api().patch(`${v1}/admin/content/homepage/eu-banner`).set(auth(viewer)).send(body)).status, 403)
    for (const url of ['http://eu-careers.europa.eu/en', 'javascript:alert(1)', 'not a link']) {
      const bad = await api().patch(`${v1}/admin/content/homepage/eu-banner`).set(auth(editor)).send({ ...body, url })
      assert.equal(bad.status, 422, url)
    }

    const saved = await api().patch(`${v1}/admin/content/homepage/eu-banner`).set(auth(editor)).send(body)
    assert.equal(saved.status, 200, JSON.stringify(saved.body))
    assert.deepEqual(saved.body, body)
    const landing = await api().get(`${v1}/landing?language=es`)
    assert.deepEqual(landing.body.euBanner, body)
    assert.ok(await AuditEvent.exists({ type: 'content.homepage_updated' }))
  })
})
