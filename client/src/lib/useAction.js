'use client';

import { useCallback, useState } from 'react';
import { useToast } from '@/store/hooks';

// Runs an async action with a busy flag, and shows failures as a toast.
// const [run, busy] = useAction(); run(async () => { await save().unwrap(); }, 'Saved');
// Resolves to true when the action succeeded.
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (action, successMessage) => {
      setBusy(true);
      try {
        await action();
        if (successMessage) toast.success(successMessage);
        return true;
      } catch (err) {
        toast.error(err.message);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return [run, busy];
}
