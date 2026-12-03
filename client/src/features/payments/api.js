import { api } from '@/app/api.js'
import { tableState } from '@/components/common/tableState.js'
import { usePrefetchNextPage, useUrlPaging } from '@/lib/paging.js'
import { useUrlFilters } from '@/lib/useUrlFilters.js'

/* Payments shared by candidates and recruiters (M-122, M-124, M-125): quote, hosted Checkout, own payment rows. */
export const paymentsApi = api.injectEndpoints({
  endpoints: (build) => ({
    // The confirm step shows the server's item, price and currency (M-124).
    getQuote: build.query({ query: (params) => ({ url: '/payments/quote', params }) }),
    createCheckoutSession: build.mutation({ query: (body) => ({ url: '/payments/checkout-sessions', method: 'POST', body }) }),
    getCheckoutSession: build.query({ query: (id) => `/payments/checkout-sessions/${id}` }),
    // 2026-12-03: one page (`{ page, pageSize }`) of own payments.
    getMyPayments: build.query({ query: (params) => ({ url: '/me/payments', params }), providesTags: ['Payments'] }),
  }),
})

export const { useGetQuoteQuery, useCreateCheckoutSessionMutation, useGetCheckoutSessionQuery, useGetMyPaymentsQuery } = paymentsApi

/**
 * Billing's payment history as a server-paged table (2026-12-03; candidate and recruiter Settings): the page and page
 * size live in the URL. `pager` is <Pagination>'s props once the first page arrived.
 */
export function useMyPaymentsTable() {
  const urlFilters = useUrlFilters()
  const paging = useUrlPaging(urlFilters)
  const result = useGetMyPaymentsQuery(paging.args)
  usePrefetchNextPage('getMyPayments', paging.args, result.currentData)
  const payments = result.data?.items ?? []
  return { payments, total: result.data?.total ?? 0, isLoading: result.isLoading, busy: tableState(result, payments).busy, pager: result.data && paging.pager(result.data) }
}
