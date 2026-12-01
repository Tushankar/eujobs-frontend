import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Ellipsis, FileText, Upload } from 'lucide-react'
import { Dropdown, Icon, IconButton, Panel, Skeleton } from '@/components/ui'
import { useGetCvDownloadUrlMutation } from '@/features/candidate/cv/api.js'
import { useErrorText } from '@/lib/forms.js'
import { useFormat } from '@/lib/preferences.js'
import styles from './ResumeCard.module.css'

/**
 * "Your resume" on My profile (option B, owner 2026-12-01): the live CV as a list row (type · size · upload date) with a
 * menu to download it or manage versions, and a full-width "Update resume" footer. `loading` draws the skeleton row.
 */
export default function ResumeCard({ cv, loading = false }) {
  const { t } = useTranslation('profile')
  const format = useFormat()
  const errorText = useErrorText()
  const [getDownloadUrl] = useGetCvDownloadUrlMutation()
  const [error, setError] = useState('')

  async function download() {
    setError('')
    try {
      const { url } = await getDownloadUrl(cv.id).unwrap()
      window.location.assign(url)
    } catch (failure) {
      setError(errorText.code(failure))
    }
  }

  const type = cv?.originalName.includes('.') ? cv.originalName.split('.').pop().toUpperCase() : ''
  const meta = cv && [type, format.fileSize(cv.size), format.date(cv.createdAt)].filter(Boolean).join(' · ')

  return (
    <Panel padding={0} className={styles.card} aria-labelledby="resume-title">
      <div className={styles.head}>
        <h2 id="resume-title" className={styles.title}>
          {t('resume.title')}
        </h2>
        <p className={styles.subtitle}>{t('resume.subtitle')}</p>
      </div>

      <div className={styles.file} data-resume-file>
        <span className={styles.tile}>
          <Icon as={FileText} size={18} strokeWidth={1.8} />
        </span>
        <div className={styles.text}>
          {loading ? (
            <Skeleton width={140} />
          ) : (
            <>
              <span className={cv ? styles.name : styles.none} title={cv?.originalName}>{cv ? cv.originalName : t('resume.none')}</span>
              {meta && <span className={styles.meta}>{meta}</span>}
            </>
          )}
        </div>
        {cv && (
          <Dropdown panelClassName={styles.menuPanel} trigger={(props) => <IconButton icon={Ellipsis} className={styles.more} label={t('resume.more', { name: cv.originalName })} {...props} />}>
            {({ close }) => (
              <div className={styles.menu}>
                <button
                  type="button"
                  className={styles.menuItem}
                  onClick={() => {
                    close()
                    download()
                  }}
                >
                  {t('resume.download')}
                </button>
                <Link to="/candidate/cv-versions" className={styles.menuItem}>
                  {t('resume.manage')}
                </Link>
              </div>
            )}
          </Dropdown>
        )}
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      <Link to="/candidate/cv-versions" className={styles.footer}>
        <Icon as={Upload} size={14} />
        {t('resume.update')}
      </Link>
    </Panel>
  )
}
