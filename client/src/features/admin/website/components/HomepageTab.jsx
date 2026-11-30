import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Database, ExternalLink, Globe, Monitor, RotateCcw, Save, Smartphone, Sparkles } from 'lucide-react'
import { useGetLanguageCodesQuery } from '@/app/api.js'
import PillBadge from '@/components/common/PillBadge.jsx'
import { Button, Icon, Skeleton, SkeletonRegion, TextareaField, TextField } from '@/components/ui'
import { isRtlLanguage, languageLabels } from '@/i18n/index.js'
import { serverFieldErrors, useErrorText } from '@/lib/forms.js'
import { cx } from '@/utils/cx.js'
import {
  useGetAdminHomepageQuery,
  useTranslateAdminHomepageMutation,
  useUpdateAdminHomepageMutation,
  useUpdateAdminHomepageTranslationMutation,
} from '../api.js'
import LandingPreview from './LandingPreview.jsx'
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
 * Admin › Website › Homepage (Visual CMS):
 *   - Left: Interactive live preview of the public Landing Page (Desktop or Mobile). Click any section to edit it.
 *   - Right: Clean section inspector showing ONLY human-editable copy for that section (backend-driven live data
 *     like jobs, sectors, reviews, plans, and FAQs stay automatic and clearly noted).
 *   - Language selector supports all 183 ISO 639-1 languages with hash-based AI caching (0 tokens on unchanged copy).
 */
export default function HomepageTab({ manage, onNotice }) {
  const { t, i18n } = useTranslation()
  const errorText = useErrorText()
  const [language, setLanguage] = useState('en')
  const [selectedSection, setSelectedSection] = useState('hero')
  const [viewport, setViewport] = useState('desktop')
  const { data, isLoading, isFetching } = useGetAdminHomepageQuery(language)
  const { data: allCodes } = useGetLanguageCodesQuery()
  const [updateMaster, { isLoading: savingMaster }] = useUpdateAdminHomepageMutation()
  const [updateTranslation, { isLoading: savingTranslation }] = useUpdateAdminHomepageTranslationMutation()
  const [translateWithAi, { isLoading: translating }] = useTranslateAdminHomepageMutation()

  const [edits, setEdits] = useState({})
  const [errors, setErrors] = useState({})

  const savedValues = data?.values
  const storedLanguages = data?.languages
  const sections = useMemo(() => data?.sections ?? [], [data?.sections])

  const draftValues = useMemo(() => ({ ...savedValues, ...edits }), [savedValues, edits])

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
      needsSync: meta.filter((entry) => entry.status === 'missing' || entry.status === 'stale').length,
      manual: meta.filter((entry) => entry.status === 'manual').length,
      custom: meta.filter((entry) => entry.status === 'custom').length,
    }
  }, [data?.meta])

  const activeSection = useMemo(
    () => sections.find((section) => section.id === selectedSection) ?? sections[0] ?? null,
    [sections, selectedSection],
  )

  const isMaster = language === 'en'
  const saving = savingMaster || savingTranslation
  const dirty = changedKeys.length > 0

  function switchLanguage(next) {
    setLanguage(next)
    setEdits({})
    setErrors({})
  }

  function resetField(key) {
    setEdits((prev) => {
      const next = { ...prev }
      delete next[key]
      return next
    })
    setErrors((prev) => ({ ...prev, [key]: undefined }))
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
      <SkeletonRegion className={styles.studio}>
        <Skeleton height={56} />
        <Skeleton height={620} />
      </SkeletonRegion>
    )
  }

  return (
    <form className={styles.studio} onSubmit={save} noValidate>
      {/* Top Studio Bar */}
      <div className={styles.topBar}>
        <div className={styles.topLeft}>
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

          {isMaster ? (
            <PillBadge tone={summary.custom ? 'primary' : 'neutral'}>
              {t('website:admin.homepage.customCount', { count: summary.custom })}
            </PillBadge>
          ) : (
            <div className={styles.badges}>
              <PillBadge tone={summary.needsSync ? 'warning' : 'success'}>
                {summary.needsSync
                  ? t('website:admin.homepage.needsSyncCount', { count: summary.needsSync })
                  : t('website:admin.homepage.syncedBadge')}
              </PillBadge>
              {summary.manual > 0 && <PillBadge tone="primary">{t('website:admin.homepage.manualCount', { count: summary.manual })}</PillBadge>}
            </div>
          )}
        </div>

        <div className={styles.topActions}>
          <div className={styles.viewportSwitch} role="group" aria-label={t('website:admin.homepage.previewMode')}>
            <button
              type="button"
              className={cx(styles.viewportBtn, viewport === 'desktop' && styles.viewportBtnActive)}
              onClick={() => setViewport('desktop')}
              title={t('website:admin.homepage.desktop')}
              aria-label={t('website:admin.homepage.desktop')}
            >
              <Icon as={Monitor} size={14} />
            </button>
            <button
              type="button"
              className={cx(styles.viewportBtn, viewport === 'mobile' && styles.viewportBtnActive)}
              onClick={() => setViewport('mobile')}
              title={t('website:admin.homepage.mobile')}
              aria-label={t('website:admin.homepage.mobile')}
            >
              <Icon as={Smartphone} size={14} />
            </button>
          </div>

          <a href="/" target="_blank" rel="noopener noreferrer" className={styles.liveLink}>
            {t('website:admin.homepage.openLive')}
            <Icon as={ExternalLink} size={13} />
          </a>

          {manage && !isMaster && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<Icon as={Sparkles} size={14} />}
              loading={translating}
              disabled={isFetching || saving}
              onClick={runAiTranslate}
            >
              {t('website:admin.homepage.translateAi')}
            </Button>
          )}

          {manage && (
            <Button type="submit" size="sm" leftIcon={<Icon as={dirty ? Save : Check} size={14} />} loading={saving} disabled={!dirty || translating}>
              {dirty
                ? `${t(isMaster ? 'website:admin.homepage.saveMaster' : 'website:admin.homepage.saveTranslation')} (${changedKeys.length})`
                : t(isMaster ? 'website:admin.homepage.saveMaster' : 'website:admin.homepage.saveTranslation')}
            </Button>
          )}
        </div>
      </div>

      {/* Main Split Workspace: Live Landing Page Canvas + Focused Section Inspector */}
      <div className={styles.workspace}>
        <section className={styles.canvasPane} aria-label={t('website:admin.homepage.previewTitle')}>
          <div className={styles.browserBar}>
            <span className={styles.dots} aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span className={styles.urlPill}>
              {t('website:admin.homepage.previewHint')}
            </span>
          </div>
          <LandingPreview
            language={language}
            draftValues={draftValues}
            selectedSection={activeSection?.id ?? 'hero'}
            onSelectSection={setSelectedSection}
            viewport={viewport}
          />
        </section>

        <aside className={styles.inspectorPane} aria-label={t('website:admin.homepage.inspectorTitle')}>
          <div className={styles.sectionStrip} role="tablist" aria-label={t('website:admin.homepage.sectionsLabel')}>
            {sections.map((section) => {
              const active = section.id === activeSection?.id
              const hasChanges = section.fields.some((f) => edits[f.key] !== undefined && edits[f.key] !== (savedValues?.[f.key] ?? ''))
              const needsSync = !isMaster && section.fields.some((f) => ['missing', 'stale'].includes(data?.meta?.[f.key]?.status))
              return (
                <button
                  key={section.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={cx(styles.sectionChip, active && styles.sectionChipActive)}
                  onClick={() => setSelectedSection(section.id)}
                >
                  {t(`website:admin.homepage.sections.${section.id}`)}
                  {hasChanges && <span className={styles.dotEdited} aria-hidden="true" />}
                  {!hasChanges && needsSync && <span className={styles.dotWarn} aria-hidden="true" />}
                </button>
              )
            })}
          </div>

          {activeSection && (
            <div className={styles.inspectorBody}>
              <div className={styles.inspectorHead}>
                <div>
                  <h2 className={styles.inspectorTitle}>{t(`website:admin.homepage.sections.${activeSection.id}`)}</h2>
                  <p className={styles.inspectorSub}>
                    {t(isMaster ? 'website:admin.homepage.masterIntro' : 'website:admin.homepage.translationIntro')}
                  </p>
                </div>
              </div>

              {activeSection.backendNote && (
                <div className={styles.backendNotice}>
                  <Icon as={Database} size={14} className={styles.backendIcon} />
                  <span>{t(`website:admin.homepage.backendNotes.${activeSection.backendNote}`)}</span>
                </div>
              )}

              <div className={styles.fields}>
                {activeSection.fields.map((field) => {
                  const status = data?.meta?.[field.key]?.status ?? 'default'
                  const value = draftValues[field.key] ?? ''
                  const isFieldEdited = edits[field.key] !== undefined && edits[field.key] !== (savedValues?.[field.key] ?? '')
                  const masterValue = data?.master?.[field.key] ?? ''
                  const FieldComponent = field.multiline ? TextareaField : TextField
                  return (
                    <div key={field.key} className={styles.fieldCard}>
                      <div className={styles.fieldTop}>
                        <span className={styles.fieldLabel}>{field.label}</span>
                        <span className={styles.fieldBadges}>
                          {isFieldEdited && (
                            <button type="button" className={styles.resetBtn} onClick={() => resetField(field.key)} title={t('website:admin.homepage.undoField')}>
                              <Icon as={RotateCcw} size={12} />
                            </button>
                          )}
                          <PillBadge tone={STATUS_TONES[status] ?? 'neutral'}>{t(`website:admin.homepage.statuses.${status}`)}</PillBadge>
                        </span>
                      </div>

                      {!isMaster && masterValue && (
                        <p className={styles.sourceQuote}>
                          <strong>{t('website:admin.homepage.englishSource')}:</strong> {masterValue}
                        </p>
                      )}

                      <FieldComponent
                        name={`cms-${field.key}`}
                        aria-label={field.label}
                        dir={isRtlLanguage(language) ? 'rtl' : 'ltr'}
                        value={value}
                        rows={field.multiline ? 3 : undefined}
                        disabled={!manage}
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
            </div>
          )}
        </aside>
      </div>
    </form>
  )
}
