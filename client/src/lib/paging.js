import { useEffect } from 'react'
import { api } from '@/app/api.js'

/**
 * A URL-paged table (owner 2026-12-03): `page` and `pageSize` live in the URL beside the filters (useUrlFilters), so
 * Back and reload return to the same page; a new filter or page size goes back to page 1 (setFilter does that).
 * `args` goes into the list query; `pager(data)` gives <Pagination> its props.
 */
export function useUrlPaging({ params, setFilter }) {
  const page = Number(params.get('page')) || 1
  const pageSize = Number(params.get('pageSize')) || undefined
  return {
    args: { page, ...(pageSize && { pageSize }) },
    pager: (data) => ({
      page: data.page,
      pageSize: data.pageSize,
      total: data.total,
      onChange: (next) => setFilter('page', next > 1 ? String(next) : ''),
      onPageSizeChange: (size) => setFilter('pageSize', String(size)),
    }),
  }
}

/**
 * Loads the next page into the cache while the current one is read, so "Next" shows at once. Only once the current
 * page arrived (`data` for these `args`), and not again while the cached one is younger than a minute.
 */
export function usePrefetchNextPage(endpoint, args, data) {
  const prefetch = api.usePrefetch(endpoint, { ifOlderThan: 60 })
  const next = data && data.page * data.pageSize < data.total ? data.page + 1 : 0
  const key = JSON.stringify(args)
  useEffect(() => {
    if (next) prefetch({ ...JSON.parse(key), page: next })
  }, [prefetch, key, next])
}
