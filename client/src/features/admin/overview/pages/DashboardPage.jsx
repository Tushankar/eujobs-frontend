import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Download } from 'lucide-react'
import { can } from '@/app/permissions.js'
import LoadError from '@/components/common/LoadError.jsx'
import PageTitle from '@/components/common/PageTitle.jsx'
import { Button, Icon, Panel, Skeleton, SkeletonRegion } from '@/components/ui'
import { downloadFromApi } from '@/lib/download.js'
import { browserTimeZone, useErrorText } from '@/lib/forms.js'
import { usePreferences } from '@/lib/preferences.js'
import { useUrlFilters } from '@/lib/useUrlFilters.js'
import { cx } from '@/utils/cx.js'
import { useGetDashboardQuery } from '../api.js'
import CountryFilter from '../components/CountryFilter.jsx'
import { TrendChart } from '../components/dashboard/DashboardCharts.jsx'
import { AgenciesSection, AiSection, HiringSection, LearningSection, PeopleSection, RevenueSection, TrustSection } from '../components/dashboard/DashboardSections.jsx'
import { Card, Change, KpiCard, KpiSkeleton, useDashboardFormat } from '../components/dashboard/dashboardParts.jsx'
import styles from '../components/dashboard/Dashboard.module.css'

const PERIODS = ['7d', '30d', '90d', '12m']
const DEFAULT_PERIOD = '30d'

/**
 * Admin › Dashboard (2026-11-30): the first admin page. The whole platform area by area for the chosen period, each
 * number counted by the server and compared with the period of the same length before; a section shows only when the
 * admin may open the page it summarises. Period and country live in the URL.
 */
export default function DashboardPage() {
  const { t } = useTranslation('adminDashboard')
  const errorText = useErrorText()
  const { me } = usePreferences()
  const { params, setFilter } = useUrlFilters()
  const country = params.get('country') ?? ''
  const period = PERIODS.includes(params.get('period')) ? params.get('period') : DEFAULT_PERIOD
  const { data, isLoading, isError, isFetching, currentData, refetch } = useGetDashboardQuery(
    { period, tz: browserTimeZone(), ...(country && { country }) },
    { refetchOnMountOrArgChange: true },
  )
  // Another period or country: what is on screen belongs to the previous one until the new numbers arrive.
  const busy = isFetching && !currentData && !isLoading
  const fmt = useDashboardFormat(data)
  const [metric, setMetric] = useState('applications')
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')

  async function exportReport() {
    setExporting(true)
    setExportError('')
    try {
      await downloadFromApi('/admin/overview/export', { country })
    } catch (error) {
      setExportError(errorText.code(error))
    } finally {
      setExporting(false)
    }
  }

  const overview = data?.overview
  const revenue = overview?.revenue
  const jumps = data ? ['people', 'hiring', 'agencies', 'revenue', 'learning', 'ai'].filter((key) => data[key]).concat(data.trust || data.recent || data.website ? ['trust'] : []) : []

  return (
    <>
      <PageTitle
        title={t('title')}
        description={data ? t('descriptionRange', { range: fmt.range }) : t('description')}
        actions={
          <div className={styles.actions}>
            <div className={styles.periods} role="group" aria-label={t('period.label')}>
              {PERIODS.map((value) => (
                <button key={value} type="button" className={cx(styles.period, value === period && styles.periodActive)} aria-pressed={value === period} onClick={() => setFilter('period', value === DEFAULT_PERIOD ? '' : value)} data-period={value}>
                  {t(`period.${value}`)}
                </button>
              ))}
            </div>
            <CountryFilter value={country} onChange={(value) => setFilter('country', value)} />
            {can(me, 'reports.export') && (
              <Button variant="outline" leftIcon={<Icon as={Download} size={14} />} onClick={exportReport} loading={exporting}>
                {t('export')}
              </Button>
            )}
          </div>
        }
      />
      {exportError && (
        <p className={styles.error} role="alert">
          {exportError}
        </p>
      )}

      {isError && !data ? (
        <LoadError onRetry={refetch} retrying={isFetching} />
      ) : (
        <div className={cx(styles.page, busy && styles.busy)} aria-busy={busy || isLoading || undefined}>
          {jumps.length > 1 && (
            <nav className={styles.jumps} aria-label={t('jumpLabel')}>
              {jumps.map((key) => (
                <a key={key} href={`#${key}`} className={styles.jump}>
                  {t(`jump.${key}`)}
                </a>
              ))}
            </nav>
          )}

          <div className={styles.kpis}>
            {!overview ? (
              Array.from({ length: 6 }, (_, index) => <KpiSkeleton key={index} />)
            ) : (
              <>
                <KpiCard id="activeUsers" label={t('kpi.activeUsers')} value={fmt.number(overview.activeUsers)} caption={t('kpi.activeUsersCaption')} to="/admin/candidates?status=active" />
                <KpiCard id="registrations" label={t('kpi.registrations')} value={fmt.number(overview.registrations.now)} now={overview.registrations.now} previous={overview.registrations.previous} to="/admin/candidates" />
                <KpiCard
                  id="publishedJobs"
                  label={t('kpi.publishedJobs')}
                  value={fmt.number(overview.publishedJobs.now)}
                  now={overview.publishedJobs.now}
                  previous={overview.publishedJobs.previous}
                  caption={t('kpi.liveNow', { count: overview.livePublished, value: fmt.number(overview.livePublished) })}
                  to="/admin/jobs?status=published"
                />
                <KpiCard id="applications" label={t('kpi.applications')} value={fmt.number(overview.applications.now)} now={overview.applications.now} previous={overview.applications.previous} to="/admin/applications" />
                <KpiCard id="hires" label={t('kpi.hires')} value={fmt.number(overview.hires.now)} now={overview.hires.now} previous={overview.hires.previous} to="/admin/recruitment" />
                {revenue && (
                  <KpiCard
                    id="revenue"
                    label={t('kpi.revenue')}
                    value={fmt.money(revenue.now)}
                    now={revenue.now}
                    previous={revenue.previous}
                    caption={revenue.others.length ? t('kpi.otherCurrencies', { count: revenue.others.length }) : undefined}
                    to="/admin/payments"
                  />
                )}
              </>
            )}
          </div>

          {overview ? (
            <ActivityCard overview={overview} fmt={fmt} metric={metric} onMetric={setMetric} period={period} />
          ) : (
            <Panel padding={20}>
              <SkeletonRegion className={styles.chartSkeleton}>
                <Skeleton width="30%" />
                <Skeleton shape="block" width="100%" height={240} />
              </SkeletonRegion>
            </Panel>
          )}

          {data?.people && <PeopleSection people={data.people} fmt={fmt} />}
          {data?.hiring && <HiringSection hiring={data.hiring} fmt={fmt} />}
          {data?.agencies && <AgenciesSection agencies={data.agencies} fmt={fmt} />}
          {data?.revenue && <RevenueSection revenue={data.revenue} others={revenue?.others} fmt={fmt} />}
          {(data?.learning || data?.ai) && (
            <div className={styles.halves}>
              {data.learning && <LearningSection learning={data.learning} fmt={fmt} />}
              {data.ai && <AiSection ai={data.ai} fmt={fmt} />}
            </div>
          )}
          {(data?.trust || data?.recent || data?.website) && <TrustSection trust={data.trust} recent={data.recent} website={data.website} fmt={fmt} />}
        </div>
      )}
    </>
  )
}

/** The headline chart: one metric at a time, this period against the previous one. */
function ActivityCard({ overview, fmt, metric, onMetric, period }) {
  const { t } = useTranslation('adminDashboard')
  const metrics = ['applications', 'registrations', 'hires', 'publishedJobs', ...(overview.revenue ? ['revenue'] : [])]
  const shown = metrics.includes(metric) ? metric : 'applications'
  const data = overview[shown]
  const money = shown === 'revenue'
  const values = money ? data.values.map((value) => value / 100) : data.values
  const previous = money ? data.previousValues.map((value) => value / 100) : data.previousValues
  const read = money ? (major) => fmt.money(major * 100) : fmt.number
  return (
    <Card
      title={t('activity.title')}
      description={
        <>
          {t('activity.summary', { metric: t(`activity.metrics.${shown}`), total: money ? fmt.money(data.now) : fmt.number(data.now) })} <Change now={data.now} previous={data.previous} />
        </>
      }
      actions={
        <div className={styles.metrics} role="group" aria-label={t('activity.metricLabel')}>
          {metrics.map((key) => (
            <button key={key} type="button" className={cx(styles.metric, key === shown && styles.metricActive)} aria-pressed={key === shown} onClick={() => onMetric(key)} data-metric={key}>
              {t(`activity.metrics.${key}`)}
            </button>
          ))}
        </div>
      }
    >
      <TrendChart
        labels={fmt.labels}
        values={values}
        previous={previous}
        label={t('activity.thisPeriod')}
        previousLabel={t('activity.previousPeriod')}
        formatValue={read}
        formatTick={money ? (major) => fmt.moneyTick(major) : fmt.number}
        summary={t('activity.chartLabel', {
          metric: t(`activity.metrics.${shown}`),
          values: fmt.labels.map((label, index) => `${label}: ${read(values[index])}`).join(', '),
        })}
        empty={t('activity.empty', { period: t(`period.long.${period}`) })}
      />
      <ul className={styles.keys}>
        <li>
          <span className={styles.lineKey} />
          {t('activity.thisPeriod')}
        </li>
        <li>
          <span className={styles.dashKey} />
          {t('activity.previousPeriod')}
        </li>
      </ul>
    </Card>
  )
}
