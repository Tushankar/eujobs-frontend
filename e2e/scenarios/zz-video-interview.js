import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { FIXTURES_DIR } from '../fixtures/make.js'
import { openPage } from '../lib/browser.js'
import { openaiApiKey, SERVER_DIR, seedCredentials } from '../lib/env.js'
import { responseTo, signInWithForm } from '../lib/flows.js'
import { EMMA, mediaBrowser, SARAH, seededPair, startIn, waitForCall } from '../lib/interviews.js'
import { api } from '../lib/testApi.js'

/*
 * Temporary (zz-*, not part of `all`), 2026-12-02: a demo video of the interview end to end on the seeded test
 * accounts — Sarah Miller (recruiter, Acme Studio) and Emma Wilson (candidate) — in two Chromes recorded side by side
 * with a caption per step. Cameras are off (owner's choice): the tiles show the logo / initials. Run:
 *   node e2e/run.js zz-video-interview
 * The finished video is written to VIDEO_OUT (default: the run folder) as interview-demo.mp4.
 */
// Two spoken lines for the test microphones (OpenAI text-to-speech, made once): a real question and a real answer,
// so the AI notes summarise an interview. Each ends with a short silence before Chrome loops it.
const DEMO_VOICES = {
  recruiter: { file: 'demo-recruiter.wav', voice: 'onyx', text: 'Hi Emma, thanks for joining. Could you tell me about a design system you have led, and how the product teams adopted it?' },
  candidate: { file: 'demo-candidate.wav', voice: 'coral', text: 'Of course. I led the design system at a fintech start-up: forty components used by six product teams. Adoption came from weekly office hours, and it cut our design review time in half.' },
}
async function makeDemoVoices() {
  const OpenAI = createRequire(join(SERVER_DIR, 'package.json'))('openai')
  const client = new (OpenAI.default ?? OpenAI)({ apiKey: openaiApiKey })
  for (const { file, voice, text } of Object.values(DEMO_VOICES)) {
    const wav = join(FIXTURES_DIR, file)
    if (existsSync(wav)) continue
    const speech = await client.audio.speech.create({ model: 'gpt-4o-mini-tts', voice, input: text, response_format: 'mp3' })
    const mp3 = join(FIXTURES_DIR, file.replace('.wav', '.mp3'))
    writeFileSync(mp3, Buffer.from(await speech.arrayBuffer()))
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', mp3, '-af', 'apad=pad_dur=2', '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', wav])
  }
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const beat = (ms = 2200) => pause(ms)

// A ring where each click lands (headless recordings have no mouse pointer).
function showClicks() {
  document.addEventListener(
    'pointerdown',
    (event) => {
      const ring = document.createElement('div')
      Object.assign(ring.style, {
        position: 'fixed',
        left: `${event.clientX - 20}px`,
        top: `${event.clientY - 20}px`,
        width: '40px',
        height: '40px',
        borderRadius: '50%',
        border: '3px solid rgba(66, 133, 244, 0.95)',
        background: 'rgba(66, 133, 244, 0.25)',
        pointerEvents: 'none',
        zIndex: '2147483647',
        transition: 'transform 0.6s ease-out, opacity 0.6s ease-out',
      })
      document.documentElement.appendChild(ring)
      requestAnimationFrame(() => {
        ring.style.transform = 'scale(1.9)'
        ring.style.opacity = '0'
      })
      setTimeout(() => ring.remove(), 700)
    },
    true,
  )
}

export default {
  name: 'Video interview end to end',
  viewports: ['D'],
  async run(ctx) {
    const pair = await seededPair()
    const outDir = process.env.VIDEO_OUT || join(ctx.runDir, 'video')
    mkdirSync(outDir, { recursive: true })
    await makeDemoVoices()
    const browsers = await Promise.all([mediaBrowser(DEMO_VOICES.recruiter.file), mediaBrowser(DEMO_VOICES.candidate.file)])
    const recorders = []
    try {
      const [sarahHandle, emmaHandle] = await Promise.all(browsers.map((browser) => openPage(browser.defaultBrowserContext(), 'D', { celebrations: true })))
      const sarah = sarahHandle.page
      const emma = emmaHandle.page
      for (const page of [sarah, emma]) {
        page.on('dialog', (dialog) => dialog.accept())
        await page.evaluateOnNewDocument(showClicks)
        // Cameras off (the owner's choice for the demo); the microphone on.
        await page.evaluateOnNewDocument(() => localStorage.setItem('eujobs.call.devices', JSON.stringify({ audio: true, video: false })))
      }
      await sarah.emulateTimezone('Europe/London')
      await emma.emulateTimezone('Europe/Madrid')
      await signInWithForm(sarah, ctx.webUrl, '/recruiter/sign-in', SARAH(), seedCredentials.password)
      await signInWithForm(emma, ctx.webUrl, '/sign-in', EMMA(), seedCredentials.password)
      const thread = (role) => `${ctx.webUrl}/${role}/messages/${pair.threadId}`
      await Promise.all([sarah.goto(thread('recruiter'), { waitUntil: 'networkidle0' }), emma.goto(`${ctx.webUrl}/candidate/applications`, { waitUntil: 'networkidle0' })])
      // The seeded accounts still have a one-time "Welcome to Plus" success modal pending: closed before recording.
      for (const page of [sarah, emma]) {
        while (await page.waitForSelector('[data-success-kind]', { timeout: 4000 }).catch(() => null)) {
          await page.keyboard.press('Escape')
          await pause(800)
        }
      }

      // Both windows are recorded from here; each step gets a caption at its start.
      const started = Date.now()
      recorders.push(await sarah.screencast({ path: join(outDir, 'recruiter.webm') }), await emma.screencast({ path: join(outDir, 'candidate.webm') }))
      const captions = []
      const step = (text) => captions.push({ at: (Date.now() - started) / 1000, text })

      step('1. The recruiter opens her conversation with the candidate')
      await beat(3000)
      step('2. She offers interview times: video call in EU Jobs, with AI notes')
      await sarah.click('[data-schedule-interview]')
      await sarah.waitForSelector('[role="dialog"] [data-slot-row="2"]')
      await beat()
      await sarah.click('label:has([data-ai-notes])')
      await beat()
      const sent = responseTo(sarah, '/api/v1/interviews', 'POST')
      await sarah.click('[data-offer-submit]')
      const offered = await (await sent).json()
      const card = `[data-interview-card="${offered.id}"]`
      await sarah.waitForSelector(`${card}[data-interview-status="offered"]`)
      await beat()

      step('3. The candidate gets the invitation (pop-up, bell and email) and picks a time')
      await emma.waitForSelector('[data-toast="interview_offered"]', { timeout: 40_000 }).catch(() => {})
      await beat(3500)
      await emma.goto(thread('candidate'), { waitUntil: 'networkidle0' })
      await emma.waitForSelector(`${card} [data-slot]`)
      await beat()
      await emma.click(`${card} [data-slot]`)
      await beat(1200)
      await emma.click(`${card} [data-pick-slot]`)
      await emma.waitForSelector('[data-success-kind]', { timeout: 15_000 }).catch(() => {})
      await beat(3500)
      await emma.keyboard.press('Escape')
      await sarah.reload({ waitUntil: 'networkidle0' })
      await sarah.waitForSelector(`${card}[data-interview-status="confirmed"]`)
      await beat()

      step('4. Interview day: both open the interview from the card')
      // A minute past the start: the join window is open and, after the call, the outcome can be recorded.
      await startIn(offered.id, -60 * 1000)
      await Promise.all([sarah.reload({ waitUntil: 'networkidle0' }), emma.reload({ waitUntil: 'networkidle0' })])
      for (const page of [sarah, emma]) await page.waitForSelector(`${card} [data-join-interview]:not([disabled])`)
      await beat()
      await sarah.click(`${card} [data-join-interview]`)
      await emma.click(`${card} [data-join-interview]`)

      step('5. "Ready to join?": mic and camera are checked before entering')
      for (const page of [sarah, emma]) await page.waitForSelector('[data-call-lobby] [data-join-now]:not([disabled])')
      await beat(3500)
      await sarah.click('[data-join-now]')
      await beat(2500)
      step('6. The candidate is told the interviewer is waiting, and joins')
      await emma.waitForSelector('[data-toast="interview_waiting"]', { timeout: 30_000 }).catch(() => {})
      await beat(3000)
      await emma.click('[data-join-now]')
      await Promise.all([sarah, emma].map((page) => waitForCall(page, 'connected')))
      await beat()

      step('7. AI notes need both to agree; the recording starts only then')
      for (const page of [sarah, emma]) await page.waitForSelector('[data-consent-prompt]')
      await beat(3000)
      await sarah.click('[data-consent="agree"]')
      await beat(1500)
      await emma.click('[data-consent="agree"]')
      await Promise.all([sarah, emma].map((page) => page.waitForSelector('[data-recording-indicator]', { timeout: 30_000 })))
      step('8. The interview: they take turns; a ring shows who speaks, a mark who is muted')
      const mic = '[data-call-page] footer button[aria-pressed]'
      // Sarah asks (Emma muted), then Emma answers (Sarah muted); then both stay muted while they type in the chat.
      // (Two looped test clips talking over each other for long made the transcript loop one voice: 2026-12-03.)
      await emma.click(mic)
      const voices = [{ file: DEMO_VOICES.recruiter.file, at: (Date.now() - started) / 1000 + 0.5 }]
      await beat(12_000)
      await sarah.click(mic)
      await emma.click(mic)
      voices.push({ file: DEMO_VOICES.candidate.file, at: (Date.now() - started) / 1000 + 0.5 })
      await beat(17_000)
      await emma.click(mic)

      step('9. Messages in the call are the same conversation as in Messages')
      await emma.click('[data-chat-toggle]')
      await emma.waitForSelector('[data-chat-input]')
      await beat(1200)
      await emma.type('[data-chat-input]', 'Here is my portfolio: emmawilson.design', { delay: 45 })
      await emma.keyboard.press('Enter')
      await sarah.waitForSelector('[data-chat-toggle] [data-badge]', { timeout: 15_000 })
      await beat(1500)
      await sarah.click('[data-chat-toggle]')
      await beat(4000)
      await sarah.click('[data-chat-toggle]')
      await emma.click('[data-chat-toggle]')

      step('10. Opening another page keeps the call in a small window')
      await sarah.click('[data-call-back]')
      await sarah.waitForSelector('[data-mini-call]')
      await beat(4500)
      await sarah.click('[data-mini-expand]')
      await waitForCall(sarah, 'connected')
      await beat(3000)

      step('11. The interviewer ends the interview for both')
      await sarah.click('[data-leave-call]')
      await sarah.waitForSelector('[data-end-for-both]')
      await beat(2500)
      await sarah.click('[data-end-for-both]')
      await sarah.waitForSelector('[data-call-ended="ended"]')
      await emma.waitForSelector('[data-call-ended="endedByHost"]', { timeout: 15_000 })
      step('12. Both see the AI summary arrive on the end screen')
      await beat(3000)
      await api('/_test/scheduler/tick', { method: 'POST', body: { now: new Date(Date.now() + 30_000).toISOString() } })
      await Promise.all([sarah, emma].map((page) => page.waitForSelector('[data-after-call-notes="ready"] [data-after-call-summary]', { timeout: 120_000 })))
      await beat(6000)

      step('13. The card now says the interview took place; both can read the full AI notes')
      await Promise.all([sarah.goto(`${thread('recruiter')}?card=${offered.id}`, { waitUntil: 'networkidle0' }), emma.goto(`${thread('candidate')}?card=${offered.id}`, { waitUntil: 'networkidle0' })])
      for (const page of [sarah, emma]) await page.waitForSelector(`${card} [data-took-place-badge]`)
      await beat(3500)
      await sarah.click(`${card} [data-open-notes]`)
      await emma.click(`${card} [data-open-notes]`)
      for (const page of [sarah, emma]) await page.waitForSelector('[data-notes-summary]')
      await beat(7000)
      step('14. Next: the recruiter records the outcome')
      for (const page of [sarah, emma]) await page.keyboard.press('Escape')
      await beat(1000)
      await sarah.click(`${card} [data-record-outcome]`)
      await sarah.waitForSelector('[role="dialog"]')
      await beat(6000)

      for (const recorder of recorders.splice(0)) await recorder.stop()
      const duration = (Date.now() - started) / 1000
      captions.forEach((caption, index) => (caption.until = captions[index + 1]?.at ?? duration))
      writeFileSync(join(outDir, 'captions.json'), JSON.stringify(captions, null, 2))
      compose(outDir, captions, voices)
      ctx.note(`video: ${join(outDir, 'interview-demo.mp4')} (${Math.round(duration)} s)`)
    } finally {
      for (const recorder of recorders) await recorder.stop().catch(() => {})
      await Promise.all(browsers.map((browser) => browser.close()))
    }
  },
}

/**
 * Both recordings side by side (each 1440×900 scaled to 960×600), a label above each and the step caption below:
 * 1920×760 H.264, ready to share.
 */
function compose(outDir, captions, voices = []) {
  const font = 'C\\:/Windows/Fonts/segoeuib.ttf'
  const textFile = (name, text) => {
    writeFileSync(join(outDir, name), text)
    return join(outDir, name).replace(/\\/g, '/').replace(':', '\\:')
  }
  const label = (name, text, x) => `drawtext=fontfile='${font}':textfile='${textFile(name, text)}':fontcolor=white:fontsize=26:x=${x}:y=24`
  const steps = captions.map(
    (caption, index) =>
      `drawtext=fontfile='${font}':textfile='${textFile(`caption-${index}.txt`, caption.text)}':fontcolor=white:fontsize=30:x=(w-text_w)/2:y=h-62:enable='between(t,${caption.at.toFixed(2)},${caption.until.toFixed(2)})'`,
  )
  const graph = [
    '[0:v]scale=960:600,setsar=1,fps=30[left]',
    '[1:v]scale=960:600,setsar=1,fps=30[right]',
    '[left][right]hstack=inputs=2[pair]',
    '[pair]pad=1920:760:0:76:color=0x16181d[canvas]',
    `[canvas]${[label('label-left.txt', 'Recruiter · Sarah Miller, Acme Studio', 32), label('label-right.txt', 'Candidate · Emma Wilson', 992), 'drawbox=x=0:y=676:w=1920:h=84:color=0x0b0c0f:t=fill', ...steps].join(',')}[out]`,
  ].join(';')
  const script = join(outDir, 'filter.txt')
  writeFileSync(script, graph)
  const silent = join(outDir, 'interview-demo-silent.mp4')
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', join(outDir, 'recruiter.webm'), '-i', join(outDir, 'candidate.webm'), '-/filter_complex', script, '-map', '[out]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', silent])
  // The screen recorder takes no sound: the voices are the clips the test microphones played, each placed when that
  // person spoke (the other one muted), so the speaking ring and the voice line up.
  const inputs = voices.flatMap((voice) => ['-i', join(FIXTURES_DIR, voice.file)])
  const delayed = voices.map((voice, index) => `[${index + 1}:a]adelay=${Math.round(voice.at * 1000)}:all=1[v${index}]`)
  const mix = `${delayed.join(';')};${voices.map((_, index) => `[v${index}]`).join('')}amix=inputs=${voices.length}:duration=longest:normalize=0,loudnorm=I=-16:TP=-1.5,apad[mix]`
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', silent, ...inputs, '-filter_complex', mix, '-map', '0:v', '-map', '[mix]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', join(outDir, 'interview-demo.mp4')])
}
