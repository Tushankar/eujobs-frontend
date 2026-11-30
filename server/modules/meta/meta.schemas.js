import { z } from 'zod'
import { ENUMS } from '../../config/enums.js'
import { isoLanguage } from '../../lib/validate.js'

const language = z.enum(ENUMS.language)

export const legalParams = z.object({ doc: z.enum(ENUMS.legalDoc) })
export const legalQuery = z.object({ language: isoLanguage.default('en') })
export const faqQuery = z.object({ language: language.optional() })
// `role`: the public pricing page asks for either role's plans.
export const plansQuery = z.object({ currency: z.string().trim().toUpperCase().length(3).optional(), language: isoLanguage.optional(), role: z.enum(['candidate', 'recruiter', 'agency']).optional() })
