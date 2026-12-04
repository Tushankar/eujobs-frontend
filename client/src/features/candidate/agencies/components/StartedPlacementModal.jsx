import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Button, CompanyLogo, Modal } from '@/components/ui'
import { useRuleText } from '@/features/agency/rules.js'
import { useJobText } from '@/lib/jobText.js'
import { useFormat } from '@/lib/preferences.js'
import NoticeDialog, { lastDayIfNoticeToday, WithdrawDialog } from './NoticeDialog.jsx'
import styles from '../pages/AgenciesPage.module.css'

/**
 * 2026-11-30 (owner): a Hired application whose agency placement has started can't be withdrawn (the server keeps the
 * stage). Its button opens this instead: the agency, the placement's terms and, while it runs, Give notice, which
 * opens the same notice dialog as Agencies › Placements. `placement` is the live list entry, so it updates after notice.
 */
export default function StartedPlacementModal({ placement, onClose }) {
  const { t } = useTranslation()
  const format = useFormat()
  const jobText = useJobText()
  const ruleText = useRuleText()
  const [noticing, setNoticing] = useState(false)
  const agency = placement.agency.displayName ?? ''
  const over = placement.phase === 'over'
  const upcoming = placement.phase === 'upcoming'
  // Withdrawing stays open until the first day, also after an earlier notice; notice is given once.
  const canNotice = upcoming || (!over && !placement.noticeGivenOn)
  const notice = placement.rules?.noticeDays

  const text = over
    ? t('agency:candidate.started.textOver')
    : placement.noticeGivenOn
      ? t('agency:candidate.started.textNoticeGiven', { date: format.date(placement.noticeGivenOn), lastDay: format.date(placement.effectiveEnd) })
      : t('agency:candidate.started.text', { agency })
  const facts = [
    ['client', t('agency:candidate.terms.client'), placement.client?.name ?? t('agency:candidate.confidentialClient')],
    ['dates', t('agency:candidate.terms.dates'), jobText.dates(placement)],
    ['hours', t('agency:candidate.terms.hours'), placement.hoursPerWeek ? t('agency:rules.hours', { count: placement.hoursPerWeek }) : ''],
    ['pay', t('agency:candidate.terms.pay'), jobText.rate(placement)],
    ['notice', t('agency:candidate.started.noticePeriod'), notice ? ruleText('noticeDays', notice.value) : ''],
    ['lastDay', t('agency:candidate.started.lastDay'), canNotice && !upcoming ? format.date(lastDayIfNoticeToday(placement)) : ''],
  ].filter(([, , value]) => value)

  // 2026-12-04: before its first day the placement is withdrawn from (it and this modal close together).
  if (noticing && upcoming) return <WithdrawDialog placement={placement} onClose={() => setNoticing(false)} onDone={onClose} />
  if (noticing) return <NoticeDialog placement={placement} onClose={() => setNoticing(false)} />
  return (
    <Modal
      open
      width={480}
      title={t(over ? 'agency:candidate.started.titleOver' : 'agency:candidate.started.title')}
      description={text}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('agency:candidate.close')}
          </Button>
          <Button as={Link} to="/candidate/agencies" variant="outline" onClick={onClose}>
            {t('agency:candidate.started.viewInAgencies')}
          </Button>
          {canNotice && (
            <Button variant="danger" onClick={() => setNoticing(true)} data-started-give-notice>
              {t(upcoming ? 'agency:candidate.withdraw.action' : 'agency:candidate.notice.action')}
            </Button>
          )}
        </>
      }
    >
      <div className={styles.dialogBody} data-started-placement={placement.job.title}>
        <div className={styles.agencyHead}>
          <CompanyLogo name={agency} id={placement.agency.id} src={placement.agency.logoUrl ?? undefined} size={40} />
          <div className={styles.text}>
            <span className={styles.name}>{agency}</span>
            <span className={styles.meta}>{placement.job.title}</span>
          </div>
        </div>
        <dl className={styles.facts}>
          {facts.map(([key, label, value]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Modal>
  )
}
