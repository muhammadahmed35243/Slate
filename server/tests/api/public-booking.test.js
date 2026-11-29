import { jest } from '@jest/globals';
import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { zonedTimeToUtc, localDate } from '../../src/utils/slots.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

jest.setTimeout(90000);

const TZ = 'Asia/Karachi';
const DAY = localDate(new Date(Date.now() + 4 * 86_400_000), TZ);
const at = (hhmm) => zonedTimeToUtc(DAY, hhmm, TZ).toISOString();
const allWeek = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [['10:00', '13:00']]]));

let owner, bid, wk, offlineWk, linked, unlinked;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const pub = (path) => `/api/public/${wk}${path}`;
const bookBody = (extra = {}) => ({ service_id: linked.id, start: at('10:00'), name: 'Fatima', contact: '0312 4445556', ...extra });

beforeAll(async () => {
  owner = await createTestUser('pb-owner');
  const biz = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Widget Booking Clinic', timezone: TZ, hours: allWeek })).body;
  bid = biz.id;
  wk = biz.widget_key;
  await adminClient.from('subscriptions').update({ plan_name: 'pro' }).eq('business_id', bid);

  const aid = (await request(app).post(`/api/businesses/${bid}/assistants`).set(as(owner)).send({ name: 'Ina' })).body.id;
  linked = (await request(app).post(`/api/businesses/${bid}/services`).set(as(owner)).send({ name: 'Scaling', duration_minutes: 60 })).body;
  unlinked = (await request(app).post(`/api/businesses/${bid}/services`).set(as(owner)).send({ name: 'Implant' })).body;
  await request(app).put(`/api/businesses/${bid}/assistants/${aid}/links`).set(as(owner)).send({ serviceIds: [linked.id] });

  offlineWk = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'No Assistant Yet' })).body.widget_key;
});

afterAll(async () => {
  await deleteTestUser(owner?.user);
});

describe('GET /public/:widgetKey/slots', () => {
  test('lists free times for a service the widget offers, without login', async () => {
    const res = await request(app).get(pub('/slots')).query({ serviceId: linked.id, date: DAY });
    expect(res.status).toBe(200);
    expect(res.body.slots.map((s) => s.start)).toEqual([at('10:00'), at('10:30'), at('11:00'), at('11:30'), at('12:00')]);
    expect(res.body.slots[0].time).toBe('10:00 AM');
  });

  test("services not linked to the widget's assistant are hidden; offline widget → 409", async () => {
    expect((await request(app).get(pub('/slots')).query({ serviceId: unlinked.id, date: DAY })).status).toBe(404);
    const off = await request(app).get(`/api/public/${offlineWk}/slots`).query({ serviceId: linked.id, date: DAY });
    expect(off.status).toBe(409);
    expect(off.body.error.code).toBe('ASSISTANT_OFFLINE');
  });

  test('validation', async () => {
    expect((await request(app).get(pub('/slots')).query({ serviceId: linked.id, date: '2020-01-01' })).body.error.code).toBe('DATE_IN_PAST');
    expect((await request(app).get(pub('/slots')).query({ serviceId: linked.id })).status).toBe(400);
    expect((await request(app).get('/api/public/nope/slots').query({ serviceId: linked.id, date: DAY })).status).toBe(400);
  });
});

describe('POST /public/:widgetKey/appointments', () => {
  test('books a free slot: lead (Won) + appointment, nothing private returned', async () => {
    const res = await request(app).post(pub('/appointments')).send(bookBody());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ service: { id: linked.id, name: 'Scaling' }, when: expect.stringContaining('10:00 AM') });
    expect(new Date(res.body.scheduled_at).toISOString()).toBe(at('10:00'));
    expect(Object.keys(res.body).sort()).toEqual(['appointment_id', 'scheduled_at', 'service', 'when']);

    const appt = (await adminClient.from('appointments').select('status, lead:leads(name, contact, status, conversation_id)').eq('id', res.body.appointment_id).single()).data;
    expect(appt).toEqual({ status: 'scheduled', lead: { name: 'Fatima', contact: '0312 4445556', status: 'won', conversation_id: null } });

    const slots = (await request(app).get(pub('/slots')).query({ serviceId: linked.id, date: DAY })).body.slots.map((s) => s.start);
    expect(slots).toEqual([at('11:00'), at('11:30'), at('12:00')]);
  });

  test('taken, overlapping or made-up times → 409 and no lead is created', async () => {
    const leadsBefore = (await adminClient.from('leads').select('id', { count: 'exact', head: true }).eq('business_id', bid)).count;
    for (const start of [at('10:00'), at('10:30'), at('11:15'), at('12:30')]) {
      const res = await request(app).post(pub('/appointments')).send(bookBody({ start, name: 'Late Larry' }));
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SLOT_UNAVAILABLE');
    }
    const leadsAfter = (await adminClient.from('leads').select('id', { count: 'exact', head: true }).eq('business_id', bid)).count;
    expect(leadsAfter).toBe(leadsBefore);
  });

  test('two visitors clicking the same slot at once: exactly one gets it', async () => {
    const body = bookBody({ start: at('12:00') });
    const results = await Promise.all([1, 2, 3].map((i) => request(app).post(pub('/appointments')).send({ ...body, name: `Visitor ${i}` })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    const count = (await adminClient.from('appointments').select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('scheduled_at', at('12:00'))).count;
    expect(count).toBe(1);
  });

  test('linking to the chat needs the visitor token; then the chat lead is reused', async () => {
    const chat = (await request(app).post(pub('/conversations')).send({})).body;
    const body = bookBody({ start: at('11:00'), name: 'Usman', conversation_id: chat.conversation_id });

    expect((await request(app).post(pub('/appointments')).send(body)).status).toBe(401);
    expect((await request(app).post(pub('/appointments')).set('X-Visitor-Token', 'a'.repeat(48)).send(body)).status).toBe(403);

    const res = await request(app).post(pub('/appointments')).set('X-Visitor-Token', chat.visitor_token).send(body);
    expect(res.status).toBe(201);
    const leads = (await adminClient.from('leads').select('name, status').eq('conversation_id', chat.conversation_id)).data;
    expect(leads).toEqual([{ name: 'Usman', status: 'won' }]);
    const conv = (await adminClient.from('conversations').select('visitor_name').eq('id', chat.conversation_id).single()).data;
    expect(conv.visitor_name).toBe('Usman');
  });

  test('validation, hidden services and offline widgets', async () => {
    const post = (body, key = wk) => request(app).post(`/api/public/${key}/appointments`).send(body);
    expect((await post(bookBody({ contact: '12' }))).status).toBe(400);
    expect((await post(bookBody({ name: '' }))).status).toBe(400);
    expect((await post(bookBody({ start: 'tomorrow' }))).status).toBe(400);
    expect((await post(bookBody({ status: 'scheduled' }))).status).toBe(400);
    expect((await post(bookBody({ service_id: unlinked.id }))).status).toBe(404);
    expect((await post(bookBody(), offlineWk)).status).toBe(409);
  });
});
