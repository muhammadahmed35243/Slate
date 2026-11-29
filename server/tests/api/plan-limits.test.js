import { jest } from '@jest/globals';
import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { getUsage, assertWithinLimit, monthStart } from '../../src/services/usage.service.js';
import { checkLimit } from '../../src/middlewares/planLimits.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

jest.setTimeout(60000);

let owner, bid, wk;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const setPlan = (plan) => adminClient.from('subscriptions').update({ plan_name: plan }).eq('business_id', bid);

beforeAll(async () => {
  owner = await createTestUser('pl-owner');
  const biz = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Limits Clinic' })).body;
  bid = biz.id;
  wk = biz.widget_key;
});

afterAll(async () => {
  await deleteTestUser(owner?.user);
});

describe('usage', () => {
  test('a new business starts on Free: owner takes 1 of 2 seats', async () => {
    expect(await getUsage(bid)).toEqual({
      plan: 'free',
      period_start: monthStart().toISOString(),
      usage: { conversations: { used: 0, limit: 50 }, assistants: { used: 0, limit: 1 }, seats: { used: 1, limit: 2 } },
    });
  });

  test('pro shows unlimited as null', async () => {
    await setPlan('pro');
    const { usage } = await getUsage(bid);
    expect(usage.conversations.limit).toBeNull();
    expect(usage.seats.limit).toBeNull();
    expect(usage.assistants.limit).toBe(3);
    await setPlan('free');
  });
});

describe('seats (used by Team invites, KAN-39)', () => {
  test('pending invites count; upgrading raises the limit', async () => {
    await expect(assertWithinLimit(bid, 'seats')).resolves.toBeUndefined();
    await adminClient.from('business_members').insert({ business_id: bid, invited_email: 'pending@slate.test', role: 'staff', status: 'pending' });

    await expect(assertWithinLimit(bid, 'seats')).rejects.toMatchObject({
      status: 403,
      code: 'PLAN_LIMIT',
      message: 'Your free plan allows 2 team seats. Upgrade to invite more.',
      details: { limit: 2, used: 2, plan: 'free', resource: 'seats' },
    });

    await setPlan('growth');
    await expect(assertWithinLimit(bid, 'seats')).resolves.toBeUndefined();
    await setPlan('free');
  });
});

describe('conversations (public widget)', () => {
  beforeAll(async () => {
    await request(app).post(`/api/businesses/${bid}/assistants`).set(as(owner)).send({ name: 'Lim' });
  });

  test('only chats started this month count', async () => {
    const lastMonth = new Date(monthStart().getTime() - 86_400_000).toISOString();
    await adminClient.from('conversations').insert(Array.from({ length: 60 }, () => ({ business_id: bid, channel: 'chat', started_at: lastMonth })));
    expect((await request(app).post(`/api/public/${wk}/conversations`).send({})).status).toBe(201);
  });

  test('at the limit the visitor gets a polite 403 that does not mention plans', async () => {
    const now = new Date().toISOString();
    await adminClient.from('conversations').insert(Array.from({ length: 49 }, () => ({ business_id: bid, channel: 'chat', started_at: now })));
    const res = await request(app).post(`/api/public/${wk}/conversations`).send({});
    expect(res.status).toBe(403);
    expect(res.body.error).toMatchObject({ code: 'PLAN_LIMIT', details: { limit: 50, used: 50, resource: 'conversations' } });
    expect(res.body.error.message).not.toMatch(/plan|upgrade/i);

    await setPlan('starter'); // 150
    expect((await request(app).post(`/api/public/${wk}/conversations`).send({})).status).toBe(201);
  });
});

describe('middlewares', () => {
  test('checkLimit rejects unknown limits when the route is defined', () => {
    expect(() => checkLimit('storage')).toThrow(/unknown limit/);
  });

  test('checkLimit without a business context → 403', async () => {
    const err = await new Promise((resolve) => checkLimit('seats')({}, {}, resolve));
    expect(err).toMatchObject({ status: 403 });
  });

  test('widgetAuth: archived business and unknown key → 404', async () => {
    expect((await request(app).get(`/api/public/wk_${'a'.repeat(24)}/config`)).status).toBe(404);
    const other = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'To Archive' })).body;
    expect((await request(app).get(`/api/public/${other.widget_key}/config`)).status).toBe(200);
    await adminClient.from('businesses').update({ archived_at: new Date().toISOString() }).eq('id', other.id);
    expect((await request(app).get(`/api/public/${other.widget_key}/config`)).status).toBe(404);
    expect((await request(app).post(`/api/public/${other.widget_key}/conversations`).send({})).status).toBe(404);
  });

  test("visitorAuth: another business's conversation is not reachable with its own token", async () => {
    const chat = (await request(app).post(`/api/public/${wk}/conversations`).send({})).body;
    const otherWk = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Second Widget' })).body.widget_key;
    const res = await request(app).get(`/api/public/${otherWk}/conversations/${chat.conversation_id}/messages`).set('X-Visitor-Token', chat.visitor_token);
    expect(res.status).toBe(404);
  });
});
