import { Router } from 'express'
import { z } from 'zod'
import { siteLanguage, validate } from '../../lib/validate.js'
import { requireAuth, requireRole } from '../../middleware/auth.js'
import { requirePermission } from '../../middleware/permissions.js'
import * as cms from './cms.service.js'
import { warmLandingTranslations } from './landing.service.js'

/* /admin/content/homepage: viewing needs `content.view`, editing and AI sync need `content.manage`. */
export const adminRouter = Router()
adminRouter.use(requireAuth, requireRole('admin'))

const view = requirePermission('content.view')
const manage = requirePermission('content.manage')
const fieldsMap = z.record(z.string(), z.string())

adminRouter.get('/', view, validate({ query: z.object({ language: siteLanguage.default('en') }) }), async (req, res) => {
  res.json(await cms.adminGetCms({ language: req.query.language }))
})

adminRouter.patch('/', manage, validate({ body: z.object({ fields: fieldsMap }) }), async (req, res) => {
  res.json(await cms.adminUpdateMaster(req.user, req.body.fields))
  // 2026-11-30: the changed fields are translated into the popular languages now, not on a visitor's first open.
  warmLandingTranslations()
})

// 2026-11-30: the EU banner's switch and link; only https links to an outside site.
const httpsUrl = z.string().trim().max(500).url().refine((value) => value.startsWith('https://'), 'https_only')

adminRouter.patch('/eu-banner', manage, validate({ body: z.object({ enabled: z.boolean(), url: httpsUrl }) }), async (req, res) => {
  res.json(await cms.adminUpdateEuBanner(req.user, req.body))
})

adminRouter.patch(
  '/translations/:language',
  manage,
  validate({ params: z.object({ language: siteLanguage }), body: z.object({ fields: fieldsMap }) }),
  async (req, res) => {
    res.json(await cms.adminUpdateTranslation(req.user, req.params.language, req.body.fields))
  },
)

adminRouter.post(
  '/translations/:language/translate',
  manage,
  validate({ params: z.object({ language: siteLanguage }), body: z.object({ overwriteManual: z.boolean().default(false) }).default({}) }),
  async (req, res) => {
    res.json(await cms.adminTranslateLanguage(req.user, req.params.language, req.body))
  },
)
