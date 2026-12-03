import { useDispatch } from 'react-redux'
import { api } from '@/app/api.js'
import { useCounters } from '@/app/counters.js'
import { openUpgrade } from '@/app/upgrade.js'
import { lacksEntitlement } from '@/features/candidate/billing/usePlan.js'
import { usePageVisible } from '@/hooks/usePageVisible.js'
import { usePreferences } from '@/lib/preferences.js'

/*
 * Messages for candidates and recruiters (§3.5): the inbox, one thread per company and candidate (M-086), starting,
 * replying and read marking. Open lists and threads poll about every 15 s, paused in hidden tabs (M-094).
 */
const POLL_MS = 15_000

export const messagesApi = api.injectEndpoints({
  endpoints: (build) => ({
    // 2026-12-03: polled lists grow a `limit` ("Show more", "Load earlier messages"); no limit asks for the server's first step.
    getConversations: build.query({ query: ({ limit } = {}) => ({ url: '/conversations', params: limit ? { limit } : {} }), providesTags: ['Conversations'] }),
    getConversationIndex: build.query({ query: () => '/conversations/index', providesTags: ['Conversations'] }),
    getThread: build.query({ query: ({ id, limit }) => ({ url: `/conversations/${id}/messages`, params: limit ? { limit } : {} }), providesTags: ['Conversations'] }),
    startConversation: build.mutation({ query: (body) => ({ url: '/conversations', method: 'POST', body }), invalidatesTags: ['Conversations', 'CandidateActivity'] }),
    sendMessage: build.mutation({ query: ({ id, body }) => ({ url: `/conversations/${id}/messages`, method: 'POST', body: { body } }), invalidatesTags: ['Conversations', 'CandidateActivity'] }),
    // AI suggested replies to the latest message; the message id keys the cache, so a new message asks again.
    getReplySuggestions: build.query({ query: ({ id }) => `/conversations/${id}/reply-suggestions` }),
    markRead: build.mutation({ query: (id) => ({ url: `/conversations/${id}/read`, method: 'POST' }), invalidatesTags: ['Conversations', 'Counters'] }),
  }),
})

export const { useStartConversationMutation, useSendMessageMutation, useMarkReadMutation, useGetReplySuggestionsQuery } = messagesApi

/** The inbox's newest `limit` threads (undefined: the first step), polled. */
export function useConversations(limit) {
  const visible = usePageVisible()
  return messagesApi.useGetConversationsQuery(limit ? { limit } : {}, { pollingInterval: visible ? POLL_MS : 0 })
}

/** A thread with its newest `limit` messages (undefined: the first step, the same entry the call's chat reads), polled. */
export function useThread(id, limit) {
  const visible = usePageVisible()
  return messagesApi.useGetThreadQuery(limit ? { id, limit } : { id }, { pollingInterval: visible ? POLL_MS : 0 })
}

/** The Messages sidebar badge: unread messages, hidden at 0 (M-094). */
export function useUnreadMessagesBadge() {
  const count = useCounters()?.unreadMessages
  return count ? String(count) : null
}

/** M-118: a candidate without `message_send` gets the upgrade dialog instead of the start dialog. */
export function useCompanyMessageStart() {
  const dispatch = useDispatch()
  const { me } = usePreferences()
  return (openDialog) => (lacksEntitlement(me, 'message_send') ? dispatch(openUpgrade('message_send')) : openDialog())
}
