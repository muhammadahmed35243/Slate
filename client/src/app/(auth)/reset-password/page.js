'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth, useToast } from '@/store/hooks';
import { AuthForm } from '@/components/layout/AuthForm';
import { Input } from '@/components/ui/Field';
import { PageLoader } from '@/components/ui/Spinner';
import { supabase } from '@/lib/supabase';

// Reached from a reset email, or from a team invite (the new member has no password yet).
// Either way the email link has already signed the user in.
export default function ResetPasswordPage() {
  const router = useRouter();
  const toast = useToast();
  const { status, user } = useAuth();

  if (status === 'loading') return <PageLoader />;
  if (status === 'out') {
    return (
      <div role="alert">
        <h1 className="font-display text-2xl font-semibold">This link has expired</h1>
        <p className="mt-2 text-sm text-muted">Reset links work once and only for a short time.</p>
        <Link href="/forgot-password" className="mt-5 inline-block text-sm font-semibold text-brand">Send a new link</Link>
      </div>
    );
  }

  return (
    <AuthForm
      title="Choose a password"
      subtitle={user.email}
      submitLabel="Save password"
      onSubmit={async ({ password, confirm }) => {
        if (password !== confirm) throw new Error("The passwords don't match");
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        toast.success('Password saved');
        router.replace('/dashboard');
      }}
    >
      <Input label="New password" name="password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters" />
      <Input label="Repeat password" name="confirm" type="password" autoComplete="new-password" required minLength={8} />
    </AuthForm>
  );
}
