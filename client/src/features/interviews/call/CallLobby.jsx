import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ArrowLeft, Mic, MicOff, Video, VideoOff } from 'lucide-react'
import { Button, Icon } from '@/components/ui'
import { useErrorText } from '@/lib/forms.js'
import { useFormat, usePreferences } from '@/lib/preferences.js'
import { useGetInterviewQuery } from '../api.js'
import { useWhen } from '../useWhen.js'
import { readDevicePrefs, writeDevicePrefs } from './devicePrefs.js'
import { threadPath } from './CallProvider.jsx'
import { Picture, RoundButton, useNoPageScroll } from './Tiles.jsx'
import styles from './Call.module.css'

const CAMERA = { width: 1280, height: 720 }

/**
 * "Ready to join?" before the call (2026-12-02, owner, like Meet): a preview of your camera, mic and camera switches
 * that remember your choice on this device, and Join now. Opening or reloading the call page never joins by itself
 * (after Leave, a reload used to put the person back in the call), and the Join click lets every browser, phones
 * included, play the other person's voice at once.
 */
export default function CallLobby({ interviewId, onJoin, joining, error }) {
  const { t } = useTranslation()
  const errorText = useErrorText()
  const format = useFormat()
  const when = useWhen()
  const { me } = usePreferences()
  const { data: interview, error: loadError } = useGetInterviewQuery(interviewId)
  const [prefs, setPrefs] = useState(readDevicePrefs)
  const [preview, setPreview] = useState(null)
  const [cameraFailed, setCameraFailed] = useState(false)
  const [micFailed, setMicFailed] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const video = useRef(null)
  const previewRef = useRef(null)
  useNoPageScroll()

  // The preview: the camera only when it is wanted (off means not opened), and the microphone to check it works.
  useEffect(() => {
    let cancelled = false
    const ask = (constraints) => navigator.mediaDevices.getUserMedia(constraints)
    const open = prefs.video
      ? ask({ audio: true, video: CAMERA }).catch(() => {
          setCameraFailed(true)
          return ask({ audio: true })
        })
      : ask({ audio: true })
    open
      .then((stream) => {
        if (cancelled) return stream.getTracks().forEach((track) => track.stop())
        if (prefs.video && stream.getVideoTracks().length) setCameraFailed(false)
        setMicFailed(false)
        previewRef.current = stream
        setPreview(stream)
      })
      .catch(() => !cancelled && setMicFailed(true))
    return () => {
      cancelled = true
      previewRef.current?.getTracks().forEach((track) => track.stop())
      previewRef.current = null
      setPreview(null)
    }
  }, [prefs.video])

  useEffect(() => {
    if (video.current) video.current.srcObject = preview
  }, [preview])

  // The Join button opens by itself at the window's opening time.
  const opensAt = interview?.joinOpensAt ? new Date(interview.joinOpensAt).getTime() : null
  useEffect(() => {
    if (!opensAt || opensAt <= Date.now()) return undefined
    const id = window.setTimeout(() => setNow(Date.now()), opensAt - Date.now() + 500)
    return () => window.clearTimeout(id)
  }, [opensAt])

  const change = (next) => {
    setPrefs(next)
    writeDevicePrefs(next)
  }
  const join = () => {
    // The call opens its own camera and microphone: the preview lets go first.
    previewRef.current?.getTracks().forEach((track) => track.stop())
    onJoin()
  }

  const closesAt = interview?.joinClosesAt ? new Date(interview.joinClosesAt).getTime() : null
  const bookedVideo = interview && interview.status === 'confirmed' && interview.mode === 'video'
  const state = !interview ? null : !bookedVideo ? 'unavailable' : opensAt > now ? 'early' : closesAt < now ? 'closed' : 'open'
  const reason = error?.data?.error?.params?.reason
  const errorLine = error ? (['too_early', 'closed'].includes(reason) ? t(`interviews:call.reasons.${reason}`) : errorText.code(error)) : null
  const cameraOn = prefs.video && !cameraFailed && preview?.getVideoTracks().length > 0
  const you = { name: me.fullName ?? t('interviews:call.you'), imageUrl: me.photoUrl ?? me.company?.logoUrl }

  return (
    <div className={styles.screen} data-call-theme="dark" data-call-lobby>
      <header className={styles.top}>
        <Link to={interview ? threadPath(me.role, interview) : `/${me.role}/messages`} className={styles.back}>
          <Icon as={ArrowLeft} size={16} strokeWidth={2} />
          <span>{t('interviews:call.back')}</span>
        </Link>
      </header>
      <div className={styles.lobby}>
        <div className={styles.lobbyPreview}>
          <div className={styles.lobbyTile}>
            {preview && <video ref={video} autoPlay playsInline muted className={`${styles.video} ${styles.mirror} ${cameraOn ? '' : styles.hidden}`} data-video="preview" />}
            {!cameraOn && (
              <div className={styles.placeholder}>
                <Picture person={you} size={96} />
                <p className={styles.status}>{t(cameraFailed ? 'interviews:call.lobby.cameraFailed' : 'interviews:call.lobby.cameraOff')}</p>
              </div>
            )}
            <div className={styles.lobbyButtons}>
              <RoundButton
                icon={prefs.audio ? Mic : MicOff}
                off={!prefs.audio}
                label={t(prefs.audio ? 'interviews:call.mute' : 'interviews:call.unmute')}
                onClick={() => change({ ...prefs, audio: !prefs.audio })}
                aria-pressed={!prefs.audio}
                data-lobby-mic
              />
              <RoundButton
                icon={prefs.video ? Video : VideoOff}
                off={!prefs.video}
                label={t(prefs.video ? 'interviews:call.cameraOff' : 'interviews:call.cameraOn')}
                onClick={() => change({ ...prefs, video: !prefs.video })}
                aria-pressed={!prefs.video}
                data-lobby-camera
              />
            </div>
          </div>
          {micFailed && (
            <p className={styles.cameraNotice} role="alert" data-lobby-mic-failed>
              <Icon as={MicOff} size={15} />
              {t('interviews:call.micUnavailable')}
            </p>
          )}
        </div>
        <div className={styles.lobbyText}>
          <h1 className={styles.lobbyTitle}>{t('interviews:call.lobby.title')}</h1>
          {interview && (
            <p className={styles.lobbyJob}>
              {t('interviews:call.title', { job: interview.job.title })}
              <br />
              {interview.startAt && when(interview.startAt, interview.minutes, interview.otherTimeZone)}
            </p>
          )}
          {loadError && <p className={styles.lobbyNote}>{errorText.code(loadError)}</p>}
          {state === 'early' && <p className={styles.lobbyNote}>{t('interviews:call.lobby.opensAt', { time: format.dateTime(new Date(opensAt)) })}</p>}
          {state === 'closed' && <p className={styles.lobbyNote}>{t('interviews:call.reasons.closed')}</p>}
          {state === 'unavailable' && <p className={styles.lobbyNote}>{t('interviews:call.lobby.unavailable')}</p>}
          {errorLine && (
            <p className={styles.lobbyNote} role="alert" data-join-error>
              {errorLine}
            </p>
          )}
          <Button onClick={join} loading={joining} disabled={state !== 'open' || joining} className={styles.joinNow} data-join-now>
            {t('interviews:call.lobby.join')}
          </Button>
          <p className={styles.lobbyHint}>{t('interviews:call.lobby.hint')}</p>
        </div>
      </div>
    </div>
  )
}
