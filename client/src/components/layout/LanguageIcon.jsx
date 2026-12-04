/**
 * The language switcher's own icon (owner 2026-12-04: the lucide globes looked generic, "design by you"): a speech
 * bubble saying "A" with a second speaker's bubble behind it. Drawn on the 24px grid with round strokes, so it works as
 * `<Icon as={LanguageIcon} />` beside the lucide icons. Kept this plain on purpose: a "文" in the back bubble turned
 * into a blot at 16px.
 */
export default function LanguageIcon({ size = 16, strokeWidth = 1.7, ...rest }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" {...rest}>
      {/* Back bubble, open where the front bubble covers it. */}
      <path d="M9.5 5.3a2.8 2.8 0 0 1 2.8-2.8h6.4a2.8 2.8 0 0 1 2.8 2.8v4.9a2.8 2.8 0 0 1-2.2 2.7" />
      {/* Front bubble with its tail. */}
      <path d="M5.7 7.5h8.1a3.2 3.2 0 0 1 3.2 3.2v5.1a3.2 3.2 0 0 1-3.2 3.2H8.6L5 21.8v-2.9a3.2 3.2 0 0 1-2.5-3.1v-5.1a3.2 3.2 0 0 1 3.2-3.2Z" />
      {/* A */}
      <path d="M7.2 16.2l2.55-5.8 2.55 5.8M8.05 14.3h3.4" />
    </svg>
  )
}
