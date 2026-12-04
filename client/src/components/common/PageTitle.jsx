import { cx } from '@/utils/cx.js'
import styles from './PageTitle.module.css'

/**
 * Page heading block: Manrope title, description and a right-aligned action slot. Owner 2026-12-04: compact, so the
 * page's content starts near the top; the eyebrow line pages still pass is no longer shown.
 */
export default function PageTitle({ title, description, actions, className }) {
  return (
    <div className={cx(styles.root, className)} data-page-title>
      <div className={styles.text}>
        <h1 className={styles.title}>
          <span className={styles.titleMask}>
            <span data-motion-title>{title}</span>
          </span>
        </h1>
        {description && <p className={styles.description}>{description}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </div>
  )
}
