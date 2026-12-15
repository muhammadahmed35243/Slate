'use client';

import { useState } from 'react';
import { useAction } from '@/lib/useAction';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/store/hooks';
import { useDeactivateMeMutation, useUpdateMeMutation } from '@/store/slateApi';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { Input } from '@/components/ui/Field';

export default function AccountPage() {
  const { me, signOut } = useAuth();
  const [updateMe] = useUpdateMeMutation();
  const [deactivateMe] = useDeactivateMeMutation();
  const [runProfile, savingProfile] = useAction();
  const [runPassword, savingPassword] = useAction();
  const [confirming, setConfirming] = useState(false);

  function saveProfile(e) {
    e.preventDefault();
    const full_name = new FormData(e.currentTarget).get('full_name');
    runProfile(() => updateMe({ full_name }).unwrap(), 'Profile saved');
  }

  async function savePassword(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const { password, confirm } = Object.fromEntries(new FormData(form));
    const ok = await runPassword(async () => {
      if (password !== confirm) throw new Error("The passwords don't match");
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
    }, 'Password changed');
    if (ok) form.reset();
  }

  return (
    <>
      <PageHeader title="Your account" subtitle={me.email} />
      <div className="max-w-2xl space-y-5 p-5 md:p-8">
        <Card title="Profile">
          <form onSubmit={saveProfile} className="space-y-5">
            <Input label="Full name" name="full_name" defaultValue={me.full_name} required maxLength={100} autoComplete="name" />
            <Button type="submit" variant="dark" loading={savingProfile}>Save</Button>
          </form>
        </Card>
        <Card title="Change password">
          <form method="post" onSubmit={savePassword} className="space-y-5">
            <Input label="New password" name="password" type="password" required minLength={8} autoComplete="new-password" hint="At least 8 characters" />
            <Input label="Repeat password" name="confirm" type="password" required minLength={8} autoComplete="new-password" />
            <Button type="submit" variant="dark" loading={savingPassword}>Change password</Button>
          </form>
        </Card>
        <Card title="Deactivate account">
          <p className="mb-4 text-sm text-muted">You leave every team and can&apos;t log in again. If you own a business, delete it first.</p>
          <Button variant="danger" onClick={() => setConfirming(true)}>Deactivate account</Button>
        </Card>
        <ConfirmModal
          open={confirming} onClose={() => setConfirming(false)} title="Deactivate your account?" confirmLabel="Deactivate"
          onConfirm={async () => { await deactivateMe().unwrap(); await signOut(); }}
        >
          You won&apos;t be able to log in with {me.email} any more.
        </ConfirmModal>
      </div>
    </>
  );
}
