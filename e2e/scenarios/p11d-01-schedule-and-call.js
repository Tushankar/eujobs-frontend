import { INTERVIEW_VOICES } from '../fixtures/make.js'
import { seedCredentials } from '../lib/env.js'
import { responseTo, signInWithForm } from '../lib/flows.js'
import { EMMA, interviewOf, joinCall, mediaBrowser, SARAH, seededPair, startIn, waitForCall, joinNow } from '../lib/interviews.js'
import { notificationsOf } from '../lib/notifications.js'
import { until } from '../lib/payments.js'
import { api, db, mailTo } from '../lib/testApi.js'

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * P11d-01 (§3.23, P11d-Q1 … Q5, Q13, Q16, Q17; owner answer A4): Sarah offers three times with AI notes from the
 * thread; Emma sees them in her own time zone and books one; both get the bell, the invite with the .ics, the event
 * line and the Upcoming strip. On D both then join in two Chromes with fake cameras and microphones (a different
 * sentence each), both agree, "Recording" shows on both, each speaks in turn (the other muted), Sarah stops; the
 * real OpenAI notes reach Sarah only and their transcript holds both sentences; the audio file is deleted.
 */
export default {
  name: 'P11d-01 Schedule, book, call and AI notes',
  viewports: ['D', 'M'],
  async run(ctx) {
    const pair = await seededPair()
    const recruiterPage = await ctx.newPage()
    const candidatePage = await ctx.newPage()
    const sarahPage = recruiterPage.page
    const emmaPage = candidatePage.page
    // Each viewer's own time zone (P11d-Q3).
    await sarahPage.emulateTimezone('Europe/London')
    await emmaPage.emulateTimezone('Europe/Madrid')
    await signInWithForm(sarahPage, ctx.webUrl, '/recruiter/sign-in', SARAH(), seedCredentials.password)
    await signInWithForm(emmaPage, ctx.webUrl, '/sign-in', EMMA(), seedCredentials.password)

    // Sarah offers the three suggested times with AI notes.
    await sarahPage.goto(`${ctx.webUrl}/recruiter/messages/${pair.threadId}`, { waitUntil: 'networkidle0' })
    await sarahPage.click('[data-schedule-interview]')
    await sarahPage.waitForSelector('[role="dialog"] [data-slot-row="2"]')
    await sarahPage.click('label:has([data-ai-notes])')
    await recruiterPage.checkOverflow()
    await ctx.screenshot(sarahPage, '1-offer-dialog')
    const sent = responseTo(sarahPage, '/api/v1/interviews', 'POST')
    await sarahPage.click('[data-offer-submit]')
    const offered = await (await sent).json()
    ctx.check(offered.status === 'offered' && offered.slots.length === 3 && offered.aiNotes, `offer ${JSON.stringify(offered).slice(0, 160)}`)
    await sarahPage.waitForSelector(`[data-interview-card="${offered.id}"][data-interview-status="offered"]`)

    // Emma sees the times in Madrid time and books the first.
    ctx.check((await mailTo(EMMA(), 'interview_invitation')).length === 1, 'Emma got the invitation email')
    await emmaPage.goto(`${ctx.webUrl}/candidate/messages/${pair.threadId}`, { waitUntil: 'networkidle0' })
    const card = `[data-interview-card="${offered.id}"]`
    await emmaPage.waitForSelector(`${card} [data-slot]`)
    await candidatePage.checkOverflow()
    await ctx.screenshot(emmaPage, '2-candidate-card')
    await emmaPage.click(`${card} [data-slot]`)
    const picked = responseTo(emmaPage, `/interviews/${offered.id}/pick`, 'POST')
    await emmaPage.click(`${card} [data-pick-slot]`)
    ctx.check((await picked).status() === 200, 'the pick is accepted')
    await emmaPage.waitForSelector(`${card}[data-interview-status="confirmed"]`)
    await sarahPage.reload({ waitUntil: 'networkidle0' })
    await sarahPage.waitForSelector(`${card}[data-interview-status="confirmed"]`)
    const [sarahWhen, emmaWhen] = await Promise.all([sarahPage, emmaPage].map((page) => page.$eval(`${card} [data-interview-when]`, (node) => node.textContent)))
    ctx.check(sarahWhen !== emmaWhen, `each viewer's own time zone (${sarahWhen} / ${emmaWhen})`)
    ctx.check(await emmaPage.$(`[data-event="interview.offered"]`), 'the earlier step is an event line')

    for (const [email, label] of [[SARAH(), 'Sarah'], [EMMA(), 'Emma']]) {
      const [mail] = await mailTo(email, 'interview_confirmed')
      ctx.check(mail?.ical?.method === 'REQUEST' && mail.ical.content.includes(`UID:interview-${offered.id}`), `${label}: booked email with the .ics invite`)
    }
    for (const [token, label] of [[pair.sarah, 'Sarah'], [pair.emma, 'Emma']]) {
      const { items } = await notificationsOf(token)
      ctx.check(items.some((item) => item.type === 'interview_confirmed' && item.path.endsWith(`/interviews/${offered.id}`)), `${label}: booked notification`)
    }
    await emmaPage.goto(`${ctx.webUrl}/candidate/applications`, { waitUntil: 'networkidle0' })
    await emmaPage.waitForSelector(`[data-upcoming-interview="${offered.id}"]`)
    await candidatePage.checkOverflow()
    await ctx.screenshot(emmaPage, '3-upcoming')
    ctx.assertClean([...recruiterPage.issues, ...candidatePage.issues], 'booking')
    if (ctx.viewport !== 'D') return

    // The call: two Chromes, one fake microphone sentence each.
    await startIn(offered.id, 5 * 60 * 1000)
    const browsers = await Promise.all([mediaBrowser(INTERVIEW_VOICES.recruiter.file), mediaBrowser(INTERVIEW_VOICES.candidate.file)])
    try {
      const [sarahCall, emmaCall] = await Promise.all([
        joinCall(ctx, browsers[0], { email: SARAH(), role: 'recruiter', interviewId: offered.id }),
        joinCall(ctx, browsers[1], { email: EMMA(), role: 'candidate', interviewId: offered.id }),
      ])
      for (const call of [sarahCall, emmaCall]) await call.page.waitForSelector('[data-consent-prompt]')
      await ctx.screenshot(emmaCall.page, '4-consent')
      await sarahCall.page.click('[data-consent="agree"]')
      await emmaCall.page.click('[data-consent="agree"]')
      await Promise.all([sarahCall, emmaCall].map((call) => waitForCall(call.page, 'connected')))
      await Promise.all([sarahCall, emmaCall].map((call) => call.page.waitForSelector('[data-recording-indicator]', { timeout: 30_000 })))
      await ctx.screenshot(sarahCall.page, '5-recording-recruiter')
      await ctx.screenshot(emmaCall.page, '5-recording-candidate')
      ctx.check(await sarahCall.page.$eval('[data-video="remote"]', (video) => video.videoWidth > 0), 'Sarah sees Emma’s video')

      // Each speaks in turn: Emma muted while Sarah's sentence plays, then the other way round.
      await emmaCall.page.click('[data-call-page] footer button[aria-pressed]')
      await pause(9000)
      await sarahCall.page.click('[data-call-page] footer button[aria-pressed]')
      await emmaCall.page.click('[data-call-page] footer button[aria-pressed]')
      await pause(9000)
      const stopped = responseTo(sarahCall.page, `/interviews/${offered.id}/recording/stop`, 'POST')
      await sarahCall.page.click('[data-stop-recording]')
      await stopped
      await emmaCall.page.waitForFunction(() => !document.querySelector('[data-recording-indicator]'), { timeout: 15_000 })
      // 2026-12-02: the notes of this first part are made now (real OpenAI); a Stop pressed in this join is not undone.
      await api('/_test/scheduler/tick', { method: 'POST', body: { now: new Date(Date.now() + 30_000).toISOString() } })
      await until(() => interviewOf(pair.sarah, offered.id), (item) => item.hasNotes, { timeout: 120_000, label: 'AI notes of part 1' })
      ctx.check((await interviewOf(pair.emma, offered.id)).hasNotes, 'Emma has the notes of part 1 too')
      await pause(3000)
      ctx.check(!(await sarahCall.page.$('[data-recording-indicator]')), 'Stop is not undone in the same join')
      await pause(3000)

      // 2026-12-02: camera off shows the person's picture on the dark stage (not a white box), mute shows a mark.
      const cameraButton = '[data-call-page] footer button[aria-pressed]:nth-of-type(2)'
      await emmaCall.page.click('[data-call-page] footer button[aria-pressed]')
      await emmaCall.page.click(cameraButton)
      await sarahCall.page.waitForSelector('[data-tile-picture="remote"]', { timeout: 10_000 })
      await emmaCall.page.waitForSelector('[data-tile-picture="local"]')
      ctx.check(await sarahCall.page.$eval('[data-tile-picture="remote"]', (node) => getComputedStyle(node.closest('[class*="stage"]')).backgroundColor.match(/\d+/g).slice(0, 3).every((channel) => Number(channel) < 90)), 'the stage stays dark')
      ctx.check(await sarahCall.page.$('[data-tile-label="remote"] [data-tile-muted]'), 'Sarah sees Emma is muted')
      await ctx.screenshot(sarahCall.page, '6-camera-off-recruiter')
      await emmaCall.page.click(cameraButton)
      await sarahCall.page.waitForFunction(() => !document.querySelector('[data-tile-picture="remote"]'), { timeout: 10_000 })

      // No camera (busy in another app): audio-only, a notice, then Turn on camera reaches Sarah without a reconnect.
      await emmaCall.page.evaluateOnNewDocument(() => {
        const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
        window.__cameraBusy = true
        navigator.mediaDevices.getUserMedia = (constraints) => (constraints?.video && window.__cameraBusy ? Promise.reject(new DOMException('busy', 'NotReadableError')) : real(constraints))
        // Real Chrome's autoplay policy (the e2e Chrome allows sound without a click): sound waits for a click.
        // Keeps the signaling sockets, so the scenario can drop one like a network blip would.
        const RealSocket = window.WebSocket
        window.__sockets = []
        window.WebSocket = function (...args) {
          const socket = new RealSocket(...args)
          window.__sockets.push(socket)
          return socket
        }
        let clicked = false
        document.addEventListener('pointerdown', () => (clicked = true), true)
        const play = HTMLMediaElement.prototype.play
        HTMLMediaElement.prototype.play = function () {
          return this.muted || clicked ? play.call(this) : (this.pause(), Promise.reject(new DOMException('blocked', 'NotAllowedError')))
        }
      })
      await emmaCall.page.reload({ waitUntil: 'domcontentloaded' })
      // A reload opens "Ready to join?" (never the call by itself); its Join click also lets the voice play.
      await emmaCall.page.waitForSelector('[data-call-lobby]', { timeout: 20_000 })
      await ctx.screenshot(emmaCall.page, '7a-lobby-candidate')
      await joinNow(emmaCall.page)
      await emmaCall.page.waitForSelector('[data-camera-unavailable]', { timeout: 20_000 })
      await Promise.all([sarahCall, emmaCall].map((call) => waitForCall(call.page, 'connected')))
      ctx.check(!(await emmaCall.page.$('[data-turn-on-sound]')), 'after Join now the voice plays without another click')
      await sarahCall.page.waitForSelector('[data-tile-picture="remote"]', { timeout: 10_000 })
      await ctx.screenshot(emmaCall.page, '7-no-camera-candidate')
      // Turn on camera while it is still busy: the notice beside the buttons says so (the click never looks dead).
      await emmaCall.page.click(cameraButton)
      await emmaCall.page.waitForFunction(() => /still/i.test(document.querySelector('[data-camera-unavailable]')?.textContent ?? ''), { timeout: 10_000 })
      await ctx.screenshot(emmaCall.page, '7b-camera-still-busy-candidate')
      await emmaCall.page.evaluate(() => {
        window.__cameraBusy = false
      })
      await emmaCall.page.click(cameraButton)
      await emmaCall.page.waitForFunction(() => !document.querySelector('[data-camera-unavailable]'), { timeout: 10_000 })
      await sarahCall.page.waitForFunction(() => !document.querySelector('[data-tile-picture="remote"]') && document.querySelector('[data-video="remote"]')?.videoWidth > 0, { timeout: 15_000 })
      ctx.check(await sarahCall.page.evaluate(() => document.querySelector('[data-call-page]').dataset.callStatus === 'connected'), 'camera turned on later reaches Sarah on the same call')
      await ctx.screenshot(sarahCall.page, '8-camera-on-later-recruiter')
      // After Emma left and joined again, each side still plays the other's voice (a live, unmuted audio track).
      const hears = (page) =>
        page.waitForFunction(
          () => {
            // 2026-12-02: the voice plays from the app-wide <audio> (videos are muted), so it survives other pages.
            const audio = document.querySelector('[data-audio="remote"]')
            const [track] = audio?.srcObject?.getAudioTracks() ?? []
            return audio && !audio.paused && !audio.muted && track?.readyState === 'live' && !track.muted
          },
          { timeout: 10_000 },
        )
      await Promise.all([hears(sarahCall.page), hears(emmaCall.page)])
      ctx.check(true, 'both hear each other after Emma rejoined')

      // A dropped signaling socket reconnects by itself with a fresh ticket, and the call comes back.
      await emmaCall.page.evaluate(() => window.__sockets.at(-1).close())
      await sarahCall.page.waitForSelector('[data-call-page][data-call-status="waiting"]', { timeout: 10_000 })
      await Promise.all([sarahCall, emmaCall].map((call) => waitForCall(call.page, 'connected')))
      await Promise.all([hears(sarahCall.page), hears(emmaCall.page)])
      ctx.check(await emmaCall.page.evaluate(() => window.__sockets.length >= 2), 'the call reconnected after the connection dropped')

      // Voice both ways, measured on what each side receives (the speaking ring): Sarah unmutes, both fake voices play.
      // Mute is remembered on the device now, so whoever is muted unmutes first.
      const unmute = async (page) => (await page.$('[data-call-page] footer button[aria-pressed="true"]:first-of-type')) && page.click('[data-call-page] footer button[aria-pressed]')
      await unmute(sarahCall.page)
      await unmute(emmaCall.page)
      const theyAreHeard = (page) => page.waitForSelector('[data-tile="remote"][data-speaking="true"]', { timeout: 20_000 })
      await Promise.all([theyAreHeard(sarahCall.page), theyAreHeard(emmaCall.page)])
      ctx.check(true, 'voice arrives both ways (Sarah hears Emma, Emma hears Sarah)')
      await ctx.screenshot(emmaCall.page, '9-speaking-ring-candidate')

      // The recruiter (who makes the offer) without any microphone or camera still hears the candidate.
      await sarahCall.page.evaluateOnNewDocument(() => {
        navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('none', 'NotFoundError'))
      })
      await sarahCall.page.reload({ waitUntil: 'domcontentloaded' })
      await joinNow(sarahCall.page)
      await Promise.all([sarahCall, emmaCall].map((call) => waitForCall(call.page, 'connected')))
      await theyAreHeard(sarahCall.page)
      ctx.check(true, 'a recruiter with no microphone still hears the candidate')
      // Her rejoin records a second part by itself (both agreed earlier); it is added to the same notes.
      await sarahCall.page.waitForSelector('[data-recording-indicator]', { timeout: 20_000 })
      ctx.check(true, 'a rejoin starts the next recorded part')

      // No microphone: the notice beside the buttons says so, and Unmute asks for it again (and says it still failed).
      await sarahCall.page.waitForSelector('[data-mic-unavailable]', { timeout: 10_000 })
      await sarahCall.page.click('[data-call-page] footer button[aria-pressed]')
      await sarahCall.page.waitForFunction(() => /still/i.test(document.querySelector('[data-mic-unavailable]')?.textContent ?? ''), { timeout: 10_000 })

      // Messages in the call: the same conversation; the other side gets it at once (unread badge, then the message).
      await sarahCall.page.click('[data-chat-toggle]')
      await sarahCall.page.waitForSelector('[data-call-chat] [data-chat-input]')
      const note = `Could you share your portfolio link here? ${Date.now()}`
      await sarahCall.page.type('[data-chat-input]', note)
      await sarahCall.page.keyboard.press('Enter')
      const shows = (page, side) =>
        page.waitForFunction((text, mine) => [...document.querySelectorAll(`[data-chat-message="${mine}"]`)].some((node) => node.textContent.includes(text)), { timeout: 10_000 }, note, side)
      await shows(sarahCall.page, 'mine')
      await emmaCall.page.waitForSelector('[data-chat-toggle] [data-badge]', { timeout: 10_000 })
      await emmaCall.page.click('[data-chat-toggle]')
      await shows(emmaCall.page, 'theirs')
      ctx.check(true, 'a message sent in the call reaches the other side at once')
      await ctx.screenshot(emmaCall.page, '10-chat-candidate')
      await emmaCall.page.click('[data-chat-toggle]')

      // Another page keeps the call (camera on): the small window shows it, the voice goes on, and it opens full again.
      await emmaCall.page.click('[data-call-back]')
      await emmaCall.page.waitForSelector('[data-mini-call][data-call-status="connected"]', { timeout: 15_000 })
      // The voice player keeps playing on the other page (Sarah has no microphone here, so only that it plays).
      await emmaCall.page.waitForFunction(() => { const audio = document.querySelector('[data-audio="remote"]'); return audio && !audio.paused && audio.srcObject?.getAudioTracks()[0]?.readyState === 'live' }, { timeout: 10_000 })
      ctx.check(await sarahCall.page.$('[data-call-page][data-call-status="connected"]'), 'the call goes on while Emma opens another page')
      await ctx.screenshot(emmaCall.page, '11-small-window-candidate')
      await emmaCall.page.click('[data-mini-expand]')
      await waitForCall(emmaCall.page, 'connected')

      // Leave: an end screen with Rejoin; the other side sees that she left; Rejoin brings the call back.
      await emmaCall.page.click('[data-leave-call]')
      await emmaCall.page.waitForSelector('[data-call-ended="left"] [data-rejoin-call]', { timeout: 10_000 })
      await sarahCall.page.waitForFunction(() => /left/i.test(document.querySelector('[data-tile-picture="remote"]')?.textContent ?? ''), { timeout: 10_000 })
      await ctx.screenshot(emmaCall.page, '12-call-ended-candidate')
      await ctx.screenshot(sarahCall.page, '12-other-left-recruiter')
      await emmaCall.page.click('[data-rejoin-call]')
      await Promise.all([sarahCall, emmaCall].map((call) => waitForCall(call.page, 'connected')))

      // Her own choice survives a reload: camera off, reload, and the lobby and the call keep it off (light off too).
      await emmaCall.page.click(cameraButton)
      await sarahCall.page.waitForSelector('[data-tile-picture="remote"]', { timeout: 10_000 })
      await emmaCall.page.reload({ waitUntil: 'domcontentloaded' })
      await emmaCall.page.waitForSelector('[data-call-lobby] [data-lobby-camera][aria-pressed="true"]', { timeout: 20_000 })
      ctx.check(!(await emmaCall.page.$('[data-call-page]')), 'a reload does not join the call by itself')
      await joinNow(emmaCall.page)
      await Promise.all([sarahCall, emmaCall].map((call) => waitForCall(call.page, 'connected')))
      await sarahCall.page.waitForSelector('[data-tile-picture="remote"]', { timeout: 10_000 })
      ctx.check(await emmaCall.page.$('[data-tile-picture="local"]'), 'the camera stays off after the reload')

      // Leave, then reload: "Ready to join?" again, not the call; Sarah still sees that she left.
      await emmaCall.page.click('[data-leave-call]')
      await emmaCall.page.waitForSelector('[data-call-ended="left"]', { timeout: 10_000 })
      await emmaCall.page.reload({ waitUntil: 'domcontentloaded' })
      await emmaCall.page.waitForSelector('[data-call-lobby]', { timeout: 20_000 })
      await sarahCall.page.waitForFunction(() => /left/i.test(document.querySelector('[data-tile-picture="remote"]')?.textContent ?? ''), { timeout: 10_000 })
      ctx.check(!(await emmaCall.page.$('[data-call-page]')), 'after Leave a reload stays out of the call')
      await joinNow(emmaCall.page)
      await Promise.all([sarahCall, emmaCall].map((call) => waitForCall(call.page, 'connected')))

      // "… is waiting for you": Emma is out of the call when Sarah joins again; a pop-up with Join now reaches her
      // anywhere in the app (the bell count is polled every 15 s) and takes her to "Ready to join?".
      await emmaCall.page.click('[data-leave-call]')
      await emmaCall.page.waitForSelector('[data-call-ended="left"]', { timeout: 10_000 })
      await db('interviews', 'updateMany', { filter: { _id: { $oid: offered.id } }, update: { $unset: { waitingNotifiedAt: '' } } })
      // The interviewer's red button asks: End interview for both / Just leave.
      await sarahCall.page.click('[data-leave-call]')
      await sarahCall.page.click('[data-leave-only]')
      await sarahCall.page.click('[data-call-ended="left"] [data-rejoin-call]')
      await emmaCall.page.waitForSelector('[data-toast="interview_waiting"] [data-toast-join]', { timeout: 40_000 })
      await ctx.screenshot(emmaCall.page, '13-waiting-popup-candidate')
      await emmaCall.page.click('[data-toast="interview_waiting"] [data-toast-join]')
      await joinNow(emmaCall.page)
      await Promise.all([sarahCall, emmaCall].map((call) => waitForCall(call.page, 'connected')))
      ctx.check(true, 'the "waiting for you" pop-up brings Emma back into the call')

      // End interview for both (2026-12-02): Emma's call closes too; both end screens show the AI summary as it
      // arrives (the notes of part 2 rewrite those of part 1); the after-call notice goes out at once.
      await sarahCall.page.click('[data-leave-call]')
      await sarahCall.page.waitForSelector('[data-end-for-both]')
      await ctx.screenshot(sarahCall.page, '14-leave-menu-recruiter')
      await sarahCall.page.click('[data-end-for-both]')
      await sarahCall.page.waitForSelector('[data-call-ended="ended"]', { timeout: 10_000 })
      await emmaCall.page.waitForSelector('[data-call-ended="endedByHost"]', { timeout: 15_000 })
      for (const call of [sarahCall, emmaCall]) await call.page.waitForSelector('[data-after-call-notes="preparing"]', { timeout: 15_000 })
      await api('/_test/scheduler/tick', { method: 'POST', body: { now: new Date(Date.now() + 30_000).toISOString() } })
      for (const call of [sarahCall, emmaCall]) await call.page.waitForSelector('[data-after-call-notes="ready"] [data-after-call-summary]', { timeout: 120_000 })
      ctx.check(true, 'both end screens show the AI summary')
      await ctx.screenshot(emmaCall.page, '15-ended-with-summary-candidate')
      await ctx.screenshot(sarahCall.page, '15-ended-with-summary-recruiter')
      ctx.assertClean([...sarahCall.issues, ...emmaCall.issues], 'call')
    } finally {
      await Promise.all(browsers.map((browser) => browser.close()))
    }

    // The notes task (real OpenAI) runs on the next tick after the 15-second delay.
    const audio = (await db('interviews', 'find', { filter: { _id: { $oid: offered.id } } }))[0].recording
    // The last recorded part (after the rejoin) can be short: the steps after it run in seconds.
    ctx.check(audio.bytes > 2_000, `audio of the last part was uploaded (${audio.bytes} bytes)`)
    await api('/_test/scheduler/tick', { method: 'POST', body: { now: new Date(Date.now() + 30_000).toISOString() } })
    await until(() => interviewOf(pair.sarah, offered.id), (item) => item.hasNotes && item.recording.status === 'ready', { timeout: 120_000, label: 'AI notes' })
    const notes = (await api(`/interviews/${offered.id}/notes`, { token: pair.sarah })).body
    const transcript = notes.transcript.toLowerCase()
    ctx.note(`transcript: ${notes.transcript}`)
    ctx.check(transcript.includes(INTERVIEW_VOICES.recruiter.keyword) && transcript.includes(INTERVIEW_VOICES.candidate.keyword), 'the transcript holds both voices')
    const finalRecording = (await db('interviews', 'find', { filter: { _id: { $oid: offered.id } } }))[0].recording
    ctx.check(finalRecording.parts === 2 && notes.transcript.includes('- - -'), `both recorded parts are in one transcript (parts ${finalRecording.parts})`)
    ctx.check(notes.summary.length > 20 && Array.isArray(notes.followUps), 'summary and lists')
    ctx.check((await db('files', 'count', { filter: { purpose: 'interview_audio' } })) === 0, 'the audio file is deleted')
    // 2026-12-02 (owner): the candidate reads the notes too, and both were told (one notice each, updated after part 2).
    ctx.check((await api(`/interviews/${offered.id}/notes`, { token: pair.emma })).status === 200, 'Emma can read the notes')
    for (const [token, label] of [[pair.sarah, 'Sarah'], [pair.emma, 'Emma']]) {
      const { items } = await notificationsOf(token)
      const ready = items.filter((item) => item.type === 'interview_notes_ready')
      // Grouped while unread; someone who already read "ready" gets a new "updated" notice after the next part.
      ctx.check(ready.length <= 2 && ready[0].params.updated === true, `${label}: the newest notice says the notes were updated`)
    }
    ctx.check((await mailTo(EMMA(), 'interview_notes')).length >= 1, 'Emma got the summary by email')
    // One email per person after the call: with notes coming, no separate "finished" email (the bell still says it).
    ctx.check((await mailTo(EMMA(), 'interview_finished')).length === 0, 'no separate finished email when the summary email comes')
    ctx.check((await notificationsOf(pair.emma)).items.some((item) => item.type === 'interview_finished'), 'Emma has the finished notice')

    await sarahPage.goto(`${ctx.webUrl}/recruiter/messages/${pair.threadId}?card=${offered.id}`, { waitUntil: 'networkidle0' })
    await sarahPage.click(`${card} [data-open-notes]`)
    await sarahPage.waitForSelector('[data-notes-summary]')
    await ctx.screenshot(sarahPage, '6-notes')
    await emmaPage.goto(`${ctx.webUrl}/candidate/messages/${pair.threadId}`, { waitUntil: 'networkidle0' })
    await emmaPage.waitForSelector(card)
    await emmaPage.waitForSelector(`${card} [data-took-place-badge]`)
    ctx.check(await emmaPage.$(`${card} [data-took-place]`), 'the card says the interview took place')
    await emmaPage.click(`${card} [data-open-notes]`)
    await emmaPage.waitForSelector('[data-notes-summary]')
    await ctx.screenshot(emmaPage, '7-notes-candidate')
    ctx.assertClean([...recruiterPage.issues, ...candidatePage.issues], 'notes')
  },
}
