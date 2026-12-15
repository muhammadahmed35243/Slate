import { createSlice } from '@reduxjs/toolkit';
import { DEFAULT_HOURS } from '@/lib/hours';

// Setup wizard answers. Kept in Redux so going back a step never loses them.
// `created` remembers what is already saved, so a retry after a failure continues
// instead of creating the business twice.
const initialState = {
  step: 1,
  business: {
    name: '', category: '', phone: '', website_url: '', address: '', lat: null, lng: null,
    hours: DEFAULT_HOURS, timezone: null,
  },
  services: [],
  faqs: [],
  scanned: false,
  assistant: { name: '', tone: 'friendly', greeting_message: '' },
  created: {}, // businessId, serviceIds, faqIds, assistantId
};

const onboardingSlice = createSlice({
  name: 'onboarding',
  initialState,
  reducers: {
    stepChanged(state, { payload }) { state.step = payload; },
    businessEdited(state, { payload }) { Object.assign(state.business, payload); },
    assistantEdited(state, { payload }) { Object.assign(state.assistant, payload); },
    websiteImported(state, { payload: { business, services, faqs } }) {
      const { hours, address, ...fields } = business;
      for (const [k, v] of Object.entries(fields)) if (v) state.business[k] = v;
      if (address) Object.assign(state.business, { address, lat: null, lng: null });
      if (Object.keys(hours).length) state.business.hours = hours;
      state.services = services;
      state.faqs = faqs;
      state.scanned = true;
    },
    serviceDropped(state, { payload: index }) { state.services.splice(index, 1); },
    faqDropped(state, { payload: index }) { state.faqs.splice(index, 1); },
    progressSaved(state, { payload }) { Object.assign(state.created, payload); },
    onboardingReset: () => initialState,
  },
});

export const {
  stepChanged, businessEdited, assistantEdited, websiteImported, serviceDropped, faqDropped, progressSaved, onboardingReset,
} = onboardingSlice.actions;
export default onboardingSlice.reducer;
