import i18next from 'i18next'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { I18nextProvider, initReactI18next, useTranslation } from 'react-i18next'
import { Pencil } from 'lucide-react'
import { Icon } from '@/components/ui'
import { useGetLandingQuery } from '@/features/public/api.js'
import LandingHero from '@/features/public/components/landing/LandingHero.jsx'
import LandingPricing from '@/features/public/components/landing/LandingPricing.jsx'
import {
  AgencyBand,
  AgencyJobs,
  CallToAction,
  CareerBanner,
  Categories,
  Faq,
  Footer,
  Sectors,
  Steps,
  TrustedStrip,
  Vacancies,
} from '@/features/public/components/landing/LandingSections.jsx'
import { Blogs, Testimonials } from '@/features/public/components/landing/LandingStories.jsx'
import landing from '@/features/public/components/landing/Landing.module.css'
import { cx } from '@/utils/cx.js'
import styles from './LandingPreview.module.css'

const englishResources = Object.fromEntries(
  Object.entries(import.meta.glob('../../../../i18n/locales/en/*.json', { eager: true, import: 'default' })).map(([path, data]) => [
    path.match(/locales\/en\/(\w+)\.json$/)[1],
    data,
  ]),
)

function unflattenCms(flat) {
  const out = {}
  for (const [fullKey, value] of Object.entries(flat ?? {})) {
    const colon = fullKey.indexOf(':')
    if (colon < 0) continue
    const ns = fullKey.slice(0, colon)
    const parts = fullKey.slice(colon + 1).split('.')
    let cursor = (out[ns] ??= {})
    for (let i = 0; i < parts.length - 1; i += 1) {
      const part = parts[i]
      if (!cursor[part] || typeof cursor[part] !== 'object') cursor[part] = {}
      cursor = cursor[part]
    }
    cursor[parts.at(-1)] = value
  }
  return out
}

function createPreviewI18n() {
  const instance = i18next.createInstance()
  instance.use(initReactI18next).init({
    resources: { en: englishResources },
    lng: 'en',
    fallbackLng: 'en',
    ns: Object.keys(englishResources),
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    react: { useSuspense: false, bindI18nStore: 'added' },
  })
  return instance
}

function SelectableBlock({ id, label, selected, onSelect, children }) {
  const active = selected === id
  return (
    <div
      className={cx(styles.block, active && styles.blockActive)}
      data-cms-block={id}
      onClick={(event) => {
        event.stopPropagation()
        onSelect(id)
      }}
    >
      <button
        type="button"
        data-cms-badge
        className={cx(styles.badge, active && styles.badgeActive)}
        onClick={(event) => {
          event.stopPropagation()
          onSelect(id)
        }}
      >
        <Icon as={Pencil} size={11} />
        {label}
      </button>
      {children}
    </div>
  )
}

/**
 * Live scaled visual preview of the actual public Landing Page inside Admin › Website › Homepage.
 * Uses an isolated i18next instance so previewing any language + live unsaved edits never mutates the admin UI.
 */
export default function LandingPreview({ language, draftValues, selectedSection, onSelectSection, viewport = 'desktop' }) {
  const { t } = useTranslation()
  const { data } = useGetLandingQuery({ language })
  const [previewI18n] = useState(createPreviewI18n)
  const frameRef = useRef(null)
  const contentRef = useRef(null)
  const [scale, setScale] = useState(1)
  const [contentHeight, setContentHeight] = useState(2400)

  const targetWidth = viewport === 'mobile' ? 400 : 1212
  const previewBundles = useMemo(() => unflattenCms(draftValues), [draftValues])

  useEffect(() => {
    const merged = { ...data?.cms }
    for (const [ns, obj] of Object.entries(previewBundles)) {
      merged[ns] = { ...merged[ns], ...obj }
    }
    for (const [ns, obj] of Object.entries(merged)) {
      if (obj && typeof obj === 'object') {
        previewI18n.addResourceBundle(language, ns, obj, true, true)
      }
    }
    if (previewI18n.language !== language) previewI18n.changeLanguage(language)
  }, [previewI18n, language, data?.cms, previewBundles])

  useLayoutEffect(() => {
    const frame = frameRef.current
    const content = contentRef.current
    if (!frame || !content) return undefined
    const measure = () => {
      const avail = Math.max(280, frame.clientWidth - 24)
      setScale(Math.min(1, avail / targetWidth))
      setContentHeight(content.scrollHeight)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    observer.observe(content)
    return () => observer.disconnect()
  }, [targetWidth, viewport, data])

  function interceptInteractions(event) {
    if (event.target.closest('[data-cms-badge]')) return
    const block = event.target.closest('[data-cms-block]')
    if (!block) return
    if (event.target.closest('a, button, input, select, textarea, label')) {
      event.preventDefault()
      event.stopPropagation()
      onSelectSection(block.dataset.cmsBlock)
    }
  }

  const labelOf = (id) => t(`website:admin.homepage.sections.${id}`)

  return (
    <div ref={frameRef} className={styles.viewport} data-cms-preview>
      <div
        className={styles.stage}
        style={{
          width: targetWidth * scale,
          height: contentHeight * scale,
        }}
      >
        <div
          ref={contentRef}
          className={styles.canvas}
          style={{
            width: targetWidth,
            transform: `scale(${scale})`,
          }}
          onClickCapture={interceptInteractions}
          onSubmitCapture={(event) => event.preventDefault()}
        >
          <I18nextProvider i18n={previewI18n}>
            <div className={landing.page}>
              <main className={landing.column}>
                <SelectableBlock id="hero" label={labelOf('hero')} selected={selectedSection} onSelect={onSelectSection}>
                  <LandingHero siteCopy={data?.siteCopy} />
                </SelectableBlock>
                <SelectableBlock id="trusted" label={labelOf('trusted')} selected={selectedSection} onSelect={onSelectSection}>
                  <TrustedStrip />
                </SelectableBlock>
                <SelectableBlock id="categories" label={labelOf('categories')} selected={selectedSection} onSelect={onSelectSection}>
                  <Categories counts={data?.counts} />
                </SelectableBlock>
                {data?.counts?.sector && Object.keys(data.counts.sector).length > 0 && (
                  <SelectableBlock id="sectors" label={labelOf('sectors')} selected={selectedSection} onSelect={onSelectSection}>
                    <Sectors counts={data?.counts.sector} sectorNames={data?.sectorNames} />
                  </SelectableBlock>
                )}
                <SelectableBlock id="steps" label={labelOf('steps')} selected={selectedSection} onSelect={onSelectSection}>
                  <Steps />
                </SelectableBlock>
                <SelectableBlock id="vacancies" label={labelOf('vacancies')} selected={selectedSection} onSelect={onSelectSection}>
                  <Vacancies jobs={data?.jobs ?? []} />
                </SelectableBlock>
                {data?.agencyJobs?.length > 0 && (
                  <SelectableBlock id="agency" label={labelOf('agency')} selected={selectedSection} onSelect={onSelectSection}>
                    <AgencyJobs jobs={data.agencyJobs} />
                  </SelectableBlock>
                )}
                <SelectableBlock id="agency" label={labelOf('agency')} selected={selectedSection} onSelect={onSelectSection}>
                  <AgencyBand />
                </SelectableBlock>
                <SelectableBlock id="career" label={labelOf('career')} selected={selectedSection} onSelect={onSelectSection}>
                  <CareerBanner />
                </SelectableBlock>
                {data?.reviews?.length > 0 && (
                  <SelectableBlock id="reviews" label={labelOf('reviews')} selected={selectedSection} onSelect={onSelectSection}>
                    <Testimonials reviews={data.reviews} />
                  </SelectableBlock>
                )}
                <SelectableBlock id="pricing" label={labelOf('pricing')} selected={selectedSection} onSelect={onSelectSection}>
                  <LandingPricing animate={false} />
                </SelectableBlock>
                {data?.faqs?.length > 0 && (
                  <SelectableBlock id="faq" label={labelOf('faq')} selected={selectedSection} onSelect={onSelectSection}>
                    <Faq faqs={data.faqs} />
                  </SelectableBlock>
                )}
                {data?.posts?.length > 0 && (
                  <SelectableBlock id="blog" label={labelOf('blog')} selected={selectedSection} onSelect={onSelectSection}>
                    <Blogs posts={data.posts} />
                  </SelectableBlock>
                )}
                <SelectableBlock id="cta" label={labelOf('cta')} selected={selectedSection} onSelect={onSelectSection}>
                  <CallToAction />
                </SelectableBlock>
                <SelectableBlock id="footer" label={labelOf('footer')} selected={selectedSection} onSelect={onSelectSection}>
                  <Footer total={data?.total} contact={data?.contact} />
                </SelectableBlock>
              </main>
            </div>
          </I18nextProvider>
        </div>
      </div>
    </div>
  )
}
