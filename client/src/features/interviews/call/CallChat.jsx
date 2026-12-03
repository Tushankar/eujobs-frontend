import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { Lock, MessageSquareOff, SendHorizontal, X } from 'lucide-react'
import { useGetConfigQuery } from '@/app/api.js'
import { openUpgrade } from '@/app/upgrade.js'
import { Button, Icon } from '@/components/ui'
import { lacksEntitlement } from '@/features/candidate/billing/usePlan.js'
import { useMarkReadMutation, useSendMessageMutation } from '@/features/messages/api.js'
import { usePreferences } from '@/lib/preferences.js'
import { cx } from '@/utils/cx.js'
import { EventLine } from '../components/ThreadCards.jsx'
import { useActiveCall } from './CallProvider.jsx'
import styles from './Call.module.css'

/**
 * Messages in the call (2026-12-02, owner: "like Google Meet chat, the same messages I have"): the conversation's
 * thread (its newest messages, 2026-12-03), the same one as in Messages, with a composer. A sent message also pings the other side over the call,
 * so it appears there at once (the thread is polled as well). Interview and document cards show as one-line events.
 */
export default function CallChat() {
  const { t, i18n } = useTranslation()
  const dispatch = useDispatch()
  const { me } = usePreferences()
  const { data: config } = useGetConfigQuery()
  const { session, thread, call, people, setChatOpen } = useActiveCall()
  const [send, { isLoading: sending }] = useSendMessageMutation()
  const [markRead] = useMarkReadMutation()
  const [text, setText] = useState('')
  const list = useRef(null)
  const conversationId = session.interview.conversationId
  const items = thread?.items ?? []
  const unread = thread?.conversation.unread ?? 0
  const max = config?.limits.message.body.max
  const time = new Intl.DateTimeFormat(i18n.language, { hour: 'numeric', minute: '2-digit' })

  // Open chat reads the other side's messages, like the thread page.
  useEffect(() => {
    if (unread > 0) markRead(conversationId)
  }, [unread, conversationId, markRead])
  // New messages scroll the list to the end (by the last message: the thread holds its newest messages, 2026-12-03).
  const lastId = items.at(-1)?.id
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [lastId])

  const submit = (event) => {
    event?.preventDefault()
    const body = text.trim()
    if (!body || sending) return
    send({ id: conversationId, body })
      .unwrap()
      .then(() => {
        setText('')
        call.signal({ chat: true })
      })
      .catch(() => {})
  }

  return (
    <aside className={styles.chat} aria-label={t('interviews:call.chat')} data-call-chat>
      <header className={styles.chatHeader}>
        <h2 className={styles.chatTitle}>{t('interviews:call.chat')}</h2>
        <button type="button" className={styles.iconButton} onClick={() => setChatOpen(false)} aria-label={t('interviews:call.chatClose')} title={t('interviews:call.chatClose')}>
          <Icon as={X} size={18} strokeWidth={2} />
        </button>
      </header>
      <p className={styles.chatHint}>{t('interviews:call.chatHint', { name: people.them.name })}</p>
      <ol ref={list} className={styles.chatList} aria-label={t('messages:thread.messages')}>
        {items.map((message) =>
          message.cardId ? (
            <li key={message.id} className={styles.chatEvent}>
              <EventLine message={message} />
            </li>
          ) : (
            <li key={message.id} className={cx(styles.chatMessage, message.mine && styles.chatMine)} data-chat-message={message.mine ? 'mine' : 'theirs'}>
              <span className={styles.chatMeta}>
                <strong>{message.mine ? t('interviews:call.you') : people.them.name}</strong> {time.format(new Date(message.createdAt))}
              </span>
              <p className={styles.chatBubble}>{message.body}</p>
            </li>
          ),
        )}
      </ol>
      {thread?.conversation.closed ? (
        <p className={styles.chatLocked}>
          <Icon as={MessageSquareOff} size={15} />
          {t('messages:thread.closed')}
        </p>
      ) : lacksEntitlement(me, 'message_send') ? (
        <div className={styles.chatLocked}>
          <Icon as={Lock} size={15} />
          <span>{t('messages:thread.locked')}</span>
          <Button size="sm" onClick={() => dispatch(openUpgrade('message_send'))}>
            {t('messages:thread.upgrade')}
          </Button>
        </div>
      ) : (
        <form className={styles.composer} onSubmit={submit}>
          <textarea
            className={styles.composerInput}
            rows={1}
            value={text}
            maxLength={max}
            placeholder={t('messages:form.placeholder')}
            aria-label={t('messages:form.placeholder')}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              // Enter sends, Shift+Enter starts a new line (like Meet and Messages apps).
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event)
            }}
            data-chat-input
          />
          <button type="submit" className={styles.sendButton} disabled={!text.trim() || sending} aria-label={t('messages:thread.send')} title={t('messages:thread.send')} data-chat-send>
            <Icon as={SendHorizontal} size={18} strokeWidth={2} />
          </button>
        </form>
      )}
    </aside>
  )
}
