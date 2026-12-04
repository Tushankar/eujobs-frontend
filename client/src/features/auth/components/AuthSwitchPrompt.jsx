import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import { canFlip, markFlip } from '@/utils/pageFlip.js'
import styles from './AuthSwitchPrompt.module.css'

/**
 * "New to matchpoint? Sign up" / "Already have an account? Sign in" line under an auth form. The page flips to the other
 * screen. `links` ([[to, label], …]) puts several links on the line (the hiring sign-in: recruiter and agency sign-up).
 */
export default function AuthSwitchPrompt({ children, linkTo, linkLabel, links = [[linkTo, linkLabel]] }) {
  return (
    <p className={styles.prompt}>
      {children}{' '}
      {links.map(([to, label], index) => (
        <Fragment key={to}>
          {index > 0 && <span className={styles.dot}> · </span>}
          <Link to={to} className={styles.link} viewTransition={canFlip()} onClick={markFlip}>
            {label}
          </Link>
        </Fragment>
      ))}
    </p>
  )
}
