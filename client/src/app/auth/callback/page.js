'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/store/hooks';
import { Button } from '@/components/ui/Button';
import { PageLoader } from '@/components/ui/Spinner';
import { emailLink } from '@/lib/supabase';

// Landing page for signup confirmation and team invite emails.
export default function AuthCallbackPage() {
  const router = useRouter();
  const { status } = useAuth();

  useEffect(() => {
    if (status === 'in') router.replace(emailLink.type === 'invite' ? '/reset-password' : '/dashboard');
  }, [status, router]);

  if (status === 'out') {
    return (
      <main className="mx-auto max-w-md px-6 py-24 text-center">
        <h1 className="font-display text-2xl font-semibold">We couldn&apos;t sign you in</h1>
        <p className="mt-2 mb-6 text-sm text-muted">{emailLink.error_description || 'This link is invalid or has already been used.'}</p>
        <Button href="/login" variant="dark">Go to log in</Button>
      </main>
    );
  }
  return <PageLoader label="Signing you in" />;
}
