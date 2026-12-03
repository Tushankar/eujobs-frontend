import { HIRING_ROLES, hiringPath } from '@/app/roles.js'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { celebrate } from '@/app/celebrate.js'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowDown, ArrowUp, Eye, Lock, Settings2 } from 'lucide-react'
import { errorCode } from '@/app/api.js'
import { openUpgrade } from '@/app/upgrade.js'
import { cx } from '@/utils/cx.js'
import ConfirmDialog from '@/components/common/ConfirmDialog.jsx'
import { SkeletonCell } from '@/components/common/DataTable.jsx'
import { Dropdown, Icon, IconButton } from '@/components/ui'
import JobSummaryButton from '@/features/ai/components/JobSummaryButton.jsx'
import PlanButton from '@/features/candidate/billing/components/PlanButton.jsx'
import { useErrorText } from '@/lib/forms.js'
import { lacksEntitlement } from '@/features/candidate/billing/usePlan.js'
import { useJobText } from '@/lib/jobText.js'
import { usePreferences } from '@/lib/preferences.js'
import { useDeleteJobMutation, usePublishLock, useSetJobStatusMutation } from '../api.js'
import { jobSteps } from '../utils/jobForm.js'
import JobStatusBadge from './JobStatusBadge.jsx'
import styles from './JobsTable.module.css'

/** M-040: the status changes offered per status, as [target, label key]; closing asks for confirmation. */
const STATUS_ACTIONS = {
  published: [
    ['paused', 'paused'],
    ['closed', 'closed'],
  ],
  paused: [
    ['published', 'resume'],
    ['closed', 'closed'],
  ],
  draft: [['published', 'published']],
  closed: [['published', 'reopen']],
}

const COLUMNS = [
  { key: 'title', label: 'role', sortable: true, skeleton: 'title' },
  { key: 'workPreference', label: 'workPreference', skeleton: 'text' },
  { key: 'relevantCount', label: 'candidates', sortable: true, skeleton: 'text' },
  { key: 'status', label: 'status', sortable: true, skeleton: 'pill' },
]
const SKELETON_ROWS = 4

function ColumnLabel({ column, sort, onSort }) {
  const { t } = useTranslation()
  const label = t(`jobs:table.${column.label}`)
  if (!column.sortable || !onSort) return label
  const active = sort?.key === column.key
  return (
    <button type="button" className={styles.sortButton} onClick={() => onSort(column.key)}>
      {label}
      {active && <Icon as={sort.direction === 'asc' ? ArrowUp : ArrowDown} size={11} />}
    </button>
  )
}

function ManageMenu({ job, onStatus, onRequestClose, onRequestDelete, publishLocked }) {
  const { t } = useTranslation()
  return (
    <Dropdown panelClassName={styles.menuPanel} trigger={(props) => <IconButton icon={Settings2} label={t('jobs:table.manage', { title: job.title })} {...props} />}>
      {({ close }) => (
        <ul className={styles.menu}>
          <li>
            <Link to={`${hiringPath()}/jobs/${job.id}/edit`} className={styles.menuItem} onClick={close}>
              {t('jobs:table.edit')}
            </Link>
          </li>
          <li>
            <Link to={`${hiringPath()}/find-candidates?jobId=${job.id}`} className={styles.menuItem} onClick={close}>
              {t('jobs:table.viewCandidates')}
            </Link>
          </li>
          {STATUS_ACTIONS[job.status].map(([to, label]) => (
            <li key={to}>
              <button
                type="button"
                className={cx(styles.menuItem, to === 'closed' && styles.menuDanger)}
                onClick={() => {
                  close()
                  if (to === 'closed') onRequestClose(job)
                  else onStatus(job, to)
                }}
              >
                {/* §3.22: going live needs Recruiter Plus while another job is live; the item keeps its label. */}
                {to === 'published' && publishLocked && <Icon as={Lock} size={12} />}
                {t(`jobs:table.statusActions.${label}`)}
              </button>
            </li>
          ))}
          {/* M-038: only drafts can be deleted. */}
          {job.status === 'draft' && (
            <li>
              <button
                type="button"
                className={cx(styles.menuItem, styles.menuDanger)}
                onClick={() => {
                  close()
                  onRequestDelete(job)
                }}
              >
                {t('jobs:table.delete')}
              </button>
            </li>
          )}
        </ul>
      )}
    </Dropdown>
  )
}

/**
 * Roles table shared by Jobs and the Overview ("Your open roles"). Pass `sort` + `onSort(key)` to make the
 * Role / Candidates / Status headers sortable. Publishing an incomplete draft opens the wizard at the first
 * invalid step (M-039).
 */
/** `loading` shows the header over placeholder rows while the jobs load; `busy` dims the rows while another page loads. */
export default function JobsTable({ jobs, sort, onSort, caption, loading = false, busy = false }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const errorText = useErrorText()
  const jobText = useJobText()
  const { me } = usePreferences()
  const lacksDiscovery = lacksEntitlement(me, 'discovery', HIRING_ROLES)
  const dispatch = useDispatch()
  const publishLocked = usePublishLock()
  const [setJobStatus] = useSetJobStatusMutation()
  const [deleteJob] = useDeleteJobMutation()
  const [closing, setClosing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [failure, setFailure] = useState(null)

  async function changeStatus(job, status) {
    setFailure(null)
    if (status === 'published' && publishLocked(job.id)) return dispatch(openUpgrade('jobs_unlimited'))
    try {
      await setJobStatus({ id: job.id, status }).unwrap()
      // 2026-11-17: the first publish of a draft gets the "Your job is live" success modal.
      if (status === 'published' && job.status === 'draft') dispatch(celebrate({ kind: 'job_published', params: { job: job.title, jobId: job.id } }))
    } catch (error) {
      const step = error.data?.error?.params?.step
      if (errorCode(error) === 'VALIDATION_FAILED' && step) navigate(`${hiringPath()}/jobs/${job.id}/edit?step=${jobSteps().indexOf(step)}&publish=1`)
      else setFailure(errorCode(error) === 'LOCKED' ? t('jobs:table.locked') : errorText.code(error))
    }
  }

  return (
    <div className={styles.card}>
      {failure && (
        <p className={styles.failure} role="alert">
          {failure}
        </p>
      )}
      <div className={styles.scroll}>
        <table className={styles.table} aria-busy={loading || busy || undefined}>
          <caption className="sr-only">{loading ? `${caption} — ${t('common:loading')}` : caption}</caption>
          <colgroup>
            <col style={{ width: '32%' }} />
            <col style={{ width: '17%' }} />
            <col style={{ width: '13%' }} />
            <col style={{ width: '14%' }} />
            {/* The AI summary button and two icon buttons need about 240 px. */}
            <col style={{ width: '24%' }} />
          </colgroup>
          <thead>
            <tr>
              {COLUMNS.map((column) => (
                <th key={column.key} scope="col" className={styles.th} aria-sort={sort?.key === column.key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
                  <ColumnLabel column={column} sort={sort} onSort={onSort} />
                </th>
              ))}
              <th scope="col" className={styles.th}>
                <span className="sr-only">{t('jobs:table.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody className={cx(busy && !loading && styles.busy)}>
            {loading &&
              Array.from({ length: SKELETON_ROWS }, (_, row) => (
                <tr key={row} className={styles.row} aria-hidden="true">
                  {COLUMNS.map((column, index) => (
                    <td key={column.key} className={styles.td} data-label={index > 0 ? t(`jobs:table.${column.label}`) : undefined}>
                      <SkeletonCell kind={column.skeleton} row={row} />
                    </td>
                  ))}
                  <td className={styles.td}>
                    <SkeletonCell kind="action" row={row} />
                  </td>
                </tr>
              ))}
            {jobs.map((job) => (
              <tr key={job.id} className={styles.row} data-recruiter-job={job.id}>
                <td className={styles.td}>
                  <Link to={`${hiringPath()}/jobs/${job.id}`} className={styles.roleTitle}>
                    {job.title}
                  </Link>
                  <p className={styles.roleMeta}>{[jobText.place(job), job.employmentType && t(`enums:employmentType.${job.employmentType}`)].filter(Boolean).join(' · ')}</p>
                </td>
                <td className={cx(styles.td, styles.muted)} data-label={t('jobs:table.workPreference')}>
                  {job.workPreference && <span>{t(`enums:workPreference.${job.workPreference}`)}</span>}
                </td>
                <td className={styles.td} data-label={t('jobs:table.candidates')}>
                  {/* P11c-Q15: the count stays; opening the list needs Recruiter Plus. */}
                  {lacksDiscovery ? (
                    <PlanButton variant="ghost" size="sm" entitlement="discovery" roles={HIRING_ROLES}>
                      {t('jobs:table.relevant', { count: job.relevantCount })}
                    </PlanButton>
                  ) : (
                    <Link to={`${hiringPath()}/find-candidates?jobId=${job.id}&relevant=1`} className={styles.relevant}>
                      {t('jobs:table.relevant', { count: job.relevantCount })}
                    </Link>
                  )}
                </td>
                <td className={styles.td} data-label={t('jobs:table.status')}>
                  <JobStatusBadge status={job.status} restricted={Boolean(job.restricted)} />
                </td>
                <td className={styles.td}>
                  <div className={styles.actions}>
                    {/* M-059: the AI summary on each row; Recruiter Plus (§3.22), a locked button otherwise */}
                    {job.status !== 'draft' && <JobSummaryButton job={job} />}
                    <ManageMenu job={job} onStatus={changeStatus} onRequestClose={setClosing} onRequestDelete={setDeleting} publishLocked={publishLocked(job.id)} />
                    <IconButton as={Link} to={`${hiringPath()}/jobs/${job.id}`} icon={Eye} label={t('jobs:table.view', { title: job.title })} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={Boolean(closing)}
        title={t('jobs:table.closeTitle')}
        description={closing ? t('jobs:table.closeText', { title: closing.title }) : undefined}
        confirmLabel={t('jobs:table.statusActions.closed')}
        tone="danger"
        onClose={() => setClosing(null)}
        onConfirm={() => {
          changeStatus(closing, 'closed')
          setClosing(null)
        }}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        title={t('jobs:table.deleteTitle')}
        description={deleting ? t('jobs:table.deleteText', { title: deleting.title }) : undefined}
        confirmLabel={t('jobs:table.delete')}
        tone="danger"
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          const job = deleting
          setDeleting(null)
          try {
            await deleteJob(job.id).unwrap()
          } catch (error) {
            setFailure(errorText.code(error))
          }
        }}
      />
    </div>
  )
}
