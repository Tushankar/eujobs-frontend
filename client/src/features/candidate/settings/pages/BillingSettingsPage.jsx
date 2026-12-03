import { useTranslation } from 'react-i18next'
import { CreditCard } from 'lucide-react'
import EmptyState from '@/components/common/EmptyState.jsx'
import Pagination from '@/components/common/Pagination.jsx'
import { useMyPaymentsTable } from '@/features/payments/api.js'
import PaymentsTable from '@/features/payments/components/PaymentsTable.jsx'
import PlanCard from '@/features/payments/components/PlanCard.jsx'
import SettingsCard from '../components/SettingsCard.jsx'
import styles from './BillingSettingsPage.module.css'
import { useMarkSeen } from '@/features/notifications/api.js'

/**
 * Settings > Billing (§3.10): the plan (its currency, renewal or end date, the Stripe Customer Portal and the Free
 * upsell; M-121) and the payment history (M-122).
 */
export default function BillingSettingsPage() {
  // P11b-Q10: opening this item marks its notifications read.
  useMarkSeen('page', 'billing')
  const { t } = useTranslation('billing')
  // 2026-12-03: the history pages on the server.
  const { payments, total, isLoading, busy, pager } = useMyPaymentsTable()

  return (
    <div className={styles.stack}>
      <SettingsCard wide title={t('page.planTitle')} description={t('page.planDescription')}>
        <PlanCard />
      </SettingsCard>

      <SettingsCard wide title={t('page.historyTitle')} description={t('page.historyDescription')}>
        <div className={styles.history}>
          {isLoading || total > 0 ? (
            <>
              <PaymentsTable payments={payments} loading={isLoading} busy={busy} />
              {pager && <Pagination {...pager} />}
            </>
          ) : (
            <EmptyState icon={CreditCard} title={t('page.emptyTitle')} description={t('page.emptyDescription')} />
          )}
        </div>
      </SettingsCard>
    </div>
  )
}
