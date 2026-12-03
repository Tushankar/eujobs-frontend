import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import { ScheduledTask } from '../jobs/models.js'
import { EmailLog } from '../lib/mail/emailLog.model.js'
import { AiCache, AiUsage } from '../modules/ai/ai.model.js'
import { Application, PipelineStage } from '../modules/applications/applications.model.js'
import { CandidateProfile } from '../modules/candidates/candidates.model.js'
import { Company } from '../modules/companies/companies.model.js'
import { CvVersion } from '../modules/cv/cv.model.js'
import { RecruiterActivity } from '../modules/discovery/discovery.model.js'
import { File } from '../modules/files/files.model.js'
import { Job } from '../modules/jobs/jobs.model.js'
import { Conversation, Message } from '../modules/messages/messages.model.js'
import { Subscription } from '../modules/payments/payments.model.js'
import { User } from '../modules/users/users.model.js'
import { VerificationSubmission } from '../modules/verification/verification.model.js'
import { seedCatalog } from '../seed/catalog.js'
import { PLACES } from '../seed/data/places.js'
import { aiStub } from './helpers/ai.js'
import { api, auth, createUser, mailTo, useTestDb } from './helpers/index.js'
import { applicantCandidate, approvedRecruiter, listedCandidate } from './helpers/market.js'

useTestDb([User, Company, Job, CandidateProfile, CvVersion, File, VerificationSubmission, Subscription, PipelineStage, Application, Conversation, Message, ScheduledTask, EmailLog, RecruiterActivity, AiCache, AiUsage])
before(() => seedCatalog())

const MINUTE = 60 * 1000
const v1 = '/api/v1'

const publish = (company, recruiter) =>
  Job.create({
    companyId: company._id,
    createdBy: recruiter._id,
    title: 'Senior Product Designer',
    employmentType: 'full_time',
    brief: 'Lead the design of our hiring tools, from research to shipped product, with a small and kind team.',
    requiredSkills: [{ name: 'Figma', key: 'figma' }],
    level: 'senior',
    experienceYears: 5,
    workPreference: 'hybrid',
    country: 'GB',
    location: PLACES.london,
    status: 'published',
    publishedAt: new Date(),
    firstPublishedAt: new Date(),
  })

const start = (user, body) => api().post(`${v1}/conversations`).set(auth(user)).send(body)
const send = (user, id, body) => api().post(`${v1}/conversations/${id}/messages`).set(auth(user)).send({ body })
const thread = (user, id) => api().get(`${v1}/conversations/${id}/messages`).set(auth(user))
const read = (user, id) => api().post(`${v1}/conversations/${id}/read`).set(auth(user))
const inbox = async (user) => (await api().get(`${v1}/conversations`).set(auth(user))).body
const counters = async (user) => (await api().get(`${v1}/me/counters`).set(auth(user))).body
const tickAt = (ms) => api().post(`${v1}/_test/scheduler/tick`).send({ now: new Date(Date.now() + ms).toISOString() })
const code = (res) => res.body.error?.code

/** An application record of `candidate` to `job` (the apply flow is Phase 6's subject). */
async function applyRecord(candidate, job, status = 'applied') {
  const stage = await PipelineStage.findOne({ companyId: job.companyId, isEntry: true })
  const now = new Date()
  return Application.create({ candidateId: candidate._id, jobId: job._id, companyId: job.companyId, stageId: stage._id, status, consentAt: now, appliedAt: now, history: [{ status: 'applied', at: now, actorType: 'candidate' }] })
}

describe('starting conversations (M-084, M-085, U28)', () => {
  it('lets a recruiter start with a discoverable candidate, records outreach and counts the unread message', async () => {
    const { user: recruiter, company } = await approvedRecruiter()
    const job = await publish(company, recruiter)
    const candidate = await listedCandidate()
    const res = await start(recruiter, { candidateId: String(candidate._id), jobId: String(job._id), body: 'Hi, your profile stood out.' })
    assert.equal(res.status, 201)
    assert.deepEqual([res.body.conversation.job.title, res.body.conversation.counterpart.name, res.body.message.mine], [job.title, candidate.fullName, true])
    assert.equal(await RecruiterActivity.countDocuments({ companyId: company._id, candidateId: candidate._id, type: 'outreach' }), 1)
    assert.deepEqual(await counters(candidate), { unreadMessages: 1, activeApplications: 0, agencyActions: 0, notifications: { unread: 1, sections: { messages: 1 } } })
    assert.deepEqual(await counters(recruiter), { unreadMessages: 0, notifications: { unread: 0, sections: {} } })

    // A second "start" adds to the same thread (one per company and candidate) and is not a new outreach.
    const again = await start(recruiter, { candidateId: String(candidate._id), body: 'Following up.' })
    assert.equal(again.body.conversation.id, res.body.conversation.id)
    assert.equal(await Conversation.countDocuments(), 1)
    assert.equal(await RecruiterActivity.countDocuments({ type: 'outreach' }), 1)
    assert.equal((await counters(candidate)).unreadMessages, 2)
  })

  it('refuses a recruiter a non-discoverable non-applicant, allows a hidden applicant, keeps threads open after hiding', async () => {
    const { user: recruiter, company } = await approvedRecruiter()
    const job = await publish(company, recruiter)
    const hidden = await listedCandidate({ privacy: { discoverable: false, resumeVisible: false, matchingConsent: true } })
    const refused = await start(recruiter, { candidateId: String(hidden._id), body: 'Hello' })
    assert.deepEqual([refused.status, code(refused)], [403, 'FORBIDDEN'])

    await applyRecord(hidden, job)
    assert.equal((await start(recruiter, { candidateId: String(hidden._id), body: 'Thanks for applying.' })).status, 201)

    // U28: the candidate hides after a thread exists; the thread works both ways, a new company cannot start.
    const plus = await applicantCandidate()
    const opened = await start(recruiter, { candidateId: String(plus._id), body: 'Hi there' })
    await User.updateOne({ _id: plus._id }, { 'privacy.discoverable': false })
    assert.equal((await send(recruiter, opened.body.conversation.id, 'Still keen?')).status, 201)
    assert.equal((await start(recruiter, { candidateId: String(plus._id), body: 'And again' })).status, 201)
    assert.equal((await send(plus, opened.body.conversation.id, 'Yes, happy to talk.')).status, 201)
    const { user: other } = await approvedRecruiter()
    assert.equal((await start(other, { candidateId: String(plus._id), body: 'Hello' })).status, 403)
  })

  it('needs an approved recruiter and a job of the own company', async () => {
    const { user: pending } = await approvedRecruiter({ status: 'pending_review' })
    const candidate = await listedCandidate()
    assert.equal((await start(pending, { candidateId: String(candidate._id), body: 'Hi' })).status, 403)
    const { user: recruiter } = await approvedRecruiter()
    const { user: otherRecruiter, company: otherCompany } = await approvedRecruiter()
    const foreign = await publish(otherCompany, otherRecruiter)
    const res = await start(recruiter, { candidateId: String(candidate._id), jobId: String(foreign._id), body: 'Hi' })
    assert.deepEqual([res.status, res.body.error.fields.jobId], [422, 'invalid'])
  })

  it('lets a paid candidate start only with a company they applied to; Free candidates read only', async () => {
    const { user: recruiter, company } = await approvedRecruiter()
    const job = await publish(company, recruiter)
    const { user: otherRecruiter, company: otherCompany } = await approvedRecruiter()
    const otherJob = await publish(otherCompany, otherRecruiter)
    const plus = await applicantCandidate()
    await applyRecord(plus, job, 'not_selected')

    const res = await start(plus, { jobId: String(job._id), body: 'A question about the role.' })
    assert.equal(res.status, 201)
    assert.equal(res.body.conversation.counterpart.name, company.displayName)
    assert.equal((await counters(recruiter)).unreadMessages, 1)
    assert.equal(await RecruiterActivity.countDocuments({ type: 'outreach' }), 0)
    const refused = await start(plus, { jobId: String(otherJob._id), body: 'Hello' })
    assert.deepEqual([refused.status, code(refused)], [403, 'FORBIDDEN'])
    assert.deepEqual((await start(plus, { body: 'Hello' })).body.error.fields, { jobId: 'required' })

    // M-118: a Free candidate reads but neither starts nor replies.
    const free = await applicantCandidate({ plus: false })
    await applyRecord(free, job)
    const startFree = await start(free, { jobId: String(job._id), body: 'Hello' })
    assert.deepEqual([startFree.status, code(startFree), startFree.body.error.params.entitlement], [402, 'PLAN_REQUIRED', 'message_send'])
    const opened = await start(recruiter, { candidateId: String(free._id), body: 'We liked your application.' })
    const view = await thread(free, opened.body.conversation.id)
    assert.equal(view.status, 200)
    assert.equal(view.body.items[0].body, 'We liked your application.')
    assert.equal((await send(free, opened.body.conversation.id, 'Thanks')).status, 402)
  })

  it('does not count a withdrawn application for a new thread on either side; an existing thread stays open', async () => {
    const { user: recruiter, company } = await approvedRecruiter()
    const job = await publish(company, recruiter)

    // Recruiter: a hidden candidate whose only application is withdrawn opens (P6-C5) but cannot be messaged.
    const hidden = await listedCandidate({ privacy: { discoverable: false, resumeVisible: false, matchingConsent: true } })
    await applyRecord(hidden, job, 'withdrawn')
    const profile = await api().get(`${v1}/recruiter/candidates/${hidden._id}`).set(auth(recruiter))
    assert.deepEqual([profile.status, profile.body.canStartConversation], [200, false])
    const refused = await start(recruiter, { candidateId: String(hidden._id), body: 'Hello' })
    assert.deepEqual([refused.status, code(refused)], [403, 'FORBIDDEN'])
    const listed = await listedCandidate()
    assert.equal((await api().get(`${v1}/recruiter/candidates/${listed._id}`).set(auth(recruiter))).body.canStartConversation, true)

    // Candidate: a withdrawn application does not allow a new thread.
    const withdrawn = await applicantCandidate()
    await applyRecord(withdrawn, job, 'withdrawn')
    assert.equal((await start(withdrawn, { jobId: String(job._id), body: 'Hello' })).status, 403)

    // A thread started while the application was active stays open after the withdrawal, both ways.
    const plus = await applicantCandidate()
    const application = await applyRecord(plus, job)
    const opened = await start(plus, { jobId: String(job._id), body: 'A question about the role.' })
    await Application.updateOne({ _id: application._id }, { status: 'withdrawn' })
    assert.equal((await start(plus, { jobId: String(job._id), body: 'One more question.' })).body.conversation.id, opened.body.conversation.id)
    assert.equal((await send(plus, opened.body.conversation.id, 'Thanks')).status, 201)
    assert.equal((await send(recruiter, opened.body.conversation.id, 'You are welcome.')).status, 201)
  })
})

describe('messages, reading and access (M-086, M-087, M-094)', () => {
  it('limits a message to 2,000 characters of text', async () => {
    const { user: recruiter } = await approvedRecruiter()
    const candidate = await listedCandidate()
    const long = await start(recruiter, { candidateId: String(candidate._id), body: 'x'.repeat(2001) })
    assert.deepEqual([long.status, long.body.error.fields.body, long.body.error.params.max], [422, 'too_long', 2000])
    assert.equal((await start(recruiter, { candidateId: String(candidate._id), body: '   ' })).body.error.fields.body, 'required')
    assert.equal((await start(recruiter, { candidateId: String(candidate._id), body: 'x'.repeat(2000) })).status, 201)
  })

  it('marks the other side read, clears the badge, records the reply and hides the plan from recruiters', async () => {
    const { user: recruiter, company } = await approvedRecruiter()
    const candidate = await applicantCandidate()
    const { body } = await start(recruiter, { candidateId: String(candidate._id), body: 'Hi' })
    const id = body.conversation.id
    assert.equal((await inbox(candidate)).items[0].unread, 1)
    assert.equal((await read(candidate, id)).status, 204)
    assert.equal((await counters(candidate)).unreadMessages, 0)
    assert.ok((await Message.findOne({ conversationId: id })).readAt)

    await send(candidate, id, 'Hello back')
    await send(candidate, id, 'And one more thing')
    assert.equal((await counters(recruiter)).unreadMessages, 2)
    // M-081: one "replied" event per answer to the recruiter, not per message.
    assert.equal(await RecruiterActivity.countDocuments({ companyId: company._id, type: 'message_reply' }), 1)
    const recruiterView = await thread(recruiter, id)
    assert.deepEqual(recruiterView.body.items.map((message) => [message.senderRole, message.mine]), [['recruiter', true], ['candidate', false], ['candidate', false]])
    // M-087: nothing about the candidate's plan reaches the recruiter.
    assert.doesNotMatch(JSON.stringify([recruiterView.body, await inbox(recruiter)]), /plan|plus|entitle/i)
    await read(recruiter, id)
    assert.equal((await counters(recruiter)).unreadMessages, 0)
    assert.equal((await inbox(recruiter)).items[0].lastMessagePreview, 'And one more thing')
  })

  it('keeps each thread to its own candidate and company', async () => {
    const { user: recruiter } = await approvedRecruiter()
    const candidate = await listedCandidate()
    const { body } = await start(recruiter, { candidateId: String(candidate._id), body: 'Hi' })
    const { user: otherRecruiter } = await approvedRecruiter()
    const stranger = await createUser({ role: 'candidate' })
    assert.equal((await thread(otherRecruiter, body.conversation.id)).status, 404)
    assert.equal((await thread(stranger, body.conversation.id)).status, 404)
    assert.equal((await read(stranger, body.conversation.id)).status, 404)
    assert.deepEqual((await inbox(otherRecruiter)).items, [])
  })

  it('grows the inbox and a thread by a limit (2026-12-03): the newest rows, the total, and whether earlier messages exist', async () => {
    const { user: recruiter } = await approvedRecruiter()
    const candidates = [await listedCandidate(), await listedCandidate(), await listedCandidate()]
    const ids = []
    for (const candidate of candidates) ids.push((await start(recruiter, { candidateId: String(candidate._id), body: 'Hi' })).body.conversation.id)
    const page = (await api().get(`${v1}/conversations?limit=2`).set(auth(recruiter))).body
    assert.deepEqual([page.items.map((item) => item.id), page.total, page.limit], [[ids[2], ids[1]], 3, 2])
    assert.equal((await inbox(recruiter)).items.length, 3)
    const index = (await api().get(`${v1}/conversations/index`).set(auth(recruiter))).body.items
    assert.deepEqual(index.map((item) => item.counterpartId).sort(), candidates.map((candidate) => String(candidate._id)).sort())

    const base = Date.now()
    await Message.insertMany([1, 2, 3, 4].map((n) => ({ conversationId: ids[0], senderId: recruiter._id, senderRole: 'recruiter', body: `Note ${n}`, createdAt: new Date(base + n * 1000) })))
    const latest = (await api().get(`${v1}/conversations/${ids[0]}/messages?limit=2`).set(auth(recruiter))).body
    assert.deepEqual([latest.items.map((message) => message.body), latest.total, latest.hasEarlier], [['Note 3', 'Note 4'], 5, true])
    const all = (await thread(recruiter, ids[0])).body
    assert.deepEqual([all.items.map((message) => message.body), all.hasEarlier], [['Hi', 'Note 1', 'Note 2', 'Note 3', 'Note 4'], false])
  })
})

describe('the new-message email (M-089, U13)', () => {
  it('waits 15 minutes unread, then at most one email per thread and side per 60 minutes, in the recipient’s language', async () => {
    const { user: recruiter } = await approvedRecruiter()
    const candidate = await listedCandidate({ language: 'es' })
    const { body } = await start(recruiter, { candidateId: String(candidate._id), body: 'Hola' })
    await tickAt(14 * MINUTE)
    assert.equal(mailTo(candidate.email, 'new_message').length, 0)
    await tickAt(15 * MINUTE + 5000)
    const [mail] = mailTo(candidate.email, 'new_message')
    assert.equal(mail.language, 'es')
    assert.match(mail.subject, /Nuevo mensaje de .*Studio/)
    assert.match(mail.params.link, new RegExp(`/candidate/messages/${body.conversation.id}$`))

    // A second unread message soon after: no email within the hour of the first one.
    await send(recruiter, body.conversation.id, 'Una cosa más')
    await tickAt(35 * MINUTE)
    assert.equal(mailTo(candidate.email, 'new_message').length, 1)
    await tickAt(76 * MINUTE)
    assert.equal(mailTo(candidate.email, 'new_message').length, 2)
  })

  it('sends nothing when the message is read in time, and emails the recruiter about replies', async () => {
    const { user: recruiter } = await approvedRecruiter()
    const candidate = await applicantCandidate()
    const { body } = await start(recruiter, { candidateId: String(candidate._id), body: 'Hi' })
    await read(candidate, body.conversation.id)
    await tickAt(16 * MINUTE)
    assert.equal(mailTo(candidate.email, 'new_message').length, 0)

    await send(candidate, body.conversation.id, 'Hello')
    await tickAt(16 * MINUTE)
    const [mail] = mailTo(recruiter.email, 'new_message')
    assert.equal(mail.params.sender, candidate.fullName)
    assert.match(mail.params.link, /\/recruiter\/messages\//)
  })

  it('respects the Messages email switch (P11b-Q12)', async () => {
    const { user: recruiter } = await approvedRecruiter()
    const candidate = await listedCandidate({ emailOff: ['messages'] })
    await start(recruiter, { candidateId: String(candidate._id), body: 'Hi' })
    await tickAt(16 * MINUTE)
    assert.equal(mailTo(candidate.email).length, 0)
    assert.equal(await EmailLog.countDocuments({ type: 'new_message', status: 'skipped_toggle' }), 1)
  })
})

describe('suggested replies', () => {
  const suggestions = (user, id) => api().get(`${v1}/conversations/${id}/reply-suggestions`).set(auth(user))

  it("suggests replies to the other side's latest message from the last four only and the thread's facts, cached per message; AI plans only", async () => {
    aiStub.reset()
    aiStub.reply = () => ({ replies: [' Yes, happy to talk. ', 'Could you share more about the role?', 'Thanks, not right now.', 'A fourth one'] })
    const { user: recruiter, company } = await approvedRecruiter()
    await publish(company, recruiter)
    const candidate = await applicantCandidate()
    const opened = await start(recruiter, { candidateId: String(candidate._id), body: 'Hi, your profile stood out.' })
    const id = opened.body.conversation.id
    for (const body of ['Are you open to a call?', 'We are hiring a designer.', 'Remote is possible.', 'Reply when you can.']) await send(recruiter, id, body)

    const res = await suggestions(candidate, id)
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.replies, ['Yes, happy to talk.', 'Could you share more about the role?', 'Thanks, not right now.'])
    const input = JSON.parse(aiStub.calls.at(-1).input)
    assert.deepEqual(input.messages.map((message) => message.text), ['Are you open to a call?', 'We are hiring a designer.', 'Remote is possible.', 'Reply when you can.'])
    assert.ok(input.messages.every((message) => message.from === 'them'))
    // The thread names no job and there is no application: the company's open job closest to the candidate, flagged.
    assert.equal(input.job.title, 'Senior Product Designer')
    assert.equal(input.job.inferred, true)
    assert.deepEqual(input.openRoles, ['Senior Product Designer'])
    assert.equal(input.company.name, company.displayName)
    assert.equal(input.candidate.name, candidate.fullName)
    assert.equal('salaryMin' in input.candidate, false, 'never the candidate salary')
    await suggestions(candidate, id)
    assert.equal(aiStub.calls.filter((call) => call.text?.format.name === 'reply_suggestions').length, 1, 'cached per message')

    // Nothing to answer once the latest message is the reader's own; the recruiter gets them for the reply.
    await send(candidate, id, 'Yes, happy to talk.')
    assert.deepEqual((await suggestions(candidate, id)).body.replies, [])
    assert.equal((await suggestions(recruiter, id)).body.replies.length, 3)

    // A Free candidate and a recruiter without Recruiter Plus: PLAN_REQUIRED.
    const free = await applicantCandidate({ plus: false })
    const freeThread = (await start(recruiter, { candidateId: String(free._id), body: 'Hello' })).body.conversation.id
    assert.equal((await suggestions(free, freeThread)).status, 402)
    const { user: freeRecruiter } = await approvedRecruiter({ plus: false })
    assert.equal((await suggestions(freeRecruiter, id)).status, 402)
    aiStub.reset()
  })
})
