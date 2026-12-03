import { z } from 'zod'
import { LIMITS } from '../config/limits.js'
import { versionedCache } from './writeVersions.js'

/*
 * Server pagination (M-206, §2.3; every list since 2026-12-03): `page` from 1, `pageSize` one of the offered sizes.
 * A page past the end answers the last page, so deleting the last row of a page never shows an empty table.
 */
const P = LIMITS.pages
export const pageQuery = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(P.maxPageSize).default(P.pageSize),
}

/** The same with another default size (a feed's "Show more" step). */
export const pageQueryOf = (pageSize) => ({ ...pageQuery, pageSize: pageQuery.pageSize.default(pageSize) })

const lastPage = (total, pageSize) => Math.max(1, Math.ceil(total / pageSize))

/** One page of rows already in memory (cached rows filtered in JS). */
export function paginate(items, { page, pageSize }) {
  const current = Math.min(page, lastPage(items.length, pageSize))
  return { items: items.slice((current - 1) * pageSize, current * pageSize), total: items.length, page: current, pageSize }
}

/**
 * One page straight from Mongo: the count, then skip/limit. `sort` must end in a unique key (`_id`) so rows never
 * repeat or go missing between pages. `query(find)` may add a projection, lean() or populate to the find.
 */
export async function findPage(Model, filter, { sort, page, pageSize }, query = (find) => find) {
  const total = await Model.countDocuments(filter)
  const current = Math.min(page, lastPage(total, pageSize))
  const items = await query(Model.find(filter).sort(sort).skip((current - 1) * pageSize).limit(pageSize))
  return { items, total, page: current, pageSize }
}

/**
 * Rows that need joins or computed fields to filter (admin Candidates: plan, verification) are built once and kept
 * until one of `models` is written (or `ttlMs` passes); each page then filters and slices the cached rows. Keyed per
 * user or per search, at most `maxEntries` are kept.
 */
export function rowCache(models, { ttlMs = LIMITS.pages.rowCacheMs, maxEntries = 200 } = {}) {
  return versionedCache({ models, ttlMs, maxEntries })
}
