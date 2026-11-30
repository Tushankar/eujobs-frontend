import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import { getToken } from './token.js'
import { openUpgrade } from './upgrade.js'

/*
 * One RTK Query API (§2.15). Feature groups add endpoints with api.injectEndpoints in their own
 * api.js. Errors arrive as { status, data: { error: { code, fields, params } } } (§2.3).
 */
export const API_BASE = `${import.meta.env.VITE_API_URL ?? ''}/api/v1`

const rawBaseQuery = fetchBaseQuery({
  baseUrl: API_BASE,
  prepareHeaders(headers) {
    const token = getToken()
    if (token) headers.set('Authorization', `Bearer ${token}`)
    return headers
  },
})

// Set by app/session.js, which owns sign-out (it imports this module, so it registers itself).
let onAuthRequired = () => {}
export function setAuthRequiredHandler(handler) {
  onAuthRequired = handler
}

/**
 * M-011: an expired or revoked session clears the token and returns to sign-in with ?next.
 * M-118: a 402 PLAN_REQUIRED anywhere opens the upgrade dialog.
 */
async function baseQueryWithReauth(args, queryApi, extraOptions) {
  const result = await rawBaseQuery(args, queryApi, extraOptions)
  const error = result.error?.data?.error
  if (error?.code === 'AUTH_REQUIRED' && getToken()) onAuthRequired(queryApi.dispatch)
  if (error?.code === 'PLAN_REQUIRED') queryApi.dispatch(openUpgrade(error.params?.entitlement))
  return result
}

/** For mutations that answer with the new /me: write it straight into the getMe cache. */
export const writesMe = {
  async onQueryStarted(arg, { dispatch, queryFulfilled }) {
    try {
      const { data } = await queryFulfilled
      dispatch(api.util.upsertQueryData('getMe', undefined, data))
    } catch {
      // A failed mutation leaves /me as it was; the caller shows the error.
    }
  },
}

const TAG_TYPES = [
    'Me',
    'Sessions',
    'Countries',
    'Config',
    'Faqs',
    'Legal',
    'Profile',
    'Cv',
    'Verification',
    'Privacy',
    'VerificationQueue',
    'Onboarding',
    'AccountReview',
    'Company',
    'RecruiterJobs',
    'Jobs',
    'SavedJobs',
    'CandidateOverview',
    'Discovery',
    'Shortlist',
    'CandidateNotes',
    'CandidateActivity',
    'CandidateCv',
    'CvRequests',
    'RecruiterOverview',
    'Plans',
    'Subscription',
    'Payments',
    'Enrollments',
    'Applications',
    'Counters',
    'CompanyApplications',
    'Pipeline',
    'Conversations',
    'JobAlerts',
    'Courses',
    'AdminCourses',
    'Certificates',
    'MatchingPolicies',
    'Oversight',
    'AiStatus',
    'AiUsage',
    'Insights',
    'AdminJobs',
    'AdminRoles',
    'AdminAccess',
    'AdminUsers',
    'AdminPayments',
    'AdminPlans',
    'AuditEvents',
    'ContentCases',
    'AdminApplications',
    'AdminMetrics',
    'AdminReports',
    'Notifications',
    'Interviews',
    'MyReview',
    'AdminReviews',
    'AdminBlog',
    'Subscribers',
    'NewsletterIssues',
    // 2026-11-20: agencies
    'AgencyClients',
    'AgencyAgreement',
    'AgencyTalent',
    'AgencyPlacements',
    // 2026-11-20 (phase 5): the candidate's agencies and placements
    'CandidateAgencies',
    'CandidatePlacements',
    // 2026-11-24: job sectors (GET /meta/sectors; admin › Website › Sectors changes them)
    'Sectors',
    'AdminSectors',
    'AdminSites',
    'AdminHomepage',
    'Landing',
]

/**
 * A new header country (or Worldwide) changes what almost every list holds: jobs, candidates, prices in its currency
 * (owner 2026-11-19: it showed only after a reload). /me itself comes back from the PATCH (writesMe).
 */
const COUNTRY_TAGS = TAG_TYPES.filter((tag) => tag !== 'Me')
const changesCountry = (body) => body?.pickerCountry !== undefined || body?.jobsWorldwide !== undefined

export const api = createApi({
  reducerPath: 'api',
  baseQuery: baseQueryWithReauth,
  tagTypes: TAG_TYPES,
  // Perf 2026-11-24: a page opened again within 5 minutes shows its last data at once (no skeleton); data older than
  // 60 s is refetched in the background, as it was before when the 60 s cache had expired.
  keepUnusedDataFor: 300,
  refetchOnMountOrArgChange: 60,
  endpoints: (build) => ({
    getMe: build.query({ query: () => '/me', providesTags: ['Me'] }),
    updateMe: build.mutation({
      query: (body) => ({ url: '/me', method: 'PATCH', body }),
      ...writesMe,
      invalidatesTags: (result, error, body) => (!error && changesCountry(body) ? COUNTRY_TAGS : []),
    }),
    // The first-login product tour was finished or skipped (me.tourPending turns false).
    finishTour: build.mutation({ query: () => ({ url: '/me/tour', method: 'POST' }), ...writesMe }),
    // 2026-11-17: a success modal was seen (CelebrationHost); /me refreshes without it.
    markCelebrationSeen: build.mutation({ query: (id) => ({ url: `/me/celebrations/${id}/seen`, method: 'POST' }), invalidatesTags: ['Me'] }),
    getConfig: build.query({ query: () => '/meta/config', providesTags: ['Config'] }),
    getCountries: build.query({ query: () => '/meta/countries', transformResponse: (response) => response.items, providesTags: ['Countries'] }),
    // 2026-11-24: job sectors with their names in every language (hidden ones flagged).
    getSectors: build.query({ query: () => '/meta/sectors', transformResponse: (response) => response.items, providesTags: ['Sectors'] }),
    // 2026-11-24: the sector site of this domain ({ site, mainOrigin }; site null on the main site).
    getSite: build.query({ query: (host) => ({ url: '/meta/site', params: { host } }) }),
    // ISO 639-1 codes (M-020) for profile and job language fields; names come from Intl.DisplayNames.
    getLanguageCodes: build.query({ query: () => '/meta/languages', transformResponse: (response) => response.items }),
    // City fields of every role (G-1, §2.16): the server proxies Google in the user's language.
    getPlaceSuggestions: build.query({
      query: ({ input, sessionToken }) => ({ url: '/places/autocomplete', params: { input, sessionToken } }),
      transformResponse: (response) => response.items,
    }),
    getPlace: build.query({ query: ({ placeId, sessionToken }) => ({ url: `/places/${placeId}`, params: { sessionToken } }) }),
  }),
})

export const {
  useGetMeQuery,
  useUpdateMeMutation,
  useFinishTourMutation,
  useMarkCelebrationSeenMutation,
  useGetConfigQuery,
  useGetCountriesQuery,
  useGetSectorsQuery,
  useGetSiteQuery,
  useGetLanguageCodesQuery,
  useGetPlaceSuggestionsQuery,
  useLazyGetPlaceQuery,
} = api

/** A multipart body (§2.6): the file under `file`, plus text fields; empty fields are left out. */
export function formData(file, fields = {}) {
  const body = new FormData()
  for (const [name, value] of Object.entries(fields)) if (value != null && value !== '') body.append(name, value)
  if (file) body.append('file', file)
  return body
}

/** The API error code of a failed request, or NETWORK_ERROR when the server could not be reached. */
export function errorCode(error) {
  return error?.data?.error?.code ?? 'NETWORK_ERROR'
}
