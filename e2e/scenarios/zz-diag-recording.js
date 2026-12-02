import { openPage } from '../lib/browser.js'
import { seedCredentials } from '../lib/env.js'
import { responseTo, signInWithForm } from '../lib/flows.js'
import { EMMA, joinNow, mediaBrowser, SARAH, seededPair, startIn, waitForCall } from '../lib/interviews.js'

/*
 * Temporary diagnostic (2026-12-02): with cameras off, does the recruiter's browser get the candidate's voice into
 * Web Audio (what the AI-notes recorder mixes)? Measures the peak level of the remote audio over a few seconds, both
 * from the connection's statistics and through a Web Audio analyser.
 */
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export default {
  name: 'Diag recording remote audio',
  viewports: ['D'],
  async run(ctx) {
    const pair = await seededPair()
    const browsers = await Promise.all([mediaBrowser('demo-recruiter.wav'), mediaBrowser('demo-candidate.wav')])
    try {
      const [sarah, emma] = (await Promise.all(browsers.map((browser) => openPage(browser.defaultBrowserContext(), 'D')))).map((handle) => handle.page)
      for (const page of [sarah, emma]) {
        page.on('dialog', (dialog) => dialog.accept())
        await page.evaluateOnNewDocument(() => localStorage.setItem('eujobs.call.devices', JSON.stringify({ audio: true, video: false })))
      }
      await signInWithForm(sarah, ctx.webUrl, '/recruiter/sign-in', SARAH(), seedCredentials.password)
      await signInWithForm(emma, ctx.webUrl, '/sign-in', EMMA(), seedCredentials.password)
      await sarah.goto(`${ctx.webUrl}/recruiter/messages/${pair.threadId}`, { waitUntil: 'networkidle0' })
      await sarah.click('[data-schedule-interview]')
      await sarah.waitForSelector('[role="dialog"] [data-slot-row="2"]')
      const sent = responseTo(sarah, '/api/v1/interviews', 'POST')
      await sarah.click('[data-offer-submit]')
      const offered = await (await sent).json()
      await emma.goto(`${ctx.webUrl}/candidate/messages/${pair.threadId}`, { waitUntil: 'networkidle0' })
      const card = `[data-interview-card="${offered.id}"]`
      await emma.waitForSelector(`${card} [data-slot]`)
      await emma.click(`${card} [data-slot]`)
      await emma.click(`${card} [data-pick-slot]`)
      await emma.waitForSelector(`${card}[data-interview-status="confirmed"]`)
      await startIn(offered.id, -60_000)
      for (const [page, role] of [[sarah, 'recruiter'], [emma, 'candidate']]) await page.goto(`${ctx.webUrl}/${role}/interviews/${offered.id}/call`, { waitUntil: 'domcontentloaded' })
      await joinNow(sarah)
      await joinNow(emma)
      await Promise.all([sarah, emma].map((page) => waitForCall(page, 'connected')))
      // Sarah muted, so only Emma's voice is in play.
      await sarah.click('[data-call-page] footer button[aria-pressed]')
      await pause(3000)
      const measured = await sarah.evaluate(async () => {
        const audio = document.querySelector('[data-audio="remote"]')
        const stream = audio?.srcObject
        const tracks = stream?.getAudioTracks() ?? []
        const context = new AudioContext()
        await context.resume()
        const analyser = context.createAnalyser()
        analyser.fftSize = 1024
        context.createMediaStreamSource(new MediaStream(tracks)).connect(analyser)
        const samples = new Uint8Array(analyser.fftSize)
        let peak = 0
        for (let i = 0; i < 40; i++) {
          await new Promise((resolve) => setTimeout(resolve, 100))
          analyser.getByteTimeDomainData(samples)
          for (const sample of samples) peak = Math.max(peak, Math.abs(sample - 128))
        }
        return {
          element: Boolean(audio),
          paused: audio?.paused,
          muted: audio?.muted,
          tracks: tracks.map((track) => ({ state: track.readyState, enabled: track.enabled, muted: track.muted })),
          contextState: context.state,
          webAudioPeak: peak,
          speakingRing: document.querySelector('[data-tile="remote"]')?.dataset.speaking,
        }
      })
      ctx.note(`remote audio in recruiter browser: ${JSON.stringify(measured)}`)
    } finally {
      await Promise.all(browsers.map((browser) => browser.close()))
    }
  },
}
