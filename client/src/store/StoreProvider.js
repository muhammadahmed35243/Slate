'use client';

import { useEffect, useState } from 'react';
import { Provider } from 'react-redux';
import { supabase } from '@/lib/supabase';
import { makeStore } from './index';
import { sessionChanged } from './authSlice';
import { businessSelected } from './businessSlice';
import { onboardingReset } from './onboardingSlice';
import { slateApi } from './slateApi';

const KEY = 'slate.businessId';

export function StoreProvider({ children }) {
  const [store] = useState(makeStore);

  useEffect(() => {
    // Remember the selected business between visits.
    const saved = localStorage.getItem(KEY);
    if (saved) store.dispatch(businessSelected(saved));
    const stopSaving = store.subscribe(() => {
      const id = store.getState().business.selectedId;
      if (id && id !== localStorage.getItem(KEY)) localStorage.setItem(KEY, id);
    });

    // Supabase → Redux. Never await a supabase call inside this callback: it deadlocks.
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const { id, email } = session?.user ?? {};
      if (store.getState().auth.user?.id === id && store.getState().auth.status !== 'loading') return;
      store.dispatch(sessionChanged(id ? { id, email } : null));
      if (!id) {
        // Drop the last user's data
        store.dispatch(slateApi.util.resetApiState());
        store.dispatch(onboardingReset());
      }
    });

    return () => {
      stopSaving();
      data.subscription.unsubscribe();
    };
  }, [store]);

  return <Provider store={store}>{children}</Provider>;
}
