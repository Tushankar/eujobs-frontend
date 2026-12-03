import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import { Application } from '../modules/applications/applications.model.js'
import { CandidateProfile } from '../modules/candidates/candidates.model.js'
import { Company } from '../modules/companies/companies.model.js'
import { ProfileView } from '../modules/discovery/discovery.model.js'
import { Job, SavedJob } from '../modules/jobs/jobs.model.js'
import { User } from '../modules/users/users.model.js'
import { JobRun } from '../jobs/models.js'
import { seedCatalog } from '../seed/catalog.js'
import { PLACES } from '../seed/data/places.js'
import { api, auth, createUser, useTestDb } from './helpers/index.js'
import { approvedRecruiter, jobBody, listedCandidate } from './helpers/market.js'
import { useFakePlaces } from './helpers/places.js'

useTestDb([User, Company, Job, SavedJob, CandidateProfile, ProfileView, JobRun, Application])
useFakePlaces()
before(() => seedCatalog())

const create = (user, body) => api().post('/api/v1/recruiter/jobs').set(auth(user)).send(body)
const update = (user, id, body) => api().put(`/api/v1/recruiter/jobs/${id}`).set(auth(user)).send(body)
const setStatus = (user, id, status) => api().patch(`/api/v1/recruiter/jobs/${id}/status`).set(auth(user)).send({ status })
async function published(user, body) {
  const { id } = (await create(user, jobBody(body))).body
  const res = await setStatus(user, id, 'published')
  assert.equal(res.status, 200, JSON.stringify(res.body))
  return res.body
}
const findJobs = (user, query = '') => api().get(`/api/v1/jobs${query}`).set(auth(user))

describe('recruiter jobs (§3.7, M-033 … M-041, P4-D6 … D8)', () => {
  it('creates a draft from step 1 only and publishes once every step is valid (M-039)', async () => {
    const { user } = await approvedRecruiter()
    const draft = await create(user, { title: 'Designer', employmentType: 'contract' })
    assert.deepEqual([draft.status, draft.body.status, draft.body.company.displayName], [201, 'draft', `${user.fullName} Studio`])
    const invalid = await setStatus(user, draft.body.id, 'published')
    assert.equal(invalid.status, 422)
    // 2026-11-24: the sector is on step 1 (basics).
    assert.equal(invalid.body.error.params.step, 'basics')
    assert.deepEqual(Object.keys(invalid.body.error.fields).sort(), ['brief', 'experienceYears', 'level', 'requiredSkills', 'sector', 'workPreference'])

    const saved = await update(user, draft.body.id, jobBody({ title: 'Designer', employmentType: 'contract' }))
    assert.equal(saved.body.status, 'draft')
    const live = await setStatus(user, draft.body.id, 'published')
    assert.deepEqual([live.body.status, Boolean(live.body.firstPublishedAt)], ['published', true])
  })

  it('applies the field limits with the wizard step (M-033, U26)', async () => {
    const { user } = await approvedRecruiter()
    const cases = [
      [{ title: 'UX' }, { title: 'too_short' }, 'basics'],
      [{ requiredSkills: ['Figma', 'figma'] }, { requiredSkills: 'duplicate' }, 'required-skills'],
      [{ preferredSkills: ['FIGMA'] }, { preferredSkills: 'in_both' }, 'preferred-skills'],
      [{ experienceYears: 51 }, { experienceYears: 'too_big' }, 'experience'],
      [{ salary: { min: 0, max: 100_000_001, period: 'year' } }, { 'salary.max': 'too_big' }, 'location'],
      [{ salary: { min: 90000, max: 80000, period: 'year' } }, { 'salary.max': 'below_min' }, 'location'],
      [{ requiredSkills: Array.from({ length: 21 }, (_, i) => `Skill ${i}`) }, { requiredSkills: 'too_many' }, 'required-skills'],
      [{ responsibilities: ['x'.repeat(301)] }, { 'responsibilities.0': 'too_long' }, 'responsibilities'],
      [{ requiredLanguages: [{ code: 'de', minLevel: 'b2' }, { code: 'de', minLevel: 'c1' }] }, { requiredLanguages: 'duplicate' }, 'experience'],
    ]
    for (const [override, fields, step] of cases) {
      const res = await create(user, jobBody(override))
      assert.equal(res.status, 422, JSON.stringify(override))
      assert.deepEqual(res.body.error.fields, fields)
      assert.equal(res.body.error.params.step, step)
    }
  })

  it('locks the salary currency to the job country; Remote pays in the chosen currency, EUR by default (M-131, OD2, OQ-6i)', async () => {
    const { user } = await approvedRecruiter()
    const warsaw = await create(user, jobBody({ placeId: PLACES.warsaw.placeId, salary: { min: 9000, max: 12000, period: 'month' } }))
    assert.deepEqual([warsaw.body.country, warsaw.body.salary.currency, warsaw.body.salary.period], ['PL', 'PLN', 'month'])
    const remote = await create(user, jobBody({ workPreference: 'remote', placeId: null, remoteCountries: ['pl', 'DE'] }))
    assert.deepEqual([remote.body.country, remote.body.location, remote.body.remoteCountries, remote.body.salary.currency], ['REMOTE', null, ['PL', 'DE'], 'EUR'])
    const bad = await create(user, jobBody({ workPreference: 'remote', remoteCountries: ['KP'] }))
    assert.deepEqual(bad.body.error.fields, { remoteCountries: 'invalid' })

    // Worldwide since 2026-11-16: any enabled country is eligible, and a remote job pays in the recruiter's currency.
    const world = await create(user, jobBody({ workPreference: 'remote', placeId: null, remoteCountries: ['US', 'IN'], salary: { min: 90000, max: 120000, period: 'year', currency: 'usd' } }))
    assert.deepEqual([world.body.remoteCountries, world.body.salary.currency], [['US', 'IN'], 'USD'])
    const unknown = await create(user, jobBody({ workPreference: 'remote', placeId: null, salary: { min: 1, max: 2, period: 'year', currency: 'XXX' } }))
    assert.deepEqual(unknown.body.error.fields, { 'salary.currency': 'invalid' })
    // A city job keeps its country's currency whatever is sent.
    const london = await create(user, jobBody({ placeId: PLACES.london.placeId, salary: { min: 1, max: 2, period: 'year', currency: 'USD' } }))
    assert.equal(london.body.salary.currency, 'GBP')
  })

  it('follows the status transitions, deletes drafts only and respects the restricted lock (M-038, M-040, M-167)', async () => {
    const { user, company } = await approvedRecruiter()
    const job = await published(user)
    assert.equal((await setStatus(user, job.id, 'draft')).body.error.code, 'CONFLICT')
    assert.equal((await setStatus(user, job.id, 'paused')).body.status, 'paused')
    assert.equal((await setStatus(user, job.id, 'closed')).body.status, 'closed')
    const reopened = await setStatus(user, job.id, 'published')
    assert.deepEqual([reopened.body.status, reopened.body.firstPublishedAt], ['published', job.firstPublishedAt])
    assert.equal((await api().delete(`/api/v1/recruiter/jobs/${job.id}`).set(auth(user))).body.error.code, 'CONFLICT')
    const draft = await create(user, jobBody())
    assert.equal((await api().delete(`/api/v1/recruiter/jobs/${draft.body.id}`).set(auth(user))).status, 204)

    await setStatus(user, job.id, 'paused')
    await Job.updateOne({ _id: job.id }, { restricted: { reason: 'Misleading pay', at: new Date() } })
    const locked = await setStatus(user, job.id, 'published')
    assert.deepEqual([locked.status, locked.body.error.code], [409, 'LOCKED'])

    const list = (await api().get('/api/v1/recruiter/jobs').set(auth(user))).body
    assert.deepEqual(list.statusCounts, { published: 0, paused: 1, draft: 0, closed: 0 })
    // Another company's job is not found.
    const other = await approvedRecruiter()
    assert.equal((await api().get(`/api/v1/recruiter/jobs/${job.id}`).set(auth(other.user))).status, 404)
    assert.ok(company)
  })

  it('pages the Jobs table with the tab, search and column sort on the server (2026-12-03)', async () => {
    const { user } = await approvedRecruiter()
    for (const title of ['Zeta engineer', 'alpha designer', 'Beta analyst']) await create(user, jobBody({ title }))
    const live = await published(user, { title: 'Ópera manager' })
    const list = async (query) => (await api().get(`/api/v1/recruiter/jobs${query}`).set(auth(user))).body
    const first = await list('?page=1&pageSize=2&sort=title&direction=asc')
    assert.deepEqual([first.total, first.page, first.pageSize, first.items.map((job) => job.title)], [4, 1, 2, ['alpha designer', 'Beta analyst']])
    const second = await list('?page=2&pageSize=2&sort=title&direction=asc')
    assert.deepEqual(second.items.map((job) => job.title), ['Ópera manager', 'Zeta engineer'])
    // The tab counts cover every job, whatever the page, tab or search.
    assert.deepEqual(second.statusCounts, { published: 1, paused: 0, draft: 3, closed: 0 })
    const tab = await list('?page=1&status=published&q=zeta')
    assert.deepEqual([tab.total, tab.statusCounts.draft], [0, 3])
    assert.deepEqual((await list('?page=1&status=published')).items.map((job) => job.id), [live.id])
    assert.deepEqual((await list('?page=1&q=opera')).items.map((job) => job.title), ['Ópera manager'])
    assert.equal((await list('?page=1&sort=status&direction=asc')).items[0].status, 'published')
    assert.equal((await list('?page=1&sort=status&direction=desc')).items[0].status, 'draft')
    // Without `page` every job (pickers, Overview).
    assert.equal((await list('')).items.length, 4)
  })

  it('keeps live edits publishable (M-037)', async () => {
    const { user } = await approvedRecruiter()
    const job = await published(user)
    const renamed = await update(user, job.id, jobBody({ title: 'Lead Product Designer' }))
    assert.equal(renamed.body.title, 'Lead Product Designer')
    const broken = await update(user, job.id, jobBody({ brief: 'Too short' }))
    assert.deepEqual([broken.body.error.fields, broken.body.error.params.step], [{ brief: 'too_short' }, 'responsibilities'])
  })

  it('counts relevant candidates with the skill fallback (M-051, P4-D9) and refreshes nightly (U7)', async () => {
    const { user } = await approvedRecruiter()
    await listedCandidate({ profile: { skills: ['Figma'] } })
    await listedCandidate({ city: 'berlin', profile: { skills: ['Figma'], rightToWork: [{ region: 'GB', status: 'citizen_settled' }] } })
    await listedCandidate({ city: 'berlin', profile: { skills: ['Figma'] } })
    await listedCandidate({ profile: { skills: ['Excel'] } })
    await listedCandidate({ profile: { skills: ['Figma'] }, privacy: { discoverable: false, resumeVisible: false, matchingConsent: true } })
    const job = await published(user)
    assert.equal(job.relevantCount, 2)
    await listedCandidate({ profile: { skills: ['Design Systems'] } })
    await api().post('/api/v1/_test/scheduler/tick').send({ now: new Date().toISOString() })
    // Scored: the Berlin candidate with a UK right to work is no longer capped for this London job (owner 2026-11-16:
    // a right to work there counts like living there), so they stay relevant next to the new one.
    assert.equal((await Job.findById(job.id)).relevantCount, 4)
  })

  it('lists exactly the relevant candidates behind "N relevant" on Jobs', async () => {
    const { user } = await approvedRecruiter()
    const figma = await listedCandidate({ fullName: 'Figma Person', profile: { skills: ['Figma'] } })
    await listedCandidate({ fullName: 'Excel Person', profile: { skills: ['Excel'] } })
    const job = await published(user)
    assert.equal(job.relevantCount, 1)
    const list = (query) => api().get(`/api/v1/recruiter/candidates?jobId=${job.id}${query}`).set(auth(user))
    const all = await list('')
    assert.equal(all.status, 200, JSON.stringify(all.body))
    assert.equal(all.body.items.length, 2)
    const relevant = (await list('&relevant=1')).body
    assert.deepEqual(relevant.items.map((item) => item.id), [String(figma._id)])
    // The filters still narrow the relevant list.
    assert.equal((await list('&relevant=1&q=nobody')).body.items.length, 0)
  })

  it('runs the quality checks and suggests skills of the company market (M-060, P4-D5)', async () => {
    const { user } = await approvedRecruiter()
    const checks = (await api().post('/api/v1/recruiter/jobs/quality-checks').set(auth(user)).send({ title: 'Designer', requiredSkills: ['Figma'] })).body.items
    assert.deepEqual(checks.map((check) => [check.key, check.ok]), [
      ['title_words', false],
      ['brief_length', false],
      ['responsibilities', false],
      ['required_skills', false],
      ['salary_range', false],
    ])
    await published(user, { requiredSkills: ['Figma', 'Framer'] })
    await published(user, { requiredSkills: ['Figma'], preferredSkills: [] })
    const berlin = await approvedRecruiter({ city: 'berlin' })
    await published(berlin.user, { placeId: PLACES.berlin.placeId, requiredSkills: ['Fotografie'] })
    const suggestions = (await api().get('/api/v1/skills/suggestions?q=f').set(auth(user))).body.items
    assert.deepEqual(suggestions, ['Figma', 'Framer', 'Fotografie'])
  })

  it('refuses recruiters who are not approved and candidates (M-151)', async () => {
    const pending = await createUser({ role: 'recruiter', status: 'pending_review' })
    assert.equal((await api().get('/api/v1/recruiter/jobs').set(auth(pending))).body.error.code, 'RECRUITER_NOT_APPROVED')
    const candidate = await createUser()
    assert.equal((await api().get('/api/v1/recruiter/jobs').set(auth(candidate))).body.error.code, 'FORBIDDEN')
  })
})

describe('candidate job browsing (M-043, M-044, M-052, M-053, OD2, U8, U25, P4-Q4)', () => {
  it('lists only published jobs of approved, unrestricted companies in the picker view', async () => {
    const acme = await approvedRecruiter()
    const suspended = await approvedRecruiter()
    const visible = await published(acme.user)
    await published(suspended.user)
    await User.updateOne({ _id: suspended.user._id }, { status: 'suspended' })
    const restricted = await published(acme.user, { title: 'Restricted role' })
    await Job.updateOne({ _id: restricted.id }, { restricted: { reason: 'x', at: new Date() } })
    await create(acme.user, jobBody({ title: 'Draft role' }))
    const remote = await published(acme.user, { workPreference: 'remote', placeId: null, remoteCountries: ['PL'] })
    await published(acme.user, { placeId: PLACES.berlin.placeId, title: 'Berlin role' })

    const candidate = await createUser({ pickerCountry: 'GB', jobsWorldwide: false })
    const gb = (await findJobs(candidate)).body
    assert.deepEqual(gb.items.map((job) => job.id), [visible.id])
    assert.deepEqual(gb.view, { country: 'GB', currency: 'GBP' })
    assert.deepEqual(gb.items[0].company.displayName, `${acme.user.fullName} Studio`)

    const remoteViewer = await createUser({ pickerCountry: 'REMOTE', jobsWorldwide: false })
    const remoteView = (await findJobs(remoteViewer)).body
    // Remote jobs pay in different currencies (2026-11-16), so the view has none.
    assert.deepEqual([remoteView.items.map((job) => job.id), remoteView.view.currency], [[remote.id], null])
    assert.deepEqual((await findJobs(remoteViewer, '?eligible=PL')).body.items.map((job) => job.id), [remote.id])
    assert.deepEqual((await findJobs(remoteViewer, '?eligible=DE')).body.items, [])

    // Owner 2026-11-16: a candidate who has not picked Remote or a country browses every visible job.
    const worldwide = (await findJobs(await createUser({ pickerCountry: 'GB' }))).body
    assert.equal(worldwide.items.length, 3)
    assert.deepEqual(new Set(worldwide.items.map((job) => job.id)).has(remote.id) && new Set(worldwide.items.map((job) => job.id)).has(visible.id), true)
    assert.deepEqual(worldwide.view, { country: 'WORLDWIDE', currency: null })
  })

  it('filters by keywords, level, work mode, city and annual salary, and sorts (§3.6, U25, P4-Q4)', async () => {
    const { user } = await approvedRecruiter()
    const monthly = await published(user, { title: 'Brand Designer', level: 'mid', salary: { min: 5000, max: 6000, period: 'month' } })
    const yearly = await published(user, { title: 'Design Lead', level: 'lead', workPreference: 'on_site', visaSponsorship: true, salary: { min: 65000, max: 70000, period: 'year' } })
    const unpaid = await published(user, { title: 'Junior Designer', level: 'junior', salary: null, placeId: PLACES.manchester.placeId })
    const candidate = await createUser({ pickerCountry: 'GB', language: 'es', jobsWorldwide: false })
    const ids = async (query) => (await findJobs(candidate, query)).body.items.map((job) => job.id)
    // Worldwide mixes currencies, so it ignores the minimum salary (owner 2026-11-16).
    assert.equal((await findJobs(await createUser({ pickerCountry: 'GB' }), '?salaryMin=71000')).body.items.length, 3)

    // 6,000 a month = 72,000 a year.
    assert.deepEqual(await ids('?salaryMin=71000'), [monthly.id])
    assert.deepEqual(await ids('?sort=salary'), [monthly.id, yearly.id, unpaid.id])
    assert.deepEqual(await ids('?level=lead,junior&sort=newest'), [unpaid.id, yearly.id])
    assert.deepEqual(await ids('?workPreference=on_site'), [yearly.id])
    assert.deepEqual(await ids(`?placeId=${PLACES.manchester.placeId}`), [unpaid.id])
    // Every keyword must match; labels count in the user's language ("Presencial" = on-site).
    assert.deepEqual(await ids('?q=presencial%20LEAD'), [yearly.id])
    assert.deepEqual(await ids('?q=figma%20brand'), [monthly.id])
    assert.deepEqual(await ids('?q=nothing'), [])
    // Only jobs that sponsor a work visa (2026-11-16), and the card says so.
    assert.deepEqual(await ids('?visaSponsorship=1'), [yearly.id])
    assert.equal((await findJobs(candidate, '?visaSponsorship=1')).body.items[0].visaSponsorship, true)
    assert.equal((await findJobs(candidate, '?visaSponsorship=yes')).status, 422)
  })

  it('shows the overlap label, the U8 recommendations and the saved-job states (M-043, M-065)', async () => {
    const { user } = await approvedRecruiter()
    const strong = await published(user, { requiredSkills: ['Figma', 'Design Systems'] })
    const weak = await published(user, { title: 'Research Lead', requiredSkills: ['Figma', 'User Research'], preferredSkills: [] })
    const none = await published(user, { title: 'Data Analyst', requiredSkills: ['SQL'], preferredSkills: [] })
    const candidate = await listedCandidate({ profile: { skills: ['Figma', 'Design Systems', 'Prototyping'] } })

    const list = (await findJobs(candidate)).body.items
    assert.deepEqual(list.map((job) => [job.id, job.overlap.count, job.overlap.total]), [
      [strong.id, 3, 3],
      [weak.id, 1, 2],
      [none.id, 0, 1],
    ])
    assert.equal('score' in list[0], false)
    const recommended = (await api().get('/api/v1/jobs/recommended').set(auth(candidate))).body
    assert.deepEqual([recommended.items.map((job) => job.id), recommended.newThisWeek], [[strong.id, weak.id], 2])

    assert.equal((await api().put(`/api/v1/candidate/saved-jobs/${weak.id}`).set(auth(candidate))).body.saved, true)
    await setStatus(user, weak.id, 'paused')
    const details = await api().get(`/api/v1/jobs/${weak.id}`).set(auth(candidate))
    assert.deepEqual([details.status, details.body.accepting, details.body.saved], [200, false, true])
    const stranger = await createUser()
    assert.equal((await api().get(`/api/v1/jobs/${weak.id}`).set(auth(stranger))).status, 404)
    assert.equal((await api().put(`/api/v1/candidate/saved-jobs/${weak.id}`).set(auth(stranger))).status, 404)
    const saved = (await api().get('/api/v1/candidate/saved-jobs').set(auth(candidate))).body.items
    assert.deepEqual(saved.map((job) => [job.id, job.accepting]), [[weak.id, false]])

    const overview = (await api().get('/api/v1/candidate/overview').set(auth(candidate))).body
    assert.deepEqual(overview, { recommended: { count: 1, newThisWeek: 1, byScore: false }, savedJobs: 1, profileViews: { last30: 0, previous30: 0 } })
  })

  it('pages Find jobs, For you and Saved jobs for "Show more" (2026-12-03)', async () => {
    const { user } = await approvedRecruiter()
    const jobs = []
    for (const title of ['Product Designer', 'UI Designer', 'UX Designer']) jobs.push(await published(user, { title, requiredSkills: ['Figma'], preferredSkills: [] }))
    const candidate = await listedCandidate({ profile: { skills: ['Figma'] } })
    const page = async (path) => (await api().get(`/api/v1${path}`).set(auth(candidate))).body
    const first = await page('/jobs?sort=newest&pageSize=2')
    const second = await page('/jobs?sort=newest&pageSize=2&page=2')
    assert.deepEqual([first.items.length, second.items.length, first.total, second.total, second.page, second.pageSize], [2, 1, 3, 3, 2, 2])
    assert.equal(new Set([...first.items, ...second.items].map((job) => job.id)).size, 3)
    assert.deepEqual(second.view, first.view)
    const forYou = await page('/jobs/recommended?pageSize=1&page=3')
    assert.deepEqual([forYou.items.length, forYou.total, forYou.page, forYou.newThisWeek], [1, 3, 3, 3])
    for (const job of jobs) await api().put(`/api/v1/candidate/saved-jobs/${job.id}`).set(auth(candidate))
    const saved = await page('/candidate/saved-jobs?pageSize=2&page=2')
    assert.deepEqual([saved.items.map((job) => job.id), saved.total], [[jobs[0].id], 3])
    // A new job shows in the next search at once (the kept list follows job writes).
    await published(user, { title: 'Visual Designer', requiredSkills: ['Figma'], preferredSkills: [] })
    assert.equal((await page('/jobs?sort=newest&pageSize=2')).total, 4)
  })

  it('leaves jobs the candidate applied to out of For you and its count; a withdrawn one comes back (owner 2026-11-20)', async () => {
    const { user, company } = await approvedRecruiter()
    const applied = await published(user, { requiredSkills: ['Figma', 'Design Systems'] })
    const withdrawn = await published(user, { title: 'Research Lead', requiredSkills: ['Figma', 'User Research'], preferredSkills: [] })
    const open = await published(user, { title: 'UI Designer', requiredSkills: ['Figma'], preferredSkills: [] })
    const candidate = await listedCandidate({ profile: { skills: ['Figma', 'Design Systems', 'Prototyping'] } })
    const application = (jobId, status) =>
      Application.create({ candidateId: candidate._id, jobId, companyId: company._id, status, stageId: new User()._id, appliedAt: new Date(), consentAt: new Date() })
    await application(applied.id, 'applied')
    await application(withdrawn.id, 'withdrawn')

    const forYou = (await api().get('/api/v1/jobs/recommended').set(auth(candidate))).body
    assert.deepEqual(forYou.items.map((job) => job.id).sort(), [withdrawn.id, open.id].sort())
    assert.deepEqual([forYou.total, forYou.newThisWeek], [2, 2])
    assert.deepEqual((await api().get('/api/v1/candidate/overview').set(auth(candidate))).body.recommended, { count: 2, newThisWeek: 2, byScore: false })
    // Find jobs still lists the applied job, with its application.
    const found = (await findJobs(candidate)).body.items.find((job) => job.id === applied.id)
    assert.equal(found.application.status, 'applied')
  })

  it('marks the company verified while it is approved and its recruiter active (P10-Q8)', async () => {
    const { user, company } = await approvedRecruiter()
    const job = await published(user)
    const candidate = await listedCandidate()
    const cardOf = async () => (await findJobs(candidate)).body.items.find((item) => item.id === job.id)
    assert.equal((await cardOf()).company.verified, true)
    assert.equal((await api().get(`/api/v1/jobs/${job.id}`).set(auth(candidate))).body.company.verified, true)
    await api().put(`/api/v1/candidate/saved-jobs/${job.id}`).set(auth(candidate))
    assert.equal((await api().get('/api/v1/jobs/recommended').set(auth(candidate))).body.items[0].company.verified, true)

    // Suspended: the job leaves Find jobs (M-044); where the candidate still sees it, the tick is gone.
    await User.updateOne({ _id: user._id }, { status: 'suspended' })
    assert.equal(await cardOf(), undefined)
    const details = (await api().get(`/api/v1/jobs/${job.id}`).set(auth(candidate))).body
    assert.deepEqual([details.accepting, details.company.verified], [false, false])
    const [saved] = (await api().get('/api/v1/candidate/saved-jobs').set(auth(candidate))).body.items
    assert.deepEqual([saved.id, saved.company.verified], [job.id, false])

    // Active again but the company never approved (no verifiedAt): no tick either.
    await User.updateOne({ _id: user._id }, { status: 'active' })
    await Company.updateOne({ _id: company._id }, { $unset: { verifiedAt: 1 } })
    assert.equal((await cardOf()).company.verified, false)
  })

  it('hides drafts from candidates (P4-17)', async () => {
    const { user } = await approvedRecruiter()
    const draft = await create(user, jobBody())
    const candidate = await createUser()
    assert.equal((await api().get(`/api/v1/jobs/${draft.body.id}`).set(auth(candidate))).status, 404)
  })
})
