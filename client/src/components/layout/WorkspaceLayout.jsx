import { HIRING_ROLES, isHiring } from '@/app/roles.js'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSelector } from 'react-redux'
import { Link, Navigate, Outlet, useLocation, useMatches, useNavigate, useNavigation } from 'react-router-dom'
import ForbiddenPage from '@/app/ForbiddenPage.jsx'
import { adminHome, adminNavItemFor, can } from '@/app/permissions.js'
import { WORKSPACES } from '@/app/workspaces.js'
import { usePreferences } from '@/lib/preferences.js'
import { cx } from '@/utils/cx.js'
import FormAlert from '@/features/auth/components/FormAlert.jsx'
import UpgradeDialog from '@/features/candidate/billing/components/UpgradeDialog.jsx'
import InterviewMovePrompts from '@/features/interviews/components/InterviewMovePrompts.jsx'
import LegalAcceptDialog from '@/features/public/components/LegalAcceptDialog.jsx'
import ProductTour from '@/features/tour/ProductTour.jsx'
import Copyright from './Copyright.jsx'
import Header from './Header.jsx'
import Sidebar from './Sidebar.jsx'
import styles from './WorkspaceLayout.module.css'
import { useWorkspaceMotion } from './useWorkspaceMotion.js'

const LEGAL_DOCS = ['terms', 'privacy', 'imprint']

/** Authenticated shell shared by all three roles: sidebar + header + routed content + footer. */
export default function WorkspaceLayout({ workspaceId }) {
  const { t } = useTranslation()
  const workspace = WORKSPACES[workspaceId]
  const { pathname, search, state } = useLocation()
  const navigate = useNavigate()
  const navigation = useNavigation()
  // Sub-views of one page (the pipeline's Board, Funnel and Manage stages; an application's panel) share the route
  // handle's `pageKey`, so switching between them keeps the page and its state instead of remounting it (perf
  // 2026-11-24). Every other page is keyed by its path.
  const pageKey = useMatches().findLast((match) => match.handle?.pageKey)?.handle.pageKey ?? pathname
  const content = useRef(null)
  useWorkspaceMotion(content, pageKey)
  // The mobile drawer remembers the path it was opened on, so navigating anywhere closes it.
  const [drawerPath, setDrawerPath] = useState(null)
  const drawerOpen = drawerPath === pathname
  const collapsible = workspaceId === 'admin'
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    if (!collapsible) return false
    try {
      return localStorage.getItem('admin.sidebarCollapsed') === '1'
    } catch {
      return false
    }
  })
  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev
      try {
        localStorage.setItem('admin.sidebarCollapsed', next ? '1' : '0')
      } catch {}
      return next
    })
  }
  const { me } = usePreferences()
  const page = workspaceId === 'admin' ? adminNavItemFor(pathname) : null
  const blocked = page && me && !can(me, page.permission) ? page : null
  const signedIn = useSelector((state) => state.session.signedIn)

  // Signed out (Sign out, a deleted account, another tab): the workspace unmounts at once, so its pages' queries and
  // polling stop before the cache reset instead of refetching without a session.
  if (!signedIn) return null

  return (
    <>
      {navigation.state === 'loading' && <div className={styles.progress} aria-hidden="true" />}
      <Sidebar workspace={workspace} open={drawerOpen} collapsed={sidebarCollapsed} onClose={() => setDrawerPath(null)} />
      <div className={cx(styles.platform, sidebarCollapsed && styles.platformCollapsed)}>
        <Header
          workspace={workspace}
          onOpenMenu={() => setDrawerPath(pathname)}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={collapsible ? toggleSidebar : undefined}
        />
        <main className={styles.main}>
          {/* Keyed by page so each page's sections rise in again on navigation (GSAP, useWorkspaceMotion). */}
          <div ref={content} className={styles.content} key={pageKey}>
            {/* M-005: signed in on the other portal, so this account's own workspace opened instead. 2026-11-26: an info
                card (owner) naming both pages; × clears it from history so a refresh doesn't bring it back. */}
            {state?.notice === 'wrongPortal' && (
              <FormAlert
                tone="info"
                className={styles.notice}
                title={t('shell:notices.wrongPortal.title', { workspace: t(`auth:portals.${workspaceId}`) })}
                closeLabel={t('success:close')}
                onClose={() => navigate({ pathname, search }, { replace: true, state: null })}
              >
                {t('shell:notices.wrongPortal.body', { from: t(`auth:portals.${state.from}`), workspace: t(`auth:portals.${workspaceId}`) })}
              </FormAlert>
            )}
            {blocked ? (
              // The Overview sends an admin without it to their first page; any other page shows the 403 page.
              blocked.end ? <Navigate to={adminHome(me)} replace /> : <ForbiddenPage permission={blocked.permission} homePath={adminHome(me)} />
            ) : (
              <Outlet context={{ workspace }} />
            )}
          </div>
          <footer className={styles.footer}>
            <div className={styles.footerRow}>
              <p>
                <Copyright />
              </p>
              <nav className={styles.footerLinks} aria-label={t('shell:footer.legal')}>
                {LEGAL_DOCS.map((doc) => (
                  <Link key={doc} to={`/legal/${doc}`}>
                    {t(`legal:docs.${doc}`)}
                  </Link>
                ))}
              </nav>
            </div>
          </footer>
        </main>
      </div>
      <LegalAcceptDialog />
      {['candidate', ...HIRING_ROLES].includes(workspaceId) && (
        <>
          <UpgradeDialog />
          {/* P11d-A6: the interview prompts of a stage move, outside the row that moved. */}
          {isHiring(workspaceId) && <InterviewMovePrompts />}
          <ProductTour workspace={workspace} />
        </>
      )}
    </>
  )
}
