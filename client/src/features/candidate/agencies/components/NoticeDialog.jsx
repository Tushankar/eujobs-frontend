import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Modal } from '@/components/ui'
import { useRuleText } from '@/features/agency/rules.js'
import { useErrorText } from '@/lib/forms.js'
import { useFormat } from '@/lib/preferences.js'
import { usePlacementActionMutation } from '../api.js'
import styles from '../pages/AgenciesPage.module.css'

const DAY_MS = 24 * 60 * 60 * 1000
const todayText = () => new Date().toISOString().slice(0, 10)
const addDays = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)

/** The last day if notice is given today: after the notice period, never later than the placement's end. */
export function lastDayIfNoticeToday(placement) {
  const fromNotice = addDays(todayText(), placement.rules?.noticeDays?.value ?? 0)
  return fromNotice < placement.effectiveEnd ? fromNotice : placement.effectiveEnd
}

/**
 * Notice from today: the placement ends after the notice period (never later than its end). Used on Agencies ›
 * Placements and, since 2026-11-30, from a started placement's application on the Applications page.
 */
export default function NoticeDialog({ placement, onClose }) {
  const { t } = useTranslation()
  const format = useFormat()
  const errorText = useErrorText()
  const ruleText = useRuleText()
  const [act, { isLoading }] = usePlacementActionMutation()
  const [failure, setFailure] = useState(null)
  const notice = placement.rules?.noticeDays
  async function confirm() {
    try {
      await act({ id: placement.id, action: 'notice' }).unwrap()
      onClose()
    } catch (error) {
      setFailure(error)
    }
  }
  return (
    <Modal
      open
      title={t('agency:candidate.notice.title', { job: placement.job.title })}
      description={t('agency:candidate.notice.text')}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button variant="danger" loading={isLoading} onClick={confirm} data-confirm-notice>
            {t('agency:candidate.notice.confirm')}
          </Button>
        </>
      }
    >
      <div className={styles.dialogBody}>
        <p className={styles.dialogText}>{t('agency:candidate.notice.period', { period: ruleText('noticeDays', notice?.value) })}</p>
        {notice?.clause && <blockquote className={styles.clause}>“{notice.clause}”</blockquote>}
        <p className={styles.dialogStrong} data-notice-last-day>
          {t('agency:candidate.notice.endsOn', { date: format.date(lastDayIfNoticeToday(placement)) })}
        </p>
        {failure && (
          <p className={styles.failure} role="alert">
            {errorText.code(failure)}
          </p>
        )}
      </div>
    </Modal>
  )
}
