import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Clock, MessageSquareText, Mic, MicOff, PhoneOff, Sparkles, Square, Video, VideoOff, Volume2 } from 'lucide-react'
import { Button, Icon } from '@/components/ui'
import { usePreferences } from '@/lib/preferences.js'
import { useSetConsentMutation, useStopRecordingMutation } from '../api.js'
import { useWhen } from '../useWhen.js'
import CallChat from './CallChat.jsx'
import { threadPath, useActiveCall } from './CallProvider.jsx'
import { RoundButton, VideoTile } from './Tiles.jsx'
import styles from './Call.module.css'

/** Minutes and seconds since the call connected (its own clock, so only this re-renders every second). */
function Elapsed({ since }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const seconds = Math.max(0, Math.floor((now - since) / 1000))
  const minutes = Math.floor(seconds / 60)
  return (
    <span className={styles.elapsed} data-call-elapsed>
      {`${minutes}:${String(seconds % 60).padStart(2, '0')}`}
    </span>
  )
}

/**
 * The interview call, full screen (§3.23, P11d-Q2, Q5, Q17, Q18, Q23, Q26; 2026-12-02 owner "like Meet"): both
 * videos, mute, camera, the in-call messages, the AI-notes consent asked on screen, the "Recording" indicator with Stop
 * for either side, the phone fallback when the call cannot connect, "closes soon", and Leave. The page never scrolls
 * (live video under the blurred header made scrolling lag). Back keeps the call going in the small window.
 */
export default function CallView() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const when = useWhen()
  const { me } = usePreferences()
  const active = useActiveCall()
  const { session, call, consent, recording, chatOpen, unread, people, endsSoon, remainingMs, soundBlocked } = active
  const [setConsent] = useSetConsentMutation()
  const [stopRecording] = useStopRecordingMutation()
  const [connectedAt, setConnectedAt] = useState(null)
  const { interview, side } = session
  const other = side === 'candidate' ? 'recruiter' : 'candidate'
  const mic = call.media.audio
  const camera = call.media.video
  const myConsent = consent[side]
  const otherConsent = consent[other]

  useEffect(() => {
    if (call.status === 'connected' && !connectedAt) setConnectedAt(Date.now())
  }, [call.status, connectedAt])

  // The call covers the page: the window behind it does not scroll.
  useEffect(() => {
    const root = document.documentElement
    const before = root.style.overflow
    root.style.overflow = 'hidden'
    return () => {
      root.style.overflow = before
    }
  }, [])

  const answer = (agree) => setConsent({ id: interview.id, agree }).unwrap().then((result) => active.setConsent({ [side]: result.consent.mine, [other]: result.consent.other }))
  const remoteStatus = !call.remote
    ? call.status === 'connecting'
      ? t('interviews:call.connecting')
      : t(call.peerLeft ? 'interviews:call.leftCall' : 'interviews:call.waitingFor', { name: people.them.name })
    : call.status === 'connecting'
      ? t('interviews:call.connecting')
      : null

  return (
    <div className={styles.screen} data-call-theme="dark" data-call-page data-call-status={call.status}>
      <header className={styles.top}>
        <button type="button" className={styles.back} onClick={() => navigate(threadPath(me.role, interview))} title={t('interviews:call.backHint')} data-call-back>
          <Icon as={ArrowLeft} size={16} strokeWidth={2} />
          <span>{t('interviews:call.back')}</span>
        </button>
        <div className={styles.topRight}>
          {endsSoon && (
            <span className={styles.chip} role="status" data-ends-soon>
              <Icon as={Clock} size={14} strokeWidth={2} />
              {t('interviews:call.endsSoon', { minutes: Math.max(1, Math.ceil(remainingMs / 60_000)) })}
            </span>
          )}
          {recording === 'recording' && (
            <span className={styles.recording} role="status" data-recording-indicator>
              <span className={styles.dot} aria-hidden="true" />
              {t('interviews:call.recording')}
            </span>
          )}
        </div>
      </header>

      <div className={styles.notices}>
        {interview.aiNotes && myConsent === null && (
          <section className={styles.consent} data-consent-prompt>
            <Icon as={Sparkles} size={18} />
            <div className={styles.consentText}>
              <p className={styles.consentTitle}>{t('interviews:call.consentTitle')}</p>
              <p>{t('interviews:call.consentText')}</p>
            </div>
            <div className={styles.consentActions}>
              <Button variant="outline" onClick={() => answer(false)} data-consent="decline">
                {t('interviews:call.decline')}
              </Button>
              <Button onClick={() => answer(true)} data-consent="agree">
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
      </div>

      <div className={styles.body}>
        <div className={styles.stage}>
          <VideoTile
            stream={call.remote}
            person={people.them}
            label={people.them.name}
            showVideo={Boolean(call.remote) && call.remoteMedia.video}
            muted={Boolean(call.remote) && !call.remoteMedia.audio}
            speaking={call.speaking.remote}
            status={remoteStatus}
            className={styles.remote}
          />
          <VideoTile
            stream={call.local}
            local
            person={people.you}
            label={t('interviews:call.you')}
            showVideo={camera}
            muted={!mic}
            speaking={call.speaking.local}
            pictureSize={56}
            className={styles.local}
          />
          {soundBlocked && (
            <button type="button" className={styles.unblock} onClick={active.playSound} data-turn-on-sound>
              <Icon as={Volume2} size={18} strokeWidth={2} />
              {t('interviews:call.turnOnSound')}
            </button>
          )}
        </div>
        {chatOpen && <CallChat />}
      </div>

      {/* Beside the buttons, and announced again on each failed try, so Unmute and Turn on camera never look dead. */}
      {call.mediaError > 0 && (
        <p key={`mic-${call.mediaError}`} className={styles.cameraNotice} role="alert" data-mic-unavailable>
          <Icon as={MicOff} size={15} />
          {t(call.mediaError > 1 ? 'interviews:call.micStillUnavailable' : 'interviews:call.micUnavailable')}
        </p>
      )}
      {call.cameraError > 0 && (
        <p key={call.cameraError} className={styles.cameraNotice} role="alert" data-camera-unavailable>
          <Icon as={VideoOff} size={15} />
          {t(call.cameraError > 1 ? 'interviews:call.cameraStillUnavailable' : 'interviews:call.cameraUnavailable')}
        </p>
      )}
      <footer className={styles.controls}>
        <div className={styles.meta}>
          {connectedAt && <Elapsed since={connectedAt} />}
          <span className={styles.metaTitle}>{t('interviews:call.title', { job: interview.job.title })}</span>
          <span className={styles.metaWhen}>{when(interview.startAt, interview.minutes, interview.otherTimeZone)}</span>
        </div>
        <div className={styles.buttons}>
          <RoundButton icon={mic ? Mic : MicOff} off={!mic} label={t(mic ? 'interviews:call.mute' : 'interviews:call.unmute')} onClick={() => call.toggle('audio')} aria-pressed={!mic} />
          <RoundButton
            icon={camera ? Video : VideoOff}
            off={!camera}
            label={t(camera ? 'interviews:call.cameraOff' : 'interviews:call.cameraOn')}
            onClick={() => call.toggle('video')}
            aria-pressed={!camera}
            disabled={!call.local}
          />
          <RoundButton
            icon={MessageSquareText}
            label={t(chatOpen ? 'interviews:call.chatClose' : 'interviews:call.chatOpen')}
            className={chatOpen ? styles.selected : undefined}
            badge={chatOpen ? 0 : unread}
            onClick={() => active.setChatOpen(!chatOpen)}
            aria-pressed={chatOpen}
            data-chat-toggle
          />
          {recording === 'recording' && (
            <RoundButton icon={Square} label={t('interviews:call.stopRecording')} onClick={() => stopRecording(interview.id).unwrap().then((result) => active.setRecording(result.recording.status))} data-stop-recording />
          )}
          <button type="button" className={styles.leave} onClick={() => active.leave('left')} aria-label={t('interviews:call.leave')} title={t('interviews:call.leave')} data-leave-call>
            <Icon as={PhoneOff} size={20} strokeWidth={2} />
          </button>
        </div>
        <div className={styles.meta} aria-hidden="true" />
      </footer>
    </div>
  )
}
