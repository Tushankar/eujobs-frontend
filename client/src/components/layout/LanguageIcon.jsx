/**
 * The language switcher's own icon (owner 2026-12-04: the lucide globes looked generic, "design by you"): two speech
 * bubbles, the front one saying a Latin "A", the one behind it a "文". Drawn on the 24px grid with round strokes, so it
 * works as `<Icon as={LanguageIcon} />` beside the lucide icons.
 */
export default function LanguageIcon({ size = 16, strokeWidth = 1.7, ...rest }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" {...rest}>
      {/* Back bubble, open where the front bubble covers it. */}
      <path d="M9.5 6.6V5.5a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3h-1.3" />
      {/* 文 */}
      <path d="M13.4 5.9h5.2M16 4.5v1.4M17.7 5.9c-.5 1.8-1.6 3.1-3.1 3.8M15.2 7.8c.7.9 1.7 1.5 2.9 1.9" />
      {/* Front bubble with its tail. */}
      <path d="M5.5 9h6a3 3 0 0 1 3 3v3.5a3 3 0 0 1-3 3H8l-3.5 3v-3.2a3 3 0 0 1-2-2.8V12a3 3 0 0 1 3-3Z" />
      {/* A */}
      <path d="M6.3 16l2.2-4.8 2.2 4.8M7.1 14.4h2.8" />
    </svg>
  )
}
