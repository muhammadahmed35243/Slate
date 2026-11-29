import { jest } from '@jest/globals';
import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { expireStaleLeads, startLeadExpiryJob } from '../../src/jobs/leadExpiry.job.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

jest.setTimeout(60000);

// The job is always scoped to this test's business: the database is shared with the demo seed.
let owner, bid, svcId;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();
const status = async (id) => (await adminClient.from('leads').select('status').eq('id', id).single()).data.status;

async function lead(name, leadStatus, changedDaysAgo) {
  return (
    await adminClient
      .from('leads')
      .insert({ business_id: bid, name, status: leadStatus, created_at: daysAgo(changedDaysAgo), status_changed_at: daysAgo(changedDaysAgo) })
      .select('id')
      .single()
  ).data.id;
}

beforeAll(async () => {
  owner = await createTestUser('le-owner');
  bid = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Expiry Clinic' })).body.id;
  svcId = (await request(app).post(`/api/businesses/${bid}/services`).set(as(owner)).send({ name: 'Consult' })).body.id;
});

afterAll(async () => {
  await deleteTestUser(owner?.user);
});

test('only New leads older than the window, without a scheduled appointment, become Lost', async () => {
  const stale = await lead('Stale New', 'new', 8);
  const fresh = await lead('Fresh New', 'new', 1);
  const contacted = await lead('Old Contacted', 'contacted', 30);
  const won = await lead('Old Won', 'won', 30);
  const booked = await lead('Old New but booked', 'new', 10);
  await adminClient.from('appointments').insert({ business_id: bid, lead_id: booked, service_id: svcId, scheduled_at: new Date(Date.now() + 86_400_000).toISOString() });
  const cancelledOnly = await lead('Old New, cancelled visit', 'new', 10);
  await adminClient.from('appointments').insert({ business_id: bid, lead_id: cancelledOnly, service_id: svcId, scheduled_at: daysAgo(9), status: 'cancelled' });

  const result = await expireStaleLeads({ days: 7, businessId: bid });
  expect(result).toEqual({ expired: 2, byBusiness: { [bid]: 2 } });

  expect(await status(stale)).toBe('lost');
  expect(await status(cancelledOnly)).toBe('lost');
  expect(await status(fresh)).toBe('new');
  expect(await status(contacted)).toBe('contacted'); // only New → Lost here (D2 Fig. 14)
  expect(await status(won)).toBe('won');
  expect(await status(booked)).toBe('new');

  // status_changed_at is refreshed by the DB trigger
  const changed = (await adminClient.from('leads').select('status_changed_at').eq('id', stale).single()).data.status_changed_at;
  expect(Date.now() - Date.parse(changed)).toBeLessThan(60_000);
});

test('activity feed gets one summary line per business, and a second run does nothing', async () => {
  const log = (await adminClient.from('activity_log').select('summary, actor_id').eq('business_id', bid).eq('type', 'lead.expired')).data;
  expect(log).toEqual([{ summary: '2 leads marked Lost (no follow-up in 7 days)', actor_id: null }]);

  expect(await expireStaleLeads({ days: 7, businessId: bid })).toEqual({ expired: 0, byBusiness: {} });
});

test('the window is configurable', async () => {
  const twoDays = await lead('Two days old', 'new', 3);
  expect((await expireStaleLeads({ days: 7, businessId: bid })).expired).toBe(0);
  expect((await expireStaleLeads({ days: 2, businessId: bid })).expired).toBe(1);
  expect(await status(twoDays)).toBe('lost');
});

test('the expired lead shows as Lost in the Leads API', async () => {
  const res = await request(app).get(`/api/businesses/${bid}/leads`).query({ status: 'lost' }).set(as(owner));
  expect(res.body.map((l) => l.name).sort()).toEqual(['Old New, cancelled visit', 'Stale New', 'Two days old']);
});

test('the cron task can be scheduled and stopped; a bad schedule is rejected', () => {
  const task = startLeadExpiryJob({ schedule: '0 3 * * *', runNow: false });
  expect(typeof task.stop).toBe('function');
  task.stop();
  expect(() => startLeadExpiryJob({ schedule: 'every hour', runNow: false })).toThrow(/Invalid LEAD_EXPIRY_CRON/);
});
