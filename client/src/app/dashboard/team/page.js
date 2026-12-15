'use client';

import { useState } from 'react';
import { useAction } from '@/lib/useAction';
import { can, ROLE_LABELS } from '@/lib/roles';
import { useAuth, useBusiness, useToast } from '@/store/hooks';
import { useChangeMemberRoleMutation, useInviteMemberMutation, useListTeamQuery, useRemoveMemberMutation } from '@/store/slateApi';
import { PageHeader } from '@/components/layout/PageHeader';
import { NoAccess } from '@/components/layout/RoleGate';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, ErrorState } from '@/components/ui/Card';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { PageLoader } from '@/components/ui/Spinner';

const nameOf = (m) => m.user?.full_name || m.user?.email || m.invited_email;

export default function TeamPage() {
  const { me } = useAuth();
  const { business, role } = useBusiness();
  const toast = useToast();
  const bid = business.id;
  const allowed = can(role, 'team.view');
  const canManage = can(role, 'team.manage');
  const { currentData: team, error, refetch } = useListTeamQuery({ bid }, { skip: !allowed });
  const [invite] = useInviteMemberMutation();
  const [changeRole] = useChangeMemberRoleMutation();
  const [removeMember] = useRemoveMemberMutation();
  const [run, busy] = useAction();
  const [inviting, setInviting] = useState(false);
  const [limitMessage, setLimitMessage] = useState('');
  const [removing, setRemoving] = useState(null);

  if (!allowed) return <NoAccess />;

  function openInvite() {
    setLimitMessage('');
    setInviting(true);
  }

  async function submitInvite(e) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    await run(async () => {
      try {
        const member = await invite({ bid, body }).unwrap();
        toast.success(member.email_sent ? `Invite sent to ${body.email}` : `${body.email} already has an account and will see this business at their next log in`);
        setInviting(false);
      } catch (err) {
        if (err.code !== 'PLAN_LIMIT') throw err;
        setLimitMessage(err.message);
      }
    });
  }

  return (
    <>
      <PageHeader title="Team and roles" subtitle={team && `${team.length} ${team.length === 1 ? 'member' : 'members'}`}>
        {canManage && <Button onClick={openInvite}>Invite member</Button>}
      </PageHeader>
      <div className="p-5 md:p-8">
        {error && <ErrorState error={error} onRetry={refetch} />}
        {!team && !error && <PageLoader />}
        {team && (
          <Card className="relative overflow-x-auto !p-0">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead className="border-b border-line text-xs text-muted">
                <tr>
                  {['Member', 'Email', 'Role', 'Status'].map((h) => <th key={h} scope="col" className="px-5 py-3 font-medium">{h}</th>)}
                  <th scope="col" className="px-5 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {team.map((m) => {
                  const isMe = m.user?.id === me.id;
                  return (
                    <tr key={m.id}>
                      <td className="px-5 py-3.5">
                        <span className="flex items-center gap-3 font-medium"><Avatar name={nameOf(m)} src={m.user?.avatar_url} /> {nameOf(m)}{isMe && ' (you)'}</span>
                      </td>
                      <td className="px-5 py-3.5 text-muted">{m.user?.email ?? m.invited_email}</td>
                      <td className="px-5 py-3.5">
                        {canManage && m.role !== 'owner' ? (
                          <select
                            aria-label={`Role of ${nameOf(m)}`} value={m.role} disabled={busy}
                            onChange={(e) => { const next = e.target.value; run(() => changeRole({ bid, id: m.id, body: { role: next } }).unwrap(), 'Role changed'); }}
                            className="h-9 rounded-lg border border-line bg-bubble px-2"
                          >
                            <option value="manager">{ROLE_LABELS.manager}</option>
                            <option value="staff">{ROLE_LABELS.staff}</option>
                          </select>
                        ) : ROLE_LABELS[m.role]}
                      </td>
                      <td className="px-5 py-3.5"><Badge tone={m.status === 'active' ? 'good' : 'warn'}>{m.status === 'active' ? 'Active' : 'Invited'}</Badge></td>
                      <td className="px-5 py-3.5 text-right">
                        {m.role !== 'owner' && (canManage || isMe) && (
                          <Button variant="ghost" size="sm" aria-label={`Remove ${nameOf(m)}`} onClick={() => setRemoving(m)}>{isMe ? 'Leave' : 'Remove'}</Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        )}
      </div>

      <Modal open={inviting} onClose={() => setInviting(false)} title="Invite member">
        {limitMessage ? (
          <>
            <p className="text-sm">{limitMessage}</p>
            <Button href="/dashboard/billing" className="mt-5">See plans</Button>
          </>
        ) : (
          <form onSubmit={submitInvite} className="space-y-5">
            <Input label="Email address" name="email" type="email" required />
            <Select label="Role" name="role" defaultValue="staff" hint="Managers run assistants, FAQs and services. Front desk staff handle conversations, leads and appointments.">
              <option value="staff">{ROLE_LABELS.staff}</option>
              <option value="manager">{ROLE_LABELS.manager}</option>
            </Select>
            <Button type="submit" variant="dark" loading={busy}>Send invite</Button>
          </form>
        )}
      </Modal>
      <ConfirmModal
        open={Boolean(removing)} onClose={() => setRemoving(null)} confirmLabel={removing?.user?.id === me.id ? 'Leave' : 'Remove'}
        title={removing?.user?.id === me.id ? `Leave ${business.name}?` : `Remove ${removing ? nameOf(removing) : ''}?`}
        onConfirm={async () => {
          const leaving = removing.user?.id === me.id;
          await removeMember({ bid, id: removing.id }).unwrap();
          if (leaving) window.location.assign('/dashboard');
        }}
      >
        They lose access to this business straight away. You can invite them again later.
      </ConfirmModal>
    </>
  );
}
