import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import DemandedSkillsCard from '../DemandedSkillsCard.jsx'
import RecentActivityCard from '../RecentActivityCard.jsx'
import { BarChart, Meter, MiniBars, SplitBar, Swatch, TrendChart } from './DashboardCharts.jsx'
import { Card, Change, Section, Tile, useCanOpen } from './dashboardParts.jsx'
import styles from './Dashboard.module.css'

/* Admin › Dashboard sections (2026-11-30): one per area, each shown only when the server sent it (the admin's permissions). */

const ROLE_TONES = { candidate: 'c1', recruiter: 'c2', agency: 'c3' }
const DAY = 24 * 60 * 60 * 1000

/** Candidates, recruiters and agencies. */
export function PeopleSection({ people, fmt }) {
  const { t } = useTranslation('adminDashboard')
  const roles = Object.entries(people.roles)
  const all = roles.reduce((sum, [, role]) => sum + role.total, 0)
  const { profiles } = people
  return (
    <Section id="people" title={t('people.title')} description={t('people.description')} link="/admin/candidates" linkLabel={t('people.link')}>
      <div className={styles.row}>
        <Card title={t('people.newTitle')} description={t('people.newDescription')} wide>
          <ul className={styles.roleList}>
            {roles.map(([role, data]) => (
              <li key={role} className={styles.roleRow} data-role={role}>
                <div className={styles.roleText}>
                  <p className={styles.roleName}>
                    <Swatch tone={ROLE_TONES[role]} />
                    {t(`people.roles.${role}`)}
                  </p>
                  <p className={styles.roleValue}>
                    {fmt.number(data.now)} <span>{t('people.newCount')}</span>
                  </p>
                  <p className={styles.roleMeta}>
                    <Change now={data.now} previous={data.previous} />
                    <span>{t('people.totalCount', { count: data.total, total: fmt.number(data.total) })}</span>
                  </p>
                </div>
                <MiniBars
                  values={data.values}
                  tone={ROLE_TONES[role]}
                  summary={t('people.barsLabel', { role: t(`people.roles.${role}`), values: data.values.map((value, index) => `${fmt.labels[index]}: ${value}`).join(', ') })}
                />
              </li>
            ))}
          </ul>
        </Card>
        <div className={styles.stack}>
          <Card title={t('people.splitTitle')}>
            <SplitBar
              parts={roles.map(([role, data]) => ({ key: role, value: data.total, tone: ROLE_TONES[role] }))}
              summary={roles.map(([role, data]) => `${t(`people.roles.${role}`)} ${fmt.percent(data.total, all)}`).join(', ')}
            />
            <ul className={styles.legend}>
              {roles.map(([role, data]) => (
                <li key={role}>
                  <Swatch tone={ROLE_TONES[role]} />
                  <span className={styles.legendName}>{t(`people.roles.${role}`)}</span>
                  <strong>{fmt.number(data.total)}</strong>
                  <span className={styles.legendShare}>{fmt.percent(data.total, all)}</span>
                </li>
              ))}
            </ul>
            <p className={styles.footnote}>{t('people.activeAccounts', { active: fmt.number(roles.reduce((sum, [, role]) => sum + role.active, 0)), total: fmt.number(all) })}</p>
          </Card>
          <Card title={t('people.profilesTitle')} description={t('people.profilesDescription', { count: profiles.total, total: fmt.number(profiles.total) })}>
            <div className={styles.meters}>
              <Meter label={t('people.verified')} value={`${fmt.percent(profiles.verified, profiles.total)} · ${fmt.number(profiles.verified)}`} fraction={profiles.total ? profiles.verified / profiles.total : 0} />
              <Meter label={t('people.complete')} value={`${fmt.percent(profiles.complete, profiles.total)} · ${fmt.number(profiles.complete)}`} fraction={profiles.total ? profiles.complete / profiles.total : 0} />
              <Meter label={t('people.plus')} value={`${fmt.percent(profiles.plus, profiles.total)} · ${fmt.number(profiles.plus)}`} fraction={profiles.total ? profiles.plus / profiles.total : 0} />
              <Meter label={t('people.inReview')} value={`${fmt.percent(profiles.inReview, profiles.total)} · ${fmt.number(profiles.inReview)}`} fraction={profiles.total ? profiles.inReview / profiles.total : 0} />
            </div>
          </Card>
        </div>
      </div>
    </Section>
  )
}

/** Jobs, sectors, skills and (with candidates.view) the application funnel. */
export function HiringSection({ hiring, fmt }) {
  const { t } = useTranslation(['adminDashboard', 'enums'])
  const { jobs, funnel, sectors, skills } = hiring
  const applied = funnel?.[0]?.count ?? 0
  const topSector = Math.max(...sectors.map((sector) => sector.count), 0)
  return (
    <Section id="hiring" title={t('hiring.title')} description={t('hiring.description')} link="/admin/jobs" linkLabel={t('hiring.link')}>
      <div className={styles.tiles}>
        <Tile label={t('hiring.published')} value={fmt.number(jobs.published)} note={t('hiring.publishedNote')} to="/admin/jobs?status=published" />
        <Tile label={t('hiring.paused')} value={fmt.number(jobs.paused)} to="/admin/jobs?status=paused" />
        <Tile label={t('hiring.drafts')} value={fmt.number(jobs.draft)} to="/admin/jobs?status=draft" />
        <Tile label={t('hiring.closed')} value={fmt.number(jobs.closedInPeriod)} note={t('hiring.closedNote')} to="/admin/jobs?status=closed" />
      </div>
      <div className={styles.row}>
        {funnel && (
          <Card title={t('hiring.funnelTitle')} description={t('hiring.funnelDescription')} wide>
            {applied === 0 ? (
              <p className={styles.emptyText}>{t('hiring.funnelEmpty')}</p>
            ) : (
              <ol className={styles.funnel}>
                {funnel.map((step, index) => (
                  <li key={step.category} className={styles.funnelRow} data-funnel={step.category}>
                    <span className={styles.funnelStage}>{t(`enums:stageCategory.${step.category}`)}</span>
                    <span className={styles.funnelTrack}>
                      <span className={styles.funnelBar} style={{ width: `${Math.max(1.5, (step.count / applied) * 100)}%` }} />
                    </span>
                    <span className={styles.funnelCount}>
                      <strong>{fmt.number(step.count)}</strong>
                      {index > 0 && <span> · {fmt.percent(step.count, applied)}</span>}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        )}
        <Card title={t('hiring.sectorsTitle')} description={t('hiring.sectorsDescription')}>
          {sectors.length === 0 ? (
            <p className={styles.emptyText}>{t('hiring.sectorsEmpty')}</p>
          ) : (
            <div className={styles.meters}>
              {sectors.map((sector) => (
                <Meter key={sector.key ?? 'none'} label={sector.name ?? t('hiring.noSector')} value={fmt.number(sector.count)} fraction={topSector ? sector.count / topSector : 0} />
              ))}
            </div>
          )}
        </Card>
      </div>
      <DemandedSkillsCard skills={skills} loading={false} />
    </Section>
  )
}

/** Agency accounts, books, placements and fill rate. */
export function AgenciesSection({ agencies, fmt }) {
  const { t } = useTranslation('adminDashboard')
  const canOpen = useCanOpen()
  const startedTotal = agencies.started.values.reduce((sum, value) => sum + value, 0)
  const endedTotal = agencies.ended.values.reduce((sum, value) => sum + value, 0)
  return (
    <Section id="agencies" title={t('agencies.title')} description={t('agencies.description')} link="/admin/agencies" linkLabel={t('agencies.link')}>
      <div className={styles.tiles}>
        <Tile
          label={t('agencies.active')}
          value={fmt.number(agencies.accounts.active)}
          note={t('agencies.activeNote', { total: fmt.number(agencies.accounts.total), pending: fmt.number(agencies.accounts.pendingReview) })}
          to="/admin/agencies"
        />
        <Tile label={t('agencies.onBooks')} value={fmt.number(agencies.onBooks)} note={t('agencies.onBooksNote')} />
        <Tile label={t('agencies.live')} value={fmt.number(agencies.live)} note={t('agencies.liveNote', { count: agencies.startingSoon })} />
        <Tile label={t('agencies.fillRate')} value={fmt.percent(agencies.filledJobs, agencies.jobs)} note={t('agencies.fillRateNote', { filled: fmt.number(agencies.filledJobs), total: fmt.number(agencies.jobs) })} />
      </div>
      <div className={styles.row}>
        <Card
          title={t('agencies.placementsTitle')}
          description={t('agencies.placementsDescription', { started: fmt.number(startedTotal), ended: fmt.number(endedTotal) })}
          actions={
            <ul className={styles.keys}>
              <li>
                <Swatch tone="c1" />
                {t('agencies.started')}
              </li>
              <li>
                <Swatch tone="c2" />
                {t('agencies.ended')}
              </li>
            </ul>
          }
        >
          <BarChart
            labels={fmt.labels}
            series={[
              { key: 'started', label: t('agencies.started'), values: agencies.started.values, tone: 'c1' },
              { key: 'ended', label: t('agencies.ended'), values: agencies.ended.values, tone: 'c2' },
            ]}
            formatValue={fmt.number}
            summary={t('agencies.placementsLabel', { started: fmt.number(startedTotal), ended: fmt.number(endedTotal) })}
            empty={t('agencies.placementsEmpty')}
          />
        </Card>
        <Card title={t('agencies.topTitle')} description={t('agencies.topDescription')}>
          {agencies.top.length === 0 ? (
            <p className={styles.emptyText}>{t('agencies.topEmpty')}</p>
          ) : (
            <div className={styles.tableBox}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">{t('agencies.columns.agency')}</th>
                    <th scope="col">{t('agencies.columns.live')}</th>
                    <th scope="col">{t('agencies.columns.onBooks')}</th>
                    <th scope="col">{t('agencies.columns.filled')}</th>
                  </tr>
                </thead>
                <tbody>
                  {agencies.top.map((agency) => (
                    <tr key={agency.id}>
                      <th scope="row">{canOpen('/admin/agencies') ? <Link to={`/admin/agencies/${agency.id}`}>{agency.name}</Link> : agency.name}</th>
                      <td>{fmt.number(agency.live)}</td>
                      <td>{fmt.number(agency.onBooks)}</td>
                      <td>{t('agencies.filledOf', { filled: fmt.number(agency.filled), total: fmt.number(agency.jobs) })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </Section>
  )
}

/** Revenue per month, by source, and the subscribers. */
export function RevenueSection({ revenue, others, fmt }) {
  const { t } = useTranslation('adminDashboard')
  const code = revenue.currency
  const sourcesTotal = revenue.sources.reduce((sum, source) => sum + source.amountMinor, 0)
  const months = revenue.months.map((month) => fmt.month(month.start))
  const values = revenue.months.map((month) => month.amountMinor / 100)
  const tones = { recruiter: 'c2', candidate: 'c1', agency: 'c3', courses: 'neutral' }
  const { subscribers } = revenue
  return (
    <Section id="revenue" title={t('revenue.title')} description={t('revenue.description')} link="/admin/payments" linkLabel={t('revenue.link')}>
      <div className={styles.row}>
        <Card
          title={t('revenue.monthlyTitle')}
          description={code ? t('revenue.monthlyDescription', { currency: code }) : t('revenue.noPayments')}
          wide
          actions={
            <div className={styles.headline}>
              <p className={styles.headlineValue}>{fmt.money(revenue.mrr, code)}</p>
              <p className={styles.headlineLabel}>{t('revenue.mrr')}</p>
            </div>
          }
        >
          <TrendChart
            labels={months}
            values={values}
            label={t('revenue.collected')}
            formatValue={(major) => fmt.money(major * 100, code)}
            formatTick={(major) => fmt.moneyTick(major, code)}
            summary={t('revenue.monthlyLabel', { values: months.map((month, index) => `${month}: ${fmt.money(values[index] * 100, code)}`).join(', ') })}
            empty={t('revenue.monthlyEmpty')}
            height={220}
          />
          {others?.length > 0 && <p className={styles.footnote}>{t('revenue.otherCurrencies', { amounts: others.map((row) => fmt.money(row.amountMinor, row.currency)).join(', ') })}</p>}
        </Card>
        <div className={styles.stack}>
          <Card title={t('revenue.sourcesTitle')} description={t('revenue.sourcesDescription')}>
            <div className={styles.meters}>
              {revenue.sources.map((source) => (
                <Meter
                  key={source.source}
                  tone={tones[source.source]}
                  label={t(`revenue.sources.${source.source}`)}
                  value={`${fmt.money(source.amountMinor, code)} · ${fmt.percent(source.amountMinor, sourcesTotal)}`}
                  fraction={sourcesTotal ? source.amountMinor / sourcesTotal : 0}
                />
              ))}
            </div>
          </Card>
          <div className={styles.tilesTwo}>
            <Tile
              label={t('revenue.subscribers')}
              value={fmt.number(subscribers.total)}
              note={t('revenue.subscribersNote', { candidates: fmt.number(subscribers.candidate ?? 0), recruiters: fmt.number(subscribers.recruiter ?? 0), agencies: fmt.number(subscribers.agency ?? 0) })}
              to="/admin/payments"
            />
            <Tile label={t('revenue.yearly')} value={fmt.percent(subscribers.yearly, subscribers.total)} note={t('revenue.yearlyNote', { count: subscribers.yearly })} />
            <Tile label={t('revenue.cancelling')} value={fmt.number(subscribers.cancelling)} note={t('revenue.cancellingNote')} />
            <Tile label={t('revenue.failed')} value={fmt.number(revenue.failedPayments)} note={t('revenue.failedNote')} to="/admin/payments?status=failed" />
          </div>
        </div>
      </div>
    </Section>
  )
}

/** Enrolments, certificates and the most enrolled courses. */
export function LearningSection({ learning, fmt }) {
  const { t } = useTranslation('adminDashboard')
  const { enrollments, certificates } = learning
  return (
    <Section id="learning" title={t('learning.title')} description={t('learning.description')} link="/admin/courses" linkLabel={t('learning.link')} className={styles.half}>
      <Card
        title={t('learning.chartTitle')}
        actions={
          <ul className={styles.keys}>
            <li>
              <Swatch tone="c1" />
              {t('learning.enrollments')}
            </li>
            <li>
              <Swatch tone="c3" />
              {t('learning.certificates')}
            </li>
          </ul>
        }
      >
        <div className={styles.pair}>
          <p>
            <strong>{fmt.number(enrollments.now)}</strong> {t('learning.enrollmentsLower', { count: enrollments.now })} <Change now={enrollments.now} previous={enrollments.previous} />
          </p>
          <p>
            <strong>{fmt.number(certificates.now)}</strong> {t('learning.certificatesLower', { count: certificates.now })} <Change now={certificates.now} previous={certificates.previous} />
          </p>
        </div>
        <BarChart
          labels={fmt.labels}
          series={[
            { key: 'enrollments', label: t('learning.enrollments'), values: enrollments.values, tone: 'c1' },
            { key: 'certificates', label: t('learning.certificates'), values: certificates.values, tone: 'c3' },
          ]}
          formatValue={fmt.number}
          summary={t('learning.chartLabel', { enrollments: fmt.number(enrollments.now), certificates: fmt.number(certificates.now) })}
          empty={t('learning.chartEmpty')}
          height={180}
        />
        <h4 className={styles.subTitle}>{t('learning.topTitle')}</h4>
        {learning.top.length === 0 ? (
          <p className={styles.emptyText}>{t('learning.topEmpty')}</p>
        ) : (
          <ul className={styles.list}>
            {learning.top.map((course) => (
              <li key={course.id} className={styles.listRow}>
                <span className={styles.listName}>{course.title ?? t('learning.removedCourse')}</span>
                <span className={styles.listValue}>{t('learning.enrolled', { count: course.enrolled, value: fmt.number(course.enrolled) })}</span>
                <span className={styles.listMeta}>{t('learning.completed', { value: fmt.percent(course.completed, course.enrolled) })}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Section>
  )
}

/** AI spend against the budgets, spend by feature, and match scores. */
export function AiSection({ ai, fmt }) {
  const { t } = useTranslation(['adminDashboard', 'aiMatching', 'enums'])
  const topKind = Math.max(...ai.kinds.map((kind) => (kind.cost > 0 ? kind.cost : kind.calls)), 0)
  const byCost = ai.kinds.some((kind) => kind.cost > 0)
  const bands = ai.match.bands
  return (
    <Section id="ai" title={t('ai.title')} description={t('ai.description')} link="/admin/ai-matching/usage" linkLabel={t('ai.link')} className={styles.half}>
      <Card title={t('ai.spendTitle')} description={t('ai.spendDescription')}>
        <div className={styles.meters}>
          {ai.providers.map((provider) => (
            <Meter
              key={provider.provider}
              label={t(`aiMatching:usage.providers.${provider.provider}`, { defaultValue: provider.provider })}
              value={provider.budget ? t('ai.ofBudget', { spend: fmt.usd(provider.spend), budget: fmt.usd(provider.budget) }) : t('ai.noBudget', { spend: fmt.usd(provider.spend), calls: fmt.number(provider.calls) })}
              fraction={provider.budget ? provider.spend / provider.budget : 0}
            />
          ))}
        </div>
        <h4 className={styles.subTitle}>{byCost ? t('ai.kindsByCost') : t('ai.kindsByCalls')}</h4>
        {ai.kinds.length === 0 ? (
          <p className={styles.emptyText}>{t('ai.kindsEmpty')}</p>
        ) : (
          <div className={styles.meters}>
            {ai.kinds.map((kind) => (
              <Meter
                key={kind.kind}
                label={t([`aiMatching:usage.kinds.${kind.kind}`, `enums:aiKind.${kind.kind}`], { defaultValue: kind.kind })}
                value={byCost ? fmt.usd(kind.cost) : t('ai.calls', { count: kind.calls, value: fmt.number(kind.calls) })}
                fraction={topKind ? (byCost ? kind.cost : kind.calls) / topKind : 0}
              />
            ))}
          </div>
        )}
        <h4 className={styles.subTitle}>{t('ai.matchTitle')}</h4>
        <p className={styles.cardDescriptionInline}>
          {ai.match.average === null ? t('ai.matchNone') : t('ai.matchAverage', { average: ai.match.average, count: ai.match.scored, scored: fmt.number(ai.match.scored) })}
        </p>
        <BarChart
          labels={bands.map((band) => `${band.from}–${band.to}`)}
          series={[{ key: 'scores', label: t('ai.matchSeries'), values: bands.map((band) => band.count), tone: 'c1' }]}
          formatValue={fmt.number}
          summary={t('ai.matchLabel', { values: bands.map((band) => `${band.from}–${band.to}: ${band.count}`).join(', ') })}
          empty={t('ai.matchEmpty')}
          height={150}
        />
      </Card>
    </Section>
  )
}

const daysWaiting = (date) => (date ? Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / DAY)) : null)

/** What waits for an admin, the latest audit events and the public website. */
export function TrustSection({ trust, recent, website, fmt }) {
  const { t } = useTranslation(['adminDashboard', 'enums'])
  const oldest = (date) => {
    const days = daysWaiting(date)
    if (days === null) return t('trust.nothingWaiting')
    return days === 0 ? t('trust.oldestToday') : t('trust.oldest', { count: days })
  }
  return (
    <Section
      id="trust"
      title={trust ? t('trust.title') : t('trust.titleWebsite')}
      description={trust ? t('trust.description') : t('trust.descriptionWebsite')}
      link={trust ? '/admin/moderation' : null}
      linkLabel={t('trust.link')}
    >
      {trust && (
        <div className={styles.tiles}>
          <Tile
            label={t('trust.accountReviews')}
            value={fmt.number(trust.accountReviews.total)}
            note={t('trust.accountReviewsNote', { recruiters: fmt.number(trust.accountReviews.recruiter), agencies: fmt.number(trust.accountReviews.agency) })}
            to="/admin/moderation/accounts"
            action={t('trust.review')}
          />
          <Tile label={t('trust.checks')} value={fmt.number(trust.checks.total)} note={oldest(trust.checks.oldest)} to="/admin/moderation/verification" action={t('trust.review')} />
          <Tile
            label={t('trust.reports')}
            value={fmt.number(trust.reports.total)}
            note={
              trust.reports.total
                ? Object.entries(trust.reports.byType)
                    .map(([type, count]) => `${t(`enums:reportTargetType.${type}`)} ${fmt.number(count)}`)
                    .join(' · ')
                : t('trust.nothingWaiting')
            }
            to="/admin/moderation"
            action={t('trust.review')}
          />
          <Tile label={t('trust.reviews')} value={fmt.number(trust.reviews.total)} note={oldest(trust.reviews.oldest)} to="/admin/moderation/reviews" action={t('trust.review')} />
        </div>
      )}
      {(recent || website) && (
        <div className={styles.row}>
          {recent && (
            <div className={styles.grow}>
              <RecentActivityCard events={recent} showLink loading={false} />
            </div>
          )}
          {website && (
            <Card title={t('website.title')} description={t('website.description')}>
              <ul className={styles.list}>
                <li className={styles.listRow}>
                  <span className={styles.listName}>{t('website.subscribers')}</span>
                  <span className={styles.listValue}>{fmt.number(website.subscribers.confirmed)}</span>
                  <span className={styles.listMeta}>{t('website.subscribersNote', { joined: fmt.number(website.subscribers.confirmedInPeriod), left: fmt.number(website.subscribers.unsubscribedInPeriod) })}</span>
                </li>
                <li className={styles.listRow}>
                  <span className={styles.listName}>{t('website.pending')}</span>
                  <span className={styles.listValue}>{fmt.number(website.subscribers.pending)}</span>
                  <span className={styles.listMeta}>{t('website.pendingNote')}</span>
                </li>
                <li className={styles.listRow}>
                  <span className={styles.listName}>{t('website.posts')}</span>
                  <span className={styles.listValue}>{fmt.number(website.posts.published)}</span>
                  <span className={styles.listMeta}>{t('website.postsNote', { count: website.posts.publishedInPeriod })}</span>
                </li>
              </ul>
            </Card>
          )}
        </div>
      )}
    </Section>
  )
}
