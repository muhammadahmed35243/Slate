'use client';

import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { toastRemoved } from '@/store/toastSlice';

function Toast({ id, kind, message }) {
  const dispatch = useDispatch();
  useEffect(() => {
    const timer = setTimeout(() => dispatch(toastRemoved(id)), 5000);
    return () => clearTimeout(timer);
  }, [dispatch, id]);
  return (
    <div className={`max-w-sm rounded-xl px-4 py-3 text-sm font-medium text-white shadow-2xl ${kind === 'error' ? 'bg-danger' : 'bg-ink'}`}>
      {message}
    </div>
  );
}

// Rendered once in the root layout. Show one with useToast() from '@/store/hooks'.
export function Toaster() {
  const toasts = useSelector((s) => s.toasts);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-end gap-2">
      {toasts.map((t) => <Toast key={t.id} {...t} />)}
    </div>
  );
}
