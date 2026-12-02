import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import { AuditEvent } from '../modules/admin/admin.model.js'
import { HomepageContent, HomepageTranslation } from '../modules/landing/cms.model.js'
import { Faq } from '../modules/meta/meta.model.js'
import { User } from '../modules/users/users.model.js'
import { seedCatalog } from '../seed/catalog.js'
import { api, auth, createUser, useTestDb } from './helpers/index.js'

/*
 * 2026-12-02: the hero's and footer's social links. Placeholder links until an admin with content.manage
 * saves real https links in Website › Homepage; an empty link hides that icon.
 */
useTestDb([User, Faq, HomepageContent, HomepageTranslation, AuditEvent])
before(() => seedCatalog())

const v1 = '/api/v1'
const placeholders = {
  facebook: 'https://www.facebook.com/',
  youtube: 'https://www.youtube.com/',
  instagram: 'https://www.instagram.com/',
  x: 'https://x.com/',
  linkedin: 'https://www.linkedin.com/',
}

describe('social links', () => {
  it('sends the placeholder links with the landing data and the admin CMS', async () => {
    const landing = await api().get(`${v1}/landing?language=en`)
    assert.equal(landing.status, 200, JSON.stringify(landing.body))
    assert.deepEqual(landing.body.contact.social, placeholders)
    const admin = await createUser({ role: 'admin', isOwner: true })
    assert.deepEqual((await api().get(`${v1}/admin/content/homepage`).set(auth(admin))).body.socialLinks, placeholders)
  })

  it('lets content.manage save https links or hide one; content.view cannot', async () => {
    const viewer = await createUser({ role: 'admin', adminAccess: { granted: ['content.view'] } })
    const editor = await createUser({ role: 'admin', adminAccess: { granted: ['content.view', 'content.manage'] } })
    const body = { ...placeholders, facebook: 'https://www.facebook.com/eujobs', x: '', linkedin: 'https://www.linkedin.com/company/eujobs' }
    const path = `${v1}/admin/content/homepage/social-links`

    assert.equal((await api().patch(path).set(auth(viewer)).send(body)).status, 403)
    for (const url of ['http://www.facebook.com/eujobs', 'javascript:alert(1)', 'not a link']) {
      assert.equal((await api().patch(path).set(auth(editor)).send({ ...body, youtube: url })).status, 422, url)
    }

    const saved = await api().patch(path).set(auth(editor)).send(body)
    assert.equal(saved.status, 200, JSON.stringify(saved.body))
    assert.deepEqual(saved.body, body)
    assert.deepEqual((await api().get(`${v1}/landing?language=fr`)).body.contact.social, body)
    assert.ok(await AuditEvent.exists({ type: 'content.homepage_updated' }))
  })
})
