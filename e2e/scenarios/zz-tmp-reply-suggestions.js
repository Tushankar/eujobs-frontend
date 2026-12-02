// TEMPORARY: the message thread's suggested replies (Plus) and the locked chip (Free), with the real OpenAI. Deleted after the run.
import { applyApi, completeCandidate } from '../lib/applicants.js'
import { signInWithForm } from '../lib/flows.js'
import { sendApi, startApi } from '../lib/messages.js'
import { login } from '../lib/recruiters.js'
import { api, TEST_PASSWORD } from '../lib/testApi.js'

export default {
  name: 'TMP Reply suggestions',
  viewports: ['D', 'M'],
  async run(ctx) {
    const sarahToken = await login(ctx.seedCredentials.email('sarah'), 'recruiter', ctx.seedCredentials.password)
    const plus = await completeCandidate('Suggest')
    const free = await completeCandidate('SuggestFree', { plus: false })
    const body = 'Hi, your profile stood out for a role we are hiring for. I’d like to learn more about your work. Would you be open to a short conversation?'
    const thread = (await startApi(sarahToken, { candidateId: plus.id, body })).body.conversation.id
    const freeThread = (await startApi(sarahToken, { candidateId: free.id, body })).body.conversation.id

    const handle = await ctx.newPage()
    const { page } = handle
    await signInWithForm(page, ctx.webUrl, '/sign-in', plus.email, TEST_PASSWORD)
    await page.goto(`${ctx.webUrl}/candidate/messages/${thread}`, { waitUntil: 'networkidle0' })
    await page.waitForSelector('[data-reply-suggestions] li button', { visible: true, timeout: 60_000 })
    const replies = await page.$$eval('[data-reply-suggestions] li button', (buttons) => buttons.map((button) => button.innerText))
    console.log('replies', JSON.stringify(replies))
    ctx.check(replies.length === 3 && replies.every((reply) => reply.length > 10 && !/\[|\]/.test(reply)), `three replies without placeholders (${replies.length})`)
    await ctx.screenshot(page, '0-suggestions')
    await page.click('[data-reply-suggestions] li:nth-child(2) button')
    await page.waitForFunction(() => document.querySelector('textarea').value.length > 0, { timeout: 5_000 })
    const value = await page.$eval('textarea', (field) => field.value)
    ctx.check(value.trim() === replies[1].trim(), 'a picked reply fills the message box')
    ctx.check(await page.$eval('textarea', (field) => field === document.activeElement), 'the message box gets the focus')
    await ctx.screenshot(page, '1-picked')
    await handle.checkOverflow()
    ctx.assertClean(handle.issues, 'reply suggestions')

    // 2026-12-02 compact layout: the recruiter side, with Draft with AI beside Send, in dark mode; design B side panel.
    const sarahJob = (await api('/recruiter/jobs', { token: sarahToken })).body.items.find((job) => job.status === 'published')
    await applyApi(plus.token, sarahJob.id)
    await sendApi(plus.token, thread, 'Thanks Sarah, yes I am open to a chat. What does the role involve and is it remote?')
    const rec = await ctx.newPage()
    await rec.page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }])
    await signInWithForm(rec.page, ctx.webUrl, '/recruiter/sign-in', ctx.seedCredentials.email('sarah'), ctx.seedCredentials.password)
    await rec.page.goto(`${ctx.webUrl}/recruiter/messages/${thread}`, { waitUntil: 'networkidle0' })
    await rec.page.waitForSelector('[data-reply-suggestions] li button', { visible: true, timeout: 60_000 })
    const layout = await rec.page.evaluate(() => {
      const section = document.querySelector('[data-reply-suggestions]')
      const cards = [...section.querySelectorAll('li button')]
      const draft = document.querySelector('[data-ai-message-draft]')
      const send = document.querySelector('footer form button[type="submit"]')
      const label = document.querySelector('footer form label')
      const list = document.querySelector('ol[aria-label]').parentElement
      return {
        cardTops: cards.map((card) => Math.round(card.getBoundingClientRect().top)),
        cardsFull: cards.every((card) => card.scrollHeight <= card.clientHeight + 1),
        draftRowWithSend: draft && send ? Math.abs(draft.getBoundingClientRect().top - send.getBoundingClientRect().top) < 8 : null,
        labelVisible: label ? label.getBoundingClientRect().width > 1 : null,
        sendInView: send.getBoundingClientRect().bottom <= window.innerHeight,
        listScrolls: getComputedStyle(list).overflowY === 'auto',
        atEnd: list.scrollHeight - list.scrollTop - list.clientHeight < 4,
        panel: Boolean(document.querySelector('[data-thread-context]')),
        panelText: document.querySelector('[data-thread-context]')?.innerText ?? '',
        headerActions: Boolean(document.querySelector('header [data-schedule-interview]')),
        panelActions: Boolean(document.querySelector('[data-thread-context] [data-schedule-interview]')),
      }
    })
    console.log('layout', JSON.stringify(layout))
    const phone = ctx.viewport === 'M'
    ctx.check(phone || new Set(layout.cardTops).size === 1, 'suggestions are three cards side by side')
    ctx.check(layout.cardsFull, 'each card shows the whole reply')
    ctx.check(layout.draftRowWithSend === true, 'Draft with AI sits on the Send row')
    ctx.check(layout.labelVisible === false, 'the Message label is for screen readers only')
    ctx.check(layout.sendInView && layout.listScrolls && layout.atEnd, 'the chat fits the screen, messages scroll inside, opened at the newest')
    if (phone) ctx.check(!layout.panel && layout.headerActions, 'phone: no side panel, actions stay in the header')
    else ctx.check(layout.panel && layout.panelActions && !layout.headerActions && layout.panelText.includes(sarahJob.title) && layout.panelText.includes('Product Designer'), 'desktop: side panel with the candidate, the application and the actions')
    await ctx.screenshot(rec.page, '3-recruiter-dark')
    await rec.page.click('[data-reply-suggestions] li:nth-child(1) button')
    await rec.page.waitForFunction(() => document.querySelector('footer textarea').value.length > 40, { timeout: 5_000 }).catch(() => {})
    ctx.check((await rec.page.$eval('footer textarea', (field) => field.value)).length > 40, 'a picked card puts the whole reply in the box')
    await ctx.screenshot(rec.page, '4-recruiter-picked')
    await rec.page.click('[data-reply-suggestions] [aria-label="Hide suggested replies"]')
    ctx.check(!(await rec.page.$('[data-reply-suggestions]')), 'close hides the suggestions')
    await rec.checkOverflow()
    ctx.assertClean(rec.issues, 'recruiter reply suggestions')

    // The candidate's panel (company + their application) on desktop; none on the phone. No Back link above the thread.
    await page.goto(`${ctx.webUrl}/candidate/messages/${thread}`, { waitUntil: 'networkidle0' })
    const candidateSide = await page.evaluate(() => ({ panel: document.querySelector('[data-thread-context]')?.innerText ?? null, back: [...document.querySelectorAll('main a')].some((a) => /back to messages/i.test(a.innerText)) }))
    console.log('candidate side', JSON.stringify(candidateSide))
    if (phone) ctx.check(candidateSide.panel === null, 'phone: no candidate panel')
    else ctx.check(candidateSide.panel?.includes(sarahJob.title) && /Your application/.test(candidateSide.panel), 'desktop: candidate panel with the company and the application')
    ctx.check(!candidateSide.back, 'no Back link above the thread')
    await ctx.screenshot(page, '5-candidate-panel')
    // A short window opens with the message box in view (2026-12-02).
    const size = page.viewport()
    await page.setViewport({ ...size, height: 600 })
    await page.goto(`${ctx.webUrl}/candidate/messages/${thread}`, { waitUntil: 'networkidle0' })
    await page.waitForSelector('footer textarea', { visible: true })
    const box = await page.$eval('footer textarea', (field) => { const r = field.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: innerHeight, scrolled: scrollY } })
    console.log('short window', JSON.stringify(box))
    ctx.check(box.top >= 0 && box.bottom <= box.height, 'short window: the message box is in view on open')
    await ctx.screenshot(page, '6-short-window')
    await page.setViewport(size)

    const freeHandle = await ctx.newPage()
    await signInWithForm(freeHandle.page, ctx.webUrl, '/sign-in', free.email, TEST_PASSWORD)
    await freeHandle.page.goto(`${ctx.webUrl}/candidate/messages/${freeThread}`, { waitUntil: 'networkidle0' })
    ctx.check(Boolean(await freeHandle.page.$('[data-upgrade-prompt]')) && !(await freeHandle.page.$('[data-reply-suggestions]')), 'Free candidate: the upgrade prompt, no suggestions requested')
    await ctx.screenshot(freeHandle.page, '2-free')
    ctx.assertClean(freeHandle.issues, 'reply suggestions free')
  },
}
