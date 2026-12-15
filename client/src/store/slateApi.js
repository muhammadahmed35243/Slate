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
  tagTypes: ['Me', 'Overview'],
  endpoints: (build) => ({
    // Keyed by user id, so one user's profile is never shown to the next one.
    getMe: build.query({ query: () => '/me', providesTags: ['Me'] }),
    getOverview: build.query({
      query: (businessId) => `/businesses/${businessId}/overview`,
      providesTags: ['Overview'],
      keepUnusedDataFor: 0, // always fresh when the page is opened
    }),
  }),
});

export const { useGetMeQuery, useGetOverviewQuery } = slateApi;
