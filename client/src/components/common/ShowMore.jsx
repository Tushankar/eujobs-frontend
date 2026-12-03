import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import { Button, Icon } from '@/components/ui'
import { useFormat } from '@/lib/preferences.js'
import styles from './ShowMore.module.css'

/**
 * The end of a feed (owner 2026-12-03: card lists load more below, tables page): how many of the total are shown and
 * "Show more" while more exist. `loading` while the next page is on its way.
 */
export default function ShowMore({ shown, total, loading, onMore, label }) {
  const { t } = useTranslation()
  const format = useFormat()
  if (!total || shown >= total) return null
  return (
    <div className={styles.more}>
      <p className={styles.count}>{t('common:pagination.shownOf', { shown: format.number(shown), total: format.number(total) })}</p>
      <Button variant="outline" rightIcon={<Icon as={ChevronDown} size={14} />} loading={loading} onClick={onMore}>
        {label ?? t('common:pagination.showMore')}
      </Button>
    </div>
  )
}
