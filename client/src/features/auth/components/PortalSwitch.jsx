import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Icon } from '@/components/ui'
import { canFlip, markFlip } from '@/utils/pageFlip.js'
import styles from './PortalSwitch.module.css'

/**
 * The row under an auth form that leads to the same screen of the other side (owner 2026-12-04): job seekers on one
 * side, recruiters and agencies on the other. The page flips to it.
 */
export default function PortalSwitch({ to, icon, title, text }) {
  return (
    <Link to={to} className={styles.row} data-portal-switch viewTransition={canFlip()} onClick={markFlip}>
      <Icon as={icon} size={18} className={styles.icon} />
      <span className={styles.copy}>
        <span className={styles.title}>{title}</span> {text}
      </span>
      <Icon as={ArrowRight} size={14} className={styles.arrow} />
    </Link>
  )
}
