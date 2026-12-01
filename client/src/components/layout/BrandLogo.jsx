import { useId, useMemo } from 'react'
import { BRAND } from '@/app/brand.js'
import logoUrl from '@/assets/images/logo.svg'
import logoSvg from '@/assets/images/logo.svg?raw'
import { scopeSvgIds } from '@/lib/svg.js'
import { cx } from '@/utils/cx.js'
import styles from './BrandLogo.module.css'

/* The logo's 173 shapes in file order, named so the intro can move each part: [part, count]. The stars run along their arc. */
const PARTS = [['jobs', 4], ['divider', 1], ['u', 2], ['bar', 3], ['star', 163]]
const TAGS = PARTS.flatMap(([part, count]) => Array.from({ length: count }, (_, i) => `data-part="${part}" style="--i:${i}"`))

/**
 * The final EU JOBS logo (owner's "FINAL LOGO EU 3.svg", 2026-12-01), inline so its parts can animate. `height` in px.
 * `motion`: "intro" builds the logo in on mount (public pages; remount it to replay) and shines on hover, "shine" only
 * sweeps a light across it on hover (app shell); both stay still under reduced motion.
 */
export default function BrandLogo({ height = 36, motion }) {
  const prefix = useId().replace(/:/g, '')
  const html = useMemo(() => {
    let index = 0
    return scopeSvgIds(logoSvg, prefix).replace(/<(path|rect|polygon) /g, (_, tag) => `<${tag} ${TAGS[index++]} `)
  }, [prefix])
  return (
    <span
      role="img"
      aria-label={BRAND.name}
      className={cx(styles.logo, motion && styles[motion])}
      style={{ height, '--logo-mask': `url("${logoUrl}")` }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
