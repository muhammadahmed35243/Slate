import { adminClient } from '../config/supabase.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { logActivity } from './activity.service.js';

// Team & Roles (mockup 08). Pinned to the business loadBusiness verified.
// Invites: a pending business_members row keyed by email; GET /me turns it active the
// first time that person logs in (me.service activatePendingInvites).

const FIELDS = 'id, role, status, invited_email, created_at, user:profiles(id, full_name, email, avatar_url)';

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

const label = (m) => m.user?.full_name || m.user?.email || m.invited_email;

export async function listTeam(businessId) {
  const rows = must(await adminClient.from('business_members').select(FIELDS).eq('business_id', businessId).order('created_at'));
  const rank = { owner: 0, manager: 1, staff: 2 };
  return rows.sort((a, b) => rank[a.role] - rank[b.role] || a.created_at.localeCompare(b.created_at));
}

async function findMember(businessId, memberId) {
  const m = must(await adminClient.from('business_members').select(FIELDS).eq('business_id', businessId).eq('id', memberId).maybeSingle());
  if (!m) throw AppError.notFound('Team member not found');
  return m;
}

// Sends the Supabase invite email. Tests (NODE_ENV=test) create the invite link without
// emailing anyone: Supabase's built-in mailer only allows a few emails per hour.
// Someone who already has a Slate account gets no email; they see the business next login.
async function sendInviteEmail(email) {
  const redirectTo = `${env.CLIENT_URL}/auth/callback`;
  const { error } =
    env.NODE_ENV === 'test'
      ? await adminClient.auth.admin.generateLink({ type: 'invite', email, options: { redirectTo } })
      : await adminClient.auth.admin.inviteUserByEmail(email, { redirectTo });
  if (!error) return true;
  if (/already (been )?registered|already exists/i.test(error.message)) return false;
  console.error('invite email failed:', error.message);
  throw new AppError('Could not send the invite email. Try again later.', 502, 'INVITE_FAILED');
}

// POST /businesses/:bid/team/invite { email, role }  (seat limit checked by checkLimit('seats'))
export async function invite(business, { email, role }, actor) {
  if (email === actor.email?.toLowerCase()) throw AppError.badRequest('You are already on this team');

  // Already on the team? Either invited under this email, or an active member whose
  // profile has this email (the owner's row, or someone who joined).
  const [byInvite, byProfile] = await Promise.all([
    adminClient.from('business_members').select('id').eq('business_id', business.id).eq('invited_email', email).then(must),
    adminClient.from('business_members').select('id, user:profiles!inner(email)').eq('business_id', business.id).eq('user.email', email).then(must),
  ]);
  if (byInvite.length || byProfile.length) {
    throw new AppError('This person is already on the team or invited', 409, 'ALREADY_MEMBER');
  }

  const { data: row, error } = await adminClient
    .from('business_members')
    .insert({ business_id: business.id, invited_email: email, role, status: 'pending' })
    .select('id')
    .single();
  if (error?.code === '23505') throw new AppError('This person is already on the team or invited', 409, 'ALREADY_MEMBER');
  if (error) throw error;

  let emailSent;
  try {
    emailSent = await sendInviteEmail(email);
  } catch (err) {
    await adminClient.from('business_members').delete().eq('id', row.id); // don't leave a seat taken
    throw err;
  }

  await logActivity(business.id, actor.id, 'team.invited', `Invited ${email} as ${role}`);
  return { ...(await findMember(business.id, row.id)), email_sent: emailSent };
}

// PATCH /businesses/:bid/team/:mid { role }
export async function changeRole(businessId, memberId, role, actorId) {
  const member = await findMember(businessId, memberId);
  if (member.role === 'owner') throw new AppError("The owner's role can't be changed", 409, 'OWNER_LOCKED');
  if (member.role === role) return member;
  must(await adminClient.from('business_members').update({ role }).eq('id', memberId).eq('business_id', businessId));
  await logActivity(businessId, actorId, 'team.role_changed', `${label(member)} is now ${role}`);
  return findMember(businessId, memberId);
}

// DELETE /businesses/:bid/team/:mid  — owner removes anyone but themselves;
// any other member may remove their own membership (leave the business).
export async function removeMember(businessId, memberId, actor) {
  const member = await findMember(businessId, memberId);
  if (member.role === 'owner') throw new AppError("The owner can't be removed. Delete the business instead.", 409, 'OWNER_LOCKED');
  const isSelf = member.user?.id === actor.id;
  if (actor.role !== 'owner' && !isSelf) throw AppError.forbidden('Requires role: owner');

  must(await adminClient.from('business_members').delete().eq('id', memberId).eq('business_id', businessId));
  const what = member.status === 'pending' ? `Invite to ${member.invited_email} cancelled` : isSelf ? `${label(member)} left the team` : `${label(member)} removed`;
  await logActivity(businessId, actor.id, 'team.removed', what);
}
