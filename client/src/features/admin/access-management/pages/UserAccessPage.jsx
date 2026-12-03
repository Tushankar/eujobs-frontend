import { useTranslation } from 'react-i18next'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Search } from 'lucide-react'
import { can } from '@/app/permissions.js'
import { WORKSPACES, workspacePath } from '@/app/workspaces.js'
import DataTable from '@/components/common/DataTable.jsx'
import EmptyState from '@/components/common/EmptyState.jsx'
import NoticeBanner from '@/components/common/NoticeBanner.jsx'
import Pagination from '@/components/common/Pagination.jsx'
import PillBadge from '@/components/common/PillBadge.jsx'
import { tableState } from '@/components/common/tableState.js'
import { Button } from '@/components/ui'
import { usePrefetchNextPage, useUrlPaging } from '@/lib/paging.js'
import { usePreferences } from '@/lib/preferences.js'
import { useUrlFilters } from '@/lib/useUrlFilters.js'
import { useGetAccessUserQuery, useGetAccessUsersQuery, useGetRolesQuery } from '../api.js'
import AccessToolbar from '../components/AccessToolbar.jsx'
import InviteDialog from '../components/InviteDialog.jsx'
import ManageAccessModal from '../components/ManageAccessModal.jsx'
import styles from './UserAccessPage.module.css'
import { useMarkSeen } from '@/features/notifications/api.js'

const admin = (to) => workspacePath(WORKSPACES.admin, to)
const STATUS_TONES = { active: 'success', invited: 'warning' }

/**
 * User access tab (/admin/access-management/users): admin staff only (M-154). "Manage access" (roles.assign) opens
 * /users/:userId, "Invite admin" (users.add) opens /users/invite. Owners cannot be changed (M-160).
 * 2026-12-03: the server searches and pages (search and page in the URL, kept by the dialogs); the dialog loads its
 * staff member on its own, so a link to someone on another page opens too. The role pickers get the active roles.
 */
export default function UserAccessPage() {
  const { t } = useTranslation(['access', 'enums'])
  const { me } = usePreferences()
  const { userId } = useParams()
  // P11b-Q10: opening this item marks its notifications read.
  useMarkSeen('admin', userId)
  const { pathname, search, state } = useLocation()
  const navigate = useNavigate()
  const urlFilters = useUrlFilters()
  const paging = useUrlPaging(urlFilters)
  const q = urlFilters.params.get('q') ?? ''
  const listQuery = { ...paging.args, ...(q && { q }) }
  const result = useGetAccessUsersQuery(listQuery)
  usePrefetchNextPage('getAccessUsers', listQuery, result.currentData)
  const { data, isSuccess, isLoading } = result
  const rows = data?.items ?? []
  const table = tableState(result, rows)
  // At most 100 active roles in the pickers (the page size cap); a workspace has a handful.
  const { data: roleOptions } = useGetRolesQuery({ status: 'active', page: 1, pageSize: 100 })
  const activeRoles = roleOptions?.items ?? []
  const canAssign = can(me, 'roles.assign')
  const inviting = pathname.endsWith('/users/invite') && can(me, 'users.add')

  const opened = Boolean(userId) && userId !== 'invite'
  const single = useGetAccessUserQuery(userId, { skip: !opened })
  const selected = opened ? (single.currentData ?? null) : null
  if (opened && (!canAssign || single.isError || selected?.isOwner)) return <Navigate to={{ pathname: admin('access-management/users'), search }} replace />

  const backToList = (notice) => navigate({ pathname: admin('access-management/users'), search }, notice ? { state: { notice } } : undefined)

  const columns = [
    {
      key: 'user',
      header: t('users.user'),
      width: 282,
      render: (user) => (
        <>
          <p className={styles.name}>{user.fullName}</p>
          <p className={styles.email}>{user.email}</p>
        </>
      ),
    },
    {
      key: 'status',
      header: t('users.status'),
      width: 142,
      skeleton: 'pill',
      render: (user) =>
        user.isOwner ? <PillBadge tone="info">{t('users.owner')}</PillBadge> : <PillBadge tone={STATUS_TONES[user.status]}>{t(`enums:userStatus.${user.status}`)}</PillBadge>,
    },
    { key: 'role', header: t('users.role'), width: 168, render: (user) => <span className={styles.role}>{user.isOwner ? t('users.owner') : (user.role?.name ?? t('users.noRole'))}</span> },
    { key: 'department', header: t('users.department'), width: 155, render: (user) => <span className={styles.muted}>{user.department || t('users.noDepartment')}</span> },
    {
      key: 'effective',
      header: t('users.effective'),
      width: 161,
      render: (user) => <span className={styles.muted}>{user.isOwner ? t('users.ownerAccess') : t('users.permissionCount', { count: user.permissions.length })}</span>,
    },
    {
      key: 'actions',
      header: <span className="sr-only">{t('users.manage')}</span>,
      render: (user) =>
        user.isOwner || !canAssign ? null : (
          <Button
            as={Link}
            to={{ pathname: admin(`access-management/users/${user.id}`), search }}
            variant="outline"
            aria-label={t(user.role ? 'users.manageLabel' : 'users.assignLabel', { name: user.fullName })}
          >
            {user.role ? t('users.manage') : t('users.assign')}
          </Button>
        ),
    },
  ]

  return (
    <>
      <AccessToolbar active="users" searchLabel={t('searchUsers')} query={urlFilters.search} onQueryChange={urlFilters.setSearch} />

      {state?.notice && <NoticeBanner>{state.notice}</NoticeBanner>}

      <div className={styles.results}>
        {isLoading || rows.length > 0 ? (
          <>
            <DataTable className={styles.table} loading={table.loading} busy={table.busy} columns={columns} rows={rows} getRowKey={(user) => user.id} caption={t('users.caption')} />
            {data && <Pagination {...paging.pager(data)} />}
          </>
        ) : (
          isSuccess && <EmptyState icon={Search} title={t('users.noUsers')} description={t('users.noUsersText')} />
        )}
      </div>

      {selected && <ManageAccessModal key={selected.id} user={selected} roles={activeRoles} onClose={() => backToList()} onDone={backToList} />}
      {inviting && <InviteDialog roles={activeRoles} onClose={() => backToList()} onInvited={(invited) => backToList(t('users.invited', { email: invited.email }))} />}
    </>
  )
}
