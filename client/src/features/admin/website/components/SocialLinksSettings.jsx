import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Save } from 'lucide-react'
import { Button, Icon, TextField } from '@/components/ui'
import { serverFieldErrors, useErrorText } from '@/lib/forms.js'
import { useUpdateAdminSocialLinksMutation } from '../api.js'
import styles from './HomepageTab.module.css'

const isHttpsUrl = (value) => {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Website › Homepage › Social links (2026-12-02): the Facebook, YouTube, Instagram, X and LinkedIn pages whose logos
 * show under the hero buttons and in the footer. An empty link hides that logo. Shown in the Hero and Footer sections,
 * inside the Homepage form, so it saves with its own button like the EU banner.
 */
export default function SocialLinksSettings({ links, manage, onNotice }) {
  const { t } = useTranslation()
  const errorText = useErrorText()
  const [values, setValues] = useState(links)
  const [errors, setErrors] = useState({})
  const [update, { isLoading }] = useUpdateAdminSocialLinksMutation()
  const keys = Object.keys(links)
  const dirty = keys.some((key) => values[key].trim() !== links[key])

  async function save() {
    const body = Object.fromEntries(keys.map((key) => [key, values[key].trim()]))
    const invalid = Object.fromEntries(keys.filter((key) => body[key] && !isHttpsUrl(body[key])).map((key) => [key, { key: 'invalid' }]))
    setErrors(invalid)
    if (Object.keys(invalid).length) return
    try {
      setValues(await update(body).unwrap())
      onNotice(t('website:admin.homepage.social.saved'))
    } catch (failure) {
      const fields = serverFieldErrors(failure)
      if (Object.keys(fields).length) setErrors(fields)
      else onNotice(errorText.code(failure))
    }
  }

  return (
    <div className={styles.fieldBlock}>
      <div className={styles.fieldTop}>
        <span className={styles.fieldLabel}>{t('website:admin.homepage.social.title')}</span>
      </div>
      <p className={styles.socialHint}>{t('website:admin.homepage.social.hint')}</p>
      {keys.map((key) => (
        <TextField
          key={key}
          label={t(`landing:footer.${key}`)}
          className={styles.cmsField}
          name={`social-${key}`}
          type="url"
          inputMode="url"
          maxLength={500}
          placeholder="https://"
          value={values[key]}
          disabled={!manage}
          error={errorText.field('socialUrl', errors[key])}
          onChange={(event) => {
            const next = event.target.value
            setValues((prev) => ({ ...prev, [key]: next }))
            setErrors((prev) => ({ ...prev, [key]: undefined }))
          }}
        />
      ))}
      {manage && (
        <div>
          <Button type="button" variant="outline" size="sm" leftIcon={<Icon as={Save} size={14} />} loading={isLoading} disabled={!dirty} onClick={save}>
            {t('website:admin.homepage.social.save')}
          </Button>
        </div>
      )}
    </div>
  )
}
