import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { BellOff, CheckCheck } from 'lucide-react'
import { Button, Icon, Panel, SkeletonRegion } from '@/components/ui'
import EmptyState from '@/components/common/EmptyState.jsx'
import LoadError from '@/components/common/LoadError.jsx'
import FilterChips from '@/components/common/FilterChips.jsx'
import PageTitle from '@/components/common/PageTitle.jsx'
import ShowMore from '@/components/common/ShowMore.jsx'
import { useFormat } from '@/lib/preferences.js'
import { useUrlFilters } from '@/lib/useUrlFilters.js'
import { useGetNotificationsFeedInfiniteQuery, useNotificationCounts, useReadAllNotificationsMutation } from '../api.js'
import NotificationItem, { NotificationItemSkeleton } from '../components/NotificationItem.jsx'
import { useOpenNotification } from '../useOpenNotification.js'
import styles from './NotificationsPage.module.css'

/**
 * Notifications (P11b-Q2), the same page in every workspace: All / Unread, "Mark all as read", newest first, the
 * server's page size. It refreshes when the counters poll sees the unread number change. 2026-12-03: "Show more" loads
 * the next page below; the filter lives in the URL (?filter=unread).
 */
export default function NotificationsPage() {
  const { t } = useTranslation()
  const format = useFormat()
  const { params, setFilter } = useUrlFilters()
  const filter = params.get('filter') === 'unread' ? 'unread' : 'all'
  const { unread } = useNotificationCounts()
  const feed = useGetNotificationsFeedInfiniteQuery({ filter })
  const { refetch, isLoading: listLoading, isError, isFetching } = feed
  // The first page carries the totals (every page is refetched together).
  const data = feed.data?.pages[0]
  const [readAll, { isLoading }] = useReadAllNotificationsMutation()
  const { openItem, isUnavailable } = useOpenNotification()

  useEffect(() => {
    refetch()
  }, [unread, refetch])

  const items = feed.data?.pages.flatMap((page) => page.items) ?? []
  const changeFilter = (value) => setFilter('filter', value === 'unread' ? value : '')

  return (
    <>
      <PageTitle
        title={t('shell:titles.notifications')}
        description={t('notifications:page.description')}
        actions={
          data?.unread > 0 && (
            <Button variant="outline" leftIcon={<Icon as={CheckCheck} size={15} />} loading={isLoading} onClick={() => readAll()}>
              {t('notifications:bell.markAllRead')}
            </Button>
          )
        }
      />
      <FilterChips
        className={styles.filters}
        label={t('notifications:page.filters')}
        options={[
          { id: 'all', label: t('notifications:page.all') },
          { id: 'unread', label: t('notifications:page.unread'), count: data ? format.number(data.unread) : undefined },
        ]}
        value={filter}
        onChange={changeFilter}
      />
      {listLoading ? (
        <Panel padding={0} className={styles.card}>
          <SkeletonRegion>
            {[0, 1, 2, 3, 4, 5].map((row) => (
              <NotificationItemSkeleton key={row} />
            ))}
          </SkeletonRegion>
        </Panel>
      ) : isError && !data ? (
        <LoadError onRetry={refetch} retrying={isFetching} />
      ) : !data ? null : items.length === 0 ? (
        <EmptyState
          size="lg"
          icon={BellOff}
          title={t(filter === 'unread' ? 'notifications:page.emptyUnread' : 'notifications:page.empty')}
          description={t(filter === 'unread' ? 'notifications:page.emptyUnreadText' : 'notifications:page.emptyText')}
        />
      ) : (
        <Panel padding={0} className={styles.card}>
          <ul className={styles.list} aria-label={t('shell:titles.notifications')}>
            {items.map((item) => (
              <NotificationItem key={item.id} item={item} onOpen={openItem} unavailable={isUnavailable(item)} />
            ))}
          </ul>
        </Panel>
      )}
      {data && <ShowMore shown={items.length} total={data.total} loading={feed.isFetchingNextPage} onMore={() => feed.fetchNextPage()} />}
    </>
  )
}
