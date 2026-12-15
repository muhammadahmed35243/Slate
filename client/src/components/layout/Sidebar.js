'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth, useBusiness } from '@/store/hooks';
import { Avatar } from '@/components/ui/Avatar';
import { can, ROLE_LABELS } from '@/lib/roles';
import { Logo } from './Logo';

const NAV = [
  ['Workspace', [
    ['Overview', '/dashboard'],
    ['Assistants', '/dashboard/assistants', 'assistants.view'],
    ['FAQs and services', '/dashboard/knowledge', 'assistants.view'],
    ['Conversations', '/dashboard/conversations'],
    ['Leads', '/dashboard/leads'],
    ['Appointments', '/dashboard/appointments'],
  ]],
  ['Organization', [
    ['Team and roles', '/dashboard/team', 'team.view'],
    ['Billing', '/dashboard/billing', 'billing.manage'],
    ['Settings', '/dashboard/settings', 'business.edit'],
  ]],
];

export function Sidebar() {
  const path = usePathname();
  const { me, signOut } = useAuth();
  const { business, role, memberships, selectBusiness } = useBusiness();
  const [open, setOpen] = useState(false);

  const isActive = (href) => (href === '/dashboard' ? path === href : path.startsWith(href));

  return (
    <aside className="flex flex-col border-line bg-panel md:sticky md:top-0 md:h-dvh md:w-56 md:shrink-0 md:border-r">
      <div className="flex items-center justify-between px-5 py-4 md:py-6">
        <Logo href="/dashboard" />
        <button
          type="button"
          className="rounded-lg border border-line px-3 py-1.5 text-sm font-medium md:hidden"
          aria-expanded={open}
          aria-controls="main-nav"
          onClick={() => setOpen((o) => !o)}
        >
          Menu
        </button>
      </div>

      <div id="main-nav" className={`${open ? 'flex' : 'hidden'} min-h-0 flex-1 flex-col md:flex`}>
        {memberships.length > 1 && (
          <div className="px-4 pb-3">
            <select
              aria-label="Switch business"
              value={business.id}
              onChange={(e) => selectBusiness(e.target.value)}
              className="h-9 w-full rounded-lg border border-line bg-white px-2 text-sm"
            >
              {memberships.map((m) => <option key={m.id} value={m.business.id}>{m.business.name}</option>)}
            </select>
          </div>
        )}

        <nav aria-label="Main" className="flex-1 overflow-y-auto px-3.5">
          {NAV.map(([heading, items]) => {
            const visible = items.filter(([, , action]) => !action || can(role, action));
            if (!visible.length) return null;
            return (
              <div key={heading} className="mb-5">
                <p className="px-3 py-2 text-xs font-medium text-muted">{heading}</p>
                {visible.map(([label, href]) => {
                  const active = isActive(href);
                  return (
                    <Link
                      key={href}
                      href={href}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => setOpen(false)}
                      className={`flex h-9 items-center gap-3 rounded-lg px-3 text-sm ${active ? 'bg-white font-semibold shadow-card' : 'text-ink/80 hover:bg-white/60'}`}
                    >
                      <span aria-hidden="true" className={`size-1.5 rounded-full ${active ? 'bg-brand' : 'bg-bar'}`} />
                      {label}
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="m-3.5 border-t border-line pt-3">
          <Link href="/dashboard/account" className="flex items-center gap-2.5 rounded-lg hover:bg-white/60">
            <Avatar name={me.full_name || me.email} src={me.avatar_url} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{me.full_name || me.email}</p>
              <p className="text-xs text-muted">{ROLE_LABELS[role]}</p>
            </div>
          </Link>
          <button type="button" onClick={signOut} className="mt-2 text-xs font-medium text-muted hover:text-ink">Log out</button>
        </div>
      </div>
    </aside>
  );
}
