import { jest } from '@jest/globals';
import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

jest.setTimeout(60000);

let owner, staff, outsider, bid, wk, otherConv;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const reply = (cid) => `/api/businesses/${bid}/conversations/${cid}/messages`;

async function widgetChat() {
  const res = await request(app).post(`/api/public/${wk}/conversations`).send({ visitor_name: 'Bilal' });
  return { cid: res.body.conversation_id, token: res.body.visitor_token, greetingAt: res.body.messages[0].created_at };
}

beforeAll(async () => {
  [owner, staff, outsider] = await Promise.all([createTestUser('sr-owner'), createTestUser('sr-staff'), createTestUser('sr-out')]);
  const biz = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Reply Clinic' })).body;
  bid = biz.id;
  wk = biz.widget_key;
  await adminClient.from('business_members').insert({ business_id: bid, user_id: staff.user.id, invited_email: staff.user.email, role: 'staff', status: 'active' });
  await adminClient.from('subscriptions').update({ plan_name: 'pro' }).eq('business_id', bid);
  await request(app).post(`/api/businesses/${bid}/assistants`).set(as(owner)).send({ name: 'Rae' });

  const otherBid = (await request(app).post('/api/businesses').set(as(outsider)).send({ name: 'Elsewhere' })).body.id;
  otherConv = (await adminClient.from('conversations').insert({ business_id: otherBid, channel: 'chat' }).select('id').single()).data.id;
});

afterAll(async () => {
  await Promise.all([owner, staff, outsider].map((u) => deleteTestUser(u?.user)));
});

test('staff reply is stored with the staff profile and reaches the widget by polling', async () => {
  const { cid, token, greetingAt } = await widgetChat();

  const res = await request(app).post(reply(cid)).set(as(staff)).send({ content: '  Hi Bilal, Dr. Sara here. How can I help?  ' });
  expect(res.status).toBe(201);
  expect(res.body).toMatchObject({ sender: 'staff', content: 'Hi Bilal, Dr. Sara here. How can I help?', staff: { id: staff.user.id } });

  const polled = await request(app).get(`/api/public/${wk}/conversations/${cid}/messages`).query({ after: greetingAt }).set('X-Visitor-Token', token);
  expect(polled.status).toBe(200);
  expect(polled.body.messages).toEqual([expect.objectContaining({ sender: 'staff', content: expect.stringContaining('Dr. Sara') })]);
  expect(JSON.stringify(polled.body)).not.toContain(staff.user.id); // visitor never sees staff ids

  const conv = (await adminClient.from('conversations').select('last_message_at').eq('id', cid).single()).data;
  expect(Date.parse(conv.last_message_at)).toBe(Date.parse(res.body.created_at)); // trigger bumped it

  const thread = (await request(app).get(`/api/businesses/${bid}/conversations/${cid}`).set(as(owner))).body;
  expect(thread.messages.at(-1)).toMatchObject({ sender: 'staff', staff: { id: staff.user.id } });

  const log = (await adminClient.from('activity_log').select('type, actor_id').eq('business_id', bid).eq('type', 'conversation.replied')).data;
  expect(log).toEqual([{ type: 'conversation.replied', actor_id: staff.user.id }]);
});

test('replying moves a New lead to Contacted (D2 Fig. 14), and leaves later states alone', async () => {
  const a = await widgetChat();
  const lead = (await adminClient.from('leads').insert({ business_id: bid, conversation_id: a.cid, name: 'Bilal', contact: '0321 5550000' }).select('id').single()).data;

  await request(app).post(reply(a.cid)).set(as(owner)).send({ content: 'Calling you now' });
  expect((await adminClient.from('leads').select('status').eq('id', lead.id).single()).data.status).toBe('contacted');

  await request(app).post(reply(a.cid)).set(as(owner)).send({ content: 'Following up' });
  expect((await adminClient.from('leads').select('status').eq('id', lead.id).single()).data.status).toBe('contacted');

  const b = await widgetChat();
  const won = (await adminClient.from('leads').insert({ business_id: bid, conversation_id: b.cid, name: 'Zara', status: 'won' }).select('id').single()).data;
  expect((await request(app).post(reply(b.cid)).set(as(owner)).send({ content: 'See you tomorrow!' })).status).toBe(201);
  expect((await adminClient.from('leads').select('status').eq('id', won.id).single()).data.status).toBe('won');
});

test('voice conversations cannot be replied to', async () => {
  const voice = (await adminClient.from('conversations').insert({ business_id: bid, channel: 'voice' }).select('id').single()).data.id;
  const res = await request(app).post(reply(voice)).set(as(owner)).send({ content: 'hello' });
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe('CHANNEL_NOT_SUPPORTED');
});

test('validation and access', async () => {
  const { cid } = await widgetChat();
  expect((await request(app).post(reply(cid)).set(as(owner)).send({ content: '   ' })).status).toBe(400);
  expect((await request(app).post(reply(cid)).set(as(owner)).send({ content: 'x'.repeat(2001) })).status).toBe(400);
  expect((await request(app).post(reply(cid)).set(as(owner)).send({ content: 'hi', sender: 'assistant' })).status).toBe(400);
  expect((await request(app).post(reply(cid)).send({ content: 'hi' })).status).toBe(401);
  expect((await request(app).post(reply(cid)).set(as(outsider)).send({ content: 'hi' })).status).toBe(404);
  expect((await request(app).post(reply(otherConv)).set(as(owner)).send({ content: 'hi' })).status).toBe(404);
});
