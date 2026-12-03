import { searchText } from './skills.js'

/*
 * 2026-12-03: list searches run in Mongo (so a page is a skip/limit, not every row filtered in Node), with the same
 * accent- and case-insensitive match as searchText (§3.6): each Latin letter of the folded text matches all its
 * accented and capital forms ("jose" finds "José", "MULLER" finds "Müller").
 */
const VARIANTS = new Map()
for (let code = 0x41; code <= 0x24f; code++) {
  const char = String.fromCodePoint(code)
  const base = searchText(char)
  if (base.length === 1 && base >= 'a' && base <= 'z') VARIANTS.set(base, (VARIANTS.get(base) ?? '') + char)
}
const escape = (char) => char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A RegExp finding `q` anywhere in a field, accents and case ignored. */
export function foldedRegex(q) {
  return new RegExp([...searchText(q)].map((char) => (VARIANTS.has(char) ? `[${VARIANTS.get(char)}]` : escape(char))).join(''), 'i')
}
