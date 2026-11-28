import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

let owner;
let outsider;
let bid;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const daysAgo = (d) => new Date(Date.now() - d * 24 * 60 * 60 * 1000).toISOString();

beforeAll(async () => {
  owner = await createTestUser('overview');
  outsider = await createTestUser('overview-out');
  const res = await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Overview Test Co', timezone: 'Asia/Karachi' });
  bid = res.body.id;

  // this week: 3 conversations (1 voice), 2 leads (1 won); last week: 1 conversation, 1 lead
  const convs = (
    await adminClient
      .from('conversations')
      .insert([
        { business_id: bid, channel: 'chat', started_at: daysAgo(1) },
        { business_id: bid, channel: 'chat', started_at: daysAgo(2) },
        { business_id: bid, channel: 'voice', started_at: daysAgo(3) },
        { business_id: bid, channel: 'chat', started_at: daysAgo(10) },
      ])
      .select()
  ).data;
  await adminClient.from('messages').insert([
    { conversation_id: convs[0].id, business_id: bid, sender: 'assistant', content: 'hi', response_ms: 1000, created_at: daysAgo(1) },
    { conversation_id: convs[1].id, business_id: bid, sender: 'assistant', content: 'hi', response_ms: 2000, created_at: daysAgo(2) },
  ]);
  await adminClient.from('leads').insert([
    { business_id: bid, name: 'A', status: 'won', created_at: daysAgo(1) },
    { business_id: bid, name: 'B', status: 'new', created_at: daysAgo(2) },
    { business_id: bid, name: 'C', status: 'lost', created_at: daysAgo(9) },
  ]);
});

afterAll(async () => {
  await deleteTestUser(owner?.user);
  await deleteTestUser(outsider?.user);
});

test('non-member gets 404', async () => {
  expect((await request(app).get(`/api/businesses/${bid}/overview`).set(as(outsider))).status).toBe(404);
});

test('returns week-over-week stats, chart, pipeline and activity', async () => {
  const res = await request(app).get(`/api/businesses/${bid}/overview`).set(as(owner));
  expect(res.status).toBe(200);
  const { stats, channels, chart, pipeline, recent_activity } = res.body;

  expect(stats.conversations).toEqual({ current: 3, previous: 1, change_pct: 200 });
  expect(stats.leads).toEqual({ current: 2, previous: 1, change_pct: 100 });
  expect(stats.conversion_rate.current).toBe(50);
  expect(stats.avg_response_ms.current).toBe(1500);
  expect(channels).toEqual({ chat: 2, voice: 1 });

  expect(chart).toHaveLength(7);
  expect(chart.reduce((n, d) => n + d.conversations, 0)).toBe(3);

  expect(pipeline).toEqual({ new: 1, contacted: 0, won: 1, lost: 1 });
  expect(recent_activity[0].type).toBe('business.created');
});
