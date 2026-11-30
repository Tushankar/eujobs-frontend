import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react'
import { adminNavItemFor, can } from '@/app/permissions.js'
import { Panel, Skeleton } from '@/components/ui'
import { Icon } from '@/components/ui'
import { useFormat, usePreferences } from '@/lib/preferences.js'
import { cx } from '@/utils/cx.js'
import styles from './Dashboard.module.css'

/* Admin › Dashboard building blocks (2026-11-30): sections, cards, tiles, KPI cards and the period-over-period change. */

/** Whether the signed-in admin may open `to` (the page's sidebar permission). */
export function useCanOpen() {
  const { me } = usePreferences()
  return (to) => {
    const item = adminNavItemFor(to.split('?')[0])
    return !item || can(me, item.permission)
  }
}

/** Numbers, money, percentages and the period's bucket labels in the admin's locale. */
export function useDashboardFormat(data) {
  const format = useFormat()
  const currency = data?.overview?.revenue?.currency ?? null
  const bucketOptions = data?.unit === 'month' ? { month: 'short' } : { day: 'numeric', month: 'short' }
  const percent = (part, whole) => (whole ? format.number(part / whole, { style: 'percent', maximumFractionDigits: 0 }) : '—')
  return {
    currency,
    number: (value) => format.number(value ?? 0),
    percent,
    money: (minor, code = currency) => (code ? format.money(Math.round(minor ?? 0), code) : '—'),
    // Axis steps in major units, compact (€1.2K).
    moneyTick: (major, code = currency) => (code ? format.number(major, { style: 'currency', currency: code, notation: 'compact', maximumFractionDigits: 1 }) : String(major)),
    usd: (value) => format.number(value ?? 0, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    labels: data ? data.buckets.map((day) => format.date(`${day}T12:00:00`, bucketOptions)) : [],
    month: (day) => format.date(`${day}T12:00:00`, { month: 'short' }),
    range: data ? `${format.date(`${data.start}T12:00:00`, { day: 'numeric', month: 'short', year: 'numeric' })} – ${format.date(`${data.end}T12:00:00`, { day: 'numeric', month: 'short', year: 'numeric' })}` : '',
  }
}

/** How `now` compares with `previous`: null when both are 0; "new" when only the period has some. */
export function changeOf(now, previous) {
  if (!previous) return now ? { tone: 'up', isNew: true } : null
  const ratio = (now - previous) / previous
  return { tone: ratio > 0 ? 'up' : ratio < 0 ? 'down' : 'flat', ratio }
}

/** A green (up), red (down) or grey pill with the change in percent. */
export function Change({ now, previous }) {
  const { t } = useTranslation('adminDashboard')
  const format = useFormat()
  const change = changeOf(now, previous)
  if (!change) return <span className={cx(styles.change, styles.flat)}>{t('change.none')}</span>
  const text = change.isNew
    ? t('change.new')
    : `${change.ratio > 0 ? '+' : change.ratio < 0 ? '−' : ''}${format.number(Math.abs(change.ratio), { style: 'percent', maximumFractionDigits: Math.abs(change.ratio) < 0.1 ? 1 : 0 })}`
  return (
    <span className={cx(styles.change, styles[change.tone])}>
      {change.tone !== 'flat' && <Icon as={change.tone === 'up' ? ArrowUpRight : ArrowDownRight} size={12} />}
      {text}
    </span>
  )
}

/** One area of the platform: its heading, a sentence and a link to its page (when the admin may open it). */
export function Section({ id, title, description, link, linkLabel, children, className }) {
  const canOpen = useCanOpen()
  return (
    <section id={id} className={cx(styles.section, className)} aria-labelledby={`${id}-title`} data-dashboard-section={id}>
      <div className={styles.sectionHead}>
        <div className={styles.sectionText}>
          <h2 id={`${id}-title`} className={styles.sectionTitle}>
            {title}
          </h2>
          <p className={styles.sectionDescription}>{description}</p>
        </div>
        {link && canOpen(link) && (
          <Link to={link} className={styles.sectionLink}>
            {linkLabel}
            <Icon as={ArrowRight} size={14} />
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}

/** A bordered card with a title, an optional sentence and optional actions on the right. */
export function Card({ title, description, actions, children, className, wide = false }) {
  return (
    <Panel padding={20} className={cx(styles.card, wide && styles.cardWide, className)}>
      <div className={styles.cardHead}>
        <div className={styles.cardText}>
          <h3 className={styles.cardTitle}>{title}</h3>
          {description && <p className={styles.cardDescription}>{description}</p>}
        </div>
        {actions}
      </div>
      {children}
    </Panel>
  )
}

/** A small number with its label and a note; a link when `to` is set and the admin may open it. */
export function Tile({ label, value, note, to, action }) {
  const canOpen = useCanOpen()
  const body = (
    <>
      <p className={styles.tileLabel}>{label}</p>
      <p className={styles.tileValue}>{value}</p>
      {note && <p className={styles.tileNote}>{note}</p>}
      {action && to && canOpen(to) && <span className={styles.tileAction}>{action}</span>}
    </>
  )
  return to && canOpen(to) ? (
    <Link to={to} className={cx(styles.tile, styles.tileLink)}>
      {body}
    </Link>
  ) : (
    <div className={styles.tile}>{body}</div>
  )
}

/** A headline number with its change against the previous period. */
export function KpiCard({ id, label, value, now, previous, caption, to }) {
  const { t } = useTranslation('adminDashboard')
  const canOpen = useCanOpen()
  const body = (
    <>
      <p className={styles.kpiLabel}>{label}</p>
      <p className={styles.kpiValue}>{value}</p>
      <p className={styles.kpiCaption}>
        {now !== undefined ? (
          <>
            <Change now={now} previous={previous} />
            <span>{t('change.vsPrevious')}</span>
          </>
        ) : (
          <span>{caption}</span>
        )}
      </p>
      {now !== undefined && caption && <p className={styles.kpiNote}>{caption}</p>}
    </>
  )
  return to && canOpen(to) ? (
    <Link to={to} className={cx(styles.kpi, styles.kpiLink)} data-kpi={id}>
      {body}
    </Link>
  ) : (
    <div className={styles.kpi} data-kpi={id}>
      {body}
    </div>
  )
}

export function KpiSkeleton() {
  return (
    <div className={styles.kpi} aria-hidden="true">
      <Skeleton width="50%" />
      <Skeleton width={96} height={26} />
      <Skeleton width="70%" />
    </div>
  )
}
