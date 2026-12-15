'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';

// Heading + form + error line shared by the auth pages. onSubmit gets the form values and may throw.
export function AuthForm({ title, subtitle, submitLabel, onSubmit, children, footer }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await onSubmit(Object.fromEntries(new FormData(e.currentTarget)));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className="font-display text-2xl font-semibold">{title}</h1>
      <p className="mt-1 text-sm text-muted">{subtitle}</p>
      {/* method="post": without JavaScript a plain submit must never put the password in the URL */}
      <form method="post" onSubmit={submit} className="mt-7 space-y-5">
        {children}
        {error && <p role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>}
        <Button type="submit" variant="dark" loading={busy} className="w-full">{submitLabel}</Button>
      </form>
      {footer && <p className="mt-6 text-center text-sm text-muted">{footer}</p>}
    </>
  );
}
