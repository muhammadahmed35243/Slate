'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/store/hooks';
import { Sidebar } from '@/components/layout/Sidebar';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/Card';
import { PageLoader } from '@/components/ui/Spinner';

export default function DashboardLayout({ children }) {
  const router = useRouter();
  const { status, me, error, refreshMe, signOut } = useAuth();
  const needsSetup = me && me.memberships.length === 0;

  useEffect(() => {
    if (status === 'out') router.replace('/login');
    else if (needsSetup) router.replace('/onboarding');
  }, [status, needsSetup, router]);

  if (status === 'in' && error) {
    return (
      <main className="mx-auto max-w-lg space-y-4 px-6 py-24">
        <ErrorState error={error} onRetry={refreshMe} />
        <Button variant="outline" onClick={signOut}>Log out</Button>
      </main>
    );
  }
  if (!me || needsSetup) return <PageLoader />;

  return (
    <div className="min-h-dvh md:flex">
      <Sidebar />
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
