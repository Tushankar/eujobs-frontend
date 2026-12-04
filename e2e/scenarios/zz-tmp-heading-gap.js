import { ROUTES } from '../routes.js'
import { signInWithForm } from '../lib/flows.js'

/*
 * Temporary (owner 2026-12-04, compact page heading): on every route without a placeholder, where the shared page
 * heading sits, how tall it is and how far below it the first painted content starts. Prints one line per route.
 */
const GROUPS = {
  candidate: { signIn: '/sign-in', account: 'alex' },
  recruiter: { signIn: '/recruiter/sign-in', account: 'sarah' },
  admin: { signIn: '/admin/sign-in', account: null },
}

const measure = () => {
  const heading = document.querySelector('[data-page-title]')
  if (!heading) return null
  const box = heading.getBoundingClientRect()
  const header = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0
  const paints = (element) => {
    const style = getComputedStyle(element)
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return false
    if (['IMG', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'CANVAS', 'svg'].includes(element.tagName)) return true
    if ([...element.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())) return true
    return parseFloat(style.borderTopWidth) > 0 || !['rgba(0, 0, 0, 0)', 'transparent'].includes(style.backgroundColor)
  }
  let next = null
  for (const element of document.querySelectorAll('main *')) {
    if (heading.contains(element) || element.contains(heading)) continue
    if (!(heading.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING)) continue
    if (element.closest('footer')) continue
    const rect = element.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1 || rect.top < box.bottom - 1 || !paints(element)) continue
    if (!next || rect.top < next.top) next = { top: rect.top, what: `${element.tagName.toLowerCase()}.${String(element.className?.baseVal ?? element.className).split(' ')[0].slice(0, 40)}` }
  }
  // Whatever sits between the top bar and the heading (a banner, a back link).
  const above = [...document.querySelectorAll('main *')]
    .filter((element) => !element.contains(heading) && element.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING && element.getBoundingClientRect().height > 0 && element.getBoundingClientRect().bottom <= box.top + 1)
    .slice(0, 2)
    .map((element) => `${element.tagName.toLowerCase()}.${String(element.className).split(' ')[0].slice(0, 30)} h${Math.round(element.getBoundingClientRect().height)} "${element.innerText?.slice(0, 50).replace(/\n/g, ' ')}"`)
  return {
    above,
    top: Math.round(box.top - header),
    height: Math.round(box.height),
    gap: next ? Math.round(next.top - box.bottom) : null,
    start: next ? Math.round(next.top - header) : null,
    next: next?.what ?? '-',
    title: heading.querySelector('h1')?.innerText.slice(0, 40),
  }
}

export default {
  name: 'TMP heading gap',
  viewports: ['D'],
  async run(ctx) {
    const lines = []
    for (const [group, login] of Object.entries(GROUPS)) {
      const handle = await ctx.newPage()
      await signInWithForm(handle.page, ctx.webUrl, login.signIn, ctx.seedCredentials.email(login.account), ctx.seedCredentials.password)
      for (const path of ROUTES[group].filter((route) => !route.includes(':'))) {
        await handle.page.goto(`${ctx.webUrl}${path}`, { waitUntil: 'networkidle0' })
        await new Promise((resolve) => setTimeout(resolve, 1200))
        const result = await handle.page.evaluate(measure)
        lines.push(result ? `${path.padEnd(44)} top ${String(result.top).padStart(3)}  h ${String(result.height).padStart(3)}  gap ${String(result.gap).padStart(4)}  start ${String(result.start).padStart(4)}  ${result.next}  «${result.title}»${result.above.length ? `  ABOVE: ${result.above.join(' | ')}` : ''}` : `${path.padEnd(44)} (no shared heading)`)
        if (['/admin/jobs', '/candidate/jobs', '/candidate/messages', '/candidate/verification', '/candidate/applications', '/admin/access-management'].includes(path)) await ctx.screenshot(handle.page, path.slice(1).replace(/\//g, '-'))
      }
    }
    console.log(`\nHEADING GAPS\n${lines.join('\n')}\n`)
    ctx.check(true, 'measured')
  },
}
