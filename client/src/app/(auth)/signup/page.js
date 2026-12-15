'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/store/hooks';
import { AuthForm } from '@/components/layout/AuthForm';
import { Input } from '@/components/ui/Field';
import { supabase } from '@/lib/supabase';

export default function SignupPage() {
  const router = useRouter();
  const { status } = useAuth();
  const [sentTo, setSentTo] = useState('');

  useEffect(() => {
    if (status === 'in') router.replace('/dashboard');
  }, [status, router]);

  if (sentTo) {
    return (
      <div role="status">
        <h1 className="font-display text-2xl font-semibold">Check your email</h1>
        <p className="mt-2 text-sm text-muted">
          We sent a confirmation link to <strong className="text-ink">{sentTo}</strong>. Open it to finish creating your account.
        </p>
      </div>
    );
  }

  return (
    <AuthForm
      title="Create your account"
      subtitle="Free plan, no card needed"
      submitLabel="Create account"
      onSubmit={async ({ full_name, email, password }) => {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: full_name.trim() }, emailRedirectTo: `${window.location.origin}/auth/callback` },
        });
        if (error) throw error;
        if (!data.session) setSentTo(email); // email confirmation is switched on
      }}
      footer={<>Already have an account? <Link href="/login" className="font-semibold text-brand">Log in</Link></>}
    >
      <Input label="Full name" name="full_name" autoComplete="name" required maxLength={120} />
      <Input label="Email address" name="email" type="email" autoComplete="email" required />
      <Input label="Password" name="password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters" />
    </AuthForm>
  );
}
