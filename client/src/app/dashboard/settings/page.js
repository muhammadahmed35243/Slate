'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAction } from '@/lib/useAction';
import { fullUrl, hoursError } from '@/lib/hours';
import { can } from '@/lib/roles';
import { useBusiness, useToast } from '@/store/hooks';
import {
  useDeleteBusinessMutation, useGetBusinessQuery, useRemoveLogoMutation, useUpdateBusinessMutation, useUploadLogoMutation,
} from '@/store/slateApi';
import { AddressField } from '@/components/business/AddressField';
import { HoursEditor, TimezoneSelect } from '@/components/business/HoursEditor';
import { PageHeader } from '@/components/layout/PageHeader';
import { NoAccess } from '@/components/layout/RoleGate';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Card, ErrorState } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { Input } from '@/components/ui/Field';
import { ImageUpload } from '@/components/ui/ImageUpload';
import { PageLoader } from '@/components/ui/Spinner';

function ProfileForm({ business }) {
  const toast = useToast();
  const [run, busy] = useAction();
  const [updateBusiness] = useUpdateBusinessMutation();
  const [form, setForm] = useState({
    name: business.name,
    category: business.category ?? '',
    phone: business.phone ?? '',
    website_url: business.website_url ?? '',
    address: business.address ?? '',
    lat: business.lat,
    lng: business.lng,
    hours: business.hours ?? {},
    timezone: business.timezone,
  });
  const merge = (changes) => setForm((f) => ({ ...f, ...changes }));
  const set = (field) => (e) => merge({ [field]: e.target.value });

  function save(e) {
    e.preventDefault();
    const problem = hoursError(form.hours);
    if (problem) return toast.error(problem);
    const orNull = (v) => v.trim() || null;
    const body = {
      ...form,
      category: orNull(form.category),
      phone: orNull(form.phone),
      address: orNull(form.address),
      website_url: fullUrl(form.website_url) || null,
    };
    run(() => updateBusiness({ bid: business.id, body }).unwrap(), 'Settings saved');
  }

  return (
    <Card title="Business profile">
      <form onSubmit={save} className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Input label="Business name" value={form.name} onChange={set('name')} required minLength={2} maxLength={120} />
          <Input label="Category" value={form.category} onChange={set('category')} maxLength={60} />
          <Input label="Phone" type="tel" value={form.phone} onChange={set('phone')} maxLength={30} />
          <Input label="Website" inputMode="url" value={form.website_url} onChange={set('website_url')} />
        </div>
        <AddressField address={form.address} lat={form.lat} onChange={merge} />
        <HoursEditor value={form.hours} onChange={(hours) => merge({ hours })} />
        <TimezoneSelect value={form.timezone} onChange={(timezone) => merge({ timezone })} />
        <Button type="submit" loading={busy}>Save changes</Button>
      </form>
    </Card>
  );
}

function EmbedCard({ business }) {
  const toast = useToast();
  const code = `<script src="${window.location.origin}/widget.js" data-key="${business.widget_key}" async></script>`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      toast.success('Code copied');
    } catch {
      toast.error("Couldn't copy. Select the code and copy it yourself.");
    }
  }
  return (
    <Card title="Add the chat to your website" action={<Button size="sm" variant="dark" onClick={copy}>Copy code</Button>}>
      <p className="text-sm text-muted">Paste this just before the closing &lt;/body&gt; tag on every page.</p>
      <pre className="mt-3 overflow-x-auto rounded-xl bg-panel p-4 text-xs"><code>{code}</code></pre>
      <a href={`/preview/${business.widget_key}`} target="_blank" rel="noreferrer" className="mt-4 inline-block text-sm font-semibold text-brand">See it on an example website</a>
    </Card>
  );
}

export default function SettingsPage() {
  const router = useRouter();
  const { business: { id: bid }, role } = useBusiness();
  const allowed = can(role, 'business.edit');
  const { currentData: business, error, refetch } = useGetBusinessQuery({ bid }, { skip: !allowed });
  const [uploadLogo] = useUploadLogoMutation();
  const [removeLogo] = useRemoveLogoMutation();
  const [deleteBusiness] = useDeleteBusinessMutation();
  const [run, busy] = useAction();
  const [confirming, setConfirming] = useState(false);

  if (!allowed) return <NoAccess />;

  return (
    <>
      <PageHeader title="Settings" subtitle={business?.name} />
      <div className="max-w-4xl space-y-5 p-5 md:p-8">
        {error && <ErrorState error={error} onRetry={refetch} />}
        {!business && !error && <PageLoader />}
        {business && (
          <>
            <Card title="Logo">
              <div className="flex flex-wrap items-center gap-4">
                <Avatar name={business.name} src={business.logo_url} className="size-16 text-lg" />
                <ImageUpload label="Upload logo" onUpload={(body) => uploadLogo({ bid, body }).unwrap()} />
                {business.logo_url && <Button variant="ghost" size="sm" loading={busy} onClick={() => run(() => removeLogo({ bid }).unwrap(), 'Logo removed')}>Remove</Button>}
                <p className="text-xs text-muted">PNG, JPEG or WebP, up to 2 MB</p>
              </div>
            </Card>
            <ProfileForm key={bid} business={business} />
            <EmbedCard business={business} />
            <Card title="Delete business">
              <p className="mb-4 text-sm text-muted">The chat widget stops working, and you and your team lose access to this business.</p>
              <Button variant="danger" onClick={() => setConfirming(true)}>Delete business</Button>
            </Card>
            <ConfirmModal
              open={confirming} onClose={() => setConfirming(false)} title={`Delete ${business.name}?`}
              onConfirm={async () => { await deleteBusiness({ bid }).unwrap(); router.replace('/dashboard'); }}
            >
              You won&apos;t be able to open its conversations, leads or appointments any more.
            </ConfirmModal>
          </>
        )}
      </div>
    </>
  );
}
