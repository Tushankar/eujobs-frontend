import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSelector } from 'react-redux'
import { matchPath, useLocation } from 'react-router-dom'
import { messagesApi } from '@/features/messages/api.js'
import { usePreferences } from '@/lib/preferences.js'
import { useEndInterviewMutation, useJoinInterviewMutation, useStartRecordingMutation, useStopRecordingMutation } from '../api.js'
import { useCall } from './useCall.js'
import MiniCall from './MiniCall.jsx'

/*
 * The interview call for the whole app (2026-12-02, owner: "like Meet"). The call lives here, above every page: the
 * call page shows it full screen, any other page shows it in a small floating window, so opening Messages, a profile
 * or a job does not end it; only Leave, the end of the join window, signing out or closing the tab (which asks first)
 * does. The other person's voice plays from one <audio> element here, so it never stops between pages; every video is
 * muted. The thread is polled while the call runs for the in-call chat (and the other side pings on each message).
 */
const CallContext = createContext(null)

/** The active call (null outside a call): see the provider's value below. */
export const useActiveCall = () => useContext(CallContext)

export const callPath = (role, interviewId) => `/${role}/interviews/${interviewId}/call`
export const threadPath = (role, interview) => `/${role}/messages/${interview.conversationId}?card=${interview.id}`

// The "closes in N min" line shows this long before the join window closes.
const WARN_MS = 5 * 60_000
// The candidate's call ends this long after the interviewer left (unless they come back).
const HOST_GONE_MS = 2 * 60_000

export function CallProvider({ children }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const signedIn = useSelector((state) => state.session.signedIn)
  const { me } = usePreferences()
  const [join] = useJoinInterviewMutation()
  const [startRecording] = useStartRecordingMutation()
  const [stopRecording] = useStopRecordingMutation()
  const [endInterview] = useEndInterviewMutation()
  const [session, setSession] = useState(null)
  const [joining, setJoining] = useState(null)
  const [joinError, setJoinError] = useState(null)
  // How the last call ended: { interviewId, reason, interview, side, minutes, notesExpected }. Reasons: left, ended (you
  // ended it for both), endedByHost, hostGone (the interviewer left and did not come back), time, replaced.
  const [ended, setEnded] = useState(null)
  const [consent, setConsent] = useState({ recruiter: null, candidate: null })
  const [recording, setRecording] = useState('off')
  const [chatOpen, setChatOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const target = useRef(null)
  const sessionRef = useRef(null)
  sessionRef.current = session
  const recordingRef = useRef(recording)
  recordingRef.current = recording
  const consentRef = useRef(consent)
  consentRef.current = consent
  // The other person as the end screen names them (the call and its thread are gone by then).
  const themRef = useRef(null)
  // When this join first connected (the end screen says how long the call lasted).
  const connectedAt = useRef(null)

  const conversationId = session?.interview.conversationId
  // The thread's first step of messages: the same cache entry as the thread page before "Load earlier messages" (2026-12-03).
  const thread = messagesApi.useGetThreadQuery({ id: conversationId }, { skip: !conversationId, pollingInterval: 5000 })

  /** Ends the call here. `quiet`: no "call ended" screen (Leave from the small window, signing out). */
  const leave = useCallback((reason = 'left', { quiet = false } = {}) => {
    const current = sessionRef.current
    // The recording runs in the recruiter's browser: their leaving stops it, so the AI notes follow the call at once.
    if (current?.side === 'recruiter' && recordingRef.current === 'recording') stopRecording(current.interview.id).catch(() => {})
    target.current = null
    setSession(null)
    setJoining(null)
    setChatOpen(false)
    setRecording('off')
    const minutes = connectedAt.current ? Math.max(1, Math.round((Date.now() - connectedAt.current) / 60_000)) : null
    // AI notes follow the call when it was recorded with both agreeing (the end screen shows them as they arrive).
    const notesExpected = Boolean(current?.interview.aiNotes && consentRef.current.recruiter === true && consentRef.current.candidate === true)
    connectedAt.current = null
    if (current && !quiet) setEnded({ interviewId: current.interview.id, reason, interview: current.interview, side: current.side, minutes, notesExpected, them: themRef.current })
  }, [stopRecording])

  /** The interviewer ends the call for both (2026-12-02): the candidate's call closes too, the notes follow. */
  const endForBoth = useCallback(() => {
    const current = sessionRef.current
    if (!current) return
    endInterview(current.interview.id).catch(() => {})
    leave('ended')
  }, [endInterview, leave])

  const call = useCall({
    session,
    onState: (state) => {
      setConsent(state.consent)
      setRecording(state.recording)
    },
    onChat: () => conversationId && thread.refetch(),
    onReplaced: () => leave('replaced'),
    onEnded: () => sessionRef.current?.side === 'candidate' && leave('endedByHost'),
  })

  useEffect(() => {
    if (call.status === 'connected' && !connectedAt.current) connectedAt.current = Date.now()
  }, [call.status])

  // 2026-12-02 (owner): the interviewer "just left" and is not back within 2 minutes → the candidate's call ends too.
  useEffect(() => {
    if (session?.side !== 'candidate' || !call.peerLeft) return undefined
    const id = window.setTimeout(() => leave('hostGone'), HOST_GONE_MS)
    return () => window.clearTimeout(id)
  }, [session, call.peerLeft, leave])

  /** Joins `interviewId` (nothing to do when already in or joining that call; another call is left first). */
  const start = useCallback(
    (interviewId) => {
      if (target.current === interviewId) return
      target.current = interviewId
      setSession(null)
      setJoining(interviewId)
      setJoinError(null)
      setEnded(null)
      setChatOpen(false)
      join(interviewId)
        .unwrap()
        .then((result) => {
          if (target.current !== interviewId) return
          const other = result.side === 'candidate' ? 'recruiter' : 'candidate'
          setConsent({ [result.side]: result.interview.consent.mine, [other]: result.interview.consent.other })
          setRecording(result.interview.recording.status)
          setJoining(null)
          setSession(result)
        })
        .catch((error) => {
          if (target.current !== interviewId) return
          target.current = null
          setJoining(null)
          setJoinError({ interviewId, error })
        })
    },
    [join],
  )

  // Signing out ends the call without a screen.
  useEffect(() => {
    if (!signedIn && sessionRef.current) leave('left', { quiet: true })
  }, [signedIn, leave])

  // P11d-Q26: the join window closes → the call ends for both (each browser ends its own side).
  const closesAt = session ? new Date(session.interview.joinClosesAt).getTime() : null
  useEffect(() => {
    if (!closesAt) return undefined
    const tick = window.setInterval(() => setNow(Date.now()), 15_000)
    const end = window.setTimeout(() => leave('time'), Math.max(0, closesAt - Date.now()))
    return () => {
      window.clearInterval(tick)
      window.clearTimeout(end)
    }
  }, [closesAt, leave])

  // Closing or reloading the tab mid-call asks first (the browser shows its own dialog).
  useEffect(() => {
    if (!session) return undefined
    const warn = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [session])

  // The recruiter's browser starts the recording once both agreed and the call is connected (the server checks again).
  const side = session?.side
  const bothAgreed = consent.recruiter === true && consent.candidate === true
  // 2026-12-02 (owner): once per join, also after a rejoin (a new part, added to the same notes); a Stop pressed in
  // this join is not undone until the next one.
  const startedFor = useRef(null)
  useEffect(() => {
    if (side !== 'recruiter' || !session?.interview.aiNotes || !bothAgreed || call.status !== 'connected') return
    if (!['off', 'ready', 'failed'].includes(recording) || startedFor.current === session) return
    startedFor.current = session
    startRecording(session.interview.id)
      .unwrap()
      .then((result) => setRecording(result.recording.status))
      .catch(() => {
        // Not started (for example the other side dropped a moment ago): tried again on the next change.
        startedFor.current = null
      })
  }, [side, session, bothAgreed, call.status, recording, startRecording])
  // P11d-Q18: whoever stops it, the recruiter's recorder stops (its last chunk still goes up).
  const { startRecorder, stopRecorder } = call
  useEffect(() => {
    if (side !== 'recruiter') return
    if (recording === 'recording') startRecorder()
    else stopRecorder()
  }, [side, recording, startRecorder, stopRecorder])

  // The other person's voice: one element for the whole app. A browser that blocks sound until a click (a reload, a
  // new tab) gets "Turn on sound"; the call page and the small window both show it.
  const audio = useRef(null)
  const [soundBlocked, setSoundBlocked] = useState(false)
  const playSound = useCallback(() => {
    audio.current
      ?.play()
      .then(() => setSoundBlocked(false))
      .catch((error) => error.name === 'NotAllowedError' && setSoundBlocked(true))
  }, [])
  useEffect(() => {
    if (!audio.current) return
    audio.current.srcObject = call.remote
    if (call.remote) playSound()
    else setSoundBlocked(false)
  }, [call.remote, playSound])

  // Names and pictures: the other side from the thread (the company for a candidate, the candidate for a recruiter).
  const counterpart = thread.data?.conversation.counterpart
  const people = useMemo(
    () => ({
      them: { id: counterpart?.id, name: counterpart?.name ?? t('interviews:call.them'), imageUrl: counterpart?.imageUrl, company: side === 'candidate' },
      you: { name: me?.fullName ?? t('interviews:call.you'), imageUrl: me?.photoUrl ?? me?.company?.logoUrl },
    }),
    [counterpart, side, me, t],
  )

  // On a call page (this call, its end screen, or another interview's) the small window is not shown.
  themRef.current = people.them

  const onCallPage = Boolean(matchPath('/:role/interviews/:interviewId/call', pathname))
  const value = {
    session,
    joining,
    joinError,
    ended,
    clearEnded: () => setEnded(null),
    start,
    leave,
    endForBoth,
    call,
    consent,
    setConsent,
    recording,
    setRecording,
    chatOpen,
    setChatOpen,
    thread: thread.data,
    unread: thread.data?.conversation.unread ?? 0,
    people,
    remainingMs: closesAt ? closesAt - now : null,
    endsSoon: closesAt ? closesAt - now <= WARN_MS : false,
    soundBlocked,
    playSound,
    onCallPage,
  }

  return (
    <CallContext.Provider value={value}>
      {children}
      {session && <audio ref={audio} autoPlay playsInline data-audio="remote" />}
      {/* An end while on another page (time up, taken over elsewhere) shows in the small window; Leave there is quiet. */}
      {me && (session || (ended && ended.reason !== 'left')) && !onCallPage && <MiniCall />}
    </CallContext.Provider>
  )
}
