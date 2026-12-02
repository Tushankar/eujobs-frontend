import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, VideoOff } from 'lucide-react'
import { Icon, Skeleton, SkeletonRegion } from '@/components/ui'
import EmptyState from '@/components/common/EmptyState.jsx'
import { useErrorText } from '@/lib/forms.js'
import { usePreferences } from '@/lib/preferences.js'
import CallEnded from '../call/CallEnded.jsx'
import { useActiveCall } from '../call/CallProvider.jsx'
import CallView from '../call/CallView.jsx'
import styles from '../call/Call.module.css'

/**
 * The interview call page (§3.23): opening it joins the call (or shows the one already running, back from the small
 * window); after Leave or the end of the join window it shows how the call ended. The call itself lives in the
 * app-wide CallProvider, so leaving this page keeps it going in a small window (2026-12-02).
 */
export default function CallPage() {
  const { t } = useTranslation()
  const errorText = useErrorText()
  const { me } = usePreferences()
  const { interviewId } = useParams()
  const active = useActiveCall()
  const { session, ended, joinError, start, clearEnded } = active

  // Opening the page joins (a fresh visit, not an old "call ended"); leaving it keeps the call and forgets the end screen.
  useEffect(() => {
    clearEnded()
    start(interviewId)
    return clearEnded
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interviewId])

  // P11d-Q26: too early or too late gets its own sentence; anything else the error message.
  const joinReason = (error) => {
    const reason = error?.data?.error?.params?.reason
    return ['too_early', 'closed'].includes(reason) ? t(`interviews:call.reasons.${reason}`) : errorText.code(error)
  }

  if (session?.interview.id === interviewId) return <CallView />
  if (ended?.interviewId === interviewId) return <CallEnded ended={ended} onRejoin={() => start(interviewId)} />
  if (joinError?.interviewId === interviewId) {
    return (
      <>
        <Link to={`/${me.role}/messages`} className={styles.pageBack}>
          <Icon as={ArrowLeft} size={14} strokeWidth={2} />
          {t('interviews:call.back')}
        </Link>
        <EmptyState icon={VideoOff} title={t('interviews:call.cannotJoin')} description={joinReason(joinError.error)} />
      </>
    )
  }
  return (
    <SkeletonRegion>
      <Skeleton shape="block" height={420} />
    </SkeletonRegion>
  )
}
