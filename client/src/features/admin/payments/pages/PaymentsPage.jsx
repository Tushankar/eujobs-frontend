import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CircleAlert, Download, Repeat, Search, TrendingUp, Wallet } from 'lucide-react'
import { can } from '@/app/permissions.js'
import { tableState } from '@/components/common/tableState.js'
import EmptyState from '@/components/common/EmptyState.jsx'
import NoticeBanner from '@/components/common/NoticeBanner.jsx'
import PageTitle from '@/components/common/PageTitle.jsx'
import Pagination from '@/components/common/Pagination.jsx'
import PillBadge from '@/components/common/PillBadge.jsx'
import StatCard from '@/components/common/StatCard.jsx'
import { Button, Icon, Modal, SelectField, TextField } from '@/components/ui'
import PaymentsTable from '@/features/payments/components/PaymentsTable.jsx'
import { countryChoices, useCountryOptions } from '@/lib/countries.js'
import { downloadFromApi } from '@/lib/download.js'
import { useErrorText } from '@/lib/forms.js'
import { useUrlFilters } from '@/lib/useUrlFilters.js'
import { usePrefetchNextPage, useUrlPaging } from '@/lib/paging.js'
import { useFormat, usePreferences } from '@/lib/preferences.js'
import { useMarkSeen } from '@/features/notifications/api.js'
import { useGetAdminPaymentQuery, useGetAdminPaymentsQuery, useGetAdminPlansQuery, useGetPaymentStatsQuery } from '../api.js'
import PaymentsTabs from '../components/PaymentsTabs.jsx'
import styles from './PaymentsPage.module.css'
import CountryField from '@/components/common/CountryField.jsx'

const STATUS_TONE = { paid: 'success', failed: 'danger', refunded: 'neutral' }
const MONEY_LINES = 3
const FILTERS = {
  status: ['paid', 'failed', 'refunded'],
  payer: ['candidate', 'recruiter', 'agency'],
  kind: ['course', 'subscription'],
  source: ['stripe', 'seed'],
}
const ALL = { status: 'allStatuses', payer: 'allPayers', kind: 'allKinds', source: 'allSources', country: 'allCountries' }

/** One amount, always with cents so a column of amounts lines up; the currency's full name on hover. */
function Money({ entry }) {
  const format = useFormat()
  return (
    <span className={styles.amount} title={format.currencyName(entry.currency)}>
      {format.money(entry.amountMinor, entry.currency, { cents: true })}
    </span>
  )
}

/** U34: one row per currency (its name, then the amount), largest first, at most 3, then "+n more"; never summed across currencies (C15). */
function MoneyLines({ totals }) {
  const { t } = useTranslation('adminPayments')
  const format = useFormat()
  if (!totals?.length) return t('stats.none')
  return (
    <span className={styles.breakdown}>
      {totals.slice(0, MONEY_LINES).map((entry) => (
        <span key={entry.currency} className={styles.row}>
          <span className={styles.rowLabel}>{format.currencyName(entry.currency)}</span>
          <Money entry={entry} />
        </span>
      ))}
      {totals.length > MONEY_LINES && <span className={styles.more}>{t('stats.more', { count: totals.length - MONEY_LINES })}</span>}
    </span>
  )
}

/** P11c-Q8: the MRR card's rows per role (Plus = candidates, Recruiter Plus = recruiters), each role's currencies stacked. */
function RoleMoney({ mrr }) {
  const { t } = useTranslation('adminPayments')
  return (
    <span className={styles.breakdown}>
      {['candidate', 'recruiter', 'agency'].map((role) => (
        <span key={role} className={styles.row} data-mrr-role={role}>
          <span className={styles.rowLabel}>{t(`stats.role.${role}`)}</span>
          <span className={styles.amounts}>
            {mrr[role]?.length ? mrr[role].map((entry) => <Money key={entry.currency} entry={entry} />) : <span className={styles.amount}>—</span>}
          </span>
        </span>
      ))}
    </span>
  )
}

/** M-123: the row with the subscription's status and period for a plan payment; a gone row says so (P11b-Q4). */
function PaymentDetails({ id, onClose }) {
  const { t } = useTranslation(['adminPayments', 'enums'])
  const format = useFormat()
  const { data: payment, isError } = useGetAdminPaymentQuery(id)
  useMarkSeen('payment', payment?.id)
  const subscription = payment?.subscription
  const rows = payment
    ? [
        ['status', <PillBadge key="status" tone={STATUS_TONE[payment.status]}>{t(`enums:paymentStatus.${payment.status}`)}</PillBadge>],
        ['payer', [payment.payerName ?? t('common:deletedUser'), payment.payerRole && t(`enums:role.${payment.payerRole}`)].filter(Boolean).join(' · ')],
        ['payerCountry', payment.payerCountry && format.country(payment.payerCountry)],
        ['item', `${payment.itemName} · ${t(`enums:paymentKind.${payment.kind}`)}`],
        ['amount', format.money(payment.amountMinor, payment.currency)],
        ['method', payment.method?.last4 ? t('details.methodValue', { brand: payment.method.brand, last4: payment.method.last4 }) : payment.method?.type],
        ['date', format.dateTime(payment.paidAt)],
        ['invoicePeriod', payment.periodStart && t('details.periodValue', { start: format.date(payment.periodStart), end: format.date(payment.periodEnd) })],
        ['failureReason', payment.failureReason && t(`failureReason.${payment.failureReason}`, { defaultValue: payment.failureReason })],
        ['source', t(`enums:paymentSource.${payment.source}`)],
        ['receipt', payment.receiptUrl && <a key="receipt" href={payment.receiptUrl} target="_blank" rel="noopener noreferrer">{t('details.openReceipt')}</a>],
        ['subscription', subscription && t(`subscriptionStatus.${subscription.status}`)],
        ['period', subscription?.currentPeriodStart && t('details.periodValue', { start: format.date(subscription.currentPeriodStart), end: format.date(subscription.currentPeriodEnd) })],
        ['renewal', subscription && [t(subscription.cancelAtPeriodEnd ? 'details.endsAtPeriodEnd' : 'details.renews'), subscription.retrying && t('details.retrying')].filter(Boolean).join(' · ')],
      ].filter(([, value]) => value)
    : []
  return (
    <Modal
      open
      onClose={onClose}
      title={payment ? t('details.title', { reference: payment.reference }) : ''}
      width={480}
      footer={
        <Button variant="secondary" onClick={onClose}>
          {t('details.close')}
        </Button>
      }
    >
      {isError && <NoticeBanner>{t('notifications:unavailable')}</NoticeBanner>}
      <dl className={styles.details}>
        {rows.map(([key, value]) => (
          <div key={key} className={styles.detail} data-detail={key}>
            <dt>{t(`details.${key}`)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  )
}

/**
 * Admin › Payments (M-122, M-123, P10-Q5 … Q7): every payment row (Stripe and seeded) of candidates and recruiters,
 * server-paginated (M-206), with search, status, payer, type, source and payer-country filters; all-time cards that
 * follow only the country filter; details with the subscription status and period; an audited CSV export.
 */
export default function PaymentsPage() {
  const { t } = useTranslation(['adminPayments', 'enums'])
  const errorText = useErrorText()
  const { me } = usePreferences()
  const countries = useCountryOptions().filter((country) => !country.isRemote)
  const urlFilters = useUrlFilters()
  const { params, setFilter, search, setSearch, clearFilters } = urlFilters
  const paging = useUrlPaging(urlFilters)
  // P11b-Q9: /admin/payments/:paymentId opens that payment's details; the list keeps its filters.
  // (the layout remounts a page when its path changes, so View keeps local state; closing a linked payment returns to
  // the list's URL)
  const { paymentId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [selected, setSelected] = useState(paymentId ?? null)
  const closeDetails = () => {
    setSelected(null)
    if (paymentId) navigate({ pathname: '/admin/payments', search: location.search }, { replace: true })
  }
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const filters = Object.fromEntries(['q', ...Object.keys(FILTERS), 'country'].map((name) => [name, params.get(name) ?? '']))
  const query = { ...paging.args, ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)) }
  const result = useGetAdminPaymentsQuery(query)
  usePrefetchNextPage('getAdminPayments', query, result.currentData)
  const { data, isSuccess } = result
  const table = tableState(result, data?.items ?? [])
  const { data: stats, isLoading: statsLoading } = useGetPaymentStatsQuery(filters.country ? { country: filters.country } : {}, { refetchOnMountOrArgChange: true })
  const { data: plans } = useGetAdminPlansQuery()
  const format = useFormat()
  const byRole = (counts) => t('stats.byRole', { candidates: format.number(counts.candidate), recruiters: format.number(counts.recruiter), agencies: format.number(counts.agency ?? 0) })

  async function exportCsv() {
    setExporting(true)
    setExportError('')
    try {
      await downloadFromApi('/admin/payments/export', { ...query, page: undefined, pageSize: undefined })
    } catch (error) {
      setExportError(errorText.code(error))
    } finally {
      setExporting(false)
    }
  }

  const optionLabel = (name, value) => {
    if (name === 'status') return t(`enums:paymentStatus.${value}`)
    if (name === 'source') return t(`enums:paymentSource.${value}`)
    return t(`filters.${name === 'payer' ? 'payers' : 'kinds'}.${value}`)
  }

  return (
    <>
      <PageTitle
        title={t('title')}
        description={t('description')}
        actions={
          can(me, 'reports.export') && (
            <Button variant="outline" leftIcon={<Icon as={Download} size={13} />} onClick={exportCsv} loading={exporting} disabled={!data?.total}>
              {t('export')}
            </Button>
          )
        }
      />
      <PaymentsTabs value="payments" payments={data?.total} plans={plans?.length} />
      {exportError && (
        <p className={styles.error} role="alert">
          {exportError}
        </p>
      )}

      <div className={styles.stats}>
        <StatCard loading={statsLoading} label={t('stats.collected')} value={stats && <MoneyLines totals={stats.collected} />} caption={t('stats.collectedCaption')} icon={Wallet} />
        {/* P11c-Q8: the plan cards split by role. */}
        <StatCard loading={statsLoading} label={t('stats.activeSubscribers')} value={stats?.activeSubscribers.total ?? 0} caption={stats && byRole(stats.activeSubscribers)} icon={Repeat} />
        <StatCard loading={statsLoading} label={t('stats.mrr')} value={stats && <RoleMoney mrr={stats.mrr} />} caption={t('stats.mrrCaption')} icon={TrendingUp} />
        <StatCard loading={statsLoading} label={t('stats.failedRenewals')} value={stats?.failedRenewals.total ?? 0} caption={stats && byRole(stats.failedRenewals)} icon={CircleAlert} />
      </div>

      <div className={styles.filters}>
        <TextField variant="filter"
          className={styles.search}
          type="search"
          name="q"
          aria-label={t('filters.search')}
          placeholder={t('filters.search')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {Object.keys(FILTERS).map((name) => (
          <SelectField variant="filter"
            key={name}
            name={name}
            className={styles.select}
            aria-label={t(`filters.${name}`)}
            value={filters[name]}
            onChange={(event) => setFilter(name, event.target.value)}
            options={[{ value: '', label: t(`filters.${ALL[name]}`) }, ...FILTERS[name].map((value) => ({ value, label: optionLabel(name, value) }))]}
          />
        ))}
        <CountryField
          variant="filter"
          name="country"
          className={styles.select}
          aria-label={t('filters.country')}
          value={filters.country}
          onChange={(code) => setFilter('country', code)}
          options={[{ value: '', label: t(`filters.${ALL.country}`) }, ...countryChoices(countries)]}
        />
      </div>

      <div className={styles.results}>
        {table.loading || data?.items.length > 0 ? (
          <>
            <PaymentsTable payments={data?.items ?? []} showPayer showSource onView={(payment) => setSelected(payment.id)} loading={table.loading} busy={table.busy} />
            {data && <Pagination {...paging.pager(data)} />}
          </>
        ) : (
          isSuccess && (
            <EmptyState
              icon={Search}
              title={t('empty')}
              description={t('emptyText')}
              action={
                <Button variant="outline" onClick={clearFilters}>
                  {t('clear')}
                </Button>
              }
            />
          )
        )}
      </div>

      {selected && <PaymentDetails id={selected} onClose={closeDetails} />}
    </>
  )
}
