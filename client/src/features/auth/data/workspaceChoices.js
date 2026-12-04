import { BriefcaseBusiness, Building2, ShieldCheck } from 'lucide-react'

/**
 * Portal tiles of the Authentication frames (labels: `auth:portals.<id>`). `path` is the same screen for that portal.
 * 2026-12-04: job seekers have their own pages without tiles; the hiring pages offer Recruiter | Agency.
 */
export const HIRING_SIGN_IN_CHOICES = [
  { id: 'recruiter', icon: BriefcaseBusiness, path: '/recruiter/sign-in' },
  { id: 'agency', icon: Building2, path: '/agencies/login' },
]

export const HIRING_SIGN_UP_CHOICES = [
  { id: 'recruiter', icon: BriefcaseBusiness, path: '/recruiter/sign-up' },
  { id: 'agency', icon: Building2, path: '/agencies/signup' },
]

export const ADMIN_CHOICES = [{ id: 'admin', icon: ShieldCheck }]
