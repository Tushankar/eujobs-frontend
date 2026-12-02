import { useEffect, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useGetConfigQuery } from '@/app/api.js'
import { Button, TextareaField } from '@/components/ui'
import { check, useErrorText, useFormState } from '@/lib/forms.js'
import styles from './MessageForm.module.css'

/**
 * A message body (M-086: text only, up to the server's limit) with the character count. `onSubmit(body)` returns a
 * promise; a failure maps the server's field errors. Used by the thread composer and the start dialog (`formId`).
 * `draft` ({ text }, a new object each time) replaces the body and focuses it: a picked suggested reply.
 * `onPendingChange(sending)` (2026-11-24) lets a dialog's own `form=` submit button show the spinner.
 * `compact` (2026-12-02, the thread composer): two rows, the label for screen readers only and the count beside Send;
 * `tools` sits left of Send (Draft with AI).
 */
export default function MessageForm({ initialBody = '', submitLabel, onSubmit, resetOnSuccess = false, formId, rows, autoFocus = false, draft, placeholder, onPendingChange, tools, compact = false }) {
  const { t } = useTranslation()
  const errorText = useErrorText()
  const { data: config } = useGetConfigQuery()
  const max = config?.limits.message.body.max
  const { values, set, errors, failure, run, submitting } = useFormState({ body: initialBody })
  const generatedId = useId()
  const id = formId ?? generatedId
  const field = useRef(null)
  const count = max ? t('messages:form.count', { count: values.body.length, max }) : null

  useEffect(() => {
    if (!draft) return
    set('body', draft.text)
    field.current?.focus()
  }, [draft, set])

  useEffect(() => {
    onPendingChange?.(submitting)
  }, [submitting, onPendingChange])

  async function handleSubmit(event) {
    event.preventDefault()
    const body = values.body.trim()
    const sent = await run({ body: check.text(body, max ?? Infinity) }, () => onSubmit(body))
    if (sent && resetOnSuccess) set('body', '')
  }

  return (
    <form id={id} className={styles.form} onSubmit={handleSubmit} noValidate>
      <TextareaField
        className={compact ? styles.compact : undefined}
        label={t('messages:form.label')}
        hideLabel={compact}
        name="body"
        ref={field}
        rows={rows ?? (compact ? 2 : 3)}
        placeholder={placeholder}
        data-autofocus={autoFocus || undefined}
        value={values.body}
        hint={max && !compact ? count : undefined}
        error={errorText.field('body', errors.body)}
        onChange={(event) => set('body', event.target.value)}
      />
      {failure && (
        <p className={styles.failure} role="alert">
          {errorText.code(failure)}
        </p>
      )}
      {!formId && (
        <div className={styles.actions}>
          {tools}
          {compact && count && <span className={styles.count}>{count}</span>}
          <Button type="submit" loading={submitting} className={styles.send}>
            {submitLabel}
          </Button>
        </div>
      )}
    </form>
  )
}
