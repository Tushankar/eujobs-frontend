import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useTheme } from '@/lib/theme.js'
import { cx } from '@/utils/cx.js'
import styles from './LandingPreview.module.css'

/**
 * Live scaled visual preview of the actual public Landing Page inside Admin › Website › Homepage.
 * Uses a real same-origin iframe (`/?cmsPreview=1`) so Desktop (1200px) and Mobile (390px) viewports
 * trigger genuine CSS media queries and responsive navigation at full height.
 */
export default function LandingPreview({ language, draftValues, euBanner, socialLinks, selectedSection, scrollTick, onSelectSection, viewport = 'desktop' }) {
  const { t } = useTranslation()
  const { theme } = useTheme()
  const frameRef = useRef(null)
  const iframeRef = useRef(null)
  const [scale, setScale] = useState(1)
  const [contentHeight, setContentHeight] = useState(2400)
  const [iframeReady, setIframeReady] = useState(false)

  const targetWidth = viewport === 'mobile' ? 390 : 1200

  const syncIframe = useCallback(() => {
    const win = iframeRef.current?.contentWindow
    if (!win) return
    win.postMessage(
      {
        type: 'cms-sync',
        language,
        theme,
        draftValues,
        euBanner,
        socialLinks,
        selectedSection,
      },
      window.location.origin,
    )
  }, [language, theme, draftValues, euBanner, socialLinks, selectedSection])

  useEffect(() => {
    if (iframeReady) syncIframe()
  }, [iframeReady, syncIframe])

  useEffect(() => {
    const onMessage = (event) => {
      if (event.origin !== window.location.origin) return
      if (event.source !== iframeRef.current?.contentWindow) return
      if (event.data?.type === 'cms-ready') {
        setIframeReady(true)
        syncIframe()
      } else if (event.data?.type === 'cms-height' && typeof event.data.height === 'number') {
        setContentHeight(Math.max(600, event.data.height))
      } else if (event.data?.type === 'cms-select' && event.data.section) {
        onSelectSection(event.data.section)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [onSelectSection, syncIframe])

  useLayoutEffect(() => {
    const frame = frameRef.current
    if (!frame) return undefined
    const measure = () => {
      const avail = Math.max(240, frame.clientWidth - 40)
      setScale(Math.min(1, avail / targetWidth))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [targetWidth])

  const scrollTargetRef = useRef({ selectedSection, scale })

  useEffect(() => {
    scrollTargetRef.current = { selectedSection, scale }
  }, [selectedSection, scale])

  useEffect(() => {
    if (!scrollTick || !iframeRef.current?.contentDocument) return
    const { selectedSection: sectionId, scale: currentScale } = scrollTargetRef.current
    const targetId = sectionId === 'nav' ? 'hero' : sectionId
    const block = iframeRef.current.contentDocument.querySelector(`[data-cms-block="${targetId}"]`)
    if (!block) return
    const iframeTop = iframeRef.current.getBoundingClientRect().top + window.scrollY
    const blockTop = block.getBoundingClientRect().top * currentScale
    window.scrollTo({ top: Math.max(0, iframeTop + blockTop - 96), behavior: 'smooth' })
  }, [scrollTick])

  return (
    <div ref={frameRef} className={styles.viewport} data-cms-preview>
      {/* data-motion-whole: the page reveal animates this stage as one block, never the iframe, whose scale it would clear. */}
      <div
        data-motion-whole
        className={cx(styles.stage, viewport === 'mobile' && styles.stageMobile)}
        style={{
          width: targetWidth * scale,
          height: contentHeight * scale,
        }}
      >
        <iframe
          ref={iframeRef}
          src="/?cmsPreview=1"
          title={t('website:admin.homepage.previewTitle')}
          onLoad={syncIframe}
          className={styles.iframe}
          style={{
            width: targetWidth,
            height: contentHeight,
            transform: `scale(${scale})`,
          }}
        />
      </div>
    </div>
  )
}
