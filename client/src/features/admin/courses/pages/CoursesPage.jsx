import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { BookOpen, BriefcaseBusiness, CircleCheck, GraduationCap, Lock, Plus, Search, Users } from 'lucide-react'
import { tableState } from '@/components/common/tableState.js'
import EmptyState from '@/components/common/EmptyState.jsx'
import NoticeBanner from '@/components/common/NoticeBanner.jsx'
import PageTitle from '@/components/common/PageTitle.jsx'
import Pagination from '@/components/common/Pagination.jsx'
import StatCard from '@/components/common/StatCard.jsx'
import ViewToggle from '@/components/common/ViewToggle.jsx'
import { Button, Icon, SelectField, TextField } from '@/components/ui'
import { WORKSPACES, workspacePath } from '@/app/workspaces.js'
import { useGetConfigQuery } from '@/app/api.js'
import { useErrorText } from '@/lib/forms.js'
import { usePrefetchNextPage, useUrlPaging } from '@/lib/paging.js'
import { useUrlFilters } from '@/lib/useUrlFilters.js'
import { cx } from '@/utils/cx.js'
import { useGetAdminCoursesQuery, useSetCourseStatusMutation } from '../api.js'
import CoursesTable from '../components/CoursesTable.jsx'
import { useMoneyLines } from '../useMoneyLines.js'
import styles from './CoursesPage.module.css'

/**
 * Admin course catalogue (§3.9). "Candidate courses" (/admin/courses) and "Recruiter courses" (/admin/courses/recruiter)
 * are two audience tabs. The numbers are real (M-110, M-111): active learners have at least one lesson done and no
 * completion; the page totals add revenue per currency for admins with `finance.view`.
 */
export default function CoursesPage() {
  const { t } = useTranslation('courses')
  const errorText = useErrorText()
  const navigate = useNavigate()
  const audience = useLocation().pathname.endsWith('/recruiter') ? 'recruiter' : 'candidate'
  const { data: config } = useGetConfigQuery()
  // 2026-12-03: the status filter, search, page and page size live in the URL; the server filters and pages.
  const urlFilters = useUrlFilters()
  const paging = useUrlPaging(urlFilters)
  const status = urlFilters.params.get('status') ?? 'all'
  const q = urlFilters.params.get('q') ?? ''
  const listQuery = { audience, ...paging.args, ...(status !== 'all' && { status }), ...(q && { q }) }
  const result = useGetAdminCoursesQuery(listQuery)
  usePrefetchNextPage('getAdminCourses', listQuery, result.currentData)
  const { data } = result
  const [setStatus] = useSetCourseStatusMutation()
  const moneyLines = useMoneyLines()
  const [notice, setNotice] = useState('')

  const visible = data?.items ?? []
  const table = tableState(result, visible)
  const tabs = [
    { id: 'candidate', label: t('tabs.candidate'), icon: Users, iconSize: 15 },
    { id: 'recruiter', label: t('tabs.recruiter'), icon: BriefcaseBusiness, iconSize: 15 },
  ]
  const statusOptions = [{ value: 'all', label: t('filters.allStatuses') }, ...(config?.enums.courseStatus ?? []).map((value) => ({ value, label: t(`enums:courseStatus.${value}`) }))]

  async function handleToggleStatus(course) {
    const next = course.status === 'published' ? 'unpublished' : 'published'
    try {
      await setStatus({ id: course.id, status: next }).unwrap()
      setNotice(t(next === 'published' ? 'notice.published' : 'notice.unpublished', { title: course.title }))
    } catch (error) {
      // A refused publish names its reasons in the builder (U24).
      if (error?.data?.error?.code === 'VALIDATION_FAILED') navigate(`/admin/courses/${course.id}/edit?publish=1`)
      else setNotice(errorText.code(error))
    }
  }

  return (
    <>
      <PageTitle
        eyebrow={t('page.eyebrow')}
        title={t('page.title')}
        description={t('page.description')}
        actions={
          <Button as={Link} to={`/admin/courses/new?audience=${audience}`} leftIcon={<Icon as={Plus} size={14} />}>
            {t('page.create')}
          </Button>
        }
      />

      <ViewToggle
        className={styles.tabs}
        label={t('tabs.label')}
        items={tabs}
        value={audience}
        onChange={(next) => {
          setNotice('')
          // The search and status filter carry over to the other audience (as before 2026-12-03); the page starts at 1.
          const keep = new URLSearchParams(urlFilters.params)
          keep.delete('page')
          navigate({ pathname: workspacePath(WORKSPACES.admin, next === 'recruiter' ? 'courses/recruiter' : 'courses'), search: keep.size ? `?${keep}` : '' })
        }}
      />

      <div className={styles.stats}>
        <StatCard loading={table.loading} label={t('stats.total')} value={data?.stats.total ?? 0} caption={t('stats.totalCaption')} icon={BookOpen} />
        <StatCard loading={table.loading} label={t('stats.published')} value={data?.stats.published ?? 0} caption={t(`stats.publishedCaption.${audience}`)} icon={CircleCheck} />
        <StatCard loading={table.loading} label={t('stats.paid')} value={data?.stats.paid ?? 0} caption={t('stats.paidCaption')} icon={Lock} />
        <StatCard loading={table.loading} label={t('stats.active')} value={data?.stats.activeLearners ?? 0} caption={t('stats.activeCaption')} icon={GraduationCap} />
      </div>

      <div className={styles.filters}>
        <TextField variant="filter" className={styles.search} type="search" aria-label={t('filters.search')} placeholder={t('filters.search')} value={urlFilters.search} onChange={(event) => urlFilters.setSearch(event.target.value)} />
        <SelectField
          variant="filter"
          className={styles.status}
          aria-label={t('filters.status')}
          value={status}
          onChange={(event) => urlFilters.setFilter('status', event.target.value === 'all' ? '' : event.target.value)}
          options={statusOptions}
        />
      </div>

      {notice && <NoticeBanner>{notice}</NoticeBanner>}

      <div className={cx(styles.results, audience === 'recruiter' && styles.recruiterResults)}>
        {table.loading || visible.length > 0 ? (
          <>
            <CoursesTable courses={visible} accentActions={audience === 'recruiter'} onToggleStatus={handleToggleStatus} loading={table.loading} busy={table.busy} />
            {data && <Pagination {...paging.pager(data)} />}
          </>
        ) : (
          <EmptyState icon={Search} title={t('empty.title')} description={t('empty.text')} />
        )}
      </div>

      {data && (
        <p className={styles.totals} data-course-totals>
          {t('totals.learning', { enrolled: data.stats.enrolled, purchased: data.stats.purchased, completions: data.stats.completions })}
          {data.stats.revenue && ` · ${t('totals.revenue', { amounts: moneyLines(data.stats.revenue).join(', ') })}`}
        </p>
      )}
    </>
  )
}
