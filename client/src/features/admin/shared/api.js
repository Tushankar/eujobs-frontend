import { api } from '@/app/api.js'

/* Admin > Candidates and Recruiters (M-161, M-206): one server-paginated table per role and the detail pages. */
export const usersApi = api.injectEndpoints({
  endpoints: (build) => ({
    getAdminUsers: build.query({ query: (params) => ({ url: '/admin/users', params }), providesTags: ['AdminUsers'] }),
    // 2026-12-03: { id, applications?, courses? }: how many of those two lists to show (Show more raises them).
    getAdminUser: build.query({ query: ({ id, ...params }) => ({ url: `/admin/users/${id}`, params }), providesTags: ['AdminUsers'] }),
  }),
})

export const { useGetAdminUsersQuery, useGetAdminUserQuery } = usersApi
