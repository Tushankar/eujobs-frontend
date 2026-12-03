import { api } from '@/app/api.js'

/* Moderation › Candidate verification (M-166) and Account review (M-165, P4-Q2): queues, details and decisions. */
export const moderationApi = api.injectEndpoints({
  endpoints: (build) => ({
    // 2026-12-03: every queue pages on the server ({ status, page, pageSize? }).
    getVerificationQueue: build.query({
      query: ({ status = 'in_review', ...params } = {}) => ({ url: '/admin/moderation/verification', params: { status, ...params } }),
      providesTags: ['VerificationQueue'],
    }),
    getVerificationSubmission: build.query({ query: (id) => `/admin/moderation/verification/${id}`, providesTags: ['VerificationQueue'] }),
    decideVerification: build.mutation({
      query: ({ id, ...body }) => ({ url: `/admin/moderation/verification/${id}/decision`, method: 'POST', body }),
      invalidatesTags: ['VerificationQueue'],
    }),
    // 2026-11-20: recruiters or agencies (`role`).
    getAccountQueue: build.query({
      query: ({ status = 'pending_review', role = 'recruiter', ...params } = {}) => ({ url: '/admin/moderation/accounts', params: { status, role, ...params } }),
      providesTags: ['AccountReview'],
    }),
    getAccount: build.query({ query: (userId) => `/admin/moderation/accounts/${userId}`, providesTags: ['AccountReview'] }),
    decideAccount: build.mutation({
      query: ({ userId, ...body }) => ({ url: `/admin/moderation/accounts/${userId}/decision`, method: 'POST', body }),
      invalidatesTags: ['AccountReview'],
    }),
    // Content cases (M-164, M-167, OQ-1)
    getModerationSummary: build.query({ query: () => '/admin/moderation/summary', providesTags: ['ContentCases'] }),
    getContentCases: build.query({ query: (params) => ({ url: '/admin/moderation/content', params }), providesTags: ['ContentCases'] }),
    getContentCase: build.query({ query: (id) => `/admin/moderation/content/${id}`, providesTags: ['ContentCases'] }),
    decideContentCase: build.mutation({
      query: ({ id, ...body }) => ({ url: `/admin/moderation/content/${id}/decision`, method: 'POST', body }),
      invalidatesTags: ['ContentCases', 'AdminJobs', 'AdminMetrics'],
    }),
    // Reviews for the landing page (2026-11-13)
    getReviewQueue: build.query({
      query: ({ status = 'pending', ...params } = {}) => ({ url: '/admin/moderation/reviews', params: { status, ...params } }),
      providesTags: ['AdminReviews'],
    }),
    decideReview: build.mutation({
      query: ({ id, ...body }) => ({ url: `/admin/moderation/reviews/${id}/decision`, method: 'POST', body }),
      invalidatesTags: ['AdminReviews', 'MyReview'],
    }),
    // A signed URL for a sensitive file (documents.view, §2.6)
    getAdminFileUrl: build.query({ query: (fileId) => `/admin/files/${fileId}`, keepUnusedDataFor: 0 }),
  }),
})

export const {
  useGetReviewQueueQuery,
  useDecideReviewMutation,
  useGetVerificationQueueQuery,
  useGetVerificationSubmissionQuery,
  useDecideVerificationMutation,
  useGetAccountQueueQuery,
  useGetAccountQuery,
  useDecideAccountMutation,
  useGetModerationSummaryQuery,
  useGetContentCasesQuery,
  useGetContentCaseQuery,
  useDecideContentCaseMutation,
  useGetAdminFileUrlQuery,
} = moderationApi
