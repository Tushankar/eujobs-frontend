import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Database,
  ExternalLink,
  Monitor,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
} from 'lucide-react'
import { LanguageIcon } from '@/components/layout/ShellIcons.jsx'
import { useGetConfigQuery } from '@/app/api.js'
import PillBadge from '@/components/common/PillBadge.jsx'
import { Button, Dropdown, Icon, Skeleton, SkeletonRegion, TextareaField, TextField } from '@/components/ui'
import { isRtlLanguage, languageLabels } from '@/i18n/index.js'
import { serverFieldErrors, useErrorText } from '@/lib/forms.js'
import { cx } from '@/utils/cx.js'
import {
  useGetAdminHomepageQuery,
  useTranslateAdminHomepageMutation,
  useUpdateAdminHomepageMutation,
  useUpdateAdminHomepageTranslationMutation,
} from '../api.js'
import EuBannerSettings from './EuBannerSettings.jsx'
import SocialLinksSettings from './SocialLinksSettings.jsx'
import LandingPreview from './LandingPreview.jsx'
import styles from './HomepageTab.module.css'

const STATUS_TONES = {
  custom: 'primary',
  ai: 'success',
  manual: 'primary',
  stale: 'warning',
  missing: 'warning',
}

const fold = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

function LanguageSelector({ language, options, onPick }) {
  const { t, i18n } = useTranslation()
  const [query, setQuery] = useState('')
  const current = useMemo(() => languageLabels(language, i18n.language), [language, i18n.language])
  const filtered = useMemo(() => {
    const q = fold(query.trim())
    if (!q) return options
    return options.filter(
      (item) => fold(item.uiName).includes(q) || fold(item.nativeName).includes(q) || item.code.includes(q),
    )
  }, [options, query])

  return (
    <Dropdown
      align="start"
      panelClassName={styles.langPanel}
      trigger={(props) => (
        <button type="button" className={styles.langTrigger} aria-label={t('website:admin.homepage.language')} {...props}>
          <Icon as={LanguageIcon} size={18} className={styles.langGlobe} />
          <span className={styles.langName}>{current.uiName}</span>
          <span className={styles.langCode}>{language === 'en' ? t('website:admin.homepage.masterTag') : language.toUpperCase()}</span>
          <Icon as={ChevronDown} size={14} className={styles.langChevron} />
        </button>
      )}
    >
      {({ close }) => (
        <div className={styles.langMenu}>
          <input
            type="search"
            className={styles.langSearch}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && filtered[0]) {
                onPick(filtered[0].code)
                setQuery('')
                close()
              }
            }}
            placeholder={t('shell:language.search')}
            aria-label={t('shell:language.search')}
            autoFocus
          />
          <ul className={styles.langList} role="listbox">
            {filtered.map((item) => {
              const selected = item.code === language
              return (
                <li key={item.code}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={cx(styles.langOption, selected && styles.langOptionActive)}
                    onClick={() => {
                      onPick(item.code)
                      setQuery('')
                      close()
                    }}
                  >
                    <span className={styles.langCheck}>{selected && <Icon as={Check} size={14} />}</span>
                    <span className={styles.langOptionText}>
                      <span className={styles.langOptionPrimary}>{item.uiName}</span>
                      {fold(item.nativeName) !== fold(item.uiName) && (
                        <span className={styles.langOptionNative} lang={item.code}>
                          {item.nativeName}
                        </span>
                      )}
                    </span>
                    <span className={styles.langOptionRight}>
                      {item.stored && <span className={styles.storedDot} aria-hidden="true" />}
                      <span className={styles.langIso}>{item.code.toUpperCase()}</span>
                    </span>
                  </button>
                </li>
              )
            })}
            {filtered.length === 0 && <li className={styles.langEmpty}>{t('shell:language.none')}</li>}
          </ul>
        </div>
      )}
    </Dropdown>
  )
}

/**
 * Admin › Website › Homepage (Visual CMS Studio):
 *   - Left: Interactive full-height live preview of the public Landing Page (Desktop or Mobile).
 *   - Right: Refined section inspector exposing only human-editable copy with live preview sync.
 */
export default function HomepageTab({ manage, onNotice }) {
  const { t, i18n } = useTranslation()
  const errorText = useErrorText()
  const [language, setLanguage] = useState('en')
  const [selectedSection, setSelectedSection] = useState('hero')
  const [scrollTick, setScrollTick] = useState(0)
  const [viewport, setViewport] = useState('desktop')
  const { data, isLoading, isFetching } = useGetAdminHomepageQuery(language)
  const { data: siteConfig } = useGetConfigQuery()
  const [updateMaster, { isLoading: savingMaster }] = useUpdateAdminHomepageMutation()
  const [updateTranslation, { isLoading: savingTranslation }] = useUpdateAdminHomepageTranslationMutation()
  const [translateWithAi, { isLoading: translating }] = useTranslateAdminHomepageMutation()

  const [edits, setEdits] = useState({})
  const [errors, setErrors] = useState({})
  const inspectorBodyRef = useRef(null)

  useEffect(() => {
    if (inspectorBodyRef.current) inspectorBodyRef.current.scrollTop = 0
  }, [selectedSection])

  const savedValues = data?.values
  const storedLanguages = data?.languages
  const sections = useMemo(() => data?.sections ?? [], [data?.sections])
  const draftValues = useMemo(() => ({ ...savedValues, ...edits }), [savedValues, edits])

  const languageOptions = useMemo(() => {
    const codes = siteConfig?.siteLanguages?.length ? siteConfig.siteLanguages : storedLanguages ?? ['en', 'es', 'fr']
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
  }, [siteConfig, storedLanguages, i18n.language])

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

  const activeIndex = Math.max(0, sections.findIndex((section) => section.id === selectedSection))
  const activeSection = sections[activeIndex] ?? null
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

  function discardAll() {
    setEdits({})
    setErrors({})
  }

  function selectFromInspector(id) {
    setSelectedSection(id)
    setScrollTick((n) => n + 1)
  }

  function stepSection(delta) {
    if (!sections.length) return
    const next = sections[(activeIndex + delta + sections.length) % sections.length]
    if (next) selectFromInspector(next.id)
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

  const currentLangLabel = languageLabels(language, i18n.language)

  return (
    <form className={styles.studio} onSubmit={save} noValidate>
      {/* Studio Command Bar */}
      <div className={styles.topBar}>
        <div className={styles.topLeft}>
          <LanguageSelector language={language} options={languageOptions} onPick={switchLanguage} />

          {isMaster ? (
            summary.custom > 0 && (
              <PillBadge tone="primary">{t('website:admin.homepage.customCount', { count: summary.custom })}</PillBadge>
            )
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
              <span>{t('website:admin.homepage.desktopShort')}</span>
            </button>
            <button
              type="button"
              className={cx(styles.viewportBtn, viewport === 'mobile' && styles.viewportBtnActive)}
              onClick={() => setViewport('mobile')}
              title={t('website:admin.homepage.mobile')}
              aria-label={t('website:admin.homepage.mobile')}
            >
              <Icon as={Smartphone} size={14} />
              <span>{t('website:admin.homepage.mobileShort')}</span>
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

      {/* Split Visual Studio */}
      <div className={styles.workspace}>
        <section className={styles.canvasPane} aria-label={t('website:admin.homepage.previewTitle')}>
          <div className={styles.browserBar}>
            <span className={styles.dots} aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span className={styles.addressPill}>
              <span className={styles.liveDot} aria-hidden="true" />
              <span className={styles.addressHost}>eujobs.careers</span>
              <span className={styles.addressMeta}>
                {currentLangLabel.nativeName} · {viewport === 'mobile' ? '390px' : '1200px'}
              </span>
            </span>
            <span className={styles.browserHint}>{t('website:admin.homepage.previewHint')}</span>
          </div>
          <LandingPreview
            language={language}
            draftValues={draftValues}
            euBanner={data?.euBanner}
            socialLinks={data?.socialLinks}
            selectedSection={activeSection?.id ?? 'hero'}
            scrollTick={scrollTick}
            onSelectSection={setSelectedSection}
            viewport={viewport}
          />
        </section>

        {/* data-motion-whole: the page reveal must not hide fields inside this self-scrolling panel. */}
        <aside data-motion-whole className={styles.inspectorPane} aria-label={t('website:admin.homepage.inspectorTitle')}>
          {/* Compact Section Switcher Header */}
          <div className={styles.inspectorNav}>
            <Dropdown
              align="start"
              className={styles.sectionPicker}
              panelClassName={styles.sectionPanel}
              trigger={(props) => (
                <button type="button" className={styles.sectionTrigger} aria-label={t('website:admin.homepage.sectionsLabel')} {...props}>
                  <span className={styles.sectionTriggerName}>
                    {activeSection ? t(`website:admin.homepage.sections.${activeSection.id}`) : ''}
                  </span>
                  <span className={styles.sectionTriggerCount}>
                    {activeIndex + 1}/{sections.length}
                  </span>
                  <Icon as={ChevronDown} size={14} className={styles.langChevron} />
                </button>
              )}
            >
              {({ close }) => (
                <ul className={styles.sectionMenu} role="listbox" aria-label={t('website:admin.homepage.sectionsLabel')}>
                  {sections.map((section, idx) => {
                    const active = section.id === activeSection?.id
                    const hasChanges = section.fields.some((f) => edits[f.key] !== undefined && edits[f.key] !== (savedValues?.[f.key] ?? ''))
                    const needsSync = !isMaster && section.fields.some((f) => ['missing', 'stale'].includes(data?.meta?.[f.key]?.status))
                    return (
                      <li key={section.id}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={active}
                          className={cx(styles.sectionOption, active && styles.sectionOptionActive)}
                          onClick={() => {
                            selectFromInspector(section.id)
                            close()
                          }}
                        >
                          <span className={styles.sectionIndex}>{String(idx + 1).padStart(2, '0')}</span>
                          <span className={styles.sectionOptionLabel}>{t(`website:admin.homepage.sections.${section.id}`)}</span>
                          <span className={styles.sectionOptionRight}>
                            {hasChanges && <span className={styles.dotEdited} aria-hidden="true" />}
                            {!hasChanges && needsSync && <span className={styles.dotWarn} aria-hidden="true" />}
                            <span className={styles.sectionOptionCount}>{section.fields.length}</span>
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </Dropdown>

            <div className={styles.stepBtns}>
              <button
                type="button"
                className={styles.stepBtn}
                onClick={() => stepSection(-1)}
                title={t('website:admin.homepage.prevSection')}
                aria-label={t('website:admin.homepage.prevSection')}
              >
                <Icon as={ChevronLeft} size={15} />
              </button>
              <button
                type="button"
                className={styles.stepBtn}
                onClick={() => stepSection(1)}
                title={t('website:admin.homepage.nextSection')}
                aria-label={t('website:admin.homepage.nextSection')}
              >
                <Icon as={ChevronRight} size={15} />
              </button>
            </div>
          </div>

          {activeSection && (
            <div ref={inspectorBodyRef} className={styles.inspectorBody}>
              <div className={styles.inspectorHead}>
                <h2 className={styles.inspectorTitle}>{t(`website:admin.homepage.sections.${activeSection.id}`)}</h2>
                <p className={styles.inspectorSub}>
                  {t(isMaster ? 'website:admin.homepage.masterIntro' : 'website:admin.homepage.translationIntro')}
                </p>
              </div>

              {activeSection.backendNote && (
                <div className={styles.backendNotice}>
                  <Icon as={Database} size={13} className={styles.backendIcon} />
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
                  const showBadge = status !== 'default' && (!isMaster || status === 'custom')
                  return (
                    <div key={field.key} className={cx(styles.fieldBlock, isFieldEdited && styles.fieldBlockEdited)}>
                      <div className={styles.fieldTop}>
                        <label htmlFor={`cms-${field.key}`} className={styles.fieldLabel}>
                          {field.label}
                        </label>
                        <span className={styles.fieldBadges}>
                          {isFieldEdited && (
                            <button type="button" className={styles.resetBtn} onClick={() => resetField(field.key)} title={t('website:admin.homepage.undoField')}>
                              <Icon as={RotateCcw} size={12} />
                            </button>
                          )}
                          {showBadge && <PillBadge tone={STATUS_TONES[status] ?? 'neutral'}>{t(`website:admin.homepage.statuses.${status}`)}</PillBadge>}
                        </span>
                      </div>

                      {!isMaster && masterValue && (
                        <p className={styles.sourceQuote}>
                          <span className={styles.sourceTag}>{t('website:admin.homepage.englishSource')}</span>
                          <span>{masterValue}</span>
                        </p>
                      )}

                      <FieldComponent
                        id={`cms-${field.key}`}
                        name={`cms-${field.key}`}
                        className={styles.cmsField}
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
                {activeSection.id === 'hero' && data?.euBanner && (
                  <EuBannerSettings
                    key={`${data.euBanner.enabled}:${data.euBanner.url}`}
                    settings={data.euBanner}
                    manage={manage}
                    onNotice={onNotice}
                  />
                )}
                {(activeSection.id === 'hero' || activeSection.id === 'footer') && data?.socialLinks && (
                  <SocialLinksSettings key={JSON.stringify(data.socialLinks)} links={data.socialLinks} manage={manage} onNotice={onNotice} />
                )}
              </div>
            </div>
          )}

          {manage && dirty && (
            <div className={styles.inspectorFooter}>
              <Button type="button" variant="ghost" size="sm" onClick={discardAll} disabled={saving}>
                {t('website:admin.homepage.discard')}
              </Button>
              <Button type="submit" size="sm" leftIcon={<Icon as={Save} size={14} />} loading={saving} disabled={translating}>
                {`${t(isMaster ? 'website:admin.homepage.saveMaster' : 'website:admin.homepage.saveTranslation')} (${changedKeys.length})`}
              </Button>
            </div>
          )}
        </aside>
      </div>
    </form>
  )
}
