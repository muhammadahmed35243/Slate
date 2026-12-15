'use client';

import { useEffect, useRef, useState } from 'react';
import { useAction } from '@/lib/useAction';
import { can } from '@/lib/roles';
import { useBusiness, useToast } from '@/store/hooks';
import { useBillingActionMutation, useGetBillingQuery } from '@/store/slateApi';
import { PageHeader } from '@/components/layout/PageHeader';
import { NoAccess } from '@/components/layout/RoleGate';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { PageLoader } from '@/components/ui/Spinner';

const STATUS = { canceling: ['warn', 'Ends at the end of this period'], past_due: ['bad', 'Payment failed'], unpaid: ['bad', 'Unpaid'] };

const count = (n, one, many) => (n === null ? `Unlimited ${many}` : `${n} ${n === 1 ? one : many}`);
const features = ({ conversations, assistants, seats }) => [
  conversations === null ? 'Unlimited conversations' : `${conversations} conversations a month`,
  count(assistants, 'assistant', 'assistants'),
  count(seats, 'team seat', 'team seats'),
];

function Usage({ label, used, limit }) {
  const full = limit !== null && used >= limit;
  return (
    <div className="bg-white p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1.5 text-lg font-semibold">{used} of {limit ?? 'unlimited'}</p>
      {limit !== null && (
        <div aria-hidden="true" className="mt-3 h-1.5 overflow-hidden rounded-full bg-panel">
          <div className={`h-full rounded-full ${full ? 'bg-danger' : 'bg-brand'}`} style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} />
        </div>
      )}
    </div>
  );
}

export default function BillingPage() {
  const { business, role } = useBusiness();
  const bid = business.id;
  const allowed = can(role, 'billing.manage');
  const { currentData: billing, error, refetch } = useGetBillingQuery({ bid }, { skip: !allowed });
  const [act] = useBillingActionMutation();
  const [run, busy] = useAction();
  const toast = useToast();
  const [confirm, setConfirm] = useState(null); // { plan } or { cancel: true }
  const returned = useRef(false);

  // Back from Stripe: ask the server to re-read the subscription, in case the webhook is late.
  useEffect(() => {
    if (!allowed || returned.current) return;
    const result = new URLSearchParams(window.location.search).get('checkout');
    if (!result) return;
    returned.current = true;
    window.history.replaceState(null, '', window.location.pathname);
    if (result !== 'success') toast.error('Checkout was cancelled. Your plan has not changed.');
    else run(() => act({ bid, action: 'sync' }).unwrap(), 'Payment received. Your plan is updated.');
  }, [allowed, act, bid, run, toast]);

  if (!allowed) return <NoAccess />;

  const openStripe = (action, body) =>
    run(async () => window.location.assign((await act({ bid, action, body }).unwrap()).url));

  const choose = (plan) => (billing.has_subscription ? setConfirm({ plan }) : openStripe('checkout', { plan: plan.name }));
  const canceling = billing?.status === 'canceling';

  return (
    <>
      <PageHeader title="Billing and subscription" subtitle="Manage your plan and usage" />
      <div className="space-y-6 p-5 md:p-8">
        {error && <ErrorState error={error} onRetry={refetch} />}
        {!billing && !error && <PageLoader />}
        {billing && (
          <>
            {billing.test_mode && <p className="rounded-xl bg-warn-soft px-4 py-3 text-sm text-warn">Stripe test mode: no real money is charged. Pay with card 4242 4242 4242 4242.</p>}
            <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line/60 bg-white p-5 shadow-card">
              <div>
                <p className="text-sm text-muted">Current plan</p>
                <div className="flex items-center gap-3">
                  <h2 className="font-display text-xl font-semibold">{billing.plan.label}</h2>
                  {STATUS[billing.status] && <Badge tone={STATUS[billing.status][0]}>{STATUS[billing.status][1]}</Badge>}
                </div>
                <p className="text-sm text-muted">${billing.plan.priceMonthly} per month</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {billing.has_billing_account && <Button variant="outline" disabled={busy} onClick={() => openStripe('portal')}>Manage on Stripe</Button>}
                {billing.has_subscription && !canceling && <Button variant="ghost" disabled={busy} onClick={() => setConfirm({ cancel: true })}>Cancel plan</Button>}
              </div>
            </section>

            <section aria-label="Usage" className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line shadow-card sm:grid-cols-3">
              <Usage label="Conversations this month" {...billing.usage.conversations} />
              <Usage label="Team seats" {...billing.usage.seats} />
              <Usage label="Assistants" {...billing.usage.assistants} />
            </section>

            <section aria-label="Plans" className="grid items-start gap-5 md:grid-cols-3">
              {billing.plans.filter((p) => p.name !== 'free').map((p) => {
                const current = p.name === billing.plan.name;
                const upgrade = p.priceMonthly > billing.plan.priceMonthly;
                return (
                  <div key={p.name} className={`rounded-2xl border bg-white p-6 shadow-card ${current ? 'border-ink' : 'border-line/60'}`}>
                    {current && <p className="mb-2 text-xs font-semibold text-brand">Current plan</p>}
                    <h3 className="font-display font-semibold">{p.label}</h3>
                    <p className="mt-1"><span className="font-display text-2xl font-semibold">${p.priceMonthly}</span><span className="text-sm text-muted"> / month</span></p>
                    <ul className="mt-5 space-y-2 text-sm text-muted">{features(p.limits).map((f) => <li key={f}>{f}</li>)}</ul>
                    {(!current || canceling) && (
                      <Button className="mt-6 w-full" variant={upgrade ? 'primary' : 'outline'} disabled={busy || !p.available} onClick={() => choose(p)}>
                        {current ? `Keep ${p.label}` : `${upgrade ? 'Upgrade' : 'Downgrade'} to ${p.label}`}
                      </Button>
                    )}
                  </div>
                );
              })}
            </section>
          </>
        )}
      </div>

      <ConfirmModal
        open={Boolean(confirm)} onClose={() => setConfirm(null)}
        title={confirm?.cancel ? 'Cancel your plan?' : `Switch to ${confirm?.plan?.label}?`}
        confirmLabel={confirm?.cancel ? 'Cancel plan' : 'Switch plan'}
        onConfirm={() => (confirm.cancel ? act({ bid, action: 'cancel' }) : act({ bid, action: 'change', body: { plan: confirm.plan.name } })).unwrap()}
      >
        {confirm?.cancel
          ? 'You keep this plan until the end of the period you already paid for, then move to Free.'
          : `Your plan becomes $${confirm?.plan?.priceMonthly} a month now. Stripe adjusts your next invoice for the days already paid.`}
      </ConfirmModal>
    </>
  );
}
