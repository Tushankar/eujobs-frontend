import { hiringPath } from '@/app/roles.js'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { Avatar, CompanyLogo, Icon } from '@/components/ui'
import { RecruiterThreadActions } from '@/features/interviews/components/ThreadCards.jsx'
import { useFormat } from '@/lib/preferences.js'
import styles from './ThreadContext.module.css'

const SKILLS_SHOWN = 8

/** One application: the job (a link for the candidate), then label/value rows. */
function ApplicationRows({ applications, title, jobPath, rows }) {
  return (
    <section className={styles.card}>
      <h2 className={styles.title}>{title}</h2>
      <ul className={styles.applications}>
        {applications.map((application) => (
          <li key={application.id} className={styles.application}>
            {jobPath ? (
              <Link to={jobPath(application)} className={styles.jobLink}>
                {application.job.title}
              </Link>
            ) : (
              <p className={styles.job}>{application.job.title}</p>
            )}
            <dl className={styles.rows}>
              {rows(application)
                .filter(([, value]) => value)
                .map(([label, value]) => (
                  <div key={label} className={styles.row}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
            </dl>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The candidate's panel (owner 2026-12-02): the company and their applications to it, each linking to the job. */
function CandidateContext({ context }) {
  const { t } = useTranslation()
  const format = useFormat()
  const { company, applications } = context
  const facts = company ? [company.industry, company.size && t(`enums:companySize.${company.size}`)].filter(Boolean).join(' · ') : ''
  return (
    <aside className={`${styles.root} sticky-side`} aria-label={t('messages:context.companyLabel')} data-thread-context>
      {company && (
        <section className={styles.card}>
          <div className={styles.person}>
            <CompanyLogo name={company.name} id={company.id} src={company.logoUrl ?? undefined} size={48} />
            <div className={styles.personText}>
              <p className={styles.name}>{company.name}</p>
              {facts && <p className={styles.muted}>{facts}</p>}
              {company.location && <p className={styles.muted}>{t('common:city.value', { city: company.location.city, country: format.country(company.location.countryCode) })}</p>}
            </div>
          </div>
          {company.website && (
            <a href={company.website} target="_blank" rel="noopener noreferrer" className={styles.profile}>
              {t('messages:context.website')}
              <Icon as={ArrowUpRight} size={14} />
            </a>
          )}
        </section>
      )}
      {applications.length > 0 && (
        <ApplicationRows
          applications={applications}
          title={t('messages:context.yourApplications', { count: applications.length })}
          jobPath={(application) => `/candidate/jobs/${application.job.id}`}
          rows={(application) => [
            [t('messages:context.status'), t(`enums:applicationStatus.${application.status}`)],
            [t('messages:context.applied'), format.date(application.appliedAt)],
          ]}
        />
      )}
    </aside>
  )
}

/** The recruiter's panel: who the candidate is, their open applications with the stage, and the thread actions. */
function RecruiterContext({ context, activeApplications, closed }) {
  const { t } = useTranslation()
  const format = useFormat()
  const { candidate, applications } = context
  const extraSkills = (candidate?.skills.length ?? 0) - SKILLS_SHOWN
  return (
    <aside className={`${styles.root} sticky-side`} aria-label={t('messages:context.label')} data-thread-context>
      {candidate && (
        <section className={styles.card}>
          <div className={styles.person}>
            <Avatar name={candidate.fullName} src={candidate.photoUrl ?? undefined} size={48} />
            <div className={styles.personText}>
              <p className={styles.name}>{candidate.fullName}</p>
              {candidate.headline && <p className={styles.muted}>{candidate.headline}</p>}
              {candidate.location && <p className={styles.muted}>{t('common:city.value', { city: candidate.location.city, country: format.country(candidate.location.countryCode) })}</p>}
            </div>
          </div>
          {candidate.skills.length > 0 && (
            <ul className={styles.skills} aria-label={t('messages:context.skills')}>
              {candidate.skills.slice(0, SKILLS_SHOWN).map((skill) => (
                <li key={skill} className={styles.skill}>
                  {skill}
                </li>
              ))}
              {extraSkills > 0 && <li className={styles.skillMore}>{t('messages:context.moreSkills', { count: extraSkills })}</li>}
            </ul>
          )}
          <Link to={hiringPath(`find-candidates/${candidate.id}`)} className={styles.profile}>
            {t('messages:context.profile')}
          </Link>
        </section>
      )}

      {applications.length > 0 && (
        <ApplicationRows
          applications={applications}
          title={t('messages:context.applications', { count: applications.length })}
          rows={(application) => [
            [t('messages:context.stage'), application.stage],
            [t('messages:context.applied'), format.date(application.appliedAt)],
          ]}
        />
      )}

      {!closed && activeApplications?.length > 0 && (
        <section className={styles.card}>
          <RecruiterThreadActions applications={activeApplications} className={styles.actions} />
        </section>
      )}
    </aside>
  )
}

/**
 * The panel beside a thread on wide screens (owner 2026-12-02, design B): the recruiter's or the candidate's, by the
 * shape of `context` (it comes with the thread).
 */
export default function ThreadContext({ context, activeApplications, closed }) {
  return 'candidate' in context ? <RecruiterContext context={context} activeApplications={activeApplications} closed={closed} /> : <CandidateContext context={context} />
}
