import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, BriefcaseBusiness, ShieldCheck, UserRound } from 'lucide-react'
import { Button, Icon, PasswordField, TextField } from '@/components/ui'
import AuthLayout from '@/components/layout/AuthLayout.jsx'
import { errorCode } from '@/app/api.js'
import { BRAND } from '@/app/brand.js'
import { landingPath, signIn, SIGN_IN_PATH } from '@/app/session.js'
import { browserTimeZone, check, compact, serverFieldErrors, useErrorText } from '@/lib/forms.js'
import { useLoginMutation } from '../api.js'
import AuthIntro from '../components/AuthIntro.jsx'
import AuthSwitchPrompt from '../components/AuthSwitchPrompt.jsx'
import FormAlert from '../components/FormAlert.jsx'
import LoginVerification from '../components/LoginVerification.jsx'
import PortalSwitch from '../components/PortalSwitch.jsx'
import ResendVerification from '../components/ResendVerification.jsx'
import WorkspacePicker from '../components/WorkspacePicker.jsx'
import { ADMIN_CHOICES, HIRING_SIGN_IN_CHOICES } from '../data/workspaceChoices.js'
import { useFormState } from '../utils/useFormState.js'
import styles from './SignInPage.module.css'

/** The hiring sign-in (owner 2026-12-04): Recruiter | Agency tiles, and a row to the job seekers' sign-in. */
const HIRING = { audience: 'hiring', choices: HIRING_SIGN_IN_CHOICES, emailLabel: 'workEmail', other: { to: '/sign-in', icon: UserRound, key: 'toCandidate' } }

/** Per portal: who it is for, its tiles, the sign-up link, the row to the other side's sign-in and the hero variant. */
const PORTALS = {
  candidate: { audience: 'candidate', signUpPath: '/sign-up', other: { to: '/recruiter/sign-in', icon: BriefcaseBusiness, key: 'toHiring' } },
  recruiter: { ...HIRING, signUpPath: '/recruiter/sign-up' },
  // 2026-11-20: agencies sign in only here (/agencies/login).
  agency: { ...HIRING, signUpPath: '/agencies/signup' },
  admin: { choices: ADMIN_CHOICES, hero: { brand: true } },
}

/**
 * Sign-in for a portal (M-005, owner 2026-12-04): job seekers on their own page without tiles; recruiters and agencies
 * on the hiring page, each under their own tile; admins on theirs. An account signs in only on its own page or tile;
 * the wrong one fails like a wrong password.
 */
export default function SignInPage({ workspace = 'candidate' }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const portal = PORTALS[workspace]
  const errorText = useErrorText()
  const { values, errors, setErrors, field } = useFormState({ email: '', password: '' })
  const [login, { isLoading }] = useLoginMutation()
  const [failure, setFailure] = useState(null)
  // 2026-11-18: a correct password on an unrecognised browser (or any admin sign-in) asks for a second step.
  const [verification, setVerification] = useState(null)

  async function finish({ token, me }) {
    await signIn(token, me)
    navigate(landingPath(me, searchParams.get('next')), { replace: true })
  }

  async function submit() {
    setFailure(null)
    try {
      const result = await login({ ...values, portal: workspace, timezone: browserTimeZone() }).unwrap()
      if (result.verification) setVerification(result.verification)
      else await finish(result)
    } catch (error) {
      setErrors(serverFieldErrors(error))
      setFailure(error)
    }
  }

  function handleSubmit(event) {
    event.preventDefault()
    const nextErrors = compact({ email: check.email(values.email), password: check.required(values.password) })
    setErrors(nextErrors)
    setFailure(null)
    if (Object.keys(nextErrors).length === 0) submit()
  }

  const failureCode = failure && errorCode(failure)

  if (verification) {
    return (
      <AuthLayout hero={portal.hero} showLogo={workspace !== 'admin'} logoTo={SIGN_IN_PATH[workspace]}>
        <LoginVerification
          verification={verification}
          onDone={finish}
          onBack={() => {
            setVerification(null)
            setFailure(null)
          }}
        />
      </AuthLayout>
    )
  }

  return (
    <AuthLayout hero={portal.hero} showLogo={workspace !== 'admin'} logoTo={SIGN_IN_PATH[workspace]}>
      <AuthIntro
        eyebrow={portal.audience && t(`auth:audience.${portal.audience}`)}
        title={t('auth:signIn.title')}
        lead={portal.audience && t(`auth:signIn.lead.${portal.audience}`)}
      />
      {portal.choices && <WorkspacePicker choices={portal.choices} activeId={workspace} helper={t(`auth:signIn.helper.${workspace}`)} />}

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        {failureCode === 'EMAIL_UNVERIFIED' && (
          <FormAlert>
            <span>{t('auth:signIn.unverified', { email: values.email })}</span>
            <ResendVerification email={values.email} />
          </FormAlert>
        )}
        {failureCode && failureCode !== 'EMAIL_UNVERIFIED' && failureCode !== 'VALIDATION_FAILED' && <FormAlert title={t('auth:signIn.failedTitle')}>{errorText.code(failure)}</FormAlert>}
        <TextField
          label={t(`auth:fields.${portal.emailLabel ?? 'email'}`)}
          name="email"
          type="email"
          autoComplete="email"
          placeholder={t(`auth:fields.emailPlaceholder.${workspace}`)}
          value={values.email}
          onChange={field('email')}
          error={errorText.field('email', errors.email)}
        />
        <PasswordField
          label={t('auth:fields.password')}
          name="password"
          autoComplete="current-password"
          placeholder={t('auth:fields.passwordPlaceholder')}
          value={values.password}
          onChange={field('password')}
          error={errorText.field('password', errors.password)}
        />
        <Link to="/forgot-password" className={styles.forgot}>
          {t('auth:signIn.forgot')}
        </Link>
        {workspace === 'admin' && (
          <p className={styles.notice}>
            <Icon as={ShieldCheck} size={16} className={styles.noticeIcon} />
            {t('auth:signIn.adminNotice')}
          </p>
        )}
        <Button type="submit" fullWidth loading={isLoading} rightIcon={<Icon as={ArrowRight} size={14} />}>
          {isLoading ? t('auth:signIn.submitting') : t('auth:signIn.submit')}
        </Button>
      </form>

      {portal.signUpPath && (
        <AuthSwitchPrompt linkTo={portal.signUpPath} linkLabel={t('auth:signIn.signUpLink')}>
          {t('auth:signIn.newHere', { brand: BRAND.name })}
        </AuthSwitchPrompt>
      )}
      {portal.other && (
        <PortalSwitch to={portal.other.to} icon={portal.other.icon} title={t(`auth:switch.${portal.other.key}.title`)} text={t(`auth:switch.${portal.other.key}.signIn`)} />
      )}
    </AuthLayout>
  )
}
