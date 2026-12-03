import { api, formData } from '@/app/api.js'

/* Admin › Reports (M-181 … M-183): the history and a new report (multipart, with the optional voice note). */
export const adminReportsApi = api.injectEndpoints({
  endpoints: (build) => ({
    // 2026-12-03: paged ({ page, pageSize? }).
    getReports: build.query({ query: (params) => ({ url: '/admin/reports', params }), providesTags: ['AdminReports'] }),
    createReport: build.mutation({
      query: ({ voiceNote, ...fields }) => ({ url: '/admin/reports', method: 'POST', body: formData(voiceNote, fields) }),
      invalidatesTags: ['AdminReports', 'AuditEvents'],
    }),
  }),
})

export const { useGetReportsQuery, useCreateReportMutation } = adminReportsApi
