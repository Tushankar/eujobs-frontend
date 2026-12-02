import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ClipboardCheck, MessageSquareText, PhoneOff, RotateCcw } from 'lucide-react'
import { Button, Icon, Panel } from '@/components/ui'
import { useFormat, usePreferences } from '@/lib/preferences.js'
import { useWhen } from '../useWhen.js'
import { threadPath } from './CallProvider.jsx'
import styles from './Call.module.css'

/**
 * After the call (2026-12-02, owner: "when the interview ends show proper things"): why it ended (you left, the time
 * is over, it moved to another tab or device), Rejoin while the join window is open, back to the conversation, and for
 * the recruiter the outcome (recorded on the interview card in the thread, where the whole outcome flow lives).
 */
export default function CallEnded({ ended, onRejoin }) {
  const { t } = useTranslation()
  const format = useFormat()
  const when = useWhen()
  const { me } = usePreferences()
  const { interview, reason, side } = ended
  const closesAt = new Date(interview.joinClosesAt)
  const open = reason !== 'time' && Date.now() < closesAt.getTime()
  const started = new Date(interview.startAt).getTime() <= Date.now()
  const back = threadPath(me.role, interview)

  return (
    <Panel className={styles.endedPanel} data-call-ended={reason}>
      <span className={styles.endedIcon} aria-hidden="true">
        <Icon as={PhoneOff} size={24} strokeWidth={2} />
      </span>
      <h1 className={styles.endedTitle}>{t(`interviews:call.ended.${reason}.title`)}</h1>
      <p className={styles.endedJob}>
        {t('interviews:call.title', { job: interview.job.title })} · {when(interview.startAt, interview.minutes, interview.otherTimeZone)}
      </p>
      <p className={styles.endedText}>{open ? t('interviews:call.ended.rejoinUntil', { time: format.dateTime(closesAt) }) : t(`interviews:call.ended.${reason}.text`)}</p>
      {side === 'candidate' && <p className={styles.endedText}>{t('interviews:call.ended.candidateNext')}</p>}
      <div className={styles.endedActions}>
        {open && (
          <Button leftIcon={<Icon as={RotateCcw} size={16} />} onClick={onRejoin} data-rejoin-call>
            {t('interviews:call.ended.rejoin')}
          </Button>
        )}
        {side === 'recruiter' && started && (
          <Button as={Link} to={back} variant={open ? 'outline' : 'primary'} leftIcon={<Icon as={ClipboardCheck} size={16} />} data-call-outcome>
            {t('interviews:call.ended.recordOutcome')}
          </Button>
        )}
        <Button as={Link} to={back} variant="outline" leftIcon={<Icon as={MessageSquareText} size={16} />} data-call-thread>
          {t('interviews:call.back')}
        </Button>
      </div>
    </Panel>
  )
}
