import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/ui'
import { cx } from '@/utils/cx.js'
import styles from './PriorityNav.module.css'

/*
 * 2026-11-30: the public nav shows as many items as fit and puts the rest under "More" (longer languages such as
 * Lithuanian pushed the last items under the language button). Item widths are measured with every item shown whenever
 * the words change (`labels`: a new language, or its translation arriving after the English fallback), then each
 * resize only redoes the sum. `listRef` holds the `[data-nav-item]` links and the `[data-nav-more]` button;
 * `space()` is the width the list may take, its own padding included.
 */
export function usePriorityNav(listRef, labels, space) {
  const count = labels.length
  const words = labels.join('|')
  const [visible, setVisible] = useState(count)
  const widths = useRef(null)
  const spaceRef = useRef(space)
  spaceRef.current = space

  // New words: show every item again so the next pass measures them.
  useLayoutEffect(() => {
    widths.current = null
    setVisible(count)
  }, [count, words])

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return undefined
    function fit() {
      if (!widths.current) {
        const items = [...list.querySelectorAll('[data-nav-item]')]
        if (items.length < count) return
        widths.current = items.map((item) => item.getBoundingClientRect().width)
      }
      const style = getComputedStyle(list)
      const gap = parseFloat(style.columnGap) || 0
      const room = spaceRef.current() - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      const all = widths.current.reduce((sum, width) => sum + width, 0) + gap * (count - 1)
      if (all <= room) return setVisible(count)
      const more = list.querySelector('[data-nav-more]')?.getBoundingClientRect().width ?? 90
      let used = more
      let shown = 0
      while (shown < count && used + gap + widths.current[shown] <= room) used += gap + widths.current[shown++]
      setVisible(shown)
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [listRef, count, words, visible])

  return visible
}

/**
 * A header button's menu, portaled under the button (the hero clips what leaves it): `rect` is where the button is
 * while the menu is open. A click outside or Escape closes it; scrolling moves it with the button, or closes it
 * (`closeOnScroll`: the Login menu, whose floating bar slides away).
 */
export function useMenu({ closeOnScroll = false } = {}) {
  const [open, setOpen] = useState(false)
  const [rect, setRect] = useState(null)
  const button = useRef(null)
  const panel = useRef(null)

  useLayoutEffect(() => {
    if (!open) return undefined
    const measure = () => setRect(button.current?.getBoundingClientRect() ?? null)
    const onScroll = closeOnScroll ? () => setOpen(false) : measure
    measure()
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', measure)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', measure)
    }
  }, [open, closeOnScroll])

  useEffect(() => {
    if (!open) return undefined
    const onPointer = (event) => !button.current?.contains(event.target) && !panel.current?.contains(event.target) && setOpen(false)
    const onKey = (event) => event.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return { open, setOpen, rect, button, panel }
}

/** The "More" button and its menu with the items that did not fit. */
export function NavMore({ items, current, hidden, className, activeClassName, onPick }) {
  const { t } = useTranslation()
  const { open, setOpen, rect, button, panel } = useMenu()
  const active = items.some(([to]) => to === current)

  useEffect(() => {
    if (hidden) setOpen(false)
  }, [hidden, setOpen])

  return (
    <>
      <button
        ref={button}
        type="button"
        data-nav-more
        className={cx(className, styles.more, active && activeClassName, hidden && styles.measureOnly)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-hidden={hidden || undefined}
        tabIndex={hidden ? -1 : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        {t('landing:nav.more')}
        <Icon as={ChevronDown} size={13} className={cx(styles.chevron, open && styles.chevronOpen)} />
      </button>
      {open &&
        rect &&
        createPortal(
          <div ref={panel} className={styles.panel} role="menu" style={{ top: rect.bottom + 8, left: Math.max(8, Math.min(rect.left, window.innerWidth - 228)) }}>
            {items.map(([to, key]) => (
              <Link
                key={key}
                to={to}
                role="menuitem"
                className={cx(styles.link, to === current && styles.linkActive)}
                aria-current={to === current ? 'page' : undefined}
                onClick={(event) => {
                  setOpen(false)
                  onPick?.(event, to)
                }}
              >
                {t(`landing:nav.${key}`)}
              </Link>
            ))}
          </div>,
          document.body,
        )}
    </>
  )
}
