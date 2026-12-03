import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowRight, BriefcaseBusiness } from 'lucide-react'
import { useGetConfigQuery } from '@/app/api.js'
import { Button, CompanyLogo, Icon } from '@/components/ui'
import ConfirmDialog from '@/components/common/ConfirmDialog.jsx'
import NoticeBanner from '@/components/common/NoticeBanner.jsx'
import DataTable from '@/components/common/DataTable.jsx'
import Pagination from '@/components/common/Pagination.jsx'
import { tableState } from '@/components/common/tableState.js'
import EmptyState from '@/components/common/EmptyState.jsx'
import LoadError from '@/components/common/LoadError.jsx'
import FilterChips from '@/components/common/FilterChips.jsx'
import PageTitle from '@/components/common/PageTitle.jsx'
import StatusBadge from '@/components/common/StatusBadge.jsx'
import { useCompanyMessageStart } from '@/features/messages/api.js'
import { CompanyMessageDialog } from '@/features/messages/components/StartConversation.jsx'
import UpcomingInterviews from '@/features/interviews/components/UpcomingInterviews.jsx'
import { useMarkSeen } from '@/features/notifications/api.js'
import { useErrorText } from '@/lib/forms.js'
import { useJobText } from '@/lib/jobText.js'
import { useFormat } from '@/lib/preferences.js'
import { usePrefetchNextPage, useUrlPaging } from '@/lib/paging.js'
import { useUrlFilters } from '@/lib/useUrlFilters.js'
import { PLACEMENT_LOOKUP, useGetMyPlacementsQuery } from '@/features/candidate/agencies/api.js'
import StartedPlacementModal from '@/features/candidate/agencies/components/StartedPlacementModal.jsx'
import { useGetApplicationQuery, useGetApplicationsQuery, useWithdrawMutation } from '../api.js'
import ApplicationActivityModal from '../components/ApplicationActivityModal.jsx'
import ApplyFlow from '../components/ApplyFlow.jsx'
import FirstApplication from '../components/FirstApplication.jsx'
import { STATUS_TONES } from '../status.js'
import styles from './ApplicationsPage.module.css'

/**
 * Applications (§3.4): every application with its status, dated history (M-075) and next step, withdraw (M-074),
 * Apply again after a withdrawal (a new record; the old one stays withdrawn) and a message to the company (M-084).
 * /candidate/applications/:applicationId opens that activity dialog (P11b-Q9); an unknown id says it is no longer available.
 * 2026-12-03: the server pages the table; the status tab, page and page size live in the URL.
 */
export default function ApplicationsPage() {
  const { t } = useTranslation()
  const format = useFormat()
  const jobText = useJobText()
  const { data: config } = useGetConfigQuery()
  const errorText = useErrorText()
  const urlFilters = useUrlFilters()
  const paging = useUrlPaging(urlFilters)
  const status = urlFilters.params.get('status')
  const filter = STATUS_TONES[status] ? status : 'all'
  const query = { ...paging.args, ...(filter !== 'all' && { status: filter }) }
  const result = useGetApplicationsQuery(query)
  usePrefetchNextPage('getApplications', query, result.currentData)
  const { data, isLoading, isError, isFetching, refetch } = result
  const [withdraw, withdrawal] = useWithdrawMutation()
  // 2026-11-24: a failed withdraw used to close the dialog and say nothing.
  const [withdrawFailure, setWithdrawFailure] = useState(null)
  const setFilter = (id) => urlFilters.setFilter('status', id === 'all' ? '' : id)
  // P11b-Q9: a notification's link opens the dialog; the layout remounts a page when its path changes, so in-page opens
  // keep local state and only closing a linked dialog goes back to the list's URL.
  const navigate = useNavigate()
  const { applicationId } = useParams()
  const [activityId, setActivityId] = useState(applicationId ?? null)
  const closeActivity = () => {
    setActivityId(null)
    if (applicationId) navigate({ pathname: '/candidate/applications', search: urlFilters.params.toString() }, { replace: true })
  }
  const [withdrawing, setWithdrawing] = useState(null)
  const [reapplying, setReapplying] = useState(null)
  const [messaging, setMessaging] = useState(null)
  const startMessage = useCompanyMessageStart()

  const rows = data?.items ?? []
  const table = tableState(result, rows)
  // No applications at all: the get-started card and jobs to apply to, instead of a filter with nothing to filter.
  const noApplications = Boolean(data) && data.counts.all === 0
  // The dialog's application: on this page, else loaded by id (a notification's link to one on another page).
  const listed = rows.find((application) => application.id === activityId)
  const single = useGetApplicationQuery(activityId, { skip: !activityId || Boolean(listed) })
  const activity = listed ?? (activityId ? single.data : undefined)
  // 2026-11-30 (owner): a Hired agency application whose placement has started can't be withdrawn; it opens the
  // placement (agency, terms, Give notice) instead. Placements load only when something is Hired.
  const [placementFor, setPlacementFor] = useState(null)
  const { data: placementData } = useGetMyPlacementsQuery(PLACEMENT_LOOKUP, { skip: ![...rows, activity, placementFor].some((application) => application?.status === 'hired') })
  const startedPlacementOf = (application) =>
    application?.status === 'hired'
      ? (placementData?.items.find((placement) => placement.applicationId === application.id && placement.status === 'confirmed' && placement.phase !== 'upcoming') ?? null)
      : null
  const startedPlacement = startedPlacementOf(placementFor)
  useMarkSeen('application', activity?.id)
  const countOf = (status) => (data ? (data.counts[status] ?? 0) : undefined)
  // Seven statuses do not fit one line, so a status tab shows only once it has applications (or is the one selected).
  const filters = ['all', ...(config?.enums.applicationStatus ?? [])]
    .filter((status) => status === 'all' || status === filter || countOf(status) > 0)
    .map((status) => ({
      id: status,
      label: status === 'all' ? t('applications:list.all') : t(`enums:applicationStatus.${status}`),
      count: countOf(status),
    }))

  const columns = [
    {
      key: 'opportunity',
      header: t('applications:list.opportunity'),
      skeleton: 'logo',
      width: '34%',
      render: (row) => (
        <Link to={`/candidate/jobs/${row.job.id}`} className={styles.opportunity}>
          <CompanyLogo name={row.job.company.displayName} id={row.job.company.id} src={row.job.company.logoUrl ?? undefined} size={36} />
          <span>
            <span className={styles.title}>{row.job.title}</span>
            <span className={styles.sub}>{[row.job.company.displayName, jobText.place(row.job)].filter(Boolean).join(' · ')}</span>
          </span>
        </Link>
      ),
    },
    { key: 'applied', header: t('applications:list.applied'), width: '13%', render: (row) => <span className={styles.date}>{format.date(row.appliedAt)}</span> },
    {
      key: 'status',
      header: t('applications:list.status'),
      skeleton: 'pill',
      width: '16%',
      render: (row) => (
        <span data-status={row.status}>
          <StatusBadge tone={STATUS_TONES[row.status]}>{t(`enums:applicationStatus.${row.status}`)}</StatusBadge>
        </span>
      ),
    },
    {
      key: 'next',
      header: t('applications:list.nextStep'),
      render: (row) => (
        <span className={styles.next}>
          <span className={styles.nextText}>{t(`applications:nextStep.${row.status}`)}</span>
          <Button variant="ghost" className={styles.activity} rightIcon={<Icon as={ArrowRight} size={12} />} data-application={row.id} onClick={() => setActivityId(row.id)}>
            {t('applications:list.viewActivity')}
          </Button>
        </span>
      ),
    },
  ]

  return (
    <div>
      <PageTitle className={styles.pageTitle} title={t('applications:list.title')} description={t('applications:list.description')} />

      {applicationId && !listed && single.isError && <NoticeBanner>{t('notifications:unavailable')}</NoticeBanner>}
      <UpcomingInterviews />
      {withdrawFailure && (
        <p className={styles.failure} role="alert">
          {/* 2026-11-30: a started agency placement can't be withdrawn; the shared error points at the agency's
              Placements screen, so candidates get their own text and a link to give notice instead. */}
          {withdrawFailure?.data?.error?.params?.reason === 'placement_started' ? (
            <>
              {t('applications:withdraw.placementStarted')}{' '}
              <Link to="/candidate/agencies">{t('applications:withdraw.openAgencies')}</Link>
            </>
          ) : (
            errorText.code(withdrawFailure)
          )}
        </p>
      )}

      {isError && !data ? (
        <LoadError onRetry={refetch} retrying={isFetching} />
      ) : noApplications ? (
        <FirstApplication />
      ) : (
        <>
          <FilterChips className={styles.chips} label={t('applications:list.filtersLabel')} options={filters} value={filter} onChange={setFilter} />

          <div className={styles.table}>
            {isLoading ? (
              <DataTable loading caption={t('applications:list.caption')} columns={columns} rows={[]} getRowKey={(row) => row.id} />
            ) : !data ? null : rows.length === 0 ? (
              <EmptyState icon={BriefcaseBusiness} title={t('applications:list.emptyFiltered')} description={t('applications:list.emptyFilteredText')} />
            ) : (
              <>
                <DataTable caption={t('applications:list.caption')} columns={columns} rows={rows} getRowKey={(row) => row.id} busy={table.busy} />
                <Pagination {...paging.pager(data)} />
              </>
            )}
          </div>
        </>
      )}

      <ApplicationActivityModal
        application={activity}
        startedPlacement={startedPlacementOf(activity)}
        canReapply={Boolean(activity?.canReapply)}
        onClose={closeActivity}
        onWithdraw={(application) => {
          setActivityId(null)
          setWithdrawing(application)
        }}
        onPlacement={(application) => {
          setActivityId(null)
          setPlacementFor(application)
        }}
        onReapply={(application) => {
          setActivityId(null)
          setReapplying(application)
        }}
        onMessage={(application) => {
          setActivityId(null)
          startMessage(() => setMessaging(application.job))
        }}
      />
      <ConfirmDialog
        open={withdrawing !== null}
        title={t('applications:withdraw.title')}
        description={withdrawing ? t('applications:withdraw.description', { title: withdrawing.job.title }) : undefined}
        confirmLabel={t('applications:withdraw.confirm')}
        tone="danger"
        loading={withdrawal.isLoading}
        onClose={() => setWithdrawing(null)}
        onConfirm={() => {
          // The dialog stays open (spinning) until the answer; a failure shows above the list.
          setWithdrawFailure(null)
          withdraw(withdrawing.id)
            .unwrap()
            .then(() => setWithdrawing(null))
            .catch((error) => {
              // The placement started since the list loaded: show it rather than an error line.
              if (error?.data?.error?.params?.reason === 'placement_started' && startedPlacementOf(withdrawing)) setPlacementFor(withdrawing)
              else setWithdrawFailure(error)
              setWithdrawing(null)
            })
        }}
      />
      {startedPlacement && <StartedPlacementModal placement={startedPlacement} onClose={() => setPlacementFor(null)} />}
      {reapplying && <ApplyFlow job={reapplying.job} onClose={() => setReapplying(null)} />}
      {messaging && <CompanyMessageDialog job={messaging} onClose={() => setMessaging(null)} />}
    </div>
  )
}
