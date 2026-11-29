import { jest } from '@jest/globals';
import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

jest.setTimeout(60000);

let owner, manager, staff, outsider, bid, otherBid;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const url = (path = '') => `/api/businesses/${bid}/conversations${path}`;
const ids = {};

// Inserts a conversation with messages directly (the widget API is tested elsewhere).
async function seedConversation(businessId, { name, contact = null, channel = 'chat', status = 'open', startedAt, messages }) {
  const conv = (
    await adminClient
      .from('conversations')
      .insert({ business_id: businessId, visitor_name: name, visitor_contact: contact, channel, status, started_at: startedAt, last_message_at: startedAt })
      .select('id')
      .single()
  ).data;
  const base = Date.parse(startedAt);
  await adminClient.from('messages').insert(
    messages.map(([sender, content], i) => ({
      conversation_id: conv.id,
      business_id: businessId,
      sender,
      content,
      created_at: new Date(base + i * 60_000).toISOString(),
    })),
  );
  await adminClient
    .from('conversations')
    .update({ last_message_at: new Date(base + (messages.length - 1) * 60_000).toISOString() })
    .eq('id', conv.id);
  return conv.id;
}

beforeAll(async () => {
  [owner, manager, staff, outsider] = await Promise.all([
    createTestUser('cv-owner'),
    createTestUser('cv-manager'),
    createTestUser('cv-staff'),
    createTestUser('cv-out'),
  ]);
  bid = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Inbox Clinic' })).body.id;
  otherBid = (await request(app).post('/api/businesses').set(as(outsider)).send({ name: 'Other Clinic' })).body.id;
  // Team API isn't built yet (Soban), so add members directly.
  await adminClient.from('business_members').insert([
    { business_id: bid, user_id: manager.user.id, invited_email: manager.user.email, role: 'manager', status: 'active' },
    { business_id: bid, user_id: staff.user.id, invited_email: staff.user.email, role: 'staff', status: 'active' },
  ]);

  ids.ali = await seedConversation(bid, {
    name: 'Ali Khan',
    contact: '0300 1234567',
    startedAt: '2026-11-20T09:00:00Z',
    messages: [['assistant', 'Hi! How can I help?'], ['visitor', 'Do you do root canal treatment?'], ['assistant', 'Yes, Rs 15,000.']],
  });
  ids.sara = await seedConversation(bid, {
    name: 'Sara',
    channel: 'voice',
    status: 'resolved',
    startedAt: '2026-11-22T12:00:00Z',
    messages: [['visitor', 'Booking a cleaning for Friday'], ['assistant', 'Booked for Friday at 10am.']],
  });
  ids.anon = await seedConversation(bid, {
    name: null,
    startedAt: '2026-11-25T15:00:00Z',
    messages: [['visitor', 'What are your opening hours?'], ['assistant', 'Mon–Fri 9am to 6pm.']],
  });
  ids.other = await seedConversation(otherBid, { name: 'Ali Elsewhere', startedAt: '2026-11-24T10:00:00Z', messages: [['visitor', 'hello']] });

  await adminClient.from('leads').insert({ business_id: bid, conversation_id: ids.ali, name: 'Ali Khan', contact: '0300 1234567' });
});

afterAll(async () => {
  await Promise.all([owner, manager, staff, outsider].map((u) => deleteTestUser(u?.user)));
});

describe('list', () => {
  test('newest activity first, with a last-message preview and total', async () => {
    const res = await request(app).get(url()).set(as(staff));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 3, limit: 50, offset: 0 });
    expect(res.body.items.map((c) => c.id)).toEqual([ids.anon, ids.sara, ids.ali]);
    expect(res.body.items[2]).toMatchObject({
      visitor_name: 'Ali Khan',
      channel: 'chat',
      status: 'open',
      last_message: { sender: 'assistant', content: 'Yes, Rs 15,000.' },
    });
  });

  test('filters by channel, status and start date', async () => {
    const get = async (query) => (await request(app).get(url()).query(query).set(as(owner))).body.items.map((c) => c.id);
    expect(await get({ channel: 'voice' })).toEqual([ids.sara]);
    expect(await get({ status: 'open' })).toEqual([ids.anon, ids.ali]);
    expect(await get({ from: '2026-11-21', to: '2026-11-24' })).toEqual([ids.sara]);
    expect(await get({ from: '2026-11-21' })).toEqual([ids.anon, ids.sara]);
  });

  test('search matches visitor name, contact or message text', async () => {
    const get = async (search) => (await request(app).get(url()).query({ search }).set(as(owner))).body.items.map((c) => c.id);
    expect(await get('ali')).toEqual([ids.ali]); // not the other business's "Ali Elsewhere"
    expect(await get('1234567')).toEqual([ids.ali]);
    expect(await get('opening hours')).toEqual([ids.anon]);
    expect(await get('cleaning')).toEqual([ids.sara]);
    expect(await get('no-such-thing')).toEqual([]);
    expect((await request(app).get(url()).query({ search: 'a,b(c)*' }).set(as(owner))).status).toBe(200);
  });

  test('paginates with limit and offset', async () => {
    const page = (await request(app).get(url()).query({ limit: 2, offset: 2 }).set(as(owner))).body;
    expect(page).toMatchObject({ total: 3, limit: 2, offset: 2 });
    expect(page.items.map((c) => c.id)).toEqual([ids.ali]);
  });

  test('bad filters → 400', async () => {
    for (const query of [{ channel: 'sms' }, { status: 'closed' }, { from: 'yesterday' }, { limit: 500 }, { from: '2026-11-25', to: '2026-11-20' }]) {
      expect((await request(app).get(url()).query(query).set(as(owner))).status).toBe(400);
    }
  });
});

describe('get one', () => {
  test('returns the full thread in order, plus the linked lead', async () => {
    const res = await request(app).get(url(`/${ids.ali}`)).set(as(staff));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: ids.ali, visitor_name: 'Ali Khan', notes: null, lead: { name: 'Ali Khan', status: 'new' } });
    expect(res.body.messages.map((m) => m.sender)).toEqual(['assistant', 'visitor', 'assistant']);
    expect(res.body.messages[1].content).toBe('Do you do root canal treatment?');
  });

  test("another business's conversation, an unknown id or an outsider → 404", async () => {
    expect((await request(app).get(url(`/${ids.other}`)).set(as(owner))).status).toBe(404);
    expect((await request(app).get(url(`/${'0'.repeat(8)}-0000-4000-8000-${'0'.repeat(12)}`)).set(as(owner))).status).toBe(404);
    expect((await request(app).get(url(`/${ids.ali}`)).set(as(outsider))).status).toBe(404);
    expect((await request(app).get(url('/not-a-uuid')).set(as(owner))).status).toBe(400);
  });
});

describe('update', () => {
  test('staff can resolve and add notes; activity is logged', async () => {
    const res = await request(app).patch(url(`/${ids.ali}`)).set(as(staff)).send({ status: 'resolved', notes: 'Called back, booking next week' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'resolved', notes: 'Called back, booking next week' });
    expect(res.body.messages).toHaveLength(3);

    const log = (await adminClient.from('activity_log').select('type, actor_id').eq('business_id', bid).eq('type', 'conversation.resolved')).data;
    expect(log).toEqual([{ type: 'conversation.resolved', actor_id: staff.user.id }]);
  });

  test('reopen and clear notes', async () => {
    const res = await request(app).patch(url(`/${ids.ali}`)).set(as(manager)).send({ status: 'open', notes: null });
    expect(res.body).toMatchObject({ status: 'open', notes: null });
  });

  test('validation: empty body, unknown field, bad status → 400', async () => {
    expect((await request(app).patch(url(`/${ids.ali}`)).set(as(owner)).send({})).status).toBe(400);
    expect((await request(app).patch(url(`/${ids.ali}`)).set(as(owner)).send({ channel: 'voice' })).status).toBe(400);
    expect((await request(app).patch(url(`/${ids.ali}`)).set(as(owner)).send({ status: 'closed' })).status).toBe(400);
  });

  test("cannot update another business's conversation", async () => {
    expect((await request(app).patch(url(`/${ids.other}`)).set(as(owner)).send({ status: 'resolved' })).status).toBe(404);
  });
});

describe('delete', () => {
  test('staff cannot delete', async () => {
    expect((await request(app).delete(url(`/${ids.ali}`)).set(as(staff))).status).toBe(403);
  });

  test('manager deletes: messages go, the lead stays (unlinked)', async () => {
    expect((await request(app).delete(url(`/${ids.ali}`)).set(as(manager))).status).toBe(204);
    expect((await request(app).get(url(`/${ids.ali}`)).set(as(owner))).status).toBe(404);

    const msgs = (await adminClient.from('messages').select('id').eq('conversation_id', ids.ali)).data;
    expect(msgs).toEqual([]);
    const lead = (await adminClient.from('leads').select('name, conversation_id').eq('business_id', bid)).data;
    expect(lead).toEqual([{ name: 'Ali Khan', conversation_id: null }]);
  });

  test('deleting again or deleting from another business → 404', async () => {
    expect((await request(app).delete(url(`/${ids.ali}`)).set(as(owner))).status).toBe(404);
    expect((await request(app).delete(url(`/${ids.other}`)).set(as(owner))).status).toBe(404);
  });
});
