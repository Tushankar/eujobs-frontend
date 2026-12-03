import { api, formData } from '@/app/api.js'

/* Admin › Website (2026-11-13): blog posts (`content.view` / `content.manage`), newsletter subscribers and job sectors (2026-11-24). */
export const websiteApi = api.injectEndpoints({
  endpoints: (build) => ({
    // 2026-12-03: paged ({ page, pageSize }); the tab count reads `total` of page 1.
    getAdminPosts: build.query({ query: (params) => ({ url: '/admin/content/blog', params }), providesTags: ['AdminBlog'] }),
    getAdminPost: build.query({ query: (id) => `/admin/content/blog/${id}`, providesTags: ['AdminBlog'] }),
    createPost: build.mutation({ query: (body) => ({ url: '/admin/content/blog', method: 'POST', body }), invalidatesTags: ['AdminBlog'] }),
    updatePost: build.mutation({ query: ({ id, ...body }) => ({ url: `/admin/content/blog/${id}`, method: 'PATCH', body }), invalidatesTags: ['AdminBlog'] }),
    setPostStatus: build.mutation({
      query: ({ id, status }) => ({ url: `/admin/content/blog/${id}/status`, method: 'PATCH', body: { status } }),
      invalidatesTags: ['AdminBlog'],
    }),
    deletePost: build.mutation({ query: (id) => ({ url: `/admin/content/blog/${id}`, method: 'DELETE' }), invalidatesTags: ['AdminBlog'] }),
    uploadBlogCover: build.mutation({ query: (file) => ({ url: '/admin/content/blog/covers', method: 'POST', body: formData(file) }) }),
    // 2026-11-24: job sectors; a change also refreshes every sector picker and name (`Sectors`).
    getAdminSectors: build.query({ query: () => '/admin/content/sectors', providesTags: ['AdminSectors'] }),
    createSector: build.mutation({ query: (body) => ({ url: '/admin/content/sectors', method: 'POST', body }), invalidatesTags: ['AdminSectors', 'Sectors'] }),
    updateSector: build.mutation({
      query: ({ key, ...body }) => ({ url: `/admin/content/sectors/${key}`, method: 'PATCH', body }),
      invalidatesTags: ['AdminSectors', 'Sectors'],
    }),
    // 2026-11-24: the sector sites; a change also refreshes the domain's own site answer (GET /meta/site).
    getAdminSites: build.query({ query: () => '/admin/content/sites', providesTags: ['AdminSites'] }),
    createSite: build.mutation({ query: (body) => ({ url: '/admin/content/sites', method: 'POST', body }), invalidatesTags: ['AdminSites'] }),
    updateSite: build.mutation({ query: ({ host, ...body }) => ({ url: `/admin/content/sites/${host}`, method: 'PATCH', body }), invalidatesTags: ['AdminSites'] }),
    getAdminHomepage: build.query({ query: (language = 'en') => ({ url: '/admin/content/homepage', params: { language } }), providesTags: ['AdminHomepage'] }),
    updateAdminHomepage: build.mutation({
      query: (fields) => ({ url: '/admin/content/homepage', method: 'PATCH', body: { fields } }),
      invalidatesTags: ['AdminHomepage', 'Landing'],
    }),
    updateAdminHomepageTranslation: build.mutation({
      query: ({ language, fields }) => ({ url: `/admin/content/homepage/translations/${language}`, method: 'PATCH', body: { fields } }),
      invalidatesTags: ['AdminHomepage', 'Landing'],
    }),
    translateAdminHomepage: build.mutation({
      query: ({ language, overwriteManual = false }) => ({ url: `/admin/content/homepage/translations/${language}/translate`, method: 'POST', body: { overwriteManual } }),
      invalidatesTags: ['AdminHomepage', 'Landing'],
    }),
    // 2026-11-30: the EU banner's switch and link.
    updateAdminEuBanner: build.mutation({
      query: (body) => ({ url: '/admin/content/homepage/eu-banner', method: 'PATCH', body }),
      invalidatesTags: ['AdminHomepage', 'Landing'],
    }),
    // 2026-12-02: the hero's and footer's social links.
    updateAdminSocialLinks: build.mutation({
      query: (body) => ({ url: '/admin/content/homepage/social-links', method: 'PATCH', body }),
      invalidatesTags: ['AdminHomepage', 'Landing'],
    }),
    getSubscribers: build.query({
      query: ({ status, page }) => ({ url: '/admin/content/subscribers', params: { status, page } }),
      providesTags: ['Subscribers'],
    }),
    // 2026-11-19: newsletter issues (jobs, posts and a per-language intro, sent to the confirmed subscribers).
    getNewsletterIssues: build.query({ query: (params) => ({ url: '/admin/content/newsletter', params }), providesTags: ['NewsletterIssues'] }),
    getNewsletterIssue: build.query({
      query: (id) => `/admin/content/newsletter/${id}`,
      providesTags: ['NewsletterIssues'],
    }),
    getNewsletterOptions: build.query({ query: () => '/admin/content/newsletter/options' }),
    getNewsletterPreview: build.query({
      query: ({ id, language }) => ({ url: `/admin/content/newsletter/${id}/preview`, params: { language } }),
      providesTags: ['NewsletterIssues'],
    }),
    createNewsletterIssue: build.mutation({ query: () => ({ url: '/admin/content/newsletter', method: 'POST' }), invalidatesTags: ['NewsletterIssues'] }),
    updateNewsletterIssue: build.mutation({
      query: ({ id, ...body }) => ({ url: `/admin/content/newsletter/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['NewsletterIssues'],
    }),
    deleteNewsletterIssue: build.mutation({ query: (id) => ({ url: `/admin/content/newsletter/${id}`, method: 'DELETE' }), invalidatesTags: ['NewsletterIssues'] }),
    sendNewsletterTest: build.mutation({
      query: ({ id, language }) => ({ url: `/admin/content/newsletter/${id}/test`, method: 'POST', body: { language } }),
    }),
    sendNewsletterToNew: build.mutation({
      query: (id) => ({ url: `/admin/content/newsletter/${id}/send-new`, method: 'POST' }),
      invalidatesTags: ['NewsletterIssues'],
    }),
    sendNewsletterIssue: build.mutation({
      query: (id) => ({ url: `/admin/content/newsletter/${id}/send`, method: 'POST' }),
      invalidatesTags: ['NewsletterIssues', 'Subscribers'],
    }),
  }),
})

export const {
  useGetAdminPostsQuery,
  useGetAdminPostQuery,
  useCreatePostMutation,
  useUpdatePostMutation,
  useSetPostStatusMutation,
  useDeletePostMutation,
  useUploadBlogCoverMutation,
  useGetAdminSectorsQuery,
  useCreateSectorMutation,
  useUpdateSectorMutation,
  useGetAdminSitesQuery,
  useCreateSiteMutation,
  useUpdateSiteMutation,
  useGetAdminHomepageQuery,
  useUpdateAdminHomepageMutation,
  useUpdateAdminHomepageTranslationMutation,
  useTranslateAdminHomepageMutation,
  useUpdateAdminEuBannerMutation,
  useUpdateAdminSocialLinksMutation,
  useGetSubscribersQuery,
  useGetNewsletterIssuesQuery,
  useGetNewsletterIssueQuery,
  useGetNewsletterOptionsQuery,
  useGetNewsletterPreviewQuery,
  useCreateNewsletterIssueMutation,
  useUpdateNewsletterIssueMutation,
  useDeleteNewsletterIssueMutation,
  useSendNewsletterTestMutation,
  useSendNewsletterIssueMutation,
  useSendNewsletterToNewMutation,
} = websiteApi
