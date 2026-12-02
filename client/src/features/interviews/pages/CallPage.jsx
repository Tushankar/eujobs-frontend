import { useEffect } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import CallEnded from '../call/CallEnded.jsx'
import CallLobby from '../call/CallLobby.jsx'
import { useActiveCall } from '../call/CallProvider.jsx'
import CallView from '../call/CallView.jsx'

/**
 * The interview call page (§3.23). It shows the call already running (back from the small window), how the call
 * ended (after Leave or the end of the join window), or the "Ready to join?" lobby. It never joins by itself: a
 * reload after Leave used to put the person straight back in the call (owner 2026-12-02). The call itself lives in the
 * app-wide CallProvider, so leaving this page keeps it going in a small window.
 */
export default function CallPage() {
  const { interviewId } = useParams()
  // Each visit counts, also one to the same address (Join now in a pop-up while this page shows the end screen).
  const { key } = useLocation()
  const { session, ended, joining, joinError, start, clearEnded } = useActiveCall()

  // A fresh visit shows the lobby, not an old "call ended"; leaving the page forgets the end screen too.
  useEffect(() => {
    clearEnded()
    return clearEnded
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interviewId, key])

  if (session?.interview.id === interviewId) return <CallView />
  if (ended?.interviewId === interviewId) return <CallEnded ended={ended} onRejoin={() => start(interviewId)} />
  return (
    <CallLobby
      interviewId={interviewId}
      onJoin={() => start(interviewId)}
      joining={joining === interviewId}
      error={joinError?.interviewId === interviewId ? joinError.error : null}
    />
  )
}
