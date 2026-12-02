import { HIRING_ROLES } from '@/app/roles.js'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LoaderCircle, Sparkles, X } from 'lucide-react'
import { Icon, IconButton, Skeleton, SkeletonRegion } from '@/components/ui'
import AiButton from '@/features/ai/components/AiButton.jsx'
import { lacksEntitlement } from '@/features/candidate/billing/usePlan.js'
import { usePreferences } from '@/lib/preferences.js'
import { useGetReplySuggestionsQuery } from '../api.js'
import styles from './ReplySuggestions.module.css'

const ROLES = ['candidate', ...HIRING_ROLES]
// The loading cards: the widths (%) of their text lines, so they look like replies being written.
const BONES = [
  [100, 94, 88, 56],
  [100, 90, 72],
  [96, 100, 84, 44],
]

/**
 * The AI replies to the latest message as three side-by-side cards with the whole text (owner 2026-12-02; phones swipe);
 * a pick puts the reply into the composer through `onPick({ text })`. Close hides them until the next message. No
 * "new suggestions" button: the server caches them per message.
 */
function Suggestions({ conversationId, messageId, onPick }) {
  const { t } = useTranslation()
  // `currentData`: only this message's replies, so a new message shows the loading cards, never the last message's replies.
  const { currentData: data, isError } = useGetReplySuggestionsQuery({ id: conversationId, messageId })
  const [hiddenFor, setHiddenFor] = useState(null)
  const loading = !data
  // A failure or the daily limit only hides the row; writing by hand still works.
  if (hiddenFor === messageId || isError || (data && !data.replies.length)) return null
  return (
    <section className={styles.root} aria-label={t('messages:thread.suggestions')} data-reply-suggestions>
      <div className={styles.head}>
        <p className={styles.title}>
          <Icon as={Sparkles} size={13} />
          {t('messages:thread.suggestions')}
          {loading ? (
            <span className={styles.hint} aria-live="polite">
              <Icon as={LoaderCircle} size={12} className={styles.spinner} />
              {t('messages:thread.suggestionsLoading')}
            </span>
          ) : (
            <span className={styles.hint}>{t('messages:thread.suggestionsHint')}</span>
          )}
        </p>
        <IconButton icon={X} iconSize={14} label={t('messages:thread.suggestionsHide')} className={styles.close} onClick={() => setHiddenFor(messageId)} />
      </div>
      {loading ? (
        <SkeletonRegion className={styles.list}>
          {BONES.map((lines, index) => (
            <div key={index} className={styles.bone}>
              {lines.map((width, line) => (
                <Skeleton key={line} width={`${width}%`} height={8} />
              ))}
            </div>
          ))}
        </SkeletonRegion>
      ) : (
        <ul className={styles.list}>
          {data.replies.map((reply) => (
            <li key={reply} className={styles.item}>
              <button type="button" className={styles.reply} onClick={() => onPick({ text: reply })}>
                {reply}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/**
 * Suggested replies above the composer while the latest message is the other side's. An AI feature (Plus, Recruiter
 * Plus): without it a locked button opens the upgrade dialog.
 */
export default function ReplySuggestions({ conversationId, lastMessage, onPick }) {
  const { t } = useTranslation()
  const { me } = usePreferences()
  if (!lastMessage || lastMessage.mine) return null
  if (lacksEntitlement(me, 'ai', ROLES)) {
    return (
      <div className={styles.root}>
        <AiButton variant="outline" size="sm" leftIcon={<Icon as={Sparkles} size={14} />}>
          {t('messages:thread.suggestions')}
        </AiButton>
      </div>
    )
  }
  return <Suggestions conversationId={conversationId} messageId={lastMessage.id} onPick={onPick} />
}
