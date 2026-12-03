import { useEffect, useLayoutEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api, writesMe } from '@/app/api.js'
import { useSite } from '@/app/site.js'
import { applyCmsResources } from '@/i18n/index.js'

/*
 * Legal texts (M-191, OD12) and their acceptance (U22); the public landing page's live data; the public blog, pricing
 * and newsletter double opt-in (2026-11-13); the public job list (2026-11-16).
 */
export const publicApi = api.injectEndpoints({
  endpoints: (build) => ({
    getLegal: build.query({ query: ({ doc, language }) => `/legal/${doc}?language=${language}`, providesTags: ['Legal'] }),
    // `site`: the sector site's host (2026-11-24), whose own jobs and counts it returns.
    getLanding: build.query({ query: ({ language, site }) => ({ url: '/landing', params: { language, ...(site && { site }) } }), providesTags: ['Landing'] }),
    // The search form's suggestions (a few matching jobs, or `places: '1'` for the places that have jobs).
    getPublicJobs: build.query({ query: (params) => ({ url: '/landing/jobs', params }) }),
    // 2026-12-03: /jobs loads the next page below ("Show more"); a `?job=` beyond the loaded pages opens by id.
    getPublicJobsFeed: build.infiniteQuery({
      infiniteQueryOptions: { initialPageParam: 1, getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined) },
      query: ({ queryArg, pageParam }) => ({ url: '/landing/jobs', params: { ...queryArg, page: pageParam } }),
    }),
    getPublicJob: build.query({ query: ({ id, site }) => ({ url: `/landing/jobs/${id}`, params: site ? { site } : {} }) }),
    getCityNear: build.query({ query: (params) => ({ url: '/landing/near', params }) }),
    acceptLegal: build.mutation({ query: () => ({ url: '/me/legal/accept', method: 'POST' }), ...writesMe }),
    getBlogPosts: build.query({ query: ({ language, page }) => ({ url: '/blog', params: { language, page } }) }),
    getBlogPost: build.query({ query: (slug) => `/blog/${slug}` }),
    getPublicPlans: build.query({
      query: ({ role, language }) => ({ url: '/plans', params: { role, language } }),
      transformResponse: (response) => response.items,
    }),
    subscribeNewsletter: build.mutation({ query: (body) => ({ url: '/newsletter', method: 'POST', body }) }),
    confirmNewsletter: build.mutation({ query: (token) => ({ url: '/newsletter/confirm', method: 'POST', body: { token } }) }),
    unsubscribeNewsletter: build.mutation({ query: (token) => ({ url: '/newsletter/unsubscribe', method: 'POST', body: { token } }) }),
  }),
})

/** GET /landing in the reader's language, for this domain's sector site (or the main site). */
export function useLanding() {
  const { i18n } = useTranslation()
  const { host } = useSite()
  const language = i18n.language
  // 2026-11-30: a language opened for the first time comes back in English while the server translates it; ask again
  // every 1.5 s until the translation is in (the answer stops saying `translating`). The server translates the top of the
  // page first and saves each part as it lands, so the page fills in from the top.
  const [translating, setTranslating] = useState(false)
  const result = publicApi.useGetLandingQuery({ language, site: host }, { pollingInterval: translating ? 1500 : 0 })
  const stillTranslating = Boolean(result.currentData?.translating)
  useEffect(() => setTranslating(stillTranslating), [stillTranslating])
  // 2026-11-30: `currentData`, not `data`: while the new language loads, `data` is still the previous language's copy,
  // which would overwrite the new language's bundle (French page showing English until /landing answered).
  const cms = result.currentData?.cms
  useLayoutEffect(() => {
    if (cms) applyCmsResources(language, cms)
  }, [language, cms])
  return result
}

export const {
  useGetLegalQuery,
  useGetLandingQuery,
  useGetPublicJobsQuery,
  useGetPublicJobsFeedInfiniteQuery,
  useGetPublicJobQuery,
  useLazyGetCityNearQuery,
  useAcceptLegalMutation,
  useGetBlogPostsQuery,
  useGetBlogPostQuery,
  useGetPublicPlansQuery,
  useSubscribeNewsletterMutation,
  useConfirmNewsletterMutation,
  useUnsubscribeNewsletterMutation,
} = publicApi
