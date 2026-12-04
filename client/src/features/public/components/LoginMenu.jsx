import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { BriefcaseBusiness, ChevronDown, ChevronRight, UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/ui'
import { cx } from '@/utils/cx.js'
import pill from './landing/Landing.module.css'
import { useMenu } from './landing/PriorityNav.jsx'
import styles from './LoginMenu.module.css'

/** The two sign-ins (owner 2026-12-04): job seekers, and the hiring page with its Recruiter | Agency tiles. */
const CHOICES = [
  { id: 'candidate', to: '/sign-in', icon: UserRound },
  { id: 'hiring', to: '/recruiter/sign-in', icon: BriefcaseBusiness },
]
const WIDTH = 296

/**
 * The public header's Login pill (a round person icon on phones). It opens a menu with the two sign-in pages; the
 * arrow keys move between them and Escape returns to the button.
 */
export default function LoginMenu() {
  const { t } = useTranslation()
  const { open, setOpen, rect, button, panel } = useMenu({ closeOnScroll: true })

  // Opened: the first row takes the focus, so the keyboard reaches the portaled menu.
  const shown = open && Boolean(rect)
  useEffect(() => {
    if (shown) panel.current?.querySelector('a')?.focus()
  }, [shown, panel])

  function close({ refocus = false } = {}) {
    setOpen(false)
    if (refocus) button.current?.focus()
  }

  function onKeyDown(event) {
    if (event.key === 'Escape') return close({ refocus: true })
    if (event.key === 'Tab') return close()
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!step) return undefined
    event.preventDefault()
    const rows = [...panel.current.querySelectorAll('a')]
    return rows[(rows.indexOf(document.activeElement) + step + rows.length) % rows.length].focus()
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        data-login-menu
        className={cx(pill.pill, pill.pillPhoneIcon, styles.trigger)}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className={pill.pillText}>{t('landing:nav.signIn')}</span>
        <span className={cx(styles.badge, open && styles.badgeOpen)} aria-hidden="true">
          <Icon as={ChevronDown} size={15} />
        </span>
        <Icon as={UserRound} size={18} className={pill.pillIcon} aria-hidden="true" />
      </button>
      {open &&
        rect &&
        createPortal(
          <div
            ref={panel}
            className={styles.panel}
            role="menu"
            aria-label={t('landing:nav.loginMenu.label')}
            style={{ top: rect.bottom + 10, left: Math.max(8, Math.min(rect.right - WIDTH, window.innerWidth - WIDTH - 8)), width: WIDTH }}
            onKeyDown={onKeyDown}
          >
            {CHOICES.map(({ id, to, icon }) => (
              <Link key={id} to={to} role="menuitem" data-login-choice={id} className={styles.row} onClick={() => close()}>
                <Icon as={icon} size={20} className={styles.rowIcon} />
                <span className={styles.rowCopy}>
                  <span className={styles.rowTitle}>{t(`landing:nav.loginMenu.${id}`)}</span>
                  <span className={styles.rowText}>{t(`landing:nav.loginMenu.${id}Text`)}</span>
                </span>
                <Icon as={ChevronRight} size={16} className={styles.rowArrow} />
              </Link>
            ))}
          </div>,
          document.body,
        )}
    </>
  )
}
