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
  tagTypes: ['Me', 'Business', 'Overview', 'Assistants', 'Faqs', 'Services', 'Conversations', 'Leads', 'Appointments', 'Team', 'Billing'],
  endpoints: (build) => {
    // Every business endpoint takes { bid, ...args } and lives under /businesses/:bid.
    const read = (path, tag, options) =>
      build.query({ query: (a) => `/businesses/${a.bid}${path(a)}`, providesTags: [tag], ...options });
    const write = (method, path, tags) =>
      build.mutation({
        query: (a) => ({ url: `/businesses/${a.bid}${path(a)}`, method, body: a.body }),
        invalidatesTags: (_result, error) => (error ? [] : tags),
      });

    // ?a=1&b=2 from the filled-in filters only
    const qs = (filters) => {
      const set = Object.entries(filters).filter(([, v]) => v !== undefined && v !== '');
      return set.length ? `?${new URLSearchParams(set)}` : '';
    };
    const PIPELINE = ['Conversations', 'Leads', 'Appointments']; // these change each other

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

      // ── Conversations ──
      listConversations: read((a) => `/conversations${qs(a.filters)}`, 'Conversations'),
      getConversation: read((a) => `/conversations/${a.id}`, 'Conversations'),
      updateConversation: write('PATCH', (a) => `/conversations/${a.id}`, ['Conversations']),
      replyToConversation: write('POST', (a) => `/conversations/${a.id}/messages`, PIPELINE),
      deleteConversation: write('DELETE', (a) => `/conversations/${a.id}`, PIPELINE),

      // ── Leads ──
      listLeads: read((a) => `/leads${qs(a.filters ?? {})}`, 'Leads'),
      getLead: read((a) => `/leads/${a.id}`, 'Leads'),
      createLead: write('POST', () => '/leads', PIPELINE),
      updateLead: write('PATCH', (a) => `/leads/${a.id}`, PIPELINE),
      deleteLead: write('DELETE', (a) => `/leads/${a.id}`, PIPELINE),

      // ── Appointments ──
      listAppointments: read((a) => `/appointments${qs(a.filters)}`, 'Appointments'),
      listSlots: read((a) => `/appointments/slots${qs({ serviceId: a.serviceId, date: a.date })}`, 'Appointments', { keepUnusedDataFor: 0 }),
      createAppointment: write('POST', () => '/appointments', PIPELINE),
      rescheduleAppointment: write('PATCH', (a) => `/appointments/${a.id}`, PIPELINE),
      setAppointmentStatus: write('POST', (a) => `/appointments/${a.id}/${a.action}`, PIPELINE), // cancel | complete
      deleteAppointment: write('DELETE', (a) => `/appointments/${a.id}`, PIPELINE),

      // ── Team ──
      listTeam: read(() => '/team', 'Team'),
      inviteMember: write('POST', () => '/team/invite', ['Team', 'Billing']),
      changeMemberRole: write('PATCH', (a) => `/team/${a.id}`, ['Team']),
      removeMember: write('DELETE', (a) => `/team/${a.id}`, ['Team', 'Billing']),

      // ── Billing ──
      getBilling: read(() => '/billing', 'Billing', { keepUnusedDataFor: 0 }),
      billingAction: write('POST', (a) => `/billing/${a.action}`, ['Billing']), // checkout | change | portal | sync | cancel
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
  useListConversationsQuery, useGetConversationQuery, useUpdateConversationMutation, useReplyToConversationMutation, useDeleteConversationMutation,
  useListLeadsQuery, useGetLeadQuery, useCreateLeadMutation, useUpdateLeadMutation, useDeleteLeadMutation,
  useListAppointmentsQuery, useListSlotsQuery, useCreateAppointmentMutation, useRescheduleAppointmentMutation,
  useSetAppointmentStatusMutation, useDeleteAppointmentMutation,
  useListTeamQuery, useInviteMemberMutation, useChangeMemberRoleMutation, useRemoveMemberMutation,
  useGetBillingQuery, useBillingActionMutation,
} = slateApi;
