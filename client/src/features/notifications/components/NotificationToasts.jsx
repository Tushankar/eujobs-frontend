import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Bell, Video, X } from 'lucide-react'
import { useCounters } from '@/app/counters.js'
import { Button, Icon } from '@/components/ui'
import { useActiveCall } from '@/features/interviews/call/CallProvider.jsx'
import { notificationsApi, useOpenNotificationMutation } from '../api.js'
import { NOTIFICATION_ICONS, useNotificationText } from '../notificationText.js'
import styles from './NotificationToasts.module.css'

// Interview and document news pops up anywhere in the app (2026-12-02, owner), not only as the bell count.
const TOAST_TYPES = new Set([
  'interview_offered',
  'interview_confirmed',
  'interview_cancelled',
  'interview_other_times',
  'interview_reschedule_requested',
  'interview_expired',
  'interview_reminder',
  'interview_notes_ready',
  'interview_starting',
  'interview_waiting',
  'interview_missed',
  'interview_finished',
  'document_requested',
  'document_answered',
  'documents_received',
])
// These offer Join now (the call's "Ready to join?") and stay up longer.
const JOIN_TYPES = new Set(['interview_waiting', 'interview_starting'])
const SHOW_MS = 12_000
const JOIN_SHOW_MS = 60_000

function Toast({ item, onClose }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const text = useNotificationText()
  const [open] = useOpenNotificationMutation()
  const join = JOIN_TYPES.has(item.type) && (item.params.mode ?? 'video') === 'video'
  useEffect(() => {
    const id = window.setTimeout(onClose, join ? JOIN_SHOW_MS : SHOW_MS)
    return () => window.clearTimeout(id)
  }, [join, onClose])
  // Opening marks it read and checks the item still exists; Join now goes straight to the call page.
  const go = async (path) => {
    onClose()
    const result = await open(item.id)
      .unwrap()
      .catch(() => ({ available: false }))
    if (result.available) navigate(path ?? result.path)
  }
  return (
    <div className={styles.toast} role="status" data-toast={item.type}>
      <span className={styles.icon} aria-hidden="true">
        <Icon as={join ? Video : (NOTIFICATION_ICONS[item.type] ?? Bell)} size={18} />
      </span>
      <div className={styles.body}>
        <p className={styles.text}>{text(item)}</p>
        <div className={styles.actions}>
          {join ? (
            <Button size="sm" leftIcon={<Icon as={Video} size={14} />} onClick={() => go(`${item.path}/call`)} data-toast-join>
              {t('notifications:toast.join')}
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => go()} data-toast-open>
              {t('notifications:toast.open')}
            </Button>
          )}
        </div>
      </div>
      <button type="button" className={styles.close} onClick={onClose} aria-label={t('notifications:toast.dismiss')} title={t('notifications:toast.dismiss')}>
        <Icon as={X} size={16} strokeWidth={2} />
      </button>
    </div>
  )
}

/**
 * Pop-ups for new interview and document notifications. The bell count is already polled (every 15 s); when it goes
 * up, the newest unread items are read and the new ones of these types pop up (at most three). Nothing older than the
 * page pops up, and "… is waiting for you" does not while the person is already in that call.
 */
export default function NotificationToasts() {
  const unread = useCounters()?.notifications?.unread
  const [latest] = notificationsApi.useLazyGetNotificationsQuery()
  const active = useActiveCall()
  const inCall = active?.session?.interview.id
  const seen = useRef(null)
  const [toasts, setToasts] = useState([])

  useEffect(() => {
    if (unread === undefined) return
    latest({ filter: 'unread', page: 1, pageSize: 5 })
      .unwrap()
      .then(({ items }) => {
        const newest = items[0]?.at ?? null
        if (seen.current === null) {
          seen.current = newest ?? new Date().toISOString()
          return
        }
        const fresh = items.filter((item) => item.at > seen.current && TOAST_TYPES.has(item.type) && !(inCall && item.path.endsWith(`/interviews/${inCall}`)))
        if (newest && newest > seen.current) seen.current = newest
        if (fresh.length) setToasts((current) => [...fresh.reverse(), ...current.filter((toast) => !fresh.some((item) => item.id === toast.id))].slice(0, 3))
      })
      .catch(() => {})
  }, [unread, latest, inCall])

  // Once the person is in that call, its "waiting" / "starting now" pop-ups go (one covered the call's AI-notes Agree).
  useEffect(() => {
    if (inCall) setToasts((current) => current.filter((item) => !(JOIN_TYPES.has(item.type) && item.path.endsWith(`/interviews/${inCall}`))))
  }, [inCall])

  if (!toasts.length) return null
  return (
    <div className={styles.stack} aria-live="polite">
      {toasts.map((item) => (
        <Toast key={item.id} item={item} onClose={() => setToasts((current) => current.filter((toast) => toast.id !== item.id))} />
      ))}
    </div>
  )
}
