'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AuthForm } from '@/components/layout/AuthForm';
import { Input } from '@/components/ui/Field';
import { supabase } from '@/lib/supabase';

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);

  if (sent) {
    return (
      <div role="status">
        <h1 className="font-display text-2xl font-semibold">Check your email</h1>
        <p className="mt-2 text-sm text-muted">If that address has a Slate account, a reset link is on its way.</p>
        <Link href="/login" className="mt-5 inline-block text-sm font-semibold text-brand">Back to log in</Link>
      </div>
    );
  }

  return (
    <AuthForm
      title="Reset your password"
      subtitle="We'll email you a link to choose a new one"
      submitLabel="Send reset link"
      onSubmit={async ({ email }) => {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        setSent(true);
      }}
      footer={<Link href="/login" className="font-semibold text-brand">Back to log in</Link>}
    >
      <Input label="Email address" name="email" type="email" autoComplete="email" required />
    </AuthForm>
  );
}
