import { jest } from '@jest/globals';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { env } from '../../src/config/env.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

// Under NODE_ENV=test invites create the link without emailing anyone.
jest.setTimeout(90000);

let owner, manager, staff, outsider, bid;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const url = (path = '') => `/api/businesses/${bid}/team${path}`;
const tag = randomBytes(3).toString('hex');
const inviteEmail = (name) => `slate-invite-${name}-${tag}@slate.test`;
const invitedAuthUsers = [];

async function authUserByEmail(email) {
  const { data } = await adminClient.auth.admin.listUsers({ perPage: 1000 });
  return data.users.find((u) => u.email === email);
}

beforeAll(async () => {
  [owner, manager, staff, outsider] = await Promise.all([
    createTestUser('tm-owner'),
    createTestUser('tm-manager'),
    createTestUser('tm-staff'),
    createTestUser('tm-out'),
  ]);
  bid = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Team Clinic' })).body.id;
  await adminClient.from('subscriptions').update({ plan_name: 'growth' }).eq('business_id', bid); // 5 seats
  await adminClient.from('business_members').insert([
    { business_id: bid, user_id: manager.user.id, invited_email: manager.user.email, role: 'manager', status: 'active' },
    { business_id: bid, user_id: staff.user.id, invited_email: staff.user.email, role: 'staff', status: 'active' },
  ]);
});

afterAll(async () => {
  for (const email of invitedAuthUsers) {
    const u = await authUserByEmail(email);
    if (u) await adminClient.auth.admin.deleteUser(u.id);
  }
  await Promise.all([owner, manager, staff, outsider].map((u) => deleteTestUser(u?.user)));
});

describe('list', () => {
  test('owner and manager see the team (owner first); staff and outsiders cannot', async () => {
    const res = await request(app).get(url()).set(as(manager));
    expect(res.status).toBe(200);
    expect(res.body.map((m) => [m.role, m.status, m.user?.id])).toEqual([
      ['owner', 'active', owner.user.id],
      ['manager', 'active', manager.user.id],
      ['staff', 'active', staff.user.id],
    ]);
    expect((await request(app).get(url()).set(as(staff))).status).toBe(403);
    expect((await request(app).get(url()).set(as(outsider))).status).toBe(404);
  });
});

describe('invite', () => {
  let pendingId;
  const email = inviteEmail('nurse');

  test('owner invites by email: pending row, link created, activity logged', async () => {
    invitedAuthUsers.push(email);
    const res = await request(app).post(url('/invite')).set(as(owner)).send({ email: `  ${email.toUpperCase()} `, role: 'staff' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ invited_email: email, role: 'staff', status: 'pending', user: null, email_sent: true });
    pendingId = res.body.id;
    expect(await authUserByEmail(email)).toBeTruthy();

    const log = (await adminClient.from('activity_log').select('summary').eq('business_id', bid).eq('type', 'team.invited')).data;
    expect(log).toEqual([{ summary: `Invited ${email} as staff` }]);
  });

  test('the invited person logs in for the first time → membership becomes active', async () => {
    const u = await authUserByEmail(email);
    const password = randomBytes(18).toString('base64url');
    await adminClient.auth.admin.updateUserById(u.id, { password, email_confirm: true });
    const anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const { data } = await anon.auth.signInWithPassword({ email, password });

    const me = await request(app).get('/api/me').set({ Authorization: `Bearer ${data.session.access_token}` });
    expect(me.body.memberships.map((m) => [m.business.id, m.role])).toContainEqual([bid, 'staff']);
    const row = (await request(app).get(url()).set(as(owner))).body.find((m) => m.id === pendingId);
    expect(row).toMatchObject({ status: 'active', user: { id: u.id } });
  });

  test('duplicates, yourself, bad input and non-owners are refused', async () => {
    const post = (who, body) => request(app).post(url('/invite')).set(as(who)).send(body);
    expect((await post(owner, { email })).body.error.code).toBe('ALREADY_MEMBER');
    expect((await post(owner, { email: manager.user.email })).body.error.code).toBe('ALREADY_MEMBER');
    expect((await post(owner, { email: owner.user.email })).status).toBe(400);
    expect((await post(owner, { email: 'not-an-email' })).status).toBe(400);
    expect((await post(owner, { email: inviteEmail('x'), role: 'owner' })).status).toBe(400);
    expect((await post(manager, { email: inviteEmail('y') })).status).toBe(403);
    expect((await post(staff, { email: inviteEmail('z') })).status).toBe(403);
  });

  test('seat limit: Growth has 5 seats, pending invites count', async () => {
    const fifth = inviteEmail('fifth');
    invitedAuthUsers.push(fifth);
    expect((await request(app).post(url('/invite')).set(as(owner)).send({ email: fifth })).status).toBe(201); // 5 of 5
    const res = await request(app).post(url('/invite')).set(as(owner)).send({ email: inviteEmail('sixth') });
    expect(res.status).toBe(403);
    expect(res.body.error).toMatchObject({ code: 'PLAN_LIMIT', details: { resource: 'seats', limit: 5, used: 5, plan: 'growth' } });
  });
});

describe('change role and remove', () => {
  const ownerRow = async () => (await request(app).get(url()).set(as(owner))).body.find((m) => m.role === 'owner');
  const rowOf = async (user) => (await request(app).get(url()).set(as(owner))).body.find((m) => m.user?.id === user.user.id);

  test('owner promotes staff to manager; the owner role is locked', async () => {
    const s = await rowOf(staff);
    const res = await request(app).patch(url(`/${s.id}`)).set(as(owner)).send({ role: 'manager' });
    expect(res.body).toMatchObject({ role: 'manager' });
    await request(app).patch(url(`/${s.id}`)).set(as(owner)).send({ role: 'staff' });

    const o = await ownerRow();
    expect((await request(app).patch(url(`/${o.id}`)).set(as(owner)).send({ role: 'manager' })).body.error.code).toBe('OWNER_LOCKED');
    expect((await request(app).patch(url(`/${s.id}`)).set(as(manager)).send({ role: 'manager' })).status).toBe(403);
    expect((await request(app).patch(url(`/${s.id}`)).set(as(owner)).send({ role: 'owner' })).status).toBe(400);
  });

  test('only the owner removes others; anyone may leave; the owner cannot be removed', async () => {
    const s = await rowOf(staff);
    expect((await request(app).delete(url(`/${s.id}`)).set(as(manager))).status).toBe(403);
    expect((await request(app).delete(url(`/${(await ownerRow()).id}`)).set(as(owner))).body.error.code).toBe('OWNER_LOCKED');

    expect((await request(app).delete(url(`/${s.id}`)).set(as(staff))).status).toBe(204); // staff leaves
    expect((await request(app).get(`/api/businesses/${bid}`).set(as(staff))).status).toBe(404); // access gone

    const m = await rowOf(manager);
    expect((await request(app).delete(url(`/${m.id}`)).set(as(owner))).status).toBe(204);
    expect((await request(app).get(`/api/businesses/${bid}/leads`).set(as(manager))).status).toBe(404);
  });

  test("another business's member id → 404", async () => {
    const otherBid = (await request(app).post('/api/businesses').set(as(outsider)).send({ name: 'Elsewhere' })).body.id;
    const theirOwnerRow = (await adminClient.from('business_members').select('id').eq('business_id', otherBid).single()).data.id;
    expect((await request(app).patch(url(`/${theirOwnerRow}`)).set(as(owner)).send({ role: 'staff' })).status).toBe(404);
    expect((await request(app).delete(url(`/${theirOwnerRow}`)).set(as(owner))).status).toBe(404);
  });
});
