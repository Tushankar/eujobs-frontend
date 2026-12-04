import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Modal } from '@/components/ui'
import { useRuleText } from '@/features/agency/rules.js'
import { useErrorText } from '@/lib/forms.js'
import { useJobText } from '@/lib/jobText.js'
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
 * The shell of both dialogs: which placement (agency and dates) first, the consequences, and "you cannot take this
 * back" last, next to the red button that does it.
 */
function EndingDialog({ placement, action, title, text, confirmLabel, finalText, onClose, onDone, children, ...rest }) {
  const { t } = useTranslation()
  const errorText = useErrorText()
  const jobText = useJobText()
  const [act, { isLoading }] = usePlacementActionMutation()
  const [failure, setFailure] = useState(null)
  async function confirm() {
    try {
      await act({ id: placement.id, action }).unwrap()
      onDone?.(placement)
      onClose()
    } catch (error) {
      setFailure(error)
    }
  }
  return (
    <Modal
      open
      title={title}
      description={text}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button variant="danger" loading={isLoading} onClick={confirm} {...rest}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className={styles.dialogBody}>
        <p className={styles.dialogMeta}>
          {placement.agency.displayName} · {jobText.dates({ startDate: placement.startDate, endDate: placement.effectiveEnd ?? placement.endDate })}
        </p>
        {children}
        <p className={styles.dialogFinal}>{finalText}</p>
        {failure && (
          <p className={styles.failure} role="alert">
            {errorText.code(failure)}
          </p>
        )}
      </div>
    </Modal>
  )
}

/**
 * Notice from today on a placement that is running: it ends after the notice period (never later than its end). Used
 * on Agencies › Placements and, since 2026-11-30, from a started placement's application on the Applications page.
 */
export default function NoticeDialog({ placement, onClose, onDone }) {
  const { t } = useTranslation()
  const format = useFormat()
  const ruleText = useRuleText()
  const notice = placement.rules?.noticeDays
  const cooling = placement.rules?.coolingOffDays
  return (
    <EndingDialog
      placement={placement}
      action="notice"
      title={t('agency:candidate.notice.title', { job: placement.job.title })}
      text={t('agency:candidate.notice.text', { agency: placement.agency.displayName })}
      confirmLabel={t('agency:candidate.notice.confirm')}
      finalText={t('agency:candidate.notice.final')}
      onClose={onClose}
      onDone={onDone}
      data-confirm-notice
    >
      <p className={styles.dialogText}>{t('agency:candidate.notice.period', { period: ruleText('noticeDays', notice?.value) })}</p>
      {notice?.clause && <blockquote className={styles.clause}>“{notice.clause}”</blockquote>}
      <p className={styles.dialogStrong} data-notice-last-day>
        {t('agency:candidate.notice.endsOn', { date: format.date(lastDayIfNoticeToday(placement)) })}
      </p>
      {cooling?.value != null && <p className={styles.dialogText}>{t('agency:candidate.notice.cooling', { period: ruleText('coolingOffDays', cooling.value) })}</p>}
    </EndingDialog>
  )
}

/**
 * 2026-12-04 (owner: "Your last day will be 11 Dec" on a placement that starts on 1 Jan): a placement that has not
 * started is withdrawn from, not given notice on. It is cancelled: it never starts, its rules stop applying, and the
 * application it came from is withdrawn with it.
 */
export function WithdrawDialog({ placement, onClose, onDone }) {
  const { t } = useTranslation()
  const format = useFormat()
  return (
    <EndingDialog
      placement={placement}
      action="withdraw"
      title={t('agency:candidate.withdraw.title', { job: placement.job.title })}
      text={t('agency:candidate.withdraw.text', { agency: placement.agency.displayName })}
      confirmLabel={t('agency:candidate.withdraw.confirm')}
      finalText={t('agency:candidate.withdraw.final')}
      onClose={onClose}
      onDone={onDone}
      data-confirm-withdraw
    >
      <p className={styles.dialogStrong} data-withdraw-start>
        {t('agency:candidate.withdraw.startsOn', { date: format.date(placement.startDate) })}
      </p>
      <p className={styles.dialogText}>{t('agency:candidate.withdraw.rules')}</p>
      {placement.applicationId && <p className={styles.dialogText}>{t('agency:candidate.withdraw.application')}</p>}
    </EndingDialog>
  )
}
