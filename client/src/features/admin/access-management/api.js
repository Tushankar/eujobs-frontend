import { api } from '@/app/api.js'

/*
 * Admin > Access management (§3.13): the permission catalogue, roles (M-157, M-158), admin staff access (M-154,
 * M-160) and invites (M-159). A role or access change can change the signed-in admin's own permissions, so /me
 * is refetched with the lists.
 */
const changes = ['AdminRoles', 'AdminAccess', 'Me']

export const accessApi = api.injectEndpoints({
  endpoints: (build) => ({
    getPermissions: build.query({ query: () => '/admin/permissions', transformResponse: (response) => response.items }),
    // 2026-12-03: paged, searched on the server ({ q?, status?, page, pageSize? }); answers { items, total, page, pageSize, stats }.
    getRoles: build.query({ query: (params) => ({ url: '/admin/roles', params }), providesTags: ['AdminRoles'] }),
    createRole: build.mutation({ query: (body) => ({ url: '/admin/roles', method: 'POST', body }), invalidatesTags: changes }),
    duplicateRole: build.mutation({ query: (id) => ({ url: `/admin/roles/${id}/duplicate`, method: 'POST' }), invalidatesTags: changes }),
    updateRole: build.mutation({ query: ({ id, ...body }) => ({ url: `/admin/roles/${id}`, method: 'PATCH', body }), invalidatesTags: changes }),
    archiveRole: build.mutation({ query: (id) => ({ url: `/admin/roles/${id}/archive`, method: 'POST' }), invalidatesTags: changes }),
    getAccessUsers: build.query({ query: (params) => ({ url: '/admin/access/users', params }), providesTags: ['AdminAccess'] }),
    getAccessUser: build.query({ query: (id) => `/admin/access/users/${id}`, providesTags: ['AdminAccess'] }),
    saveAccess: build.mutation({ query: ({ id, ...body }) => ({ url: `/admin/access/users/${id}`, method: 'PUT', body }), invalidatesTags: changes }),
    revokeAccess: build.mutation({ query: (id) => ({ url: `/admin/access/users/${id}`, method: 'DELETE' }), invalidatesTags: changes }),
    // 2026-11-18: Owner only; the admin sets the authenticator app up again at the next sign-in.
    resetTwoFactor: build.mutation({ query: (id) => ({ url: `/admin/access/users/${id}/2fa/reset`, method: 'POST' }), invalidatesTags: ['AdminAccess'] }),
    inviteAdmin: build.mutation({ query: (body) => ({ url: '/admin/invitations', method: 'POST', body }), invalidatesTags: ['AdminRoles', 'AdminAccess'] }),
  }),
})

export const {
  useGetPermissionsQuery,
  useGetRolesQuery,
  useCreateRoleMutation,
  useDuplicateRoleMutation,
  useUpdateRoleMutation,
  useArchiveRoleMutation,
  useGetAccessUsersQuery,
  useGetAccessUserQuery,
  useSaveAccessMutation,
  useRevokeAccessMutation,
  useResetTwoFactorMutation,
  useInviteAdminMutation,
} = accessApi
