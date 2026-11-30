import { Router } from 'express'
import { z } from 'zod'
import { isoLanguage, validate } from '../../lib/validate.js'
import { requireAuth, requireRole } from '../../middleware/auth.js'
import { requirePermission } from '../../middleware/permissions.js'
import * as cms from './cms.service.js'

/* /admin/content/homepage: viewing needs `content.view`, editing and AI sync need `content.manage`. */
export const adminRouter = Router()
adminRouter.use(requireAuth, requireRole('admin'))

const view = requirePermission('content.view')
const manage = requirePermission('content.manage')
const fieldsMap = z.record(z.string(), z.string())

adminRouter.get('/', view, validate({ query: z.object({ language: isoLanguage.default('en') }) }), async (req, res) => {
  res.json(await cms.adminGetCms({ language: req.query.language }))
})

adminRouter.patch('/', manage, validate({ body: z.object({ fields: fieldsMap }) }), async (req, res) => {
  res.json(await cms.adminUpdateMaster(req.user, req.body.fields))
})

adminRouter.patch(
  '/translations/:language',
  manage,
  validate({ params: z.object({ language: isoLanguage }), body: z.object({ fields: fieldsMap }) }),
  async (req, res) => {
    res.json(await cms.adminUpdateTranslation(req.user, req.params.language, req.body.fields))
  },
)

adminRouter.post(
  '/translations/:language/translate',
  manage,
  validate({ params: z.object({ language: isoLanguage }), body: z.object({ overwriteManual: z.boolean().default(false) }).default({}) }),
  async (req, res) => {
    res.json(await cms.adminTranslateLanguage(req.user, req.params.language, req.body))
  },
)
