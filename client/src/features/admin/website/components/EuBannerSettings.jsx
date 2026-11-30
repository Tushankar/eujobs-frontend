import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Save } from 'lucide-react'
import { Button, Icon, Switch, TextField } from '@/components/ui'
import { serverFieldErrors, useErrorText } from '@/lib/forms.js'
import { useUpdateAdminEuBannerMutation } from '../api.js'
import styles from './HomepageTab.module.css'

const isHttpsUrl = (value) => {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Website › Homepage › EU banner (2026-11-30): shows or hides the EU flag band under the public nav and sets where it
 * links (an outside https site, EU Careers by default). Its words are the CMS fields beside it. Not a form of its own:
 * it sits inside the Homepage form, so it saves with its own button.
 */
export default function EuBannerSettings({ settings, manage, onNotice }) {
  const { t } = useTranslation()
  const errorText = useErrorText()
  const [enabled, setEnabled] = useState(settings.enabled)
  const [url, setUrl] = useState(settings.url)
  const [error, setError] = useState(null)
  const [update, { isLoading }] = useUpdateAdminEuBannerMutation()
  const dirty = enabled !== settings.enabled || url.trim() !== settings.url

  async function save() {
    if (!isHttpsUrl(url.trim())) return setError({ key: 'invalid' })
    setError(null)
    try {
      const saved = await update({ enabled, url: url.trim() }).unwrap()
      setUrl(saved.url)
      onNotice(t('website:admin.homepage.euBanner.saved'))
    } catch (failure) {
      const fields = serverFieldErrors(failure)
      if (fields.url) setError(fields.url)
      else onNotice(errorText.code(failure))
    }
  }

  return (
    <div className={styles.fieldBlock}>
      <div className={styles.fieldTop}>
        <span className={styles.fieldLabel}>
          {t('website:admin.homepage.euBanner.enabled')}
        </span>
        <Switch checked={enabled} onChange={setEnabled} label={t('website:admin.homepage.euBanner.enabled')} disabled={!manage} />
      </div>
      <TextField
        label={t('website:admin.homepage.euBanner.url')}
        hint={t('website:admin.homepage.euBanner.urlHint')}
        className={styles.cmsField}
        name="eu-banner-url"
        type="url"
        inputMode="url"
        maxLength={500}
        value={url}
        disabled={!manage}
        error={errorText.field('euBannerUrl', error)}
        onChange={(event) => {
          setUrl(event.target.value)
          setError(null)
        }}
      />
      {manage && (
        <div>
          <Button type="button" variant="outline" size="sm" leftIcon={<Icon as={Save} size={14} />} loading={isLoading} disabled={!dirty} onClick={save}>
            {t('website:admin.homepage.euBanner.save')}
          </Button>
        </div>
      )}
    </div>
  )
}
