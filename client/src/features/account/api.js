import { api, writesMe } from '@/app/api.js'
import { setToken } from '@/app/token.js'

/* The signed-in account's own settings (M-010, M-095). */
export const accountApi = api.injectEndpoints({
  endpoints: (build) => ({
    changePassword: build.mutation({ query: (body) => ({ url: '/me/password', method: 'POST', body }) }),
    setNotifications: build.mutation({ query: (body) => ({ url: '/me/notifications', method: 'PATCH', body }), ...writesMe }),
    // M-188, M-189: erasure (candidate) or account deletion (recruiter), with the current password.
    deleteAccount: build.mutation({ query: (body) => ({ url: '/me', method: 'DELETE', body }) }),
    // 2026-11-13: the user's review of the platform for the landing page (moderated).
    getMyReview: build.query({ query: () => '/me/review', transformResponse: (response) => response.review, providesTags: ['MyReview'] }),
    saveMyReview: build.mutation({ query: (body) => ({ url: '/me/review', method: 'PUT', body }), invalidatesTags: ['MyReview', 'AdminReviews'] }),
    deleteMyReview: build.mutation({ query: () => ({ url: '/me/review', method: 'DELETE' }), invalidatesTags: ['MyReview', 'AdminReviews'] }),
    // 2026-11-18: signed-in devices and sign-in history; 2026-12-03: the history a page at a time (`{ filter, pageSize }`),
    // each page with the active devices and the count of each filter.
    getSessions: build.infiniteQuery({
      infiniteQueryOptions: { initialPageParam: 1, getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined) },
      query: ({ queryArg, pageParam }) => ({ url: '/me/sessions', params: { ...queryArg, page: pageParam } }),
      providesTags: ['Sessions'],
    }),
    revokeSession: build.mutation({ query: (id) => ({ url: `/me/sessions/${id}`, method: 'DELETE' }), invalidatesTags: ['Sessions'] }),
    // The account's other tokens stop working, this device's too: its new token is stored before the list refetches.
    signOutOtherSessions: build.mutation({
      query: () => ({ url: '/me/sessions/sign-out-others', method: 'POST' }),
      async onQueryStarted(arg, { queryFulfilled }) {
        const { data } = await queryFulfilled
        setToken(data.token)
      },
      invalidatesTags: ['Sessions'],
    }),
    // 2026-11-18: authenticator-app 2FA. Enable and new codes answer the backup codes; /me refetches for the count.
    setupTwoFactor: build.mutation({ query: () => ({ url: '/me/2fa/setup', method: 'POST' }) }),
    enableTwoFactor: build.mutation({ query: (code) => ({ url: '/me/2fa/enable', method: 'POST', body: { code } }), invalidatesTags: ['Me'] }),
    disableTwoFactor: build.mutation({ query: (password) => ({ url: '/me/2fa/disable', method: 'POST', body: { password } }), ...writesMe }),
    newBackupCodes: build.mutation({ query: (password) => ({ url: '/me/2fa/backup-codes', method: 'POST', body: { password } }), invalidatesTags: ['Me'] }),
  }),
})

export const {
  useChangePasswordMutation,
  useSetNotificationsMutation,
  useDeleteAccountMutation,
  useGetMyReviewQuery,
  useSaveMyReviewMutation,
  useDeleteMyReviewMutation,
  useGetSessionsInfiniteQuery,
  useRevokeSessionMutation,
  useSignOutOtherSessionsMutation,
  useSetupTwoFactorMutation,
  useEnableTwoFactorMutation,
  useDisableTwoFactorMutation,
  useNewBackupCodesMutation,
} = accountApi
