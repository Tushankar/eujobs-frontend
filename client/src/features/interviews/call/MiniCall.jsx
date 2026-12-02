import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { Maximize2, MessageSquareText, Mic, MicOff, PhoneOff, Video, VideoOff, Volume2, X } from 'lucide-react'
import { Icon } from '@/components/ui'
import { usePreferences } from '@/lib/preferences.js'
import { callPath, threadPath, useActiveCall } from './CallProvider.jsx'
import { RoundButton, VideoTile } from './Tiles.jsx'
import styles from './Call.module.css'

const EDGE = 16

/**
 * The call while the person is on another page (2026-12-02, owner: "don't close it, like Meet"): the other person's
 * video or picture, mic, camera, messages, back to the full call, and Leave. It can be dragged anywhere on the screen.
 * After a call that ended while away (time up, taken over by another tab) it says so until closed.
 */
export default function MiniCall() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { me } = usePreferences()
  const active = useActiveCall()
  const { session, ended, call, people, unread } = active
  const card = useRef(null)
  const drag = useRef(null)
  const [offset, setOffset] = useState({ x: 0, y: 0 })

  if (!session) {
    return (
      <div className={styles.miniEnded} data-call-theme="dark" role="status" data-mini-call-ended={ended.reason}>
        <div>
          <p className={styles.miniEndedTitle}>{t(`interviews:call.ended.${ended.reason}.title`)}</p>
          <p className={styles.miniEndedText}>{t('interviews:call.title', { job: ended.interview.job.title })}</p>
          <Link to={threadPath(me.role, ended.interview)} className={styles.miniEndedLink} onClick={active.clearEnded}>
            {t('interviews:call.back')}
          </Link>
        </div>
        <button type="button" className={styles.iconButton} onClick={active.clearEnded} aria-label={t('interviews:call.close')} title={t('interviews:call.close')}>
          <Icon as={X} size={18} strokeWidth={2} />
        </button>
      </div>
    )
  }

  const mic = call.media.audio
  const camera = call.media.video
  const open = (chat) => {
    if (chat) active.setChatOpen(true)
    navigate(callPath(me.role, session.interview.id))
  }
  // Drag by any part that is not a button; kept inside the window.
  const onPointerDown = (event) => {
    if (event.target.closest('button, a')) return
    drag.current = { x: event.clientX - offset.x, y: event.clientY - offset.y }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onPointerMove = (event) => {
    if (!drag.current || !card.current) return
    const { width, height } = card.current.getBoundingClientRect()
    const minX = -(window.innerWidth - width - EDGE * 2)
    const minY = -(window.innerHeight - height - EDGE * 2)
    setOffset({ x: Math.min(0, Math.max(minX, event.clientX - drag.current.x)), y: Math.min(0, Math.max(minY, event.clientY - drag.current.y)) })
  }
  const remoteStatus = !call.remote ? t(call.peerLeft ? 'interviews:call.leftCall' : 'interviews:call.waitingFor', { name: people.them.name }) : null

  return (
    <div
      ref={card}
      className={styles.mini}
      data-call-theme="dark"
      data-mini-call
      data-call-status={call.status}
      style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      <div className={styles.miniStage}>
        <VideoTile
          stream={call.remote}
          person={people.them}
          label={people.them.name}
          showVideo={Boolean(call.remote) && call.remoteMedia.video}
          muted={Boolean(call.remote) && !call.remoteMedia.audio}
          speaking={call.speaking.remote}
          status={remoteStatus}
          pictureSize={56}
          className={styles.miniTile}
        />
        <button type="button" className={styles.miniExpand} onClick={() => open(false)} aria-label={t('interviews:call.openCall')} title={t('interviews:call.openCall')} data-mini-expand>
          <Icon as={Maximize2} size={16} strokeWidth={2} />
        </button>
        {active.soundBlocked && (
          <button type="button" className={styles.unblock} onClick={active.playSound} data-turn-on-sound>
            <Icon as={Volume2} size={16} strokeWidth={2} />
            {t('interviews:call.turnOnSound')}
          </button>
        )}
      </div>
      <div className={styles.miniControls}>
        <RoundButton icon={mic ? Mic : MicOff} off={!mic} label={t(mic ? 'interviews:call.mute' : 'interviews:call.unmute')} onClick={() => call.toggle('audio')} aria-pressed={!mic} className={styles.small} />
        <RoundButton
          icon={camera ? Video : VideoOff}
          off={!camera}
          label={t(camera ? 'interviews:call.cameraOff' : 'interviews:call.cameraOn')}
          onClick={() => call.toggle('video')}
          aria-pressed={!camera}
          disabled={!call.local}
          className={styles.small}
        />
        <RoundButton icon={MessageSquareText} label={t('interviews:call.chatOpen')} badge={unread} onClick={() => open(true)} className={styles.small} data-mini-chat />
        <button
          type="button"
          className={`${styles.leave} ${styles.small}`}
          onClick={() => active.leave('left', { quiet: true })}
          aria-label={t('interviews:call.leave')}
          title={t('interviews:call.leave')}
          data-mini-leave
        >
          <Icon as={PhoneOff} size={18} strokeWidth={2} />
        </button>
      </div>
    </div>
  )
}
