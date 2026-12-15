import { configureStore } from '@reduxjs/toolkit';
import { setupListeners } from '@reduxjs/toolkit/query';
import auth from './authSlice';
import business from './businessSlice';
import onboarding from './onboardingSlice';
import toasts from './toastSlice';
import { slateApi } from './slateApi';

// A function, not a shared instance: Next.js also renders on the server, where one
// global store would be shared between visitors.
export function makeStore() {
  const store = configureStore({
    reducer: { auth, business, onboarding, toasts, [slateApi.reducerPath]: slateApi.reducer },
    middleware: (getDefault) => getDefault().concat(slateApi.middleware),
  });
  setupListeners(store.dispatch);
  return store;
}
