import { hiringPath } from '@/app/roles.js'
import { useGetRecruiterJobsQuery } from '@/features/recruiter/jobs/api.js'
import { useGetAgreementQuery, useGetClientsQuery, useGetPlacementsQuery, useGetBooksQuery } from './api.js'

/** The agency's setup, live: each step done or not, what it waits for, and where to do it. */
export function useAgencySetup() {
  const clients = useGetClientsQuery()
  const agreement = useGetAgreementQuery()
  const jobs = useGetRecruiterJobsQuery()
  // 2026-12-03: the lists page; one row each is enough, their counts cover everyone.
  const talent = useGetBooksQuery({ tab: 'books', pageSize: 1 })
  const placements = useGetPlacementsQuery({ pageSize: 1 })
  const loading = [clients, agreement, jobs, talent, placements].some((query) => query.isLoading)
  const hasClient = (clients.data?.items ?? []).length > 0
  const hasAgreement = Boolean(agreement.data?.current)
  const hasJob = (jobs.data?.items ?? []).some((job) => job.agency && job.status === 'published')
  const hasBooks = (talent.data?.counts.active ?? 0) > 0
  const { running = 0, upcoming = 0, over = 0 } = placements.data?.counts ?? {}
  const hasPlacement = running + upcoming + over > 0
  const steps = [
    { key: 'client', done: hasClient, to: hiringPath('clients') },
    { key: 'agreement', done: hasAgreement, to: hiringPath('talent?tab=agreement') },
    { key: 'job', done: hasJob, locked: !hasClient, to: hiringPath('jobs/new') },
    { key: 'books', done: hasBooks, locked: !hasAgreement, to: hiringPath('talent') },
    { key: 'placement', done: hasPlacement, locked: !hasJob || !hasBooks, to: hiringPath('hiring-pipeline') },
  ]
  const next = steps.find((step) => !step.done && !step.locked)
  return { loading, steps, next, hasClient, doneCount: steps.filter((step) => step.done).length, complete: steps.every((step) => step.done) }
}
