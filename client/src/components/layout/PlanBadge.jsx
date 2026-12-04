import { useTranslation } from 'react-i18next'
import { cx } from '@/utils/cx.js'
import { Icon } from '@/components/ui'
import { isPaidPlan } from '@/lib/plans.js'
import { CrownIcon } from './ShellIcons.jsx'
import styles from './PlanBadge.module.css'

/**
 * The paid plan under the user's name (profile menu, sidebar; `small` for the sidebar). Owner 2026-12-04 ("this Plus
 * does not look professional"): no pill any more, just a small outlined crown and the plan's name in gold.
 */
export default function PlanBadge({ me, small = false }) {
  const { t } = useTranslation()
  if (!isPaidPlan(me)) return null
  return (
    <span className={cx(styles.badge, small && styles.small)} data-plan-badge>
      <Icon as={CrownIcon} size={small ? 11 : 13} strokeWidth={1.9} />
      {t(`enums:planKey.${me.plan}`)}
    </span>
  )
}
