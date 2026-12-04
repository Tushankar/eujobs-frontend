import { BriefcaseBusiness, Building2, ShieldCheck } from 'lucide-react'

/**
 * Portal tiles of the Authentication frames (labels: `auth:portals.<id>`). `path` is the same screen for that portal.
 * 2026-12-04: only the hiring sign-up has tiles (its two forms differ); candidates have their own pages, and
 * recruiters and agencies sign in on one form.
 */
export const HIRING_SIGN_UP_CHOICES = [
  { id: 'recruiter', icon: BriefcaseBusiness, path: '/recruiter/sign-up' },
  { id: 'agency', icon: Building2, path: '/agencies/signup' },
]

export const ADMIN_CHOICES = [{ id: 'admin', icon: ShieldCheck }]
