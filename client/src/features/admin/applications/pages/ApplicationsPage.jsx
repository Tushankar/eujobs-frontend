import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Download, FileText } from 'lucide-react'
import { can } from '@/app/permissions.js'
import DataTable from '@/components/common/DataTable.jsx'
import { tableState } from '@/components/common/tableState.js'
import EmptyState from '@/components/common/EmptyState.jsx'
import PageTitle from '@/components/common/PageTitle.jsx'
import Pagination from '@/components/common/Pagination.jsx'
import PillBadge from '@/components/common/PillBadge.jsx'
import { Button, Icon, SelectField, TextField } from '@/components/ui'
import CompanyCell from '@/components/common/CompanyCell.jsx'
import { countryChoices, useCountryOptions } from '@/lib/countries.js'
import { downloadFromApi } from '@/lib/download.js'
import { useErrorText } from '@/lib/forms.js'
import { useFormat, usePreferences } from '@/lib/preferences.js'
import { useUrlFilters } from '@/lib/useUrlFilters.js'
import { usePrefetchNextPage, useUrlPaging } from '@/lib/paging.js'
import { useGetAdminApplicationsQuery } from '../api.js'
import styles from './ApplicationsPage.module.css'
import CountryField from '@/components/common/CountryField.jsx'

const STATUSES = ['applied', 'under_review', 'interview', 'offer', 'hired', 'not_selected', 'withdrawn']
const TONES = { applied: 'accent', under_review: 'accent', interview: 'success', offer: 'success', hired: 'success', not_selected: 'neutral', withdrawn: 'neutral' }

/**
 * Admin › Applications (M-206, P10-Q14): every application from the server, newest first, with the status, the job's
 * country (M-138) and a search in candidate, job and company; server pages and the audited CSV export.
 */
export default function ApplicationsPage() {
  const { t } = useTranslation(['adminApplications', 'enums'])
  const format = useFormat()
  const errorText = useErrorText()
  const { me } = usePreferences()
  const countries = useCountryOptions()
  const urlFilters = useUrlFilters()
  const { params, setFilter, search, setSearch, clearFilters } = urlFilters
  const paging = useUrlPaging(urlFilters)
  const filters = Object.fromEntries(['q', 'status', 'country'].map((name) => [name, params.get(name) ?? '']))
  const query = { ...paging.args, ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)) }
  const result = useGetAdminApplicationsQuery(query)
  usePrefetchNextPage('getAdminApplications', query, result.currentData)
  const { data, isSuccess } = result
  const table = tableState(result, data?.items ?? [])
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState('')
  const filtered = Object.values(filters).some(Boolean)

  async function exportCsv() {
    setExporting(true)
    setExportError('')
    try {
      await downloadFromApi('/admin/applications/export', { ...query, page: undefined, pageSize: undefined })
    } catch (error) {
      setExportError(errorText.code(error))
    } finally {
      setExporting(false)
    }
  }

  const columns = [
    {
      key: 'candidate',
      header: t('columns.candidate'),
      skeleton: 'text',
      render: (row) =>
        can(me, 'users.view') ? (
          <Link to={`/admin/candidates/${row.candidate.id}`} className={styles.strong}>
            {row.candidate.name}
          </Link>
        ) : (
          <span className={styles.strong}>{row.candidate.name}</span>
        ),
    },
    { key: 'role', header: t('columns.role'), render: (row) => <span className={styles.muted}>{row.job.title}</span> },
    { key: 'company', header: t('columns.company'), skeleton: 'logo', render: (row) => <CompanyCell name={row.company} id={row.companyId} logoUrl={row.companyLogoUrl} /> },
    { key: 'country', header: t('columns.country'), render: (row) => <span className={styles.muted}>{row.job.country ? format.country(row.job.country) : '—'}</span> },
    { key: 'applied', header: t('columns.applied'), render: (row) => <span className={styles.muted}>{format.date(row.appliedAt)}</span> },
    { key: 'status', header: t('columns.status'), skeleton: 'pill', render: (row) => <PillBadge tone={TONES[row.status]}>{t(`enums:applicationStatus.${row.status}`)}</PillBadge> },
  ]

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
      {exportError && (
        <p className={styles.error} role="alert">
          {exportError}
        </p>
      )}
      <div className={styles.filters}>
        <TextField variant="filter" className={styles.search} type="search" name="q" aria-label={t('search')} placeholder={t('search')} value={search} onChange={(event) => setSearch(event.target.value)} />
        <SelectField variant="filter"
          name="status"
          className={styles.select}
          aria-label={t('filters.status')}
          value={filters.status}
          onChange={(event) => setFilter('status', event.target.value)}
          options={[{ value: '', label: t('filters.allStatuses') }, ...STATUSES.map((status) => ({ value: status, label: t(`enums:applicationStatus.${status}`) }))]}
        />
        <CountryField
          variant="filter"
          name="country"
          className={styles.select}
          aria-label={t('filters.country')}
          value={filters.country}
          onChange={(code) => setFilter('country', code)}
          options={[{ value: '', label: t('filters.allCountries') }, ...countryChoices(countries)]}
        />
      </div>
      <div className={styles.results}>
        {table.loading || data?.items.length > 0 ? (
          <>
            <DataTable className={styles.table} loading={table.loading} busy={table.busy} caption={t('caption')} columns={columns} rows={data?.items ?? []} getRowKey={(row) => row.id} />
            {data && <Pagination {...paging.pager(data)} />}
          </>
        ) : (
          isSuccess && (
            <EmptyState
              icon={FileText}
              title={t(filtered ? 'emptyFiltered' : 'empty')}
              description={t(filtered ? 'emptyFilteredText' : 'emptyText')}
              action={
                filtered && (
                  <Button variant="outline" onClick={clearFilters}>
                    {t('clear')}
                  </Button>
                )
              }
            />
          )
        )}
      </div>
    </>
  )
}
