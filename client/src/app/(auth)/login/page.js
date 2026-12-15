'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/store/hooks';
import { AuthForm } from '@/components/layout/AuthForm';
import { Input } from '@/components/ui/Field';
import { supabase } from '@/lib/supabase';

export default function LoginPage() {
  const router = useRouter();
  const { status } = useAuth();

  useEffect(() => {
    if (status === 'in') router.replace('/dashboard');
  }, [status, router]);

  return (
    <AuthForm
      title="Welcome back"
      subtitle="Sign in to your Slate account"
      submitLabel="Log in"
      onSubmit={async ({ email, password }) => {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }}
      footer={<>New to Slate? <Link href="/signup" className="font-semibold text-brand">Create a free account</Link></>}
    >
      <Input label="Email address" name="email" type="email" autoComplete="email" required />
      <div>
        <Input label="Password" name="password" type="password" autoComplete="current-password" required />
        <Link href="/forgot-password" className="mt-2 inline-block text-xs font-medium text-muted hover:text-ink">Forgot your password?</Link>
      </div>
    </AuthForm>
  );
}
