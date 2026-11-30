import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { BRAND } from '@/app/brand.js'
import euFlag from '@/assets/eu-flag.svg'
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
      <img className={styles.flag} src={euFlag} alt="" width="72" height="48" />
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
