import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { BRAND } from '@/app/brand.js'
import { useLanding } from '../api.js'
import styles from './EuBanner.module.css'

const DISMISSED = 'eujobs.euBannerDismissed'

function readDismissed() {
  try {
    return window.localStorage.getItem(DISMISSED) === '1'
  } catch {
    return false
  }
}

// The 12 gold stars of the EU flag on a circle (radius 1 = one third of the flag's height, star radius 1/18 of it).
const STAR = Array.from({ length: 5 }, (_, i) => {
  const angle = (Math.PI / 5) * i * 2 - Math.PI / 2
  const inner = angle + Math.PI / 5
  return `${Math.cos(angle).toFixed(3)},${Math.sin(angle).toFixed(3)} ${(0.382 * Math.cos(inner)).toFixed(3)},${(0.382 * Math.sin(inner)).toFixed(3)}`
}).join(' ')
const STARS = Array.from({ length: 12 }, (_, i) => {
  const angle = (Math.PI / 6) * i - Math.PI / 2
  return [12 * Math.cos(angle), 12 * Math.sin(angle)]
})

function EuStars() {
  return (
    <svg className={styles.stars} viewBox="-18 -18 36 36" aria-hidden="true" focusable="false">
      {STARS.map(([x, y], index) => (
        <polygon key={index} points={STAR} transform={`translate(${x.toFixed(3)} ${y.toFixed(3)}) scale(2)`} />
      ))}
    </svg>
  )
}

/**
 * The EU flag band under the public pages' nav (owner 2026-11-30): links to the EU institutions' jobs site in a new tab,
 * with a note that it is not ours. Admin › Website › Homepage turns it on or off, sets the link and edits its words. A
 * visitor can close it; that choice stays in this browser.
 */
export default function EuBanner() {
  const { t } = useTranslation()
  const { data } = useLanding()
  const [dismissed, setDismissed] = useState(readDismissed)
  if (!data?.euBanner?.enabled || dismissed) return null

  function dismiss() {
    setDismissed(true)
    try {
      window.localStorage.setItem(DISMISSED, '1')
    } catch {
      // Private window or blocked storage: hidden until the next visit.
    }
  }

  const note = t('landing:euBanner.note', { brand: BRAND.name })
  return (
    <aside className={styles.band} aria-label={t('landing:euBanner.label')}>
      <EuStars />
      <a className={styles.link} href={data.euBanner.url} target="_blank" rel="noopener noreferrer external" title={note}>
        <span className={styles.text}>{t('landing:euBanner.text')}</span>
        <span className={styles.cta}>
          {t('landing:euBanner.link')}
          <span aria-hidden="true"> ↗</span>
        </span>
        <span className="sr-only">{note}</span>
      </a>
      <button type="button" className={styles.close} onClick={dismiss} aria-label={t('landing:euBanner.close')} title={t('landing:euBanner.close')}>
        <X size={16} aria-hidden="true" />
      </button>
    </aside>
  )
}
