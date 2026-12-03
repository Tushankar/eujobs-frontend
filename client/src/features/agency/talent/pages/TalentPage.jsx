import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { Settings2, Users } from 'lucide-react'
import { hiringPath } from '@/app/roles.js'
import ConfirmDialog from '@/components/common/ConfirmDialog.jsx'
import EmptyState from '@/components/common/EmptyState.jsx'
import FilterChips from '@/components/common/FilterChips.jsx'
import PageTitle from '@/components/common/PageTitle.jsx'
import Pagination from '@/components/common/Pagination.jsx'
import PillBadge from '@/components/common/PillBadge.jsx'
import { Avatar, Button, Dropdown, IconButton, Skeleton, SkeletonRegion } from '@/components/ui'
import { useGetRecruiterJobsQuery } from '@/features/recruiter/jobs/api.js'
import { useErrorText } from '@/lib/forms.js'
import { usePrefetchNextPage, useUrlPaging } from '@/lib/paging.js'
import { useFormat } from '@/lib/preferences.js'
import { useUrlFilters } from '@/lib/useUrlFilters.js'
import { useGetAgreementQuery, useGetBooksQuery, useTalentActionMutation } from '../../api.js'
import AgreementPanel from '../components/AgreementPanel.jsx'
import BooksRanking from '../components/BooksRanking.jsx'
import JobPicker from '../components/JobPicker.jsx'
import OfferFromBooks from '../components/OfferFromBooks.jsx'
import styles from './TalentPage.module.css'

const TABS = ['books', 'requests', 'agreement']
// 2026-12-03: the server pages each tab; its counts by status give the tab counts.
const tabCount = (counts, id) => (id === 'books' ? (counts.active ?? 0) : (counts.requested ?? 0) + (counts.awaiting_agreement ?? 0))

function RowsSkeleton() {
  return (
    <SkeletonRegion className={styles.card}>
      {[0, 1, 2].map((key) => (
        <div key={key} className={styles.row}>
          <Skeleton shape="circle" width={40} height={40} />
          <div className={styles.text}>
            <Skeleton width={150} height={14} />
            <Skeleton width={210} height={12} />
          </div>
        </div>
      ))}
    </SkeletonRegion>
  )
}

/** One candidate row: who, where, the agreement state and the actions of this tab. */
function TalentRow({ member, onAction, busy, onOffer }) {
  const { t } = useTranslation()
  const format = useFormat()
  const { candidate } = member
  const place = candidate.location && t('common:city.value', { city: candidate.location.city, country: format.country(candidate.location.countryCode) })
  const profile = hiringPath(`find-candidates/${candidate.id}`)
  return (
    <li className={styles.row} data-member={candidate.name}>
      <Avatar name={candidate.name ?? ''} size={40} />
      <Link to={profile} className={styles.text}>
        <span className={styles.name}>{candidate.name ?? t('common:deletedUser')}</span>
        <span className={styles.meta}>{[candidate.headline, place].filter(Boolean).join(' · ') || t('agency:talent.noDetails')}</span>
      </Link>
      {member.status === 'active' &&
        (member.needsAgreement ? (
          <PillBadge tone="warning">{t('agency:talent.newVersionWaiting')}</PillBadge>
        ) : (
          <PillBadge tone="success">{t('agency:talent.agreed', { version: member.acceptedVersion })}</PillBadge>
        ))}
      {member.status === 'requested' && (
        <div className={styles.actions}>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onAction(member, 'decline')}>
            {t('agency:talent.decline')}
          </Button>
          <Button size="sm" loading={busy} onClick={() => onAction(member, 'accept')}>
            {t('agency:talent.accept')}
          </Button>
        </div>
      )}
      {member.status === 'awaiting_agreement' && (
        <>
          <PillBadge tone="info">{t(member.requestedBy === 'agency' ? 'agency:talent.invited' : 'agency:talent.waitingAgreement')}</PillBadge>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onAction(member, 'decline')}>
            {t('agency:talent.withdraw')}
          </Button>
        </>
      )}
      {/* 2026-11-23: offer a placement from the list of everyone, not only from a job's ranking. */}
      {member.status === 'active' && onOffer && (
        <Button size="sm" disabled={member.needsAgreement} onClick={() => onOffer(member)} data-offer-from-books>
          {t('agency:ranking.offer')}
        </Button>
      )}
      {member.status === 'active' && (
        <Dropdown panelClassName={styles.menuPanel} trigger={(props) => <IconButton icon={Settings2} label={t('agency:talent.manage', { name: candidate.name })} {...props} />}>
          {({ close }) => (
            <div className={styles.menu}>
              <Link to={profile} className={styles.menuItem} onClick={close}>
                {t('agency:talent.viewProfile')}
              </Link>
              <button
                type="button"
                className={`${styles.menuItem} ${styles.menuDanger}`}
                onClick={() => {
                  close()
                  onAction(member, 'end')
                }}
              >
                {t('agency:talent.remove')}
              </button>
            </div>
          )}
        </Dropdown>
      )}
    </li>
  )
}

/** 2026-11-20: Agency › Talent: the candidates on the books, requests and invitations, and the agreement. */
export default function TalentPage() {
  const { t } = useTranslation()
  const errorText = useErrorText()
  const [params, setParams] = useSearchParams()
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'books'
  const urlFilters = useUrlFilters()
  const paging = useUrlPaging(urlFilters)
  // The Agreement tab still reads the books' first page, for the tab counts.
  const query = { tab: tab === 'agreement' ? 'books' : tab, ...paging.args }
  const result = useGetBooksQuery(query)
  usePrefetchNextPage('getBooks', query, result.currentData)
  const { data, isLoading } = result
  const busy = result.isFetching && !result.currentData
  const { data: agreement } = useGetAgreementQuery()
  const [act] = useTalentActionMutation()
  const [busyId, setBusyId] = useState(null)
  const [failure, setFailure] = useState(null)
  const [ending, setEnding] = useState(null)
  const [offering, setOffering] = useState(null)
  // Phase 6: On the books can rank everyone for one of the agency's open agency jobs (?jobId).
  const { data: jobs } = useGetRecruiterJobsQuery(undefined, { skip: tab !== 'books' })
  const rankable = (jobs?.items ?? []).filter((job) => job.agency && job.status !== 'closed')
  const rankFor = tab === 'books' && rankable.some((job) => job.id === params.get('jobId')) ? params.get('jobId') : ''
  const onBooks = data ? tabCount(data.counts, 'books') : 0
  const noAgreement = agreement && !agreement.current
  /*
   * 2026-11-23 (owner: "I have invited him, now what?"): with people on the books and no job picked, say what comes next.
   * Placements need a published agency job: pick one to rank and offer, publish a draft, or post one first.
   */
  const published = rankable.filter((job) => job.status === 'published')
  const nextStep = tab !== 'books' || rankFor || noAgreement || !jobs || !data || onBooks === 0 ? null : published.length > 0 ? 'pick' : rankable.length > 0 ? 'publish' : 'post'

  async function run(member, action) {
    if (action === 'end' && ending?.id !== member.id) return setEnding(member)
    setBusyId(member.id)
    setFailure(null)
    try {
      await act({ id: member.id, action }).unwrap()
      setEnding(null)
    } catch (error) {
      setFailure(error)
    } finally {
      setBusyId(null)
    }
  }

  const visible = tab === 'agreement' ? [] : (data?.items ?? [])
  return (
    <>
      <PageTitle title={t('agency:talent.title')} description={t('agency:talent.description')} />
      <div data-tour="talent-tabs">
        <FilterChips
          className={styles.tabs}
          label={t('agency:talent.tabsLabel')}
          options={TABS.map((id) => ({ id, label: t(`agency:talent.tabs.${id}`), count: id === 'agreement' || !data ? undefined : tabCount(data.counts, id) }))}
          value={tab}
          onChange={(id) => setParams(id === 'books' ? {} : { tab: id }, { replace: true })}
        />
      </div>

      {tab === 'agreement' ? (
        <AgreementPanel />
      ) : (
        <>
          {noAgreement && (
            <div className={styles.banner} data-no-agreement>
              <p>{t('agency:talent.noAgreement')}</p>
              <Button size="sm" variant="outline" onClick={() => setParams({ tab: 'agreement' }, { replace: true })}>
                {t('agency:talent.openAgreement')}
              </Button>
            </div>
          )}
          {failure && (
            <p className={styles.failure} role="alert">
              {errorText.code(failure)}
            </p>
          )}
          {tab === 'books' && rankable.length > 0 && onBooks > 0 && (
            <div className={styles.rankFor}>
              <JobPicker jobs={rankable} value={rankFor} onChange={(id) => setParams(id ? { jobId: id } : {}, { replace: true })} />
              {nextStep === 'pick' && (
                <p className={styles.hint} data-books-hint="pick">
                  {t('agency:talent.next.pick')}
                </p>
              )}
            </div>
          )}
          {(nextStep === 'post' || nextStep === 'publish') && (
            <div className={styles.banner} data-books-hint={nextStep}>
              <p>{t(`agency:talent.next.${nextStep}`)}</p>
              <Button as={Link} to={hiringPath(nextStep === 'post' ? 'jobs/new' : 'jobs')} size="sm">
                {t(`agency:talent.next.${nextStep}Action`)}
              </Button>
            </div>
          )}
          {rankFor ? (
            <BooksRanking key={rankFor} jobId={rankFor} />
          ) : isLoading ? (
            <RowsSkeleton />
          ) : visible.length === 0 ? (
            <EmptyState
              icon={Users}
              title={t(`agency:talent.empty.${tab}.title`)}
              description={t(`agency:talent.empty.${tab}.text`)}
              action={
                <Button as={Link} to={hiringPath('find-candidates')} variant="outline">
                  {t('agency:talent.findCandidates')}
                </Button>
              }
            />
          ) : (
            <div>
              <section className={`${styles.card} ${busy ? styles.busy : ''}`} aria-label={t(`agency:talent.tabs.${tab}`)} aria-busy={busy || undefined}>
                <ul className={styles.list}>
                  {visible.map((member) => (
                    <TalentRow key={member.id} member={member} onAction={run} busy={busyId === member.id} onOffer={tab === 'books' && published.length > 0 ? setOffering : undefined} />
                  ))}
                </ul>
              </section>
              <Pagination {...paging.pager(data)} />
            </div>
          )}
        </>
      )}

      {offering && <OfferFromBooks member={offering} jobs={published} onClose={() => setOffering(null)} />}
      <ConfirmDialog
        open={Boolean(ending)}
        title={t('agency:talent.removeTitle', { name: ending?.candidate.name })}
        description={t('agency:talent.removeText')}
        confirmLabel={t('agency:talent.remove')}
        tone="danger"
        loading={Boolean(ending) && busyId === ending.id}
        onConfirm={() => run(ending, 'end')}
        onClose={() => setEnding(null)}
      />
    </>
  )
}
