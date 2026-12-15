import { createApi } from '@reduxjs/toolkit/query/react';
import { api } from '@/lib/api';

// RTK Query over lib/api.js (which adds the Supabase JWT). Errors are kept as plain
// objects ({ message, status, code, details }) because Redux state must be serializable.
const baseQuery = async (arg) => {
  const { url, ...options } = typeof arg === 'string' ? { url: arg } : arg;
  try {
    return { data: await api(url, options) };
  } catch ({ message, status, code, details }) {
    return { error: { message, status, code, details } };
  }
};

// Server data lives here. Queries provide tags and mutations invalidate them, so lists
// refresh on their own after a change.
export const slateApi = createApi({
  reducerPath: 'slateApi',
  baseQuery,
  tagTypes: ['Me', 'Business', 'Overview', 'Assistants', 'Faqs', 'Services'],
  endpoints: (build) => {
    // Every business endpoint takes { bid, ...args } and lives under /businesses/:bid.
    const read = (path, tag, options) =>
      build.query({ query: (a) => `/businesses/${a.bid}${path(a)}`, providesTags: [tag], ...options });
    const write = (method, path, tags) =>
      build.mutation({
        query: (a) => ({ url: `/businesses/${a.bid}${path(a)}`, method, body: a.body }),
        invalidatesTags: (_result, error) => (error ? [] : tags),
      });

    return {
      // ── Me ── keyed by user id, so one user's profile is never shown to the next one
      getMe: build.query({ query: () => '/me', providesTags: ['Me'] }),
      updateMe: build.mutation({ query: (body) => ({ url: '/me', method: 'PATCH', body }), invalidatesTags: ['Me'] }),
      deactivateMe: build.mutation({ query: () => ({ url: '/me', method: 'DELETE' }) }),

      // ── Businesses ──
      createBusiness: build.mutation({ query: (body) => ({ url: '/businesses', method: 'POST', body }) }),
      importWebsite: build.mutation({ query: (url) => ({ url: '/businesses/import', method: 'POST', body: { url } }) }),
      getBusiness: read(() => '', 'Business'),
      updateBusiness: write('PATCH', () => '', ['Business', 'Me', 'Overview']),
      deleteBusiness: write('DELETE', () => '', ['Me']),
      uploadLogo: write('POST', () => '/logo', ['Business', 'Me']),
      removeLogo: write('DELETE', () => '/logo', ['Business', 'Me']),
      getOverview: read(() => '/overview', 'Overview', { keepUnusedDataFor: 0 }), // fresh on every visit

      // ── Google Maps (through Express) ──
      searchPlaces: build.query({
        query: ({ q, token }) => `/maps/autocomplete?${new URLSearchParams({ q, sessionToken: token })}`,
      }),
      getPlace: build.query({
        query: ({ placeId, token }) => `/maps/place/${encodeURIComponent(placeId)}?${new URLSearchParams({ sessionToken: token })}`,
      }),

      // ── Assistants ──
      listAssistants: read(() => '/assistants', 'Assistants'),
      getAssistant: read((a) => `/assistants/${a.id}`, 'Assistants'),
      createAssistant: write('POST', () => '/assistants', ['Assistants']),
      updateAssistant: write('PATCH', (a) => `/assistants/${a.id}`, ['Assistants']),
      deleteAssistant: write('DELETE', (a) => `/assistants/${a.id}`, ['Assistants']),
      linkAssistant: write('PUT', (a) => `/assistants/${a.id}/links`, ['Assistants']),
      uploadAvatar: write('POST', (a) => `/assistants/${a.id}/avatar`, ['Assistants']),
      previewAssistant: write('POST', (a) => `/assistants/${a.id}/preview`, []),

      // ── FAQs and services ── (assistants embed them, so refresh those too)
      listFaqs: read((a) => (a.search ? `/faqs?${new URLSearchParams({ search: a.search })}` : '/faqs'), 'Faqs'),
      createFaq: write('POST', () => '/faqs', ['Faqs']),
      createFaqs: write('POST', () => '/faqs/bulk', ['Faqs']),
      updateFaq: write('PATCH', (a) => `/faqs/${a.id}`, ['Faqs', 'Assistants']),
      deleteFaq: write('DELETE', (a) => `/faqs/${a.id}`, ['Faqs', 'Assistants']),
      listServices: read(() => '/services', 'Services'),
      createService: write('POST', () => '/services', ['Services']),
      createServices: write('POST', () => '/services/bulk', ['Services']),
      updateService: write('PATCH', (a) => `/services/${a.id}`, ['Services', 'Assistants']),
      deleteService: write('DELETE', (a) => `/services/${a.id}`, ['Services', 'Assistants']),
    };
  },
});

export const {
  useGetMeQuery, useUpdateMeMutation, useDeactivateMeMutation,
  useCreateBusinessMutation, useImportWebsiteMutation, useGetBusinessQuery, useUpdateBusinessMutation,
  useDeleteBusinessMutation, useUploadLogoMutation, useRemoveLogoMutation, useGetOverviewQuery,
  useSearchPlacesQuery, useLazyGetPlaceQuery,
  useListAssistantsQuery, useGetAssistantQuery, useCreateAssistantMutation, useUpdateAssistantMutation,
  useDeleteAssistantMutation, useLinkAssistantMutation, useUploadAvatarMutation, usePreviewAssistantMutation,
  useListFaqsQuery, useCreateFaqMutation, useCreateFaqsMutation, useUpdateFaqMutation, useDeleteFaqMutation,
  useListServicesQuery, useCreateServiceMutation, useCreateServicesMutation, useUpdateServiceMutation, useDeleteServiceMutation,
} = slateApi;
