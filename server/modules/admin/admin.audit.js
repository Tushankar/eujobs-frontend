import { describeAudit } from '../../lib/audit.js'
import { t } from '../../lib/i18n.js'
import { findPage } from '../../lib/pages.js'
import { foldedRegex } from '../../lib/search.js'
import { AuditEvent } from './admin.model.js'

/*
 * Admin › Audit logs (M-162, M-163, M-206): newest first, by category chip and actor type. The search looks in the
 * actor name and the event's parameters (names, titles, references); the client renders the sentence from `type`.
 */
export const eventDto = (event) => ({
  id: String(event._id),
  type: event.type,
  category: event.category,
  actor: { type: event.actor.type, name: event.actor.name ?? null },
  target: event.target?.type ? { type: event.target.type, id: event.target.id ? String(event.target.id) : null } : null,
  params: event.params ?? {},
  at: event.at,
})

const SORT = { at: -1, _id: -1 }

/** 2026-12-03: the search runs in Mongo: the actor name, or any text value of the event's parameters. */
function eventFilter({ category, actorType, q }) {
  const filter = { ...(category && { category }), ...(actorType && { 'actor.type': actorType }) }
  if (!q) return filter
  const text = foldedRegex(q)
  const paramMatches = {
    $anyElementTrue: {
      $map: {
        input: { $objectToArray: { $ifNull: ['$params', {}] } },
        in: { $cond: [{ $eq: [{ $type: '$$this.v' }, 'string'] }, { $regexMatch: { input: '$$this.v', regex: text } }, false] },
      },
    },
  }
  return { ...filter, $or: [{ 'actor.name': text }, { $expr: paramMatches }] }
}

/** Every matching event, for the export. */
export const filteredEvents = (query) => AuditEvent.find(eventFilter(query)).sort(SORT)

export async function listEvents(query) {
  const page = await findPage(AuditEvent, eventFilter(query), { sort: SORT, ...query })
  return { ...page, items: page.items.map(eventDto) }
}

/** OQ-6d: headers, labels and the event sentence in the admin's language. */
export function exportRows(events, language) {
  return [
    t(language, 'csv.audit'),
    ...events.map((event) => [
      event.at.toISOString(),
      t(language, `labels.auditCategory.${event.category}`),
      t(language, `labels.actorType.${event.actor.type}`),
      // A user actor without a name deleted their account (OD15).
      event.actor.name ?? (event.actor.type === 'user' ? t(language, 'labels.deletedUser') : ''),
      describeAudit(event, language),
    ]),
  ]
}
