import { bodyText, fill, submitSignIn, waitForPath } from '../lib/flows.js'
import { approvedRecruiter } from '../lib/recruiters.js'
import { TEST_PASSWORD } from '../lib/testApi.js'

async function attempt(ctx, path, email, password = ctx.seedCredentials.password) {
  const handle = await ctx.newPage()
  handle.allow(401, '/api/v1/auth/login')
  const { page } = handle
  await page.goto(`${ctx.webUrl}${path}`, { waitUntil: 'networkidle0' })
  await fill(page, 'input[name="email"]', email)
  await fill(page, 'input[name="password"]', password)
  await submitSignIn(page, email)
  return handle
}

/**
 * P2-05 (M-005, owner 2026-12-04): separate sign-ins. Job seekers sign in only on /sign-in (no tiles), recruiters and
 * agencies only on the hiring page under their own tile (Recruiter | Agency), admins only on theirs; the wrong page
 * or tile fails like a wrong password and never names the account type. The header's Login opens a menu with the two
 * pages.
 */
export default {
  name: 'P2-05 Wrong portal',
  viewports: ['D', 'M'],
  async run(ctx) {
    const emma = ctx.seedCredentials.email('emma')
    const recruiter = await approvedRecruiter('P0205R')

    // 1. The header's Login menu leads to each page; each page links to the other and has no workspace tiles.
    const menu = await ctx.newPage()
    await menu.page.goto(`${ctx.webUrl}/`, { waitUntil: 'networkidle0' })
    await menu.page.click('header [data-login-menu]')
    await menu.page.waitForSelector('[role="menu"] [data-login-choice]')
    const rows = await menu.page.$$eval('[role="menu"] [data-login-choice]', (links) => links.map((link) => [link.dataset.loginChoice, link.getAttribute('href')]))
    ctx.check(rows.join(';') === 'candidate,/sign-in;hiring,/recruiter/sign-in', `the Login menu lists both sign-ins (${rows.join('; ')})`)
    await menu.checkOverflow()
    await ctx.screenshot(menu.page, '1-login-menu')
    await menu.page.keyboard.press('Escape')
    await menu.page.waitForFunction(() => !document.querySelector('[role="menu"] [data-login-choice]'))
    await menu.page.click('header [data-login-menu]')
    await menu.page.click('[data-login-choice="hiring"]')
    await waitForPath(menu.page, '/recruiter/sign-in')
    await menu.page.waitForSelector('input[name="email"]')
    const tiles = () => menu.page.$$eval('[role="radiogroup"] [role="radio"]', (els) => els.map((el) => `${el.textContent.trim()}${el.getAttribute('aria-checked') === 'true' ? '*' : ''}`).join())
    ctx.check((await tiles()) === 'Recruiter*,Agency', `the hiring sign-in offers Recruiter and Agency (${await tiles()})`)
    ctx.check((await bodyText(menu.page)).toUpperCase().includes('FOR RECRUITERS AND AGENCIES'), 'the hiring sign-in says who it is for')
    await menu.checkOverflow()
    await ctx.screenshot(menu.page, '2-hiring-sign-in')
    await menu.page.click('[role="radiogroup"] [role="radio"]:last-child')
    await waitForPath(menu.page, '/agencies/login')
    await menu.page.waitForFunction(() => document.querySelector('[role="radio"]:last-child')?.getAttribute('aria-checked') === 'true')
    ctx.check((await tiles()) === 'Recruiter,Agency*', `the Agency tile opens the agency sign-in (${await tiles()})`)
    await ctx.screenshot(menu.page, '2b-agency-tile')
    // A click during the page flip is swallowed by the transition layer, so let it end first.
    await new Promise((resolve) => setTimeout(resolve, 700))
    await menu.page.click('[data-portal-switch]')
    await waitForPath(menu.page, '/sign-in')
    // The page flips to the candidate sign-in, which says who it is for.
    await menu.page.waitForFunction(() => document.body.innerText.toUpperCase().includes('FOR JOB SEEKERS'), { timeout: 10_000 })
    ctx.check(!(await menu.page.$('[role="radiogroup"]')), 'the candidate sign-in has no workspace tiles')
    await menu.checkOverflow()
    await ctx.screenshot(menu.page, '3-candidate-sign-in')
    ctx.assertClean(menu.issues, 'login menu and pages')

    // 2. The wrong page answers like a wrong password and stays put.
    for (const [name, path, email, password] of [
      ['4-candidate-on-recruiter-tile', '/recruiter/sign-in', emma],
      ['5-candidate-on-agency-tile', '/agencies/login', emma],
      ['5b-recruiter-on-agency-tile', '/agencies/login', recruiter.email, TEST_PASSWORD],
      ['6-recruiter-on-candidate-page', '/sign-in', recruiter.email, TEST_PASSWORD],
      ['7-candidate-on-admin-page', '/admin/sign-in', emma],
      ['8-owner-on-candidate-page', '/sign-in', ctx.seedCredentials.email(null)],
    ]) {
      const handle = await attempt(ctx, path, email, password)
      await handle.page.waitForFunction(() => document.body.innerText.includes('The email address or password is not right.'))
      ctx.check(new URL(handle.page.url()).pathname === path, `${name}: stays on ${path}`)
      const alert = await handle.page.$eval('[role="alert"]', (element) => element.innerText)
      ctx.check(!/account|Sign in as|candidate|recruiter|agency|admin/i.test(alert), `${name}: the message does not name the account type (${alert})`)
      await ctx.screenshot(handle.page, name)
      ctx.assertClean(handle.issues, name)
    }

    // 3. The right page opens each account's own workspace.
    const hiring = await attempt(ctx, '/recruiter/sign-in', recruiter.email, TEST_PASSWORD)
    await waitForPath(hiring.page, '/recruiter')
    ctx.assertClean(hiring.issues, 'recruiter signs in')
    const candidate = await attempt(ctx, '/sign-in', emma)
    await waitForPath(candidate.page, '/candidate')
    ctx.assertClean(candidate.issues, 'candidate signs in')
  },
}
