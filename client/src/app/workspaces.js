import aiNavIcon from '@/assets/icons/ai-nav.svg'
import { useAgencyActionsBadge } from '@/features/candidate/agencies/api.js'
import { useActiveApplicationsBadge } from '@/features/candidate/applications/api.js'
import { useUnreadMessagesBadge } from '@/features/messages/api.js'
import { useProfileCompletionBadge } from '@/features/candidate/profile/api.js'

/*
 * Per-role workspace configuration: sidebar navigation and header variant, as seen in the Figma
 * Overview frames for each role. Labels are `shell:nav.<key>` translations; identity comes from /me.
 * `to` is relative to the workspace basePath ('' = the overview/index route). `entitlement` marks a page that
 * shows a plan chip to candidates without it (M-118).
 * `vuesax` names the Figma "D S › Outlined" vuesax/linear icon of an item (assets/icons/nav, owner 2026-11-13);
 * `iconSrc` is the custom Figma AI glyph.
 * `group` (owner 2026-12-04) puts an item under a sidebar heading (`shell:navGroups.<group>`); items of a group sit
 * next to each other, and the first items have none.
 */
export const WORKSPACES = {
  candidate: {
    id: 'candidate',
    basePath: '/candidate',
    signInPath: '/sign-in',
    showLocation: true,
    profilePath: 'profile',
    // M-196: Free sees the Plus upsell; Plus with an incomplete profile is sent to the checklist.
    promo: { to: 'profile' },
    nav: [
      { key: 'overview', to: '', vuesax: 'element-3', end: true },
      { key: 'messages', to: 'messages', vuesax: 'messages-2', badge: { useText: useUnreadMessagesBadge } },
      { key: 'findJobs', group: 'jobs', to: 'jobs', vuesax: 'search-normal' },
      { key: 'applications', group: 'jobs', to: 'applications', vuesax: 'briefcase', badge: { useText: useActiveApplicationsBadge } },
      // 2026-11-20: placements, re-hire offers and the agencies whose books the candidate is on.
      { key: 'agencies', group: 'jobs', to: 'agencies', vuesax: 'buildings', badge: { useText: useAgencyActionsBadge } },
      { key: 'jobAlerts', group: 'jobs', to: 'job-alerts', vuesax: 'notification', entitlement: 'job_alerts' },
      { key: 'myProfile', group: 'profile', to: 'profile', vuesax: 'profile-circle', badge: { useText: useProfileCompletionBadge } },
      { key: 'cvVersions', group: 'profile', to: 'cv-versions', vuesax: 'document-text' },
      { key: 'verification', group: 'profile', to: 'verification', vuesax: 'shield-tick' },
      { key: 'aiInsights', group: 'grow', to: 'ai-insights', iconSrc: aiNavIcon, badge: { textKey: 'nav.aiBadge', tone: 'ai' }, entitlement: 'ai' },
      { key: 'learning', group: 'grow', to: 'learning', vuesax: 'teacher' },
    ],
  },
  recruiter: {
    id: 'recruiter',
    basePath: '/recruiter',
    signInPath: '/recruiter/sign-in',
    showLocation: true,
    profilePath: 'company',
    nav: [
      { key: 'overview', to: '', vuesax: 'element-3', end: true },
      { key: 'messages', to: 'messages', vuesax: 'messages-2', badge: { useText: useUnreadMessagesBadge } },
      { key: 'jobs', group: 'hiring', to: 'jobs', vuesax: 'briefcase' },
      { key: 'applications', group: 'hiring', to: 'applications', vuesax: 'document-text' },
      { key: 'hiringPipeline', group: 'hiring', to: 'hiring-pipeline', vuesax: 'kanban' },
      { key: 'findCandidates', group: 'talent', to: 'find-candidates', vuesax: 'user-search' },
      // §3.22: Shortlists need Recruiter Plus (`discovery`); without it the item shows the plan chip and the page the gate.
      { key: 'shortlists', group: 'talent', to: 'shortlists', vuesax: 'bookmark', entitlement: 'discovery' },
      { key: 'company', group: 'company', to: 'company', vuesax: 'buildings' },
      { key: 'recruiterLearning', group: 'company', to: 'learning', vuesax: 'teacher' },
    ],
  },
  // 2026-11-20: agencies have the recruiter workspace plus clients, talent on the books and placements.
  agency: {
    id: 'agency',
    basePath: '/agency',
    signInPath: '/agencies/login',
    showLocation: true,
    profilePath: 'company',
    nav: [
      { key: 'overview', to: '', vuesax: 'element-3', end: true },
      { key: 'messages', to: 'messages', vuesax: 'messages-2', badge: { useText: useUnreadMessagesBadge } },
      { key: 'jobs', group: 'hiring', to: 'jobs', vuesax: 'briefcase' },
      { key: 'applications', group: 'hiring', to: 'applications', vuesax: 'document-text' },
      { key: 'hiringPipeline', group: 'hiring', to: 'hiring-pipeline', vuesax: 'kanban' },
      { key: 'talent', group: 'talent', to: 'talent', vuesax: 'profile-2user' },
      { key: 'findCandidates', group: 'talent', to: 'find-candidates', vuesax: 'user-search' },
      { key: 'shortlists', group: 'talent', to: 'shortlists', vuesax: 'bookmark', entitlement: 'discovery' },
      { key: 'clients', group: 'business', to: 'clients', vuesax: 'buildings' },
      { key: 'placements', group: 'business', to: 'placements', vuesax: 'clock' },
      { key: 'agencyPage', group: 'business', to: 'company', vuesax: 'user-square' },
      { key: 'recruiterLearning', group: 'business', to: 'learning', vuesax: 'teacher' },
    ],
  },
  admin: {
    id: 'admin',
    basePath: '/admin',
    signInPath: '/admin/sign-in',
    // Admins have no country picker (M-138).
    showLocation: false,
    profilePath: 'settings',
    // `permission` opens the page (§3.13); without it the item is hidden and a direct URL shows the 403 page (M-155).
    nav: [
      // 2026-11-30: the Dashboard (it replaced the Overview)
      { key: 'dashboard', to: '', vuesax: 'element-3', end: true, permission: 'dashboard.view' },
      { key: 'candidates', group: 'people', to: 'candidates', vuesax: 'profile-2user', permission: 'users.view' },
      { key: 'recruiters', group: 'people', to: 'recruiters', vuesax: 'user-square', permission: 'users.view' },
      // 2026-11-20
      { key: 'agencies', group: 'people', to: 'agencies', vuesax: 'buildings', permission: 'users.view' },
      { key: 'accessManagement', group: 'people', to: 'access-management', vuesax: 'security-user', permission: 'roles.view' },
      { key: 'jobs', group: 'hiring', to: 'jobs', vuesax: 'briefcase', permission: 'jobs.view' },
      { key: 'applications', group: 'hiring', to: 'applications', vuesax: 'document-text', permission: 'candidates.view' },
      { key: 'recruitment', group: 'hiring', to: 'recruitment', vuesax: 'kanban', permission: 'candidates.view' },
      { key: 'moderation', group: 'hiring', to: 'moderation', vuesax: 'shield-tick', permission: 'moderation.manage' },
      { key: 'courses', group: 'platform', to: 'courses', vuesax: 'book', permission: 'learning.view' },
      { key: 'payments', group: 'platform', to: 'payments', vuesax: 'card', permission: 'finance.view' },
      { key: 'aiMatching', group: 'platform', to: 'ai-matching', iconSrc: aiNavIcon, permission: 'ai.view' },
      // 2026-11-13: the public website's blog and newsletter subscribers
      { key: 'website', group: 'platform', to: 'website', vuesax: 'global', permission: 'content.view' },
      { key: 'analytics', group: 'insights', to: 'analytics', vuesax: 'trend-up', permission: 'reports.view' },
      { key: 'reports', group: 'insights', to: 'reports', vuesax: 'chart', permission: 'reports.view' },
      { key: 'auditLogs', group: 'insights', to: 'audit-logs', vuesax: 'clock', permission: 'audit.view' },
    ],
  },
}

/** Absolute path for a nav item (or any workspace-relative `to`). */
export function workspacePath(workspace, to = '') {
  return to ? `${workspace.basePath}/${to}` : workspace.basePath
}
