import { hiringPath } from '@/app/roles.js'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Avatar } from '@/components/ui'
import { RecruiterThreadActions } from '@/features/interviews/components/ThreadCards.jsx'
import { useFormat } from '@/lib/preferences.js'
import styles from './ThreadContext.module.css'

const SKILLS_SHOWN = 8

/**
 * The recruiter's panel beside a thread (owner 2026-12-02, design B): who the candidate is, their open applications
 * to the company with the stage, and Schedule interview / Request documents. `context` comes with the thread.
 */
export default function ThreadContext({ context, activeApplications, closed }) {
  const { t } = useTranslation()
  const format = useFormat()
  const { candidate, applications } = context
  const extraSkills = (candidate?.skills.length ?? 0) - SKILLS_SHOWN
  return (
    <aside className={styles.root} aria-label={t('messages:context.label')} data-thread-context>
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
        <section className={styles.card}>
          <h2 className={styles.title}>{t('messages:context.applications', { count: applications.length })}</h2>
          <ul className={styles.applications}>
            {applications.map((application) => (
              <li key={application.id} className={styles.application}>
                <p className={styles.job}>{application.job.title}</p>
                <dl className={styles.rows}>
                  {application.stage && (
                    <div className={styles.row}>
                      <dt>{t('messages:context.stage')}</dt>
                      <dd>{application.stage}</dd>
                    </div>
                  )}
                  <div className={styles.row}>
                    <dt>{t('messages:context.applied')}</dt>
                    <dd>{format.date(application.appliedAt)}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!closed && activeApplications?.length > 0 && (
        <section className={styles.card}>
          <RecruiterThreadActions applications={activeApplications} className={styles.actions} />
        </section>
      )}
    </aside>
  )
}
