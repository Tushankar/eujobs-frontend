import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Button, Panel, SelectField, Skeleton, SkeletonRegion } from '@/components/ui'
import Pagination from '@/components/common/Pagination.jsx'
import PillBadge from '@/components/common/PillBadge.jsx'
import { usePrefetchNextPage } from '@/lib/paging.js'
import { useErrorText } from '@/lib/forms.js'
import { useFormat } from '@/lib/preferences.js'
import { useDecideCvRequestMutation, useGetCvDownloadsQuery, useGetCvRequestsQuery } from '../api.js'
import styles from './CvRequests.module.css'

/** One pending request: approve by choosing the version to share (A: recruiter RQ-44), or decline. */
function PendingRequest({ request, versions }) {
  const { t } = useTranslation()
  const format = useFormat()
  const errorText = useErrorText()
  const [decide, { isLoading }] = useDecideCvRequestMutation()
  const [versionId, setVersionId] = useState('')
  const [error, setError] = useState(null)

  async function submit(decision) {
    if (decision === 'approved' && !versionId) return setError(t('cv:requests.needVersion'))
    setError(null)
    try {
      await decide({ id: request.id, decision, ...(decision === 'approved' && { versionId }) }).unwrap()
    } catch (failure) {
      setError(errorText.code(failure))
    }
  }

  return (
    <li className={styles.item} data-request={request.id}>
      <p className={styles.title}>{t('cv:requests.row', { company: request.company.displayName, reason: t(`enums:cvRequestReason.${request.reason}`) })}</p>
      <p className={styles.meta}>{t('cv:requests.received', { date: format.date(request.createdAt) })}</p>
      {request.details && <p className={styles.details}>{request.details}</p>}
      <div className={styles.actions}>
        <SelectField
          className={styles.select}
          label={t('cv:requests.version')}
          name={`share-${request.id}`}
          placeholder={t('cv:requests.versionPlaceholder')}
          options={versions.map((version) => ({ value: version.id, label: t('cv:requests.versionOption', { number: version.number, name: version.originalName }) }))}
          value={versionId}
          onChange={(event) => setVersionId(event.target.value)}
          error={error}
        />
        <div className={styles.buttons}>
          <Button variant="outline" disabled={isLoading} onClick={() => submit('declined')}>
            {t('cv:requests.decline')}
          </Button>
          <Button loading={isLoading} onClick={() => submit('approved')}>
            {t('cv:requests.approve')}
          </Button>
        </div>
      </div>
    </li>
  )
}

/**
 * One list's page in the URL (`?requests=2`, `?downloads=3`; 2026-12-03): two pagers share the CV page, so each has its
 * own parameter. Returns the query args and <Pagination>'s props.
 */
function useListPage(name, endpoint, useListQuery) {
  const [params, setParams] = useSearchParams()
  const args = { page: Number(params.get(name)) || 1 }
  const result = useListQuery(args)
  usePrefetchNextPage(endpoint, args, result.currentData)
  const onChange = (next) =>
    setParams(
      (current) => {
        const updated = new URLSearchParams(current)
        if (next > 1) updated.set(name, String(next))
        else updated.delete(name)
        return updated
      },
      { replace: true },
    )
  const data = result.data
  return { ...result, pager: data && { page: data.page, pageSize: data.pageSize, total: data.total, onChange } }
}

/** The CV page's requests from companies (M-029, U19) and the log of every company view (M-187, P4-D12), paged. */
export default function CvRequests({ versions }) {
  const { t } = useTranslation()
  const format = useFormat()
  const { data: requests, isLoading: requestsLoading, pager: requestsPager } = useListPage('requests', 'getCvRequests', useGetCvRequestsQuery)
  const { data: downloads, isLoading: downloadsLoading, pager: downloadsPager } = useListPage('downloads', 'getCvDownloads', useGetCvDownloadsQuery)
  if (requestsLoading || downloadsLoading) return <CvRequestsSkeleton />
  if (!requests || !downloads) return null

  return (
    <div className={styles.root}>
      <Panel padding={28}>
        <h2 className={styles.heading}>{t('cv:requests.title')}</h2>
        <p className={styles.lead}>{t('cv:requests.lead')}</p>
        {requests.items.length === 0 ? (
          <p className={styles.empty}>{t('cv:requests.empty')}</p>
        ) : (
          <ul className={styles.list}>
            {requests.items.map((request) =>
              request.status === 'pending' ? (
                <PendingRequest key={request.id} request={request} versions={versions} />
              ) : (
                <li key={request.id} className={styles.item} data-request={request.id}>
                  <p className={styles.title}>{t('cv:requests.row', { company: request.company.displayName, reason: t(`enums:cvRequestReason.${request.reason}`) })}</p>
                  <PillBadge tone={request.status === 'approved' ? 'success' : 'neutral'}>
                    {t('cv:requests.decidedOn', {
                      status: request.status === 'approved' ? t('cv:requests.approved', { number: request.versionNumber }) : t('cv:requests.declined'),
                      date: format.date(request.decidedAt),
                    })}
                  </PillBadge>
                </li>
              ),
            )}
          </ul>
        )}
        <Pagination {...requestsPager} />
      </Panel>

      <Panel padding={28}>
        <h2 className={styles.heading}>{t('cv:downloads.title')}</h2>
        <p className={styles.lead}>{t('cv:downloads.lead')}</p>
        {downloads.items.length === 0 ? (
          <p className={styles.empty}>{t('cv:downloads.empty')}</p>
        ) : (
          <ul className={styles.list}>
            {downloads.items.map((entry) => (
              <li key={entry.id} className={styles.logRow} data-download={entry.id}>
                <span>
                  {entry.version
                    ? t('cv:downloads.row', { company: entry.company.displayName, number: entry.version.number, name: entry.version.originalName })
                    : t('cv:downloads.removed', { company: entry.company.displayName })}
                </span>
                <time className={styles.meta} dateTime={entry.at}>
                  {format.dateTime(entry.at)}
                </time>
              </li>
            ))}
          </ul>
        )}
        <Pagination {...downloadsPager} />
      </Panel>
    </div>
  )
}

/** Both cards while they load: the real headings and leads, placeholders for the requests and the log. */
function CvRequestsSkeleton() {
  const { t } = useTranslation()
  return (
    <div className={styles.root}>
      <Panel padding={28}>
        <h2 className={styles.heading}>{t('cv:requests.title')}</h2>
        <p className={styles.lead}>{t('cv:requests.lead')}</p>
        <SkeletonRegion className={styles.list}>
          {[0, 1].map((index) => (
            <div key={index} className={styles.item}>
              <Skeleton width="55%" height={12} />
              <Skeleton width={120} height={8} />
            </div>
          ))}
        </SkeletonRegion>
      </Panel>

      <Panel padding={28}>
        <h2 className={styles.heading}>{t('cv:downloads.title')}</h2>
        <p className={styles.lead}>{t('cv:downloads.lead')}</p>
        <SkeletonRegion className={styles.list}>
          {[0, 1, 2].map((index) => (
            <div key={index} className={styles.logRow}>
              <Skeleton width="50%" />
              <Skeleton width={110} />
            </div>
          ))}
        </SkeletonRegion>
      </Panel>
    </div>
  )
}
