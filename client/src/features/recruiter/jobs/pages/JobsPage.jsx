import { currentRole, hiringPath } from '@/app/roles.js'
import AgencySetup from '@/features/agency/components/AgencySetup.jsx'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Plus, SearchX } from 'lucide-react'
import { useGetConfigQuery } from '@/app/api.js'
import EmptyState from '@/components/common/EmptyState.jsx'
import FilterChips from '@/components/common/FilterChips.jsx'
import GetStartedCard from '@/components/common/GetStartedCard.jsx'
import PageTitle from '@/components/common/PageTitle.jsx'
import Pagination from '@/components/common/Pagination.jsx'
import { tableState } from '@/components/common/tableState.js'
import { Button, Icon, TextField } from '@/components/ui'
import { usePrefetchNextPage, useUrlPaging } from '@/lib/paging.js'
import { useUrlFilters } from '@/lib/useUrlFilters.js'
import { useGetRecruiterJobsQuery } from '../api.js'
import JobsTable from '../components/JobsTable.jsx'
import { useMarkSeen } from '@/features/notifications/api.js'
import styles from './JobsPage.module.css'

/**
 * The recruiter's jobs (M-040): tabs and status sort in the catalogue order published, paused, draft, closed.
 * 2026-12-03: the tab, search, column sort and page run on the server and live in the URL; the tab counts cover
 * every job of the company.
 */
export default function JobsPage() {
  // P11c-Q18: a recruiter's plan_ended notification opens this page; opening it marks that notification read.
  useMarkSeen('page', 'jobs')
  const { t } = useTranslation()
  const { data: config } = useGetConfigQuery()
  const urlFilters = useUrlFilters()
  const { params, setFilter, search, setSearch, clearFilters } = urlFilters
  const paging = useUrlPaging(urlFilters)
  const tab = params.get('status') ?? 'all'
  const sortKey = params.get('sort')
  const sort = sortKey ? { key: sortKey, direction: params.get('direction') === 'desc' ? 'desc' : 'asc' } : null
  const query = {
    ...paging.args,
    ...(tab !== 'all' && { status: tab }),
    ...(params.get('q') && { q: params.get('q') }),
    ...(sort && { sort: sort.key, direction: sort.direction }),
  }
  const result = useGetRecruiterJobsQuery(query)
  usePrefetchNextPage('getRecruiterJobs', query, result.currentData)
  const { data } = result
  const jobs = data?.items ?? []
  const table = tableState(result, jobs)
  const statusOrder = config?.enums.jobStatus ?? []
  const counts = data?.statusCounts
  const allCount = counts && Object.values(counts).reduce((sum, count) => sum + count, 0)

  // A recruiter with no jobs at all gets the get-started card instead of filters that have nothing to filter.
  const noJobs = Boolean(data) && allCount === 0
  const countOf = (status) => (counts ? (status === 'all' ? allCount : (counts[status] ?? 0)) : undefined)

  function toggleSort(key) {
    setFilter('sort', key)
    setFilter('direction', sort?.key === key && sort.direction === 'asc' ? 'desc' : 'asc')
  }

  const createButton = (
    <Button as={Link} to={hiringPath('jobs/new')} data-tour="job-create" leftIcon={<Icon as={Plus} size={14} />}>
      {t('jobs:page.create')}
    </Button>
  )

  return (
    <>
      <PageTitle title={t('jobs:page.title')} description={t('jobs:page.description')} actions={!noJobs && <div className={styles.actions}>{createButton}</div>} />

      {noJobs && currentRole() === 'agency' ? (
        <AgencySetup className={styles.start} title={t('agency:setup.jobsTitle')} text={t('agency:setup.jobsText')} />
      ) : noJobs ? (
        <GetStartedCard
          id="jobs-start-title"
          className={styles.start}
          title={t('jobs:page.start.title')}
          text={t('jobs:page.start.text')}
          steps={t('jobs:page.start.steps', { returnObjects: true })}
          action={createButton}
        />
      ) : (
        <>
          <div className={styles.toolbar}>
            <FilterChips
              className={styles.tabs}
              label={t('jobs:page.filterLabel')}
              options={['all', ...statusOrder].map((status) => ({
                id: status,
                label: status === 'all' ? t('jobs:page.all') : t(`enums:jobStatus.${status}`),
                count: countOf(status),
              }))}
              value={tab}
              onChange={(status) => setFilter('status', status === 'all' ? '' : status)}
            />
            <TextField variant="filter"
              className={styles.search}
              aria-label={t('jobs:page.search')}
              type="search"
              placeholder={t('jobs:page.search')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          <div className={styles.table}>
            {table.loading || jobs.length > 0 ? (
              <>
                <JobsTable jobs={jobs} sort={sort} onSort={toggleSort} caption={t('jobs:page.caption')} loading={table.loading} busy={table.busy} />
                {data && <Pagination {...paging.pager(data)} />}
              </>
            ) : (
              data && (
                <EmptyState
                  icon={SearchX}
                  title={t('jobs:page.emptyFiltered')}
                  description={t('jobs:page.emptyFilteredText')}
                  action={
                    <Button variant="outline" onClick={clearFilters}>
                      {t('jobs:page.clearFilters')}
                    </Button>
                  }
                />
              )
            )}
          </div>
        </>
      )}
    </>
  )
}
