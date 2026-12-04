import { isHiring } from '@/app/roles.js'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ArrowLeft, ChevronUp, Lock, MessageSquareOff, Sparkles } from 'lucide-react'
import { openUpgrade } from '@/app/upgrade.js'
import { Button, Icon, Panel, Skeleton, SkeletonRegion } from '@/components/ui'
import EmptyState from '@/components/common/EmptyState.jsx'
import Translatable from '@/features/ai/components/Translatable.jsx'
import { CardMessage, RecruiterThreadActions } from '@/features/interviews/components/ThreadCards.jsx'
import { lacksEntitlement } from '@/features/candidate/billing/usePlan.js'
import ReportButton from '@/features/moderation/components/ReportButton.jsx'
import { useMediaQuery } from '@/hooks/useMediaQuery.js'
import { useFormat, usePreferences } from '@/lib/preferences.js'
import { cx } from '@/utils/cx.js'
import AiDraftButton from '@/features/ai/components/AiDraftButton.jsx'
import { useMarkReadMutation, useSendMessageMutation, useThread } from '../api.js'
import Counterpart from '../components/Counterpart.jsx'
import MessageForm from '../components/MessageForm.jsx'
import ReplySuggestions from '../components/ReplySuggestions.jsx'
import ThreadContext from '../components/ThreadContext.jsx'
import styles from './ThreadPage.module.css'

// Wide enough for the recruiter's side panel next to the thread (design B, 2026-12-02); narrower keeps the actions in the header.
const SIDE_PANEL_QUERY = '(min-width: 1180px)'

// How close (px) the end of the messages must be to the bottom of the list for a new message to scroll to it.
const NEAR_END_PX = 120

// The loading thread's bubbles: whose side, width and lines.
const BUBBLES = [
  [false, 320, 2],
  [true, 240, 1],
  [false, 380, 1],
  [true, 280, 2],
]

/** The thread while it loads: the counterpart, a few bubbles on both sides and the composer, as placeholders. */
function ThreadSkeleton() {
  return (
    <SkeletonRegion>
      <Panel padding={0} className={styles.thread}>
        <header className={styles.header}>
          <span className={styles.skeletonPerson}>
            <Skeleton shape="circle" width={44} height={44} />
            <span className={styles.skeletonLines}>
              <Skeleton width={160} height={12} />
              <Skeleton width={220} />
            </span>
          </span>
        </header>
        <div className={cx(styles.scroll, styles.messages)}>
          {BUBBLES.map(([mine, width, lines], index) => (
            <div key={index} className={cx(styles.message, mine && styles.mine)}>
              <Skeleton shape="block" width={width} height={20 + lines * 21} />
              <Skeleton width={96} height={8} />
            </div>
          ))}
        </div>
        <footer className={cx(styles.footer, styles.skeletonComposer)}>
          <Skeleton shape="block" height={64} />
          <Skeleton shape="pill" width={80} height={40} className={styles.skeletonSend} />
        </footer>
      </Panel>
    </SkeletonRegion>
  )
}

/**
 * One thread (§3.5): the messages oldest first, read marking while the page is open, and the composer. A candidate
 * without `message_send` reads only and sees the upgrade prompt in place of the composer (M-118). 2026-12-03: the newest
 * messages first; "Load earlier messages" at the top raises how many (the thread is polled, so a poll refreshes them).
 */
export default function ThreadPage() {
  const { t } = useTranslation()
  const format = useFormat()
  const dispatch = useDispatch()
  const { conversationId } = useParams()
  const { me } = usePreferences()
  // How many messages this thread shows (null: the server's first step); a new thread starts again from the first step.
  const [earlier, setEarlier] = useState({ conversationId: null, limit: null })
  const limit = earlier.conversationId === conversationId ? earlier.limit : null
  const { data, error, isLoading, isFetching } = useThread(conversationId, limit)
  const [markRead] = useMarkReadMutation()
  const [send] = useSendMessageMutation()
  const wide = useMediaQuery(SIDE_PANEL_QUERY)
  const scroller = useRef(null)
  const composer = useRef(null)
  // A picked suggested reply, handed to the composer.
  const [draft, setDraft] = useState(null)
  const inboxPath = `/${me.role}/messages`
  const unread = data?.conversation.unread ?? 0
  // §3.23: the latest message of each interview or request shows its live card; the suggested replies answer typed messages only.
  const latestCard = new Map((data?.items ?? []).filter((message) => message.cardId).map((message) => [message.cardId, message.id]))
  const lastText = data?.items.filter((message) => message.kind === 'text').at(-1)
  // An item link (/interviews/:id, /document-requests/:id) opens the thread at its card.
  const focusCard = new URLSearchParams(useLocation().search).get('card')

  // Opening the thread, and every poll that brings new messages, marks the other side's messages read.
  useEffect(() => {
    if (unread > 0) markRead(conversationId)
  }, [unread, conversationId, markRead])

  /*
   * 2026-11-24: every poll with a new message used to scroll to the end, pulling away someone reading older messages.
   * Now: the first load (or a new ?card) goes to the end or the card; later only the reader's own send, or a new
   * message while they are already near the end, scrolls. 2026-12-02: the thread fills the screen and its message list
   * is what scrolls (the composer stays at the bottom), not the window.
   */
  const nearEnd = useRef(true)
  // 2026-12-03: the first message in view and its distance from the top of the list, so that earlier messages loaded
  // above it (or the oldest ones leaving as new ones come in) never move what the reader is reading.
  const anchor = useRef(null)
  const rows = useRef(null)
  const measure = () => {
    const list = scroller.current
    if (!list) return
    nearEnd.current = list.scrollHeight - list.scrollTop - list.clientHeight <= NEAR_END_PX
    const items = rows.current?.children ?? []
    const top = list.getBoundingClientRect().top
    let low = 0
    let high = items.length - 1
    let first = null
    while (low <= high) {
      const middle = (low + high) >> 1
      if (items[middle].getBoundingClientRect().bottom > top) {
        first = items[middle]
        high = middle - 1
      } else low = middle + 1
    }
    anchor.current = first ? { id: first.dataset.messageId, offset: first.getBoundingClientRect().top - top } : null
  }
  const shown = useRef({ conversationId: null, lastId: null, focusCard: null })
  const lastId = data?.items.at(-1)?.id ?? null
  const firstId = data?.items[0]?.id ?? null
  const lastMine = data?.items.at(-1)?.mine ?? false
  useLayoutEffect(() => {
    const list = scroller.current
    if (!list) return
    const toEnd = () => (list.scrollTop = list.scrollHeight)
    const before = shown.current
    shown.current = { conversationId, lastId, focusCard }
    if (before.conversationId !== conversationId || !before.lastId || before.focusCard !== focusCard) {
      // Owner 2026-12-02: a window shorter than the thread opens with the message box in view, not the top of the page.
      composer.current?.scrollIntoView({ block: 'end' })
      const card = focusCard && list.querySelector(`[data-interview-card="${focusCard}"], [data-document-request="${focusCard}"]`)
      // (An effect may only return a clean-up function: toEnd() returns the scroll position, which crashed the page.)
      if (!card) {
        toEnd()
        return
      }
      const top = card.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop
      list.scrollTop = top - (list.clientHeight - card.offsetHeight) / 2
      return
    }
    if (lastId !== before.lastId && (lastMine || nearEnd.current)) {
      toEnd()
      return
    }
    // Earlier messages came in above, or the oldest left: the message in view stays where it was.
    const row = anchor.current && list.querySelector(`[data-message-id="${anchor.current.id}"]`)
    if (row) list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - anchor.current.offset
  }, [conversationId, firstId, lastId, focusCard, lastMine])
  // The composer grows (suggested replies load, a long draft): a reader at the end stays at the end.
  const loaded = Boolean(data)
  useEffect(() => {
    const list = scroller.current
    if (!list) return
    const observer = new ResizeObserver(() => {
      if (nearEnd.current) list.scrollTop = list.scrollHeight
    })
    observer.observe(list)
    return () => observer.disconnect()
  }, [loaded])

  // Owner 2026-12-02: no Back link above the thread (the sidebar's Messages goes to the inbox); only a missing thread keeps it.
  const back = (
    <Link to={inboxPath} className={styles.back}>
      <Icon as={ArrowLeft} size={14} strokeWidth={2} />
      {t('messages:thread.back')}
    </Link>
  )
  if (error) {
    return (
      <>
        {back}
        <EmptyState icon={MessageSquareOff} title={t('messages:thread.notFound')} description={t('messages:thread.notFoundText')} />
      </>
    )
  }
  if (isLoading) {
    return <ThreadSkeleton />
  }
  if (!data) return null
  const sidePanel = wide && data.context

  return (
    <>
      <div className={styles.layout}>
        <Panel padding={0} className={styles.thread}>
          <header className={cx(styles.header, styles.headerRow)}>
            <Counterpart conversation={data.conversation} role={me.role} size={44} />
            {isHiring(me.role) && !data.conversation.closed && !sidePanel && <RecruiterThreadActions applications={data.cards?.activeApplications} className={styles.headerActions} />}
          </header>
          <div ref={scroller} className={styles.scroll} onScroll={measure}>
            {data.hasEarlier && (
              <div className={styles.earlier}>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Icon as={ChevronUp} size={14} />}
                  loading={isFetching && limit > data.limit}
                  onClick={() => {
                    measure()
                    setEarlier({ conversationId, limit: data.limit + data.step })
                  }}
                  data-load-earlier
                >
                  {t('messages:thread.earlier')}
                </Button>
              </div>
            )}
            <ol ref={rows} className={styles.messages} aria-label={t('messages:thread.messages')}>
              {data.items.map((message) => (
                <li
                  key={message.id}
                  className={cx(styles.message, message.mine && styles.mine, message.cardId && styles.cardMessage)}
                  data-message={message.mine ? 'mine' : 'theirs'}
                  data-message-id={message.id}
                >
                  {message.cardId ? (
                    <CardMessage message={message} latest={latestCard.get(message.cardId) === message.id} cards={data.cards} counterpartName={data.conversation.counterpart?.name ?? ''} />
                  ) : message.mine ? (
                    <>
                      <p className={styles.bubble}>{message.body}</p>
                      <time className={styles.time} dateTime={message.createdAt}>
                        {format.dateTime(message.createdAt)}
                      </time>
                    </>
                  ) : (
                    // M-144, M-088: the other side's message in the reader's language on demand; time, Translate and Report on one line
                    <Translatable
                      source={{ entity: 'message', id: message.id, field: 'body' }}
                      texts={[message.body]}
                      meta={
                        <>
                          <time className={styles.time} dateTime={message.createdAt}>
                            {format.dateTime(message.createdAt)}
                          </time>
                          <ReportButton targetType="message" targetId={message.id} size="sm" className={styles.report} />
                        </>
                      }
                    >
                      {([body]) => <p className={styles.bubble}>{body}</p>}
                    </Translatable>
                  )}
                </li>
              ))}
            </ol>
          </div>
          <footer ref={composer} className={styles.footer}>
            {data.conversation.closed ? (
              // P12-Q2, M-189: the other side deleted their account; nobody can reply.
              <div className={styles.locked} data-conversation-closed>
                <Icon as={MessageSquareOff} size={16} />
                <p>{t('messages:thread.closed')}</p>
              </div>
            ) : lacksEntitlement(me, 'message_send') ? (
              <div className={styles.locked} data-upgrade-prompt>
                <Icon as={Lock} size={16} />
                <p>{t('messages:thread.locked')}</p>
                <Button leftIcon={<Icon as={Sparkles} size={14} />} onClick={() => dispatch(openUpgrade('message_send'))}>
                  {t('messages:thread.upgrade')}
                </Button>
              </div>
            ) : (
              <>
                <ReplySuggestions conversationId={conversationId} lastMessage={lastText} onPick={setDraft} />
                <MessageForm
                  submitLabel={t('messages:thread.send')}
                  placeholder={t('messages:form.placeholder')}
                  compact
                  // 2026-11-17: a recruiter can also have AI draft a full reply (beside Send since 2026-12-02).
                  tools={isHiring(me.role) && <AiDraftButton request={{ purpose: 'reply', conversationId }} onDraft={(text) => setDraft({ text })} />}
                  draft={draft}
                  onSubmit={(body) => send({ id: conversationId, body }).unwrap()}
                  resetOnSuccess
                />
              </>
            )}
          </footer>
        </Panel>
        {sidePanel && <ThreadContext context={data.context} activeApplications={data.cards?.activeApplications} closed={data.conversation.closed} />}
      </div>
    </>
  )
}
