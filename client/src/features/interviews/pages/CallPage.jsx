import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Mic, MicOff, PhoneOff, Sparkles, Square, Video, VideoOff, Volume2 } from 'lucide-react'
import { Avatar, Button, CompanyLogo, Icon, Panel, Skeleton, SkeletonRegion } from '@/components/ui'
import EmptyState from '@/components/common/EmptyState.jsx'
import { useErrorText } from '@/lib/forms.js'
import { usePreferences } from '@/lib/preferences.js'
import { cx } from '@/utils/cx.js'
import { messagesApi } from '@/features/messages/api.js'
import { useJoinInterviewMutation, useSetConsentMutation, useStartRecordingMutation, useStopRecordingMutation } from '../api.js'
import { useWhen } from '../useWhen.js'
import { useCall, useSpeaking } from '../useCall.js'
import styles from './CallPage.module.css'

/** A person's picture: the company's logo for a company, else the photo or initials. */
function Picture({ person, size }) {
  return person.company ? <CompanyLogo name={person.name} id={person.id ?? person.name} src={person.imageUrl ?? undefined} size={size} /> : <Avatar name={person.name} src={person.imageUrl ?? undefined} size={size} />
}

/*
 * One side of the call (2026-12-02, Meet-like): the video when the camera is on; otherwise the person's picture on the
 * dark stage, with a status line while waiting or connecting. The <video> stays mounted: it also plays their voice.
 */
function VideoTile({ stream, local, person, label, showVideo, muted, status, className }) {
  const { t } = useTranslation()
  const ref = useRef(null)
  // 2026-12-02: Chrome blocks sound that starts without a click (a reload, a new tab, an opened link); the other
  // person's video then stays paused, so nothing is heard or seen until one click starts it.
  const [blocked, setBlocked] = useState(false)
  const speaking = useSpeaking(stream)
  const play = () =>
    ref.current
      ?.play()
      .then(() => setBlocked(false))
      .catch((error) => error.name === 'NotAllowedError' && setBlocked(true))
  useEffect(() => {
    if (!ref.current) return
    ref.current.srcObject = stream
    if (stream) play()
  }, [stream])
  return (
    <div className={cx(className, speaking && styles.speaking)} data-tile={local ? 'local' : 'remote'} data-speaking={speaking}>
      {stream ? <video ref={ref} autoPlay playsInline muted={local} className={cx(styles.video, local && styles.mirror, !showVideo && styles.hidden)} data-video={local ? 'local' : 'remote'} /> : null}
      {blocked && (
        <button type="button" className={styles.unblock} onClick={play} data-turn-on-sound>
          <Icon as={Volume2} size={18} strokeWidth={2} />
          {t('interviews:call.turnOnSound')}
        </button>
      )}
      {!showVideo && (
        <div className={styles.placeholder} data-tile-picture={local ? 'local' : 'remote'}>
          <Picture person={person} size={local ? 56 : 112} />
          {status && <p className={styles.status}>{status}</p>}
        </div>
      )}
      <span className={styles.tileLabel} data-tile-label={local ? 'local' : 'remote'}>
        {muted && <Icon as={MicOff} size={13} strokeWidth={2.2} aria-hidden="true" data-tile-muted />}
        {label}
      </span>
    </div>
  )
}

/**
 * The in-app video interview (§3.23, P11d-Q2, Q5, Q17, Q18, Q23, Q26): both videos, mute and camera, the AI-notes
 * consent asked on screen, the "Recording" indicator with Stop for either side, the phone fallback when the call
 * cannot connect, and Leave.
 */
export default function CallPage() {
  const { t } = useTranslation()
  const errorText = useErrorText()
  const navigate = useNavigate()
  const when = useWhen()
  const { me } = usePreferences()
  const { interviewId } = useParams()
  const [join, { error: joinError }] = useJoinInterviewMutation()
  const [setConsent] = useSetConsentMutation()
  const [startRecording] = useStartRecordingMutation()
  const [stopRecording] = useStopRecordingMutation()
  const [session, setSession] = useState(null)
  const [consent, setConsentState] = useState({ recruiter: null, candidate: null })
  const [recording, setRecording] = useState('off')
  const side = me.role === 'candidate' ? 'candidate' : 'recruiter'
  const other = side === 'candidate' ? 'recruiter' : 'candidate'
  const call = useCall({
    session,
    onState: (state) => {
      setConsentState(state.consent)
      setRecording(state.recording)
    },
  })

  // The other side's name and picture come from the thread (the company for a candidate, the candidate for a recruiter).
  const conversationId = session?.interview.conversationId
  const { data: thread } = messagesApi.useGetThreadQuery(conversationId, { skip: !conversationId })
  const counterpart = thread?.conversation.counterpart
  const them = { id: counterpart?.id, name: counterpart?.name ?? t('interviews:call.them'), imageUrl: counterpart?.imageUrl, company: side === 'candidate' }
  const you = { id: me.id, name: me.fullName ?? t('interviews:call.you'), imageUrl: me.photoUrl ?? me.company?.logoUrl }
  const remoteStatus = !call.remote
    ? t(call.status === 'connecting' ? 'interviews:call.connecting' : 'interviews:call.waitingFor', { name: them.name })
    : call.status === 'connecting'
      ? t('interviews:call.connecting')
      : null

  useEffect(() => {
    join(interviewId)
      .unwrap()
      .then((result) => {
        setSession(result)
        const mine = result.interview.consent
        setConsentState({ [side]: mine.mine, [other]: mine.other })
        setRecording(result.interview.recording.status)
      })
      .catch(() => {})
  }, [interviewId, join, side, other])

  // The recruiter's browser starts the recording once both agreed and the call is connected (the server checks again).
  const bothAgreed = consent.recruiter === true && consent.candidate === true
  useEffect(() => {
    if (side !== 'recruiter' || !session?.interview.aiNotes || !bothAgreed || call.status !== 'connected' || recording !== 'off') return
    startRecording(interviewId)
      .unwrap()
      .then((result) => setRecording(result.recording.status))
      .catch(() => {})
  }, [side, session, bothAgreed, call.status, recording, interviewId, startRecording])
  // P11d-Q18: whoever stops it, the recruiter's recorder stops (its last chunk still goes up).
  const { startRecorder, stopRecorder } = call
  useEffect(() => {
    if (side !== 'recruiter') return
    if (recording === 'recording') startRecorder()
    else stopRecorder()
  }, [side, recording, startRecorder, stopRecorder])

  const threadPath = session ? `/${me.role}/messages/${session.interview.conversationId}?card=${interviewId}` : `/${me.role}/messages`
  const back = (
    <Link to={threadPath} className={styles.back}>
      <Icon as={ArrowLeft} size={14} strokeWidth={2} />
      {t('interviews:call.back')}
    </Link>
  )

  // P11d-Q26: too early or too late gets its own sentence; anything else the error message.
  const joinReason = (error) => {
    const reason = error?.data?.error?.params?.reason
    return ['too_early', 'closed'].includes(reason) ? t(`interviews:call.reasons.${reason}`) : errorText.code(error)
  }

  if (joinError) {
    return (
      <>
        {back}
        <EmptyState icon={VideoOff} title={t('interviews:call.cannotJoin')} description={joinReason(joinError)} />
      </>
    )
  }
  if (!session) {
    return (
      <SkeletonRegion>
        <Skeleton shape="block" height={420} />
      </SkeletonRegion>
    )
  }

  const { interview } = session
  const mic = call.media.audio
  const camera = call.media.video
  const myConsent = consent[side]
  const otherConsent = consent[other]
  const leave = () => {
    stopRecorder()
    navigate(threadPath)
  }

  return (
    <div className={styles.page} data-call-page data-call-status={call.status}>
      {back}
      <Panel className={styles.panel} padding={0}>
        <header className={styles.header}>
          <div>
            <h1 className={styles.title}>{t('interviews:call.title', { job: interview.job.title })}</h1>
            <p className={styles.sub}>{when(interview.startAt, interview.minutes, interview.otherTimeZone)}</p>
          </div>
          {recording === 'recording' && (
            <span className={styles.recording} role="status" data-recording-indicator>
              <span className={styles.dot} aria-hidden="true" />
              {t('interviews:call.recording')}
            </span>
          )}
        </header>

        {interview.aiNotes && myConsent === null && (
          <section className={styles.consent} data-consent-prompt>
            <Icon as={Sparkles} size={18} />
            <div className={styles.consentText}>
              <p className={styles.consentTitle}>{t('interviews:call.consentTitle')}</p>
              <p>{t('interviews:call.consentText')}</p>
            </div>
            <div className={styles.consentActions}>
              <Button variant="outline" onClick={() => setConsent({ id: interviewId, agree: false }).unwrap().then((result) => setConsentState({ [side]: result.consent.mine, [other]: result.consent.other }))} data-consent="decline">
                {t('interviews:call.decline')}
              </Button>
              <Button onClick={() => setConsent({ id: interviewId, agree: true }).unwrap().then((result) => setConsentState({ [side]: result.consent.mine, [other]: result.consent.other }))} data-consent="agree">
                {t('interviews:call.agree')}
              </Button>
            </div>
          </section>
        )}
        {interview.aiNotes && myConsent !== null && recording === 'off' && (
          <p className={styles.notice} data-consent-state={myConsent === false || otherConsent === false ? 'off' : 'waiting'}>
            {myConsent === false || otherConsent === false ? t('interviews:call.notesOff') : t('interviews:call.waitingConsent')}
          </p>
        )}
        {recording === 'processing' && <p className={styles.notice}>{t('interviews:call.recordingStopped')}</p>}

        {call.status === 'failed' && (
          <section className={styles.fallback} role="alert" data-call-failed>
            <p className={styles.consentTitle}>{t('interviews:call.failedTitle')}</p>
            <p>
              {session.fallbackPhone
                ? t(side === 'recruiter' ? 'interviews:call.fallbackRecruiter' : 'interviews:call.fallbackCandidate', { phone: session.fallbackPhone })
                : t('interviews:call.fallbackNoPhone')}
            </p>
          </section>
        )}
        {call.mediaError && <p className={styles.notice}>{t('interviews:call.mediaError')}</p>}

        <div className={styles.stage}>
          <VideoTile
            stream={call.remote}
            person={them}
            label={them.name}
            showVideo={Boolean(call.remote) && call.remoteMedia.video}
            muted={Boolean(call.remote) && !call.remoteMedia.audio}
            status={remoteStatus}
            className={styles.remote}
          />
          <VideoTile stream={call.local} local person={you} label={t('interviews:call.you')} showVideo={camera} muted={!mic} className={styles.local} />
        </div>

        {/* Beside the buttons, and announced again on each failed try, so Turn on camera never looks dead. */}
        {call.cameraError && (
          <p key={call.cameraError} className={styles.cameraNotice} role="alert" data-camera-unavailable>
            <Icon as={VideoOff} size={15} />
            {t(call.cameraError > 1 ? 'interviews:call.cameraStillUnavailable' : 'interviews:call.cameraUnavailable')}
          </p>
        )}
        <footer className={styles.controls}>
          <Button variant="outline" leftIcon={<Icon as={mic ? Mic : MicOff} size={16} />} onClick={() => call.toggle('audio')} aria-pressed={!mic}>
            {t(mic ? 'interviews:call.mute' : 'interviews:call.unmute')}
          </Button>
          <Button variant="outline" leftIcon={<Icon as={camera ? Video : VideoOff} size={16} />} onClick={() => call.toggle('video')} aria-pressed={!camera} disabled={!call.local}>
            {t(camera ? 'interviews:call.cameraOff' : 'interviews:call.cameraOn')}
          </Button>
          {recording === 'recording' && (
            <Button variant="outline" leftIcon={<Icon as={Square} size={14} />} onClick={() => stopRecording(interviewId).unwrap().then((result) => setRecording(result.recording.status))} data-stop-recording>
              {t('interviews:call.stopRecording')}
            </Button>
          )}
          <Button variant="danger" leftIcon={<Icon as={PhoneOff} size={16} />} onClick={leave} data-leave-call>
            {t('interviews:call.leave')}
          </Button>
        </footer>
      </Panel>
    </div>
  )
}
