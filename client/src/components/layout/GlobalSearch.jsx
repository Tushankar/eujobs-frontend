import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { ArrowDown, ArrowUp, CornerDownLeft, Search, X } from 'lucide-react'
import { Icon, Modal } from '@/components/ui'
import { can } from '@/app/permissions.js'
import { workspacePath } from '@/app/workspaces.js'
import PlanChip from '@/features/candidate/billing/components/PlanChip.jsx'
import { lacksEntitlement } from '@/features/candidate/billing/usePlan.js'
import { usePreferences } from '@/lib/preferences.js'
import { foldText } from '@/lib/text.js'
import { cx } from '@/utils/cx.js'
import NavIcon from './NavIcon.jsx'
import styles from './GlobalSearch.module.css'

/**
 * "Search anything" (Ctrl/⌘+K): a quick jump between this workspace's pages, by their translated labels (M-194).
 * Owner 2026-12-04: a command palette. The field leads the panel (no title bar), the pages keep the sidebar's groups
 * until something is typed, ↑ ↓ move the highlight, Enter opens it, and the list is the only part that scrolls.
 */
export default function GlobalSearch({ workspace, open, onClose }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { me } = usePreferences()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const list = useRef(null)

  const destinations = useMemo(
    () => [
      ...workspace.nav.filter((item) => can(me, item.permission)).map((item) => ({
        label: t(`shell:nav.${item.key}`),
        to: workspacePath(workspace, item.to),
        vuesax: item.vuesax,
        iconSrc: item.iconSrc,
        heading: item.group && t(`shell:navGroups.${item.group}`),
        locked: Boolean(item.entitlement) && lacksEntitlement(me, item.entitlement, [workspace.id]),
      })),
      { label: t('shell:sidebar.settings'), to: workspacePath(workspace, 'settings'), vuesax: 'setting-2', heading: t('shell:search.other') },
      { label: t('shell:sidebar.help'), to: workspacePath(workspace, 'help'), vuesax: 'message-question', heading: t('shell:search.other') },
    ],
    [workspace, t, me],
  )
  const searching = Boolean(query.trim())
  const results = destinations.filter((item) => foldText(item.label).includes(foldText(query.trim())))
  const current = Math.min(active, results.length - 1)
  // Neighbours under the same heading form one section; a search shows one flat list.
  const sections = []
  results.forEach((item, index) => {
    const heading = searching ? undefined : item.heading
    const last = sections.at(-1)
    if (last && last.heading === heading) last.items.push({ ...item, index })
    else sections.push({ heading, items: [{ ...item, index }] })
  })

  function close() {
    setQuery('')
    setActive(0)
    onClose()
  }

  function go(destination) {
    close()
    navigate(destination.to)
  }

  /** ↑ ↓ move the highlight (round the ends) and keep it in view. */
  function onKeyDown(event) {
    if (!results.length || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
    event.preventDefault()
    const next = (current + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length
    setActive(next)
    list.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <Modal open={open} onClose={close} title={t('shell:search.title')} description={t('shell:search.description')} width={560} className={styles.palette}>
      <form
        className={styles.bar}
        onSubmit={(event) => {
          event.preventDefault()
          if (results[current]) go(results[current])
        }}
      >
        <Icon as={Search} size={18} />
        <label className="sr-only" htmlFor="global-search-input">
          {t('shell:search.inputLabel')}
        </label>
        <input
          id="global-search-input"
          data-autofocus
          className={styles.input}
          placeholder={t('shell:search.trigger')}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
          autoComplete="off"
        />
        <button type="button" className={styles.close} aria-label={t('common:closeDialog')} onClick={close}>
          <kbd className={styles.key}>{t('shell:search.esc')}</kbd>
          <Icon as={X} size={18} className={styles.closeIcon} />
        </button>
      </form>

      {results.length > 0 ? (
        <div ref={list} className={styles.results}>
          {sections.map((section) => (
            <section key={section.items[0].to}>
              {section.heading && <p className={styles.heading}>{section.heading}</p>}
              <ul className={styles.rows}>
                {section.items.map((item) => (
                  <li key={item.to}>
                    <button
                      type="button"
                      data-index={item.index}
                      aria-current={item.index === current || undefined}
                      className={cx(styles.result, item.index === current && styles.active)}
                      onMouseMove={() => setActive(item.index)}
                      onClick={() => go(item)}
                    >
                      {item.vuesax ? <NavIcon name={item.vuesax} /> : <img src={item.iconSrc} alt="" className={styles.customIcon} />}
                      <span className={styles.label}>{item.label}</span>
                      {item.locked && <PlanChip />}
                      <Icon as={CornerDownLeft} size={14} className={styles.enter} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <p className={styles.empty}>{t('shell:search.empty', { query })}</p>
      )}

      <footer className={styles.hints}>
        <span>
          <kbd className={styles.key}>
            <Icon as={ArrowUp} size={11} />
          </kbd>
          <kbd className={styles.key}>
            <Icon as={ArrowDown} size={11} />
          </kbd>
          {t('shell:search.hintNavigate')}
        </span>
        <span>
          <kbd className={styles.key}>
            <Icon as={CornerDownLeft} size={11} />
          </kbd>
          {t('shell:search.hintOpen')}
        </span>
        <span>
          <kbd className={styles.key}>{t('shell:search.esc')}</kbd>
          {t('shell:search.hintClose')}
        </span>
      </footer>
    </Modal>
  )
}
