import { z } from 'zod'
import { ENUMS } from '../../config/enums.js'
import { LIMITS } from '../../config/limits.js'
import { pageQuery } from '../../lib/pages.js'
import { objectId } from '../../lib/validate.js'
import { sectorKey } from '../jobs/jobs.schemas.js'
import { placeId } from '../places/places.schemas.js'

/* 2026-11-20: an agency's clients. Only the name is required; the rest can be added later. */
const C = LIMITS.company
const text = ({ min, max }) => z.string().trim().min(min).max(max)

export const clientBody = z.object({
  name: text(C.name),
  // 2026-11-24: a sector key (GET /meta/sectors) instead of a typed industry.
  sector: sectorKey.nullable().default(null),
  placeId: placeId.nullable().default(null),
  // An EU Jobs company this client is, so same-client rules match it exactly.
  linkedCompanyId: objectId.nullable().default(null),
})

export const clientParams = z.object({ id: objectId })
// 2026-12-03: Agency › Clients pages with a search; without `page` the whole list (at most LIMITS.agencyClient.max) for pickers.
export const clientsQuery = z.object({ q: z.string().trim().max(C.name.max).optional(), page: z.coerce.number().int().min(1).optional(), pageSize: pageQuery.pageSize })
export const companySearchQuery = z.object({ q: z.string().trim().min(2).max(C.name.max) })

/* 2026-11-20: the books */
// 2026-12-03: paged; `tab` is a Talent page tab (books: active; requests: requested or awaiting agreement), `candidateId` one person's row.
export const talentQuery = z.object({ status: z.enum(ENUMS.membershipStatus).optional(), tab: z.enum(['books', 'requests']).optional(), candidateId: objectId.optional(), ...pageQuery })
export const inviteBody = z.object({ candidateId: objectId })
export const companyParams = z.object({ companyId: objectId })
export const agreeBody = z.object({ version: z.number().int().min(1) })

/* 2026-11-20: placements */
export const placementsQuery = z.object({ view: z.enum(['offered', 'upcoming', 'running', 'over']).optional() })
// 2026-12-03: the agency's list pages (the candidate's own list has candidatePlacementsQuery).
export const agencyPlacementsQuery = placementsQuery.extend(pageQuery)
// 2026-12-03: the candidate's Agencies page (its placements, `confirmed` = every phase, and its agencies) pages too.
export const candidatePlacementsQuery = z.object({ view: z.enum(['offered', 'confirmed', 'upcoming', 'running', 'over']).optional(), ...pageQuery })
export const candidateAgenciesQuery = z.object(pageQuery)
export const endBody = z.object({ endDate: z.iso.date() })
export const rehireBody = z.object({ jobId: objectId })
export const checkQuery = z.object({ jobId: objectId })

/* Phase 6 (2026-11-23): a direct offer, and the on-books ranking for a job */
export const offerBody = z.object({ jobId: objectId, candidateId: objectId })
export const rankingQuery = z.object({ jobId: objectId, ...pageQuery })
export const rankingBody = z.object({ jobId: objectId })
