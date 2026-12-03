import { HIRING_ROLES, isHiring } from '@/app/roles.js'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { MessageSquare } from 'lucide-react'
import { Button, Icon, Modal } from '@/components/ui'
import AiDraftButton from '@/features/ai/components/AiDraftButton.jsx'
import PlanButton from '@/features/candidate/billing/components/PlanButton.jsx'
import { usePreferences } from '@/lib/preferences.js'
import { messagesApi, useCompanyMessageStart, useStartConversationMutation } from '../api.js'
import MessageForm from './MessageForm.jsx'
import styles from './StartConversation.module.css'

const FORM_ID = 'start-conversation-form'
const messageIcon = <Icon as={MessageSquare} size={14} strokeWidth={2} />

/** The thread with this counterpart (a company for candidates, a candidate for recruiters), if there is one (ids only, 2026-12-03). */
function useExistingConversation(counterpartId) {
  const { data } = messagesApi.useGetConversationIndexQuery()
  return data?.items.find((conversation) => conversation.counterpartId === counterpartId)
}

function OpenConversationLink({ conversation, ...buttonProps }) {
  const { t } = useTranslation()
  const { me } = usePreferences()
  return (
    <Button as={Link} to={`/${me.role}/messages/${conversation.id}`} variant="outline" leftIcon={messageIcon} data-open-conversation {...buttonProps}>
      {t('messages:start.open')}
    </Button>
  )
}

/**
 * The first message of a new thread (M-086): `body` is the start request without the text; `initialBody` prefills
 * the message (the recruiter's outreach template, M-088). Sending opens the thread.
 */
function StartConversationDialog({ body, initialBody = '', title, description, onClose }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { me } = usePreferences()
  const [start] = useStartConversationMutation()
  const [draft, setDraft] = useState(null)
  const [sending, setSending] = useState(false)
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      description={description}
      width={520}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} loading={sending}>
            {t('messages:start.send')}
          </Button>
        </>
      }
    >
      {/* 2026-11-17: a recruiter's first message drafted by AI from the candidate's profile and the job. */}
      {isHiring(me.role) && body.candidateId && (
        <div className={styles.draft}>
          <AiDraftButton request={{ purpose: 'first_message', candidateId: body.candidateId, ...(body.jobId && { jobId: body.jobId }) }} onDraft={(text) => setDraft({ text })} />
        </div>
      )}
      <MessageForm
        formId={FORM_ID}
        initialBody={initialBody}
        draft={draft}
        rows={6}
        autoFocus
        onPendingChange={setSending}
        onSubmit={async (text) => {
          const result = await start({ ...body, body: text }).unwrap()
          navigate(`/${me.role}/messages/${result.conversation.id}`)
        }}
      />
    </Modal>
  )
}

/**
 * Recruiter outreach from a candidate profile (M-085, M-088): the template in the recruiter's UI language. `onBooks`
 * (2026-11-23, owner): an agency starts a chat with someone on its books on any plan.
 */
export function MessageCandidateButton({ candidate, job, onBooks = false, ...buttonProps }) {
  const { t } = useTranslation()
  const existing = useExistingConversation(candidate.id)
  const [open, setOpen] = useState(false)
  const firstName = candidate.fullName.split(' ')[0]
  const props = { fullWidth: true, ...buttonProps }
  if (existing) return <OpenConversationLink conversation={existing} {...props} />
  if (!candidate.canStartConversation) return null
  const StartButton = onBooks ? Button : PlanButton
  return (
    <>
      {/* §3.22: starting a conversation needs Recruiter Plus (`outreach`); an existing thread opens above. */}
      <StartButton {...(!onBooks && { entitlement: 'outreach', roles: HIRING_ROLES })} variant="outline" leftIcon={messageIcon} data-start-conversation onClick={() => setOpen(true)} {...props}>
        {t('messages:outreach.button')}
      </StartButton>
      {open && (
        <StartConversationDialog
          body={{ candidateId: candidate.id, ...(job && { jobId: job.id }) }}
          initialBody={job ? t('messages:outreach.template', { firstName, job: job.title }) : t('messages:outreach.templateNoJob', { firstName })}
          title={t('messages:outreach.title', { firstName })}
          description={t('messages:outreach.description')}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

/** A paid candidate's first message to a company they applied to (M-084), about `job`. */
export function CompanyMessageDialog({ job, onClose }) {
  const { t } = useTranslation()
  return (
    <StartConversationDialog
      body={{ jobId: job.id }}
      title={t('messages:start.title', { company: job.company.displayName })}
      description={t('messages:start.description', { job: job.title })}
      onClose={onClose}
    />
  )
}

/**
 * "Message the company": opens the existing thread, or the start dialog (the upgrade without the plan). Inside
 * another dialog, pass `onStart` so the caller closes that one first and then opens CompanyMessageDialog itself.
 * `canStart` is false for a withdrawn application, which does not allow a new thread.
 */
export function MessageCompanyButton({ job, canStart = true, onStart, ...buttonProps }) {
  const { t } = useTranslation()
  const startWith = useCompanyMessageStart()
  const existing = useExistingConversation(job.company.id)
  const [open, setOpen] = useState(false)
  if (existing) return <OpenConversationLink conversation={existing} {...buttonProps} />
  if (!canStart) return null

  const handleClick = () => (onStart ? onStart() : startWith(() => setOpen(true)))
  return (
    <>
      <Button variant="outline" leftIcon={messageIcon} data-start-conversation onClick={handleClick} {...buttonProps}>
        {t('messages:start.button')}
      </Button>
      {open && <CompanyMessageDialog job={job} onClose={() => setOpen(false)} />}
    </>
  )
}
