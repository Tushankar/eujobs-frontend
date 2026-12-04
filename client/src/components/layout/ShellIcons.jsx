/*
 * The app shell's own icons (owner 2026-12-04: the lucide ones looked generic, "design by you"): language, location,
 * theme and notifications. One family: the 24px grid, round strokes, plain geometric shapes with one small accent each
 * (the "A", the pin's ground ring, the sun's dots, the moon's spark, the bell's brim). Each works as
 * `<Icon as={…} />` beside the lucide icons. Kept plain on purpose: finer detail turned into blots at 16px.
 */
function ShellIcon({ size = 16, strokeWidth = 1.7, children, ...rest }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" {...rest}>
      {children}
    </svg>
  )
}

/** A speech bubble saying "A" with a second speaker's bubble behind it. */
export function LanguageIcon(props) {
  return (
    <ShellIcon {...props}>
      <path d="M9.5 5.3a2.8 2.8 0 0 1 2.8-2.8h6.4a2.8 2.8 0 0 1 2.8 2.8v4.9a2.8 2.8 0 0 1-2.2 2.7" />
      <path d="M5.7 7.5h8.1a3.2 3.2 0 0 1 3.2 3.2v5.1a3.2 3.2 0 0 1-3.2 3.2H8.6L5 21.8v-2.9a3.2 3.2 0 0 1-2.5-3.1v-5.1a3.2 3.2 0 0 1 3.2-3.2Z" />
      <path d="M7.2 16.2l2.55-5.8 2.55 5.8M8.05 14.3h3.4" />
    </ShellIcon>
  )
}

/** A pin standing on the ground: the ring under it is the place it marks. */
export function LocationIcon(props) {
  return (
    <ShellIcon {...props}>
      <path d="M12 17.6s-5.8-4.7-5.8-9.3a5.8 5.8 0 0 1 11.6 0c0 4.6-5.8 9.3-5.8 9.3Z" />
      <circle cx="12" cy="8.3" r="2.1" />
      <path d="M8.2 16.9c-2.6.5-4.4 1.5-4.4 2.6 0 1.7 3.7 3 8.2 3s8.2-1.3 8.2-3c0-1.1-1.8-2.1-4.4-2.6" />
    </ShellIcon>
  )
}

/** Half a sun over the horizon: the morning greeting on the Overview. */
export function SunriseIcon(props) {
  return (
    <ShellIcon {...props}>
      <path d="M3 17.5h18M7.5 17.5a4.5 4.5 0 0 1 9 0M12 6.6v2.3M4.9 10.4l1.6 1.6M19.1 10.4l-1.6 1.6M8.5 21h7" />
    </ShellIcon>
  )
}

/** Four rays and four dots. */
export function SunIcon(props) {
  return (
    <ShellIcon {...props}>
      <circle cx="12" cy="12" r="3.9" />
      <path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M6.6 6.6h.01M17.4 6.6h.01M6.6 17.4h.01M17.4 17.4h.01" />
    </ShellIcon>
  )
}

/** A crescent with one spark. */
export function MoonIcon(props) {
  return (
    <ShellIcon {...props}>
      <path d="M20.3 14.2A8.6 8.6 0 1 1 9.8 3.7a6.7 6.7 0 0 0 10.5 10.5Z" />
      <path d="M17.8 3.4v4M15.8 5.4h4" />
    </ShellIcon>
  )
}

/** A plain three-point crown on its base line: the paid plan's mark under the user's name. */
export function CrownIcon(props) {
  return (
    <ShellIcon {...props}>
      <path d="M4 17.5 3 7.5l5 4L12 5l4 6.5 5-4-1 10Z" />
      <path d="M5 20.5h14" />
    </ShellIcon>
  )
}

/** A bell with a straight brim, its knob and its clapper. */
export function BellIcon(props) {
  return (
    <ShellIcon {...props}>
      <path d="M7.2 16.2v-5.6a4.8 4.8 0 0 1 9.6 0v5.6" />
      <path d="M4.6 16.4h14.8M12 2.8v2.4M10.4 19.6a1.7 1.7 0 0 0 3.2 0" />
    </ShellIcon>
  )
}
