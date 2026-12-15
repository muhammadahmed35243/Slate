'use client';

import { useCallback, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { supabase } from '@/lib/supabase';
import { businessSelected } from './businessSlice';
import { toastAdded } from './toastSlice';
import { useGetMeQuery } from './slateApi';

// status: loading | in | out. me: profile + memberships (GET /me also activates invites).
export function useAuth() {
  const { status, user } = useSelector((s) => s.auth);
  const { currentData: me, error, refetch } = useGetMeQuery(user?.id, { skip: !user });
  const signOut = useCallback(() => supabase.auth.signOut({ scope: 'local' }), []);
  return { status, user, me: user ? me : undefined, error, refreshMe: refetch, signOut };
}

// The business being managed and my role in it. Use only inside /dashboard, whose
// layout waits until `me` has at least one membership.
export function useBusiness() {
  const dispatch = useDispatch();
  const { me } = useAuth();
  const selectedId = useSelector((s) => s.business.selectedId);
  const memberships = me?.memberships ?? [];
  const current = memberships.find((m) => m.business.id === selectedId) ?? memberships[0];
  const selectBusiness = useCallback((id) => dispatch(businessSelected(id)), [dispatch]);
  return { business: current?.business, role: current?.role, memberships, selectBusiness };
}

// const toast = useToast(); toast.success('Saved'); toast.error(err.message);
export function useToast() {
  const dispatch = useDispatch();
  return useMemo(
    () => ({
      success: (message) => dispatch(toastAdded('success', message)),
      error: (message) => dispatch(toastAdded('error', message)),
    }),
    [dispatch],
  );
}
