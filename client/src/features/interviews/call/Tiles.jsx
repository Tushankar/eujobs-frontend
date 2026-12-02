import { useEffect, useRef } from 'react'
import { MicOff } from 'lucide-react'
import { Avatar, CompanyLogo, Icon } from '@/components/ui'
import { cx } from '@/utils/cx.js'
import styles from './Call.module.css'

/** A person's picture: the company's logo for a company, else the photo or initials. */
export function Picture({ person, size }) {
  return person.company ? (
    <CompanyLogo name={person.name} id={person.id ?? person.name} src={person.imageUrl ?? undefined} size={size} />
  ) : (
    <Avatar name={person.name} src={person.imageUrl ?? undefined} size={size} />
  )
}

/*
 * One side of the call (Meet-like): the video when the camera is on, otherwise the person's picture on the dark stage
 * with a status line (waiting, connecting, left). Videos are always muted (the voice plays from the CallProvider's
 * <audio>), so they may start without a click on every browser, phones included. The ring shows who is speaking.
 */
export function VideoTile({ stream, local, person, label, showVideo, muted, speaking, status, pictureSize = 112, className }) {
  const ref = useRef(null)
  useEffect(() => {
    if (!ref.current) return
    ref.current.srcObject = stream
    if (stream) ref.current.play().catch(() => {})
  }, [stream])
  const side = local ? 'local' : 'remote'
  return (
    <div className={cx(styles.tile, className, speaking && styles.speaking)} data-tile={side} data-speaking={Boolean(speaking)}>
      {stream ? <video ref={ref} autoPlay playsInline muted className={cx(styles.video, local && styles.mirror, !showVideo && styles.hidden)} data-video={side} /> : null}
      {!showVideo && (
        <div className={styles.placeholder} data-tile-picture={side}>
          <Picture person={person} size={pictureSize} />
          {status && <p className={styles.status}>{status}</p>}
        </div>
      )}
      <span className={styles.tileLabel} data-tile-label={side}>
        {muted && <Icon as={MicOff} size={13} strokeWidth={2.2} data-tile-muted />}
        {label}
      </span>
    </div>
  )
}

/** A round call control (Meet-like): icon only, the label as its tooltip and accessible name; red when off. */
export function RoundButton({ icon, label, off, danger, badge, className, ...rest }) {
  return (
    <button type="button" className={cx(styles.round, off && styles.off, danger && styles.danger, className)} aria-label={label} title={label} {...rest}>
      <Icon as={icon} size={20} strokeWidth={2} />
      {badge ? <span className={styles.badge} data-badge>{badge > 9 ? '9+' : badge}</span> : null}
    </button>
  )
}

/** While a full-screen call layer is shown, the page behind it does not scroll (it lagged under live video). */
export function useNoPageScroll() {
  useEffect(() => {
    const root = document.documentElement
    const before = root.style.overflow
    root.style.overflow = 'hidden'
    return () => {
      root.style.overflow = before
    }
  }, [])
}
