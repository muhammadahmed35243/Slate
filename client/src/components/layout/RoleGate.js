'use client';

import { useBusiness } from '@/store/hooks';
import { can } from '@/lib/roles';

// <RoleGate action="team.manage">...</RoleGate> renders children only if my role allows it.
export function RoleGate({ action, fallback = null, children }) {
  const { role } = useBusiness();
  return can(role, action) ? children : fallback;
}

export function NoAccess() {
  return (
    <div className="p-10 text-center">
      <p className="font-display text-lg font-semibold">You don&apos;t have access to this page</p>
      <p className="mt-1 text-sm text-muted">Ask the business owner if you need it.</p>
    </div>
  );
}
