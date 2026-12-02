import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ClipboardCheck, LoaderCircle, MessageSquareText, PhoneOff, RotateCcw, Sparkles } from 'lucide-react'
import { Button, Icon, Panel } from '@/components/ui'
import { useFormat, usePreferences } from '@/lib/preferences.js'
import { useGetInterviewNotesQuery, useGetInterviewQuery } from '../api.js'
import { NotesDialog } from '../components/SmallDialogs.jsx'
import { useWhen } from '../useWhen.js'
import { threadPath } from './CallProvider.jsx'
import styles from './Call.module.css'

/**
 * The AI summary on the end screen (2026-12-02, owner: "here is your summary"): "being prepared" while the recording
 * is turned into notes, then the summary and the full notes. The interview is polled until the notes are ready.
 */
function AfterCallNotes({ interviewId, otherName }) {
  const { t } = useTranslation()
  const [settled, setSettled] = useState(false)
  const [open, setOpen] = useState(false)
  const { data: interview } = useGetInterviewQuery(interviewId, { pollingInterval: settled ? 0 : 4000, refetchOnMountOrArgChange: true })
  const status = interview?.recording.status
  const ready = Boolean(interview?.hasNotes) && status === 'ready'
  useEffect(() => {
    if (ready || status === 'failed') setSettled(true)
  }, [ready, status])
  const { data: notes } = useGetInterviewNotesQuery(interviewId, { skip: !ready, refetchOnMountOrArgChange: true })

  if (status === 'failed') return <p className={styles.endedText}>{t('interviews:call.ended.notesFailed')}</p>
  return (
    <section className={styles.endedNotes} aria-live="polite" data-after-call-notes={ready && notes ? 'ready' : 'preparing'}>
      <h2 className={styles.endedNotesTitle}>
        <Icon as={Sparkles} size={16} />
        {t('interviews:call.ended.summaryTitle')}
      </h2>
      {ready && notes ? (
        <>
          <p className={styles.endedSummary} data-after-call-summary>
            {notes.summary}
          </p>
          <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-after-call-full-notes>
            {t('interviews:call.ended.viewNotes')}
          </Button>
          {open && <NotesDialog interview={interview} candidateName={otherName} onClose={() => setOpen(false)} />}
        </>
      ) : (
        <p className={styles.endedPreparing}>
          <Icon as={LoaderCircle} size={16} className={styles.spin} />
          {t('interviews:call.ended.notesPreparing')}
        </p>
      )}
    </section>
  )
}

/**
 * After the call (2026-12-02, owner: "show proper things, like Meet"): why it ended (you left, you ended it for both,
 * the interviewer ended it or did not come back, the time is over, it moved to another tab), how long it lasted, the
 * AI summary as it arrives, Rejoin while the join window is open, and the next step: the interviewer records the
 * outcome (on the interview card in the thread, where the whole outcome flow lives); the candidate hears back there.
 */
export default function CallEnded({ ended, onRejoin }) {
  const { t } = useTranslation()
  const format = useFormat()
  const when = useWhen()
  const { me } = usePreferences()
  const { interview, reason, side, minutes, notesExpected, them } = ended
  const otherName = them?.name ?? ''
  const closesAt = new Date(interview.joinClosesAt)
  const open = reason !== 'time' && Date.now() < closesAt.getTime()
  const started = new Date(interview.startAt).getTime() <= Date.now()
  const interviewer = side === 'recruiter'
  const back = threadPath(me.role, interview)

  return (
    <Panel className={styles.endedPanel} data-call-ended={reason}>
      <span className={styles.endedIcon} aria-hidden="true">
        <Icon as={PhoneOff} size={24} strokeWidth={2} />
      </span>
      <h1 className={styles.endedTitle}>{t(`interviews:call.ended.${reason}.title`, { name: otherName })}</h1>
      <p className={styles.endedJob}>
        {t('interviews:call.title', { job: interview.job.title })} · {when(interview.startAt, interview.minutes, interview.otherTimeZone)}
      </p>
      {minutes && (
        <p className={styles.endedJob} data-call-lasted>
          {t('interviews:call.ended.lasted', { minutes })}
        </p>
      )}
      <p className={styles.endedText}>{t(`interviews:call.ended.${reason}.text`, { name: otherName })}</p>
      {notesExpected && <AfterCallNotes interviewId={interview.id} otherName={otherName} />}
      <p className={styles.endedText}>{interviewer ? t('interviews:call.ended.recruiterNext') : t('interviews:call.ended.candidateNext')}</p>
      {open && <p className={styles.endedHint}>{t('interviews:call.ended.rejoinUntil', { time: format.dateTime(closesAt) })}</p>}
      <div className={styles.endedActions}>
        {interviewer && started && (
          <Button as={Link} to={back} leftIcon={<Icon as={ClipboardCheck} size={16} />} data-call-outcome>
            {t('interviews:call.ended.recordOutcome')}
          </Button>
        )}
        {open && (
          <Button variant={interviewer && started ? 'outline' : 'primary'} leftIcon={<Icon as={RotateCcw} size={16} />} onClick={onRejoin} data-rejoin-call>
            {t('interviews:call.ended.rejoin')}
          </Button>
        )}
        <Button as={Link} to={back} variant="outline" leftIcon={<Icon as={MessageSquareText} size={16} />} data-call-thread>
          {t('interviews:call.back')}
        </Button>
      </div>
    </Panel>
  )
}
