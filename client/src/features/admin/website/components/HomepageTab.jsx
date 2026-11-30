import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, Globe, Save, Sparkles } from 'lucide-react'
import { useGetConfigQuery } from '@/app/api.js'
import PillBadge from '@/components/common/PillBadge.jsx'
import { Button, Icon, Panel, Skeleton, SkeletonRegion, TextareaField, TextField } from '@/components/ui'
import { languageLabels } from '@/i18n/index.js'
import { serverFieldErrors, useErrorText } from '@/lib/forms.js'
import {
  useGetAdminHomepageQuery,
  useTranslateAdminHomepageMutation,
  useUpdateAdminHomepageMutation,
  useUpdateAdminHomepageTranslationMutation,
} from '../api.js'
import EuBannerSettings from './EuBannerSettings.jsx'
import styles from './HomepageTab.module.css'

const STATUS_TONES = {
  default: 'neutral',
  custom: 'primary',
  ai: 'success',
  manual: 'primary',
  stale: 'warning',
  missing: 'warning',
}

/**
 * Admin › Website › Homepage (CMS): edit the master English copy or manage per-language translations.
 * Translations store the SHA-256 hash of each English source field in MongoDB, so saving an English edit
 * only invalidates the edited fields and AI translation only translates missing or changed strings.
 */
export default function HomepageTab({ manage, onNotice }) {
  const { t, i18n } = useTranslation()
  const errorText = useErrorText()
  const [language, setLanguage] = useState('en')
  const { data, isLoading, isFetching } = useGetAdminHomepageQuery(language)
  // 2026-11-30: only the languages the site offers can be edited or translated.
  const { data: config } = useGetConfigQuery()
  const allCodes = config?.enums?.siteLanguage
  const [updateMaster, { isLoading: savingMaster }] = useUpdateAdminHomepageMutation()
  const [updateTranslation, { isLoading: savingTranslation }] = useUpdateAdminHomepageTranslationMutation()
  const [translateWithAi, { isLoading: translating }] = useTranslateAdminHomepageMutation()

  const [edits, setEdits] = useState({})
  const [errors, setErrors] = useState({})
  const [openSections, setOpenSections] = useState(() => new Set(['hero', 'nav']))

  const savedValues = data?.values
  const storedLanguages = data?.languages

  const languageOptions = useMemo(() => {
    const codes = allCodes?.length ? allCodes : storedLanguages ?? ['en', 'es', 'fr']
    const stored = new Set(storedLanguages ?? ['en', 'es', 'fr'])
    return codes
      .map((code) => ({
        ...languageLabels(code, i18n.language),
        stored: stored.has(code),
      }))
      .sort((a, b) => {
        if (a.code === 'en') return -1
        if (b.code === 'en') return 1
        if (a.stored !== b.stored) return a.stored ? -1 : 1
        return a.uiName.localeCompare(b.uiName, i18n.language)
      })
  }, [allCodes, storedLanguages, i18n.language])

  const changedKeys = useMemo(() => {
    if (!savedValues) return []
    return Object.keys(edits).filter((key) => edits[key] !== (savedValues[key] ?? ''))
  }, [savedValues, edits])

  const summary = useMemo(() => {
    const meta = Object.values(data?.meta ?? {})
    return {
      total: meta.length,
      needsSync: meta.filter((entry) => entry.status === 'missing' || entry.status === 'stale').length,
      manual: meta.filter((entry) => entry.status === 'manual').length,
      custom: meta.filter((entry) => entry.status === 'custom').length,
    }
  }, [data?.meta])

  const isMaster = language === 'en'
  const saving = savingMaster || savingTranslation
  const dirty = changedKeys.length > 0

  function toggleSection(id) {
    setOpenSections((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function switchLanguage(next) {
    setLanguage(next)
    setEdits({})
    setErrors({})
  }

  async function save(event) {
    event.preventDefault()
    const payload = {}
    const clientErrors = {}
    for (const key of changedKeys) {
      const trimmed = String(edits[key] ?? '').trim()
      if (!trimmed) clientErrors[key] = 'required'
      else payload[key] = trimmed
    }
    setErrors(clientErrors)
    if (Object.keys(clientErrors).length || !Object.keys(payload).length) return

    try {
      if (isMaster) {
        await updateMaster(payload).unwrap()
        setEdits({})
        onNotice(t('website:admin.homepage.notice.savedMaster', { count: Object.keys(payload).length }))
      } else {
        await updateTranslation({ language, fields: payload }).unwrap()
        setEdits({})
        onNotice(t('website:admin.homepage.notice.savedTranslation', { language: languageLabels(language, i18n.language).uiName, count: Object.keys(payload).length }))
      }
    } catch (error) {
      setErrors(serverFieldErrors(error))
      onNotice(errorText.code(error))
    }
  }

  async function runAiTranslate() {
    try {
      const result = await translateWithAi({ language }).unwrap()
      setEdits({})
      const stats = result?.stats ?? { translated: 0, cached: 0 }
      onNotice(
        stats.translated > 0
          ? t('website:admin.homepage.notice.translated', { language: languageLabels(language, i18n.language).uiName, translated: stats.translated, cached: stats.cached })
          : t('website:admin.homepage.notice.upToDate', { language: languageLabels(language, i18n.language).uiName }),
      )
    } catch (error) {
      onNotice(errorText.code(error))
    }
  }

  if (isLoading && !data) {
    return (
      <SkeletonRegion className={styles.stack}>
        <Skeleton height={64} />
        <Skeleton height={240} />
      </SkeletonRegion>
    )
  }

  const sections = data?.sections ?? []

  return (
    <form className={styles.stack} onSubmit={save} noValidate>
      <div className={styles.toolbar}>
        <div className={styles.controls}>
          <label className={styles.langLabel}>
            <span className={styles.langCaption}>
              <Icon as={Globe} size={14} />
              {t('website:admin.homepage.language')}
            </span>
            <select
              className={styles.langSelect}
              value={language}
              onChange={(event) => switchLanguage(event.target.value)}
              aria-label={t('website:admin.homepage.language')}
            >
              {languageOptions.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.code === 'en'
                    ? `${option.uiName} (${t('website:admin.homepage.masterTag')})`
                    : `${option.uiName} · ${option.nativeName} (${option.code.toUpperCase()})${option.stored ? ' ★' : ''}`}
                </option>
              ))}
            </select>
          </label>

          <div className={styles.metaBar}>
            {isMaster ? (
              <PillBadge tone={summary.custom ? 'primary' : 'neutral'}>
                {t('website:admin.homepage.customCount', { count: summary.custom })}
              </PillBadge>
            ) : (
              <>
                <PillBadge tone={summary.needsSync ? 'warning' : 'success'}>
                  {summary.needsSync
                    ? t('website:admin.homepage.needsSyncCount', { count: summary.needsSync })
                    : t('website:admin.homepage.syncedBadge')}
                </PillBadge>
                {summary.manual > 0 && (
                  <PillBadge tone="primary">{t('website:admin.homepage.manualCount', { count: summary.manual })}</PillBadge>
                )}
              </>
            )}
          </div>
        </div>

        {manage && (
          <div className={styles.actions}>
            {!isMaster && (
              <Button
                type="button"
                variant="outline"
                leftIcon={<Icon as={Sparkles} size={14} />}
                loading={translating}
                disabled={isFetching || saving}
                onClick={runAiTranslate}
              >
                {t('website:admin.homepage.translateAi')}
              </Button>
            )}
            <Button type="submit" leftIcon={<Icon as={dirty ? Save : Check} size={14} />} loading={saving} disabled={!dirty || translating}>
              {t(isMaster ? 'website:admin.homepage.saveMaster' : 'website:admin.homepage.saveTranslation')}
            </Button>
          </div>
        )}
      </div>

      <p className={styles.intro}>
        {t(isMaster ? 'website:admin.homepage.masterIntro' : 'website:admin.homepage.translationIntro')}
      </p>

      <div className={styles.sections}>
        {sections.map((section) => {
          const expanded = openSections.has(section.id)
          const sectionNeedsSync = !isMaster && section.fields.filter((f) => ['missing', 'stale'].includes(data?.meta?.[f.key]?.status)).length
          return (
            <Panel key={section.id} className={styles.sectionCard}>
              <button
                type="button"
                className={styles.sectionToggle}
                aria-expanded={expanded}
                onClick={() => toggleSection(section.id)}
              >
                <span className={styles.sectionHeading}>
                  <strong>{t(`website:admin.homepage.sections.${section.id}`)}</strong>
                  <span className={styles.sectionCount}>{t('website:admin.homepage.fieldCount', { count: section.fields.length })}</span>
                  {sectionNeedsSync > 0 && (
                    <PillBadge tone="warning">{t('website:admin.homepage.needsSyncCount', { count: sectionNeedsSync })}</PillBadge>
                  )}
                </span>
                <Icon as={ChevronDown} size={16} className={expanded ? styles.chevronOpen : undefined} />
              </button>

              {expanded && (
                <div className={styles.fields}>
                  {section.id === 'euBanner' && data?.euBanner && <EuBannerSettings settings={data.euBanner} manage={manage} onNotice={onNotice} />}
                  {section.fields.map((field) => {
                    const status = data?.meta?.[field.key]?.status ?? 'default'
                    const value = edits[field.key] ?? savedValues?.[field.key] ?? ''
                    const masterValue = data?.master?.[field.key] ?? ''
                    const FieldComponent = field.multiline ? TextareaField : TextField
                    const hintParts = [!isMaster && masterValue ? `${t('website:admin.homepage.englishSource')}: “${masterValue}”` : null, field.hint].filter(Boolean)
                    return (
                      <div key={field.key} className={styles.fieldRow}>
                        <div className={styles.fieldTop}>
                          <span className={styles.fieldKey}>{field.label}</span>
                          <PillBadge tone={STATUS_TONES[status] ?? 'neutral'}>{t(`website:admin.homepage.statuses.${status}`)}</PillBadge>
                        </div>
                        <FieldComponent
                          name={`cms-${field.key}`}
                          aria-label={field.label}
                          value={value}
                          rows={field.multiline ? 2 : undefined}
                          disabled={!manage}
                          hint={hintParts.join(' · ') || undefined}
                          error={errorText.field(field.key, errors[field.key])}
                          onChange={(event) => {
                            const nextVal = event.target.value
                            setEdits((prev) => ({ ...prev, [field.key]: nextVal }))
                            if (errors[field.key]) setErrors((prev) => ({ ...prev, [field.key]: undefined }))
                          }}
                        />
                      </div>
                    )
                  })}
                </div>
              )}
            </Panel>
          )
        })}
      </div>
    </form>
  )
}
