import { useTranslation } from 'react-i18next'
import { CreditCard } from 'lucide-react'
import EmptyState from '@/components/common/EmptyState.jsx'
import Pagination from '@/components/common/Pagination.jsx'
import { useMyPaymentsTable } from '@/features/payments/api.js'
import PaymentsTable from '@/features/payments/components/PaymentsTable.jsx'
import PlanCard from '@/features/payments/components/PlanCard.jsx'
import SettingsCard from '../components/SettingsCard.jsx'
import SettingsLayout from '../components/SettingsLayout.jsx'
import styles from './BillingPage.module.css'
import { useMarkSeen } from '@/features/notifications/api.js'
import { usePaidPlanName } from '@/features/candidate/billing/usePlan.js'

/**
 * Settings > Billing: Recruiter Plus (§3.22: the Free upsell, or its status, renewal date and the Stripe Customer
 * Portal) and the recruiter's own payments with their Stripe receipts (M-122, A: recruiter A33).
 */
export default function BillingPage() {
  // P11b-Q10: opening this item marks its notifications read.
  useMarkSeen('page', 'billing')
  const { t } = useTranslation('billing')
  const plan = usePaidPlanName()
  // 2026-12-03: the history pages on the server.
  const { payments, total, isLoading, busy, pager } = useMyPaymentsTable()

  return (
    <SettingsLayout>
      <SettingsCard title={t('page.planTitle')}>
        <p className={styles.lead}>{t('recruiter.planDescription', { plan })}</p>
        <PlanCard />
      </SettingsCard>
      <SettingsCard title={t('page.historyTitle')}>
        <p className={styles.lead}>{t('recruiter.lead', { plan })}</p>
        <div className={styles.table}>
          {isLoading || total > 0 ? (
            <>
              <PaymentsTable payments={payments} loading={isLoading} busy={busy} />
              {pager && <Pagination {...pager} />}
            </>
          ) : (
            <EmptyState icon={CreditCard} title={t('page.emptyTitle')} description={t('recruiter.emptyDescription', { plan })} />
          )}
        </div>
      </SettingsCard>
    </SettingsLayout>
  )
}
