import { lazyPage } from '@/app/lazyPage.js'

/* 2026-11-30: the admin's first page is the Dashboard (it replaced the Overview). */
export default [{ index: true, lazy: lazyPage(() => import('./pages/DashboardPage.jsx')) }]
