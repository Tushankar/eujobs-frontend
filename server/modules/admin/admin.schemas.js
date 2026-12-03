import { IANAZone } from 'luxon'
import { z } from 'zod'
import { ENUMS } from '../../config/enums.js'
import { LIMITS } from '../../config/limits.js'
import { pageQuery } from '../../lib/pages.js'
import { objectId } from '../../lib/validate.js'
import { email, fullName } from '../auth/auth.schemas.js'

const { name, description, department } = LIMITS.adminRole
const permissions = z.array(z.enum(ENUMS.permission))
const country = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/)
const q = z.string().trim().max(100)

export const idParams = z.object({ id: objectId })

// M-158, A: admin §2.2: name 2–40, description ≤ 240, at least one permission.
export const roleBody = z.object({
  name: z.string().trim().min(name.min).max(name.max),
  description: z.string().trim().max(description.max).default(''),
  scope: z.enum(ENUMS.roleScope),
  permissions: permissions.min(1).transform((ids) => [...new Set(ids)]),
})

export const accessBody = z.object({
  roleId: objectId.nullable(),
  department: z.string().trim().max(department.max).default(''),
  granted: permissions.default([]),
  removed: permissions.default([]),
})

// U21: the role is chosen at invite.
export const inviteBody = z.object({ email, fullName, roleId: objectId, department: z.string().trim().max(department.max).default('') })

// M-161, M-169, M-138: one table per role; the candidate filters apply to candidates only.
export const usersQuery = z.object({
  // 2026-11-20: agencies have their own table, like recruiters.
  role: z.enum(['candidate', 'recruiter', 'agency']),
  q: q.optional(),
  status: z.enum(ENUMS.userStatus).optional(),
  state: z.enum(['pending', 'approved', 'rejected', 'suspended']).optional(),
  country: country.optional(),
  verification: z.enum(['not_started', 'in_review', 'partial', 'verified']).optional(),
  plan: z.enum(ENUMS.planKey).optional(),
  // 'none', the EU group or a country (worldwide since 2026-11-16).
  // An old link's 'uk' is the United Kingdom ('eu' upper-cases to the EU group).
  rightToWork: z
    .union([z.literal('none'), z.string().trim().toUpperCase().regex(/^([A-Z]{2}|EU)$/).transform((region) => (region === 'UK' ? 'GB' : region))])
    .optional(),
  ...pageQuery,
})

// 2026-12-03: a plain paged list (Reports history).
export const listQuery = z.object(pageQuery)
// 2026-12-03: Access management searches on the server.
export const rolesQuery = z.object({ q: q.optional(), status: z.enum(ENUMS.roleStatus).optional(), ...pageQuery })
export const accessUsersQuery = z.object({ q: q.optional(), ...pageQuery })
// 2026-12-03: how many applications and courses the user detail page shows ("Show more" raises them).
const shownRows = z.coerce.number().int().min(1).max(LIMITS.pages.maxLimit).optional()
export const userDetailQuery = z.object({ applications: shownRows, courses: shownRows })

export const auditQuery = z.object({
  category: z.enum(ENUMS.auditCategory).optional(),
  actorType: z.enum(ENUMS.actorType).optional(),
  q: q.optional(),
  ...pageQuery,
})

export const paymentsQuery = z.object({
  q: q.optional(),
  status: z.enum(ENUMS.paymentStatus).optional(),
  payer: z.enum(['candidate', 'recruiter', 'agency']).optional(),
  kind: z.enum(ENUMS.paymentKind).optional(),
  source: z.enum(ENUMS.paymentSource).optional(),
  country: country.optional(),
  ...pageQuery,
})

export const statsQuery = z.object({ country: country.optional() })

// M-170: the browser's IANA time zone; M-138: jobs (and their applications) may be REMOTE.
const timeZone = z.string().refine((zone) => IANAZone.isValidZone(zone), 'invalid')
const anyCountry = z.string().trim().toUpperCase().regex(/^([A-Z]{2}|REMOTE)$/)

export const metricsQuery = z.object({ country: anyCountry.optional() })
export const dashboardQuery = z.object({ period: z.enum(ENUMS.dashboardPeriod).default('30d'), tz: timeZone, country: anyCountry.optional() })
export const activityQuery = z.object({ period: z.enum(ENUMS.reportPeriod), tz: timeZone, country: anyCountry.optional() })

// P10-Q14
export const applicationsQuery = z.object({
  q: q.optional(),
  status: z.enum(ENUMS.applicationStatus).optional(),
  country: anyCountry.optional(),
  ...pageQuery,
})

// M-181 … M-183: multipart fields arrive as text.
export const reportBody = z.object({
  type: z.enum(ENUMS.reportType),
  period: z.enum(ENUMS.reportPeriod),
  brief: z.string().trim().max(LIMITS.reportBrief.max).default(''),
  tz: timeZone,
})
