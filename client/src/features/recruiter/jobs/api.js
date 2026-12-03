import { HIRING_ROLES } from '@/app/roles.js'
import { api } from '@/app/api.js'
import { lacksEntitlement } from '@/features/candidate/billing/usePlan.js'
import { usePreferences } from '@/lib/preferences.js'

/*
 * Recruiter jobs (§3.7): list with status counts, wizard drafts, live edits, status changes, quality checks,
 * skill suggestions and relevant talent. A job change also refreshes the Overview and discovery (overlap, counts).
 */
const JOB_CHANGES = ['RecruiterJobs', 'RecruiterOverview', 'Discovery']

export const recruiterJobsApi = api.injectEndpoints({
  endpoints: (build) => ({
    // 2026-12-03: with `page` one page of the Jobs table (tab, search, sort); without arguments every job (pickers).
    getRecruiterJobs: build.query({ query: (params) => ({ url: '/recruiter/jobs', params }), providesTags: ['RecruiterJobs'] }),
    getRecruiterJob: build.query({ query: (id) => `/recruiter/jobs/${id}`, providesTags: ['RecruiterJobs'] }),
    createJob: build.mutation({ query: (body) => ({ url: '/recruiter/jobs', method: 'POST', body }), invalidatesTags: JOB_CHANGES }),
    updateJob: build.mutation({ query: ({ id, body }) => ({ url: `/recruiter/jobs/${id}`, method: 'PUT', body }), invalidatesTags: JOB_CHANGES }),
    setJobStatus: build.mutation({ query: ({ id, status }) => ({ url: `/recruiter/jobs/${id}/status`, method: 'PATCH', body: { status } }), invalidatesTags: JOB_CHANGES }),
    deleteJob: build.mutation({ query: (id) => ({ url: `/recruiter/jobs/${id}`, method: 'DELETE' }), invalidatesTags: JOB_CHANGES }),
    getQualityChecks: build.query({ query: (body) => ({ url: '/recruiter/jobs/quality-checks', method: 'POST', body }), transformResponse: (response) => response.items }),
    getSkillSuggestions: build.query({ query: (q) => ({ url: '/skills/suggestions', params: { q } }), transformResponse: (response) => response.items }),
    getRelevantTalent: build.query({ query: (id) => `/recruiter/jobs/${id}/relevant-talent`, providesTags: ['RecruiterJobs', 'Discovery'] }),
  }),
})

export const {
  useGetRecruiterJobsQuery,
  useGetRecruiterJobQuery,
  useCreateJobMutation,
  useUpdateJobMutation,
  useSetJobStatusMutation,
  useDeleteJobMutation,
  useGetQualityChecksQuery,
  useGetSkillSuggestionsQuery,
  useGetRelevantTalentQuery,
} = recruiterJobsApi

/**
 * §3.22, P11c-Q3, Q5: without Recruiter Plus a company keeps 1 published job. Returns `(jobId) => true` when publishing
 * that job needs the upgrade (another job is live), so the UI opens the upgrade dialog without sending the request.
 */
export function usePublishLock() {
  const { me } = usePreferences()
  const { data } = useGetRecruiterJobsQuery()
  const lacks = lacksEntitlement(me, 'jobs_unlimited', HIRING_ROLES)
  return (jobId) => lacks && (data?.items ?? []).some((job) => job.status === 'published' && job.id !== jobId)
}
