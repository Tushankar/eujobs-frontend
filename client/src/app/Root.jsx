import CelebrationHost from '@/features/celebrations/CelebrationHost.jsx'
import { CallProvider } from '@/features/interviews/call/CallProvider.jsx'
import NotificationToasts from '@/features/notifications/components/NotificationToasts.jsx'
import ScrollToTop from './ScrollToTop.jsx'

/**
 * The router's root: every page, plus the success modals that can follow any page (2026-11-17) and the interview
 * call, which goes on (in a small window) while the person opens other pages, and pop-ups for new interview and
 * document notifications (2026-12-02).
 */
export default function Root() {
  return (
    <CallProvider>
      <ScrollToTop />
      <CelebrationHost />
      <NotificationToasts />
    </CallProvider>
  )
}
