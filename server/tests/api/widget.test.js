import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

let owner, other, bid, wk, otherWk;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const pub = (path) => `/api/public/${wk}${path}`;

beforeAll(async () => {
  [owner, other] = await Promise.all([createTestUser('wg-owner'), createTestUser('wg-other')]);
  const biz = (
    await request(app)
      .post('/api/businesses')
      .set(as(owner))
      .send({ name: 'Widget Dental', category: 'Dental clinic', lat: 33.72, lng: 73.05, hours: { mon: [['09:00', '17:00']] } })
  ).body;
  bid = biz.id;
  wk = biz.widget_key;
  otherWk = (await request(app).post('/api/businesses').set(as(other)).send({ name: 'Other Place' })).body.widget_key;

  const aid = (
    await request(app).post(`/api/businesses/${bid}/assistants`).set(as(owner)).send({ name: 'Dee', greeting_message: 'Hello from Widget Dental!' })
  ).body.id;
  const svc = (
    await request(app).post(`/api/businesses/${bid}/services`).set(as(owner)).send({ name: 'Checkup', price: 1500 })
  ).body;
  await request(app).put(`/api/businesses/${bid}/assistants/${aid}/links`).set(as(owner)).send({ serviceIds: [svc.id] });
});

afterAll(async () => {
  await Promise.all([owner, other].map((u) => deleteTestUser(u?.user)));
});

describe('config', () => {
  test('returns public business info, assistant and services without login', async () => {
    const res = await request(app).get(pub('/config'));
    expect(res.status).toBe(200);
    expect(res.body.online).toBe(true);
    expect(res.body.business).toMatchObject({ name: 'Widget Dental', has_map: true });
    expect(res.body.assistant).toMatchObject({ name: 'Dee', greeting: 'Hello from Widget Dental!' });
    expect(res.body.services).toEqual([expect.objectContaining({ name: 'Checkup', price: 1500, duration_minutes: 30 })]);
    // nothing private leaks
    expect(JSON.stringify(res.body)).not.toMatch(/owner_id|widget_key|visitor_token/);
  });

  test('business without an assistant shows offline', async () => {
    const res = await request(app).get(`/api/public/${otherWk}/config`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ online: false, assistant: null, services: [] });
  });

  test('unknown / malformed widget key', async () => {
    expect((await request(app).get(`/api/public/wk_${'0'.repeat(24)}/config`)).status).toBe(404);
    expect((await request(app).get('/api/public/nope/config')).status).toBe(400);
  });
});

describe('conversation flow', () => {
  let cid, token, lastAt;

  test('start returns id, visitor token and the greeting', async () => {
    const res = await request(app).post(pub('/conversations')).send({ visitor_name: 'Ali' });
    expect(res.status).toBe(201);
    expect(res.body.visitor_token).toMatch(/^[0-9a-f]{48}$/);
    expect(res.body.messages).toEqual([expect.objectContaining({ sender: 'assistant', content: 'Hello from Widget Dental!' })]);
    cid = res.body.conversation_id;
    token = res.body.visitor_token;

    const conv = (await adminClient.from('conversations').select('channel, visitor_name, assistant_id').eq('id', cid).single()).data;
    expect(conv).toMatchObject({ channel: 'chat', visitor_name: 'Ali' });
    expect(conv.assistant_id).toBeTruthy();
  });

  test('offline business cannot start a chat', async () => {
    expect((await request(app).post(`/api/public/${otherWk}/conversations`).send({})).status).toBe(409);
  });

  test('sending requires the right visitor token', async () => {
    const url = pub(`/conversations/${cid}/messages`);
    expect((await request(app).post(url).send({ content: 'hi' })).status).toBe(401);
    expect((await request(app).post(url).set('X-Visitor-Token', 'f'.repeat(48)).send({ content: 'hi' })).status).toBe(403);
  });

  test("another business's widget key can't reach this conversation", async () => {
    const res = await request(app)
      .get(`/api/public/${otherWk}/conversations/${cid}/messages`)
      .set('X-Visitor-Token', token);
    expect(res.status).toBe(404);
  });

  test('visitor message gets an AI reply grounded in the business data', async () => {
    const res = await request(app)
      .post(pub(`/conversations/${cid}/messages`))
      .set('X-Visitor-Token', token)
      .send({ content: 'How much is a checkup?' });
    expect(res.status).toBe(200);
    const [mine, reply] = res.body.messages;
    expect(mine).toMatchObject({ sender: 'visitor', content: 'How much is a checkup?' });
    expect(reply.sender).toBe('assistant');
    if (process.env.OPENAI_API_KEY) expect(reply.content).toMatch(/1,?500/);
    lastAt = reply.created_at;

    const stored = (await adminClient.from('messages').select('sender, response_ms').eq('conversation_id', cid).eq('sender', 'assistant')).data;
    expect(stored).toHaveLength(2); // greeting + reply
  });

  test('polling with ?after returns only newer messages (e.g. staff replies)', async () => {
    await adminClient.from('messages').insert({
      conversation_id: cid,
      business_id: bid,
      sender: 'staff',
      staff_user_id: owner.user.id,
      content: 'Hi Ali, this is Dr. Sara. See you tomorrow!',
    });
    const res = await request(app)
      .get(pub(`/conversations/${cid}/messages`))
      .query({ after: lastAt })
      .set('X-Visitor-Token', token);
    expect(res.status).toBe(200);
    expect(res.body.messages).toEqual([expect.objectContaining({ sender: 'staff', content: expect.stringContaining('Dr. Sara') })]);

    const all = await request(app).get(pub(`/conversations/${cid}/messages`)).set('X-Visitor-Token', token);
    expect(all.body.messages).toHaveLength(4);
  });

  test('validation: empty message → 400', async () => {
    const res = await request(app).post(pub(`/conversations/${cid}/messages`)).set('X-Visitor-Token', token).send({ content: '  ' });
    expect(res.status).toBe(400);
  });
});

describe('plan limit', () => {
  test('free plan stops new chats after 50 this month', async () => {
    const now = new Date().toISOString();
    await adminClient
      .from('conversations')
      .insert(Array.from({ length: 50 }, () => ({ business_id: bid, channel: 'chat', started_at: now })));
    const res = await request(app).post(pub('/conversations')).send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PLAN_LIMIT');

    await adminClient.from('subscriptions').update({ plan_name: 'pro' }).eq('business_id', bid);
    expect((await request(app).post(pub('/conversations')).send({})).status).toBe(201);
  });
});
