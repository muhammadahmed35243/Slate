import { jest } from '@jest/globals';
import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { createTestUser, deleteTestUser, dbAs } from '../helpers/users.js';

// KAN-43: Postgres RLS (002_rls.sql) tested directly with each user's own JWT, the way
// a browser could call Supabase with the public anon key. Express is not involved here
// except to set up data. Two businesses: A (owner, manager, staff) and B (owner).
jest.setTimeout(120000);

let ownerA, managerA, staffA, ownerB;
const A = {};
const B = {};
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

// RLS hides rows from reads/updates/deletes (0 rows, no error) and rejects inserts (42501).
const rows = async (q) => must(await q);
const denied = async (q) => {
  const { error } = await q;
  expect(error).toBeTruthy();
  expect(error.code).toBe('42501');
};

async function seed(bizId, ownerId) {
  const one = (table, row, cols = 'id') => adminClient.from(table).insert(row).select(cols).single().then(must);
  const out = { id: bizId };
  out.assistant = (await one('assistants', { business_id: bizId, name: 'Asha' })).id;
  out.faq = (await one('faqs', { business_id: bizId, question: 'Parking?', answer: 'Yes' })).id;
  out.service = (await one('services', { business_id: bizId, name: 'Exam' })).id;
  out.conversation = (await one('conversations', { business_id: bizId, channel: 'chat', visitor_name: 'V' })).id;
  out.message = (await one('messages', { business_id: bizId, conversation_id: out.conversation, sender: 'visitor', content: 'hi' })).id;
  out.lead = (await one('leads', { business_id: bizId, name: 'Lead', conversation_id: out.conversation })).id;
  out.appointment = (await one('appointments', { business_id: bizId, lead_id: out.lead, service_id: out.service, scheduled_at: new Date(Date.now() + 9 * 86_400_000).toISOString() })).id;
  out.activity = (await one('activity_log', { business_id: bizId, actor_id: ownerId, type: 'test', summary: 'seed' })).id;
  return out;
}

beforeAll(async () => {
  [ownerA, managerA, staffA, ownerB] = await Promise.all(['ra-owner', 'ra-manager', 'ra-staff', 'rb-owner'].map((l) => createTestUser(l)));
  A.id = (await request(app).post('/api/businesses').set(as(ownerA)).send({ name: 'Clinic A' })).body.id;
  B.id = (await request(app).post('/api/businesses').set(as(ownerB)).send({ name: 'Clinic B' })).body.id;
  await adminClient.from('business_members').insert([
    { business_id: A.id, user_id: managerA.user.id, invited_email: managerA.user.email, role: 'manager', status: 'active' },
    { business_id: A.id, user_id: staffA.user.id, invited_email: staffA.user.email, role: 'staff', status: 'active' },
  ]);
  Object.assign(A, await seed(A.id, ownerA.user.id));
  Object.assign(B, await seed(B.id, ownerB.user.id));
});

afterAll(async () => {
  await Promise.all([ownerA, managerA, staffA, ownerB].map((u) => deleteTestUser(u?.user)));
});

const TABLES = ['assistants', 'faqs', 'services', 'conversations', 'messages', 'leads', 'appointments', 'activity_log'];
const KEY = { assistants: 'assistant', faqs: 'faq', services: 'service', conversations: 'conversation', messages: 'message', leads: 'lead', appointments: 'appointment', activity_log: 'activity' };

describe('isolation between businesses', () => {
  test.each(TABLES)('%s: A members see A rows and none of B', async (table) => {
    for (const u of [ownerA, managerA, staffA]) {
      const visible = (await rows(dbAs(u).from(table).select('id, business_id'))).map((r) => r.business_id);
      expect(visible.length).toBeGreaterThan(0);
      expect(new Set(visible)).toEqual(new Set([A.id]));
      expect(await rows(dbAs(u).from(table).select('id').eq('id', B[KEY[table]]))).toEqual([]);
    }
  });

  test("A's owner can't update, delete or insert into B", async () => {
    const db = dbAs(ownerA);
    expect(await rows(db.from('businesses').update({ name: 'Hacked' }).eq('id', B.id).select('id'))).toEqual([]);
    expect(await rows(db.from('leads').update({ status: 'lost' }).eq('id', B.lead).select('id'))).toEqual([]);
    expect(await rows(db.from('conversations').delete().eq('id', B.conversation).select('id'))).toEqual([]);
    await denied(db.from('leads').insert({ business_id: B.id, name: 'Injected' }));
    await denied(db.from('business_members').insert({ business_id: B.id, invited_email: 'x@slate.test', role: 'staff' }));
    const b = must(await adminClient.from('businesses').select('name').eq('id', B.id).single());
    expect(b.name).toBe('Clinic B');
  });

  test('cross-business links and messages are rejected', async () => {
    await denied(dbAs(managerA).from('assistant_faqs').insert({ assistant_id: A.assistant, faq_id: B.faq }));
    await denied(dbAs(staffA).from('messages').insert({ business_id: A.id, conversation_id: B.conversation, sender: 'staff', staff_user_id: staffA.user.id, content: 'x' }));
  });

  test('profiles: yourself and teammates only', async () => {
    const seen = (await rows(dbAs(ownerA).from('profiles').select('id'))).map((p) => p.id);
    expect(seen).toEqual(expect.arrayContaining([ownerA.user.id, managerA.user.id, staffA.user.id]));
    expect(seen).not.toContain(ownerB.user.id);
    expect(await rows(dbAs(ownerA).from('profiles').update({ full_name: 'X' }).eq('id', staffA.user.id).select('id'))).toEqual([]);
  });
});

describe('role matrix inside a business (D1 §4.3)', () => {
  test('assistants, FAQs, services: everyone reads, only owner/manager write', async () => {
    await denied(dbAs(staffA).from('faqs').insert({ business_id: A.id, question: 'Staff?', answer: 'No' }));
    expect(await rows(dbAs(staffA).from('assistants').update({ name: 'Nope' }).eq('id', A.assistant).select('id'))).toEqual([]);
    const created = await rows(dbAs(managerA).from('faqs').insert({ business_id: A.id, question: 'Manager?', answer: 'Yes' }).select('id'));
    expect(created).toHaveLength(1);
    expect(await rows(dbAs(managerA).from('assistant_faqs').insert({ assistant_id: A.assistant, faq_id: A.faq }).select('faq_id'))).toHaveLength(1);
  });

  test('conversations, leads, appointments: staff work them but cannot delete', async () => {
    const staff = dbAs(staffA);
    expect(await rows(staff.from('leads').insert({ business_id: A.id, name: 'Walk-in' }).select('id'))).toHaveLength(1);
    expect(await rows(staff.from('leads').update({ status: 'contacted' }).eq('id', A.lead).select('id'))).toHaveLength(1);
    expect(await rows(staff.from('conversations').update({ status: 'resolved' }).eq('id', A.conversation).select('id'))).toHaveLength(1);
    expect(await rows(staff.from('leads').delete().eq('id', A.lead).select('id'))).toEqual([]);
    expect(await rows(staff.from('appointments').delete().eq('id', A.appointment).select('id'))).toEqual([]);
    expect(await rows(staff.from('conversations').delete().eq('id', A.conversation).select('id'))).toEqual([]);

    const extra = must(await adminClient.from('leads').insert({ business_id: A.id, name: 'To delete' }).select('id').single()).id;
    expect(await rows(dbAs(managerA).from('leads').delete().eq('id', extra).select('id'))).toHaveLength(1);
  });

  test('messages: staff replies only as themselves; messages are immutable', async () => {
    const staff = dbAs(staffA);
    expect(await rows(staff.from('messages').insert({ business_id: A.id, conversation_id: A.conversation, sender: 'staff', staff_user_id: staffA.user.id, content: 'On it' }).select('id'))).toHaveLength(1);
    await denied(staff.from('messages').insert({ business_id: A.id, conversation_id: A.conversation, sender: 'staff', staff_user_id: ownerA.user.id, content: 'Pretending' }));
    expect(await rows(dbAs(ownerA).from('messages').update({ content: 'edited' }).eq('id', A.message).select('id'))).toEqual([]);
  });

  test('team: owner manages, manager views, staff sees only their own row', async () => {
    expect((await rows(dbAs(staffA).from('business_members').select('user_id'))).map((m) => m.user_id)).toEqual([staffA.user.id]);
    expect(await rows(dbAs(managerA).from('business_members').select('id').eq('business_id', A.id))).toHaveLength(3);
    await denied(dbAs(managerA).from('business_members').insert({ business_id: A.id, invited_email: 'm@slate.test', role: 'staff' }));

    const owner = dbAs(ownerA);
    expect(await rows(owner.from('business_members').insert({ business_id: A.id, invited_email: 'new@slate.test', role: 'staff' }).select('id'))).toHaveLength(1);
    await denied(owner.from('business_members').insert({ business_id: A.id, invited_email: 'boss@slate.test', role: 'owner' }));
    const ownerRow = must(await adminClient.from('business_members').select('id').eq('business_id', A.id).eq('role', 'owner').single()).id;
    expect(await rows(owner.from('business_members').update({ role: 'staff' }).eq('id', ownerRow).select('id'))).toEqual([]);
    expect(await rows(owner.from('business_members').delete().eq('id', ownerRow).select('id'))).toEqual([]);
  });

  test('business settings: owner only', async () => {
    expect(await rows(dbAs(managerA).from('businesses').update({ phone: '000' }).eq('id', A.id).select('id'))).toEqual([]);
    expect(await rows(dbAs(ownerA).from('businesses').update({ phone: '+92 51 1234567' }).eq('id', A.id).select('id'))).toHaveLength(1);
    expect(await rows(dbAs(managerA).from('businesses').delete().eq('id', A.id).select('id'))).toEqual([]);
  });

  test('subscriptions: only the owner reads, nobody writes (Stripe webhook only)', async () => {
    expect(await rows(dbAs(ownerA).from('subscriptions').select('plan_name').eq('business_id', A.id))).toEqual([{ plan_name: 'free' }]);
    expect(await rows(dbAs(managerA).from('subscriptions').select('plan_name'))).toEqual([]);
    expect(await rows(dbAs(ownerA).from('subscriptions').update({ plan_name: 'pro' }).eq('business_id', A.id).select('id'))).toEqual([]);
    expect(must(await adminClient.from('subscriptions').select('plan_name').eq('business_id', A.id).single()).plan_name).toBe('free');
  });

  test('activity log: members add entries only as themselves', async () => {
    expect(await rows(dbAs(staffA).from('activity_log').insert({ business_id: A.id, actor_id: staffA.user.id, type: 'note', summary: 'mine' }).select('id'))).toHaveLength(1);
    await denied(dbAs(staffA).from('activity_log').insert({ business_id: A.id, actor_id: ownerA.user.id, type: 'note', summary: 'forged' }));
  });

  test('a pending invite sees nothing until it is activated', async () => {
    const pending = await createTestUser('ra-pending');
    try {
      await adminClient.from('business_members').insert({ business_id: A.id, invited_email: pending.user.email, role: 'staff', status: 'pending' });
      expect(await rows(dbAs(pending).from('leads').select('id'))).toEqual([]);
      await request(app).get('/api/me').set(as(pending)); // activates the invite
      expect((await rows(dbAs(pending).from('leads').select('id'))).length).toBeGreaterThan(0);
    } finally {
      await deleteTestUser(pending.user);
    }
  });
});
