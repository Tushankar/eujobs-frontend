import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Award, CirclePlay, Compass, GraduationCap } from 'lucide-react'
import EmptyState from '@/components/common/EmptyState.jsx'
import ShowMore from '@/components/common/ShowMore.jsx'
import PageTitle from '@/components/common/PageTitle.jsx'
import StatCard from '@/components/common/StatCard.jsx'
import { useGetConfigQuery } from '@/app/api.js'
import { Skeleton, SkeletonRegion } from '@/components/ui'
import { useFormat } from '@/lib/preferences.js'
import { useUrlFilters } from '@/lib/useUrlFilters.js'
import { useGetCoursesInfiniteQuery, useGetSuggestionsQuery, useMyCourses } from '@/features/learning/api.js'
import MyCourses from '@/features/learning/components/MyCourses.jsx'
import CourseCard, { CourseCardSkeleton } from '../components/CourseCard.jsx'
import LevelTabs from '../components/LevelTabs.jsx'
import styles from './LearningPage.module.css'

/**
 * "Learning" (§3.9): progress stats, "Suggested for you" (M-114, OQ-3: courses tagged with the gap skills of saved,
 * applied and For-you jobs; Free and Plus alike) and the catalogue filtered by level, with prices in the header
 * country's currency (M-130). In progress = at least one lesson done and not completed (M-110).
 * 2026-12-03: the server filters the level (kept in the URL) and sends the catalogue a page at a time ("Show more").
 */
export default function LearningPage() {
  const { t } = useTranslation('learning')
  const { data: config } = useGetConfigQuery()
  const urlFilters = useUrlFilters()
  const level = urlFilters.params.get('level') || 'all'
  const setLevel = (value) => urlFilters.setFilter('level', value === 'all' ? '' : value)
  const catalogue = useGetCoursesInfiniteQuery(level === 'all' ? {} : { level })
  // The stats cover the whole catalogue, so the previous level's answer still holds them while a new one loads.
  const stats = catalogue.data?.pages[0]?.stats
  const coursesLoading = !catalogue.currentData && catalogue.isFetching
  const courses = catalogue.currentData?.pages.flatMap((page) => page.items) ?? []
  const { data: suggestions, isLoading: suggestionsLoading } = useGetSuggestionsQuery()
  const myCourses = useMyCourses()
  const enrollments = myCourses.items
  const enrollmentsLoading = myCourses.isLoading
  const format = useFormat()
  // The avatar menu links to #my-courses: scroll there once the enrolments have loaded.
  const { key: locationKey, hash } = useLocation()
  const myCoursesRef = useRef(null)
  useEffect(() => {
    if (hash === '#my-courses' && !enrollmentsLoading) myCoursesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [locationKey, hash, enrollmentsLoading])


  return (
    <>
      <PageTitle eyebrow={t('catalogue.eyebrow')} title={t('catalogue.title')} description={t('catalogue.description')} />

      <div className={styles.stats}>
        <StatCard label={t('stats.inProgress')} value={stats?.inProgress ?? 0} caption={t('stats.inProgressCaption')} icon={CirclePlay} loading={!stats} />
        <StatCard label={t('stats.badges')} value={stats?.completed ?? 0} caption={t('stats.badgesCaption')} icon={Award} loading={!stats} />
        <StatCard label={t('stats.skills')} value={suggestions?.gapSkills.length ?? 0} caption={t('stats.skillsCaption')} icon={Compass} loading={suggestionsLoading} />
      </div>

      {(enrollmentsLoading || enrollments.length > 0) && (
        <section ref={myCoursesRef} id="my-courses" className={styles.section} aria-labelledby="my-courses-heading" data-my-courses>
          <h2 className={styles.sectionTitle} id="my-courses-heading">
            {t('myCourses.title')}
          </h2>
          <p className={styles.sectionLead}>{t('myCourses.lead')}</p>
          <div className={styles.myCourses}>
            <MyCourses items={enrollments} loading={enrollmentsLoading} more={myCourses.more} />
          </div>
        </section>
      )}

      <section className={styles.section} aria-labelledby="suggested-heading" data-suggestions>
        <div className={styles.sectionHeader}>
          <div>
            <h2 className={styles.sectionTitle} id="suggested-heading">
              {t('suggestions.title')}
            </h2>
            <p className={styles.sectionLead}>
              {suggestionsLoading ? (
                <Skeleton width={260} height={8} />
              ) : suggestions?.gapSkills.length ? (
                t('suggestions.lead', { skills: format.list(suggestions.gapSkills) })
              ) : (
                t('suggestions.noGaps')
              )}
            </p>
            {suggestions?.planSkills.length > 0 && (
              <p className={styles.sectionLead} data-plan-lead>
                {t('suggestions.plan', { skills: format.list(suggestions.planSkills) })}
              </p>
            )}
          </div>
        </div>
        {suggestionsLoading ? (
          <SkeletonRegion className={styles.grid}>
            <CourseCardSkeleton />
            <CourseCardSkeleton />
            <CourseCardSkeleton />
          </SkeletonRegion>
        ) : suggestions?.items.length > 0 ? (
          <div className={styles.grid}>
            {suggestions.items.map((course) => (
              <CourseCard key={course.id} course={course} />
            ))}
          </div>
        ) : (
          (suggestions?.gapSkills.length > 0 || suggestions?.planSkills.length > 0) && <p className={styles.sectionLead}>{t('suggestions.empty')}</p>
        )}
      </section>

      <section className={styles.explore} aria-labelledby="all-courses-heading">
        <h2 className={styles.sectionTitle} id="all-courses-heading">
          {t('catalogue.allTitle')}
        </h2>
        <p className={styles.sectionLead}>{t('catalogue.allLead')}</p>
        <div className={styles.tabs}>
          <LevelTabs levels={config?.enums.courseLevel ?? []} value={level} onChange={setLevel} />
        </div>
        {coursesLoading ? (
          <SkeletonRegion className={styles.grid}>
            <CourseCardSkeleton />
            <CourseCardSkeleton />
            <CourseCardSkeleton />
          </SkeletonRegion>
        ) : courses.length > 0 ? (
          <>
            <div className={styles.grid}>
              {courses.map((course) => (
                <CourseCard key={course.id} course={course} />
              ))}
            </div>
            <ShowMore shown={courses.length} total={catalogue.currentData.pages[0].total} loading={catalogue.isFetchingNextPage} onMore={() => catalogue.fetchNextPage()} />
          </>
        ) : (
          <EmptyState icon={GraduationCap} title={t('catalogue.emptyTitle')} description={t('catalogue.emptyText')} />
        )}
      </section>

      <p className={styles.note}>{t('catalogue.note')}</p>
    </>
  )
}
