import { jest } from '@jest/globals';
import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

jest.setTimeout(60000);

let owner, manager, staff, outsider, bid, svcId, foreignSvcId, convId, otherLeadId;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const url = (path = '') => `/api/businesses/${bid}/leads${path}`;
const lead = {};

beforeAll(async () => {
  [owner, manager, staff, outsider] = await Promise.all([
    createTestUser('ld-owner'),
    createTestUser('ld-manager'),
    createTestUser('ld-staff'),
    createTestUser('ld-out'),
  ]);
  bid = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Pipeline Clinic' })).body.id;
  await adminClient.from('business_members').insert([
    { business_id: bid, user_id: manager.user.id, invited_email: manager.user.email, role: 'manager', status: 'active' },
    { business_id: bid, user_id: staff.user.id, invited_email: staff.user.email, role: 'staff', status: 'active' },
  ]);
  svcId = (await request(app).post(`/api/businesses/${bid}/services`).set(as(owner)).send({ name: 'Braces consult', price: 2000 })).body.id;
  convId = (await adminClient.from('conversations').insert({ business_id: bid, channel: 'chat', visitor_name: 'Hamza' }).select('id').single()).data.id;

  const otherBid = (await request(app).post('/api/businesses').set(as(outsider)).send({ name: 'Rival Clinic' })).body.id;
  foreignSvcId = (await request(app).post(`/api/businesses/${otherBid}/services`).set(as(outsider)).send({ name: 'Other' })).body.id;
  otherLeadId = (await adminClient.from('leads').insert({ business_id: otherBid, name: 'Not yours' }).select('id').single()).data.id;
});

afterAll(async () => {
  await Promise.all([owner, manager, staff, outsider].map((u) => deleteTestUser(u?.user)));
});

describe('create', () => {
  test('staff adds a manual lead: always starts as New, activity logged', async () => {
    const res = await request(app).post(url()).set(as(staff)).send({ name: 'Walk-in Ayesha', contact: '0300 9998887', service_id: svcId, notes: 'Asked about braces' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Walk-in Ayesha', status: 'new', service: { id: svcId, name: 'Braces consult' }, conversation: null, appointments: [] });
    lead.ayesha = res.body.id;

    const log = (await adminClient.from('activity_log').select('actor_id').eq('business_id', bid).eq('type', 'lead.created')).data;
    expect(log).toEqual([{ actor_id: staff.user.id }]);
  });

  test('a lead can be attached to a conversation, but only one per conversation', async () => {
    const res = await request(app).post(url()).set(as(owner)).send({ name: 'Hamza', conversation_id: convId });
    expect(res.status).toBe(201);
    expect(res.body.conversation).toMatchObject({ id: convId, channel: 'chat' });
    lead.hamza = res.body.id;

    const again = await request(app).post(url()).set(as(owner)).send({ name: 'Hamza again', conversation_id: convId });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('LEAD_EXISTS');
  });

  test("validation: name required, status can't be set, ids must belong to this business", async () => {
    expect((await request(app).post(url()).set(as(owner)).send({ contact: '0300' })).status).toBe(400);
    expect((await request(app).post(url()).set(as(owner)).send({ name: 'X', status: 'won' })).status).toBe(400);
    expect((await request(app).post(url()).set(as(owner)).send({ name: 'X', service_id: foreignSvcId })).status).toBe(400);
    expect((await request(app).post(url()).set(as(owner)).send({ name: 'X', service_id: 'nope' })).status).toBe(400);
  });
});

describe('list', () => {
  beforeAll(async () => {
    lead.lost = (await adminClient.from('leads').insert({ business_id: bid, name: 'Old Lead', status: 'lost' }).select('id').single()).data.id;
  });

  test('newest first, filter by one or several statuses, search name/contact', async () => {
    const all = (await request(app).get(url()).set(as(staff))).body;
    expect(all.map((l) => l.id)).toEqual([lead.lost, lead.hamza, lead.ayesha]);

    const get = async (query) => (await request(app).get(url()).query(query).set(as(owner))).body.map((l) => l.name);
    expect(await get({ status: 'lost' })).toEqual(['Old Lead']);
    expect((await get({ status: 'new,lost' })).sort()).toEqual(['Hamza', 'Old Lead', 'Walk-in Ayesha']);
    expect(await get({ search: 'ayesha' })).toEqual(['Walk-in Ayesha']);
    expect(await get({ search: '9998887' })).toEqual(['Walk-in Ayesha']);
    expect((await get({ search: 'Not yours' }))).toEqual([]); // other business
  });

  test('unknown status → 400', async () => {
    expect((await request(app).get(url()).query({ status: 'archived' }).set(as(owner))).status).toBe(400);
    expect((await request(app).get(url()).query({ status: 'new,bogus' }).set(as(owner))).status).toBe(400);
  });
});

describe('status changes follow D2 Fig. 14', () => {
  test('new → contacted → won, with status_changed_at and activity', async () => {
    const before = (await adminClient.from('leads').select('status_changed_at').eq('id', lead.ayesha).single()).data.status_changed_at;

    const contacted = await request(app).patch(url(`/${lead.ayesha}`)).set(as(staff)).send({ status: 'contacted' });
    expect(contacted.status).toBe(200);
    expect(contacted.body.status).toBe('contacted');
    expect(Date.parse(contacted.body.status_changed_at)).toBeGreaterThan(Date.parse(before));

    const won = await request(app).patch(url(`/${lead.ayesha}`)).set(as(manager)).send({ status: 'won', notes: 'Booked for Dec 3' });
    expect(won.body).toMatchObject({ status: 'won', notes: 'Booked for Dec 3' });

    const types = (await adminClient.from('activity_log').select('type').eq('business_id', bid)).data.map((a) => a.type);
    expect(types).toEqual(expect.arrayContaining(['lead.contacted', 'lead.won']));
  });

  test('skipping a step or leaving a final state → 409 with the allowed moves', async () => {
    const skip = await request(app).patch(url(`/${lead.hamza}`)).set(as(owner)).send({ status: 'won' });
    expect(skip.status).toBe(409);
    expect(skip.body.error).toMatchObject({ code: 'INVALID_TRANSITION', details: { from: 'new', to: 'won', allowed: ['contacted', 'lost'] } });

    const fromWon = await request(app).patch(url(`/${lead.ayesha}`)).set(as(owner)).send({ status: 'lost' });
    expect(fromWon.status).toBe(409);
    expect(fromWon.body.error.details.allowed).toEqual([]);

    expect((await request(app).patch(url(`/${lead.lost}`)).set(as(owner)).send({ status: 'new' })).status).toBe(409);
    expect((await adminClient.from('leads').select('status').eq('id', lead.hamza).single()).data.status).toBe('new');
  });

  test('editing details without a status change, and same-status is a no-op', async () => {
    const res = await request(app).patch(url(`/${lead.hamza}`)).set(as(staff)).send({ contact: 'hamza@example.com', service_id: svcId, status: 'new' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'new', contact: 'hamza@example.com', service: { id: svcId } });
  });

  test('validation', async () => {
    expect((await request(app).patch(url(`/${lead.hamza}`)).set(as(owner)).send({})).status).toBe(400);
    expect((await request(app).patch(url(`/${lead.hamza}`)).set(as(owner)).send({ status: 'archived' })).status).toBe(400);
    expect((await request(app).patch(url(`/${lead.hamza}`)).set(as(owner)).send({ conversation_id: convId })).status).toBe(400);
    expect((await request(app).patch(url(`/${lead.hamza}`)).set(as(owner)).send({ service_id: foreignSvcId })).status).toBe(400);
  });
});

describe('get one and delete', () => {
  let apptId;

  test('detail includes the conversation summary and appointments', async () => {
    apptId = (
      await adminClient
        .from('appointments')
        .insert({ business_id: bid, lead_id: lead.hamza, service_id: svcId, scheduled_at: '2026-12-10T05:00:00Z' })
        .select('id')
        .single()
    ).data.id;
    const res = await request(app).get(url(`/${lead.hamza}`)).set(as(staff));
    expect(res.status).toBe(200);
    expect(res.body.conversation).toMatchObject({ id: convId });
    expect(res.body.appointments).toEqual([expect.objectContaining({ id: apptId, status: 'scheduled', service: { id: svcId, name: 'Braces consult' } })]);
  });

  test("another business's lead, outsiders and bad ids", async () => {
    expect((await request(app).get(url(`/${otherLeadId}`)).set(as(owner))).status).toBe(404);
    expect((await request(app).patch(url(`/${otherLeadId}`)).set(as(owner)).send({ notes: 'x' })).status).toBe(404);
    expect((await request(app).get(url(`/${lead.hamza}`)).set(as(outsider))).status).toBe(404);
    expect((await request(app).get(url('/123')).set(as(owner))).status).toBe(400);
  });

  test('staff cannot delete; manager can, and the appointment is kept', async () => {
    expect((await request(app).delete(url(`/${lead.hamza}`)).set(as(staff))).status).toBe(403);
    expect((await request(app).delete(url(`/${lead.hamza}`)).set(as(manager))).status).toBe(204);
    expect((await request(app).get(url(`/${lead.hamza}`)).set(as(owner))).status).toBe(404);
    const appt = (await adminClient.from('appointments').select('lead_id').eq('id', apptId).single()).data;
    expect(appt.lead_id).toBeNull();
    expect((await request(app).delete(url(`/${otherLeadId}`)).set(as(owner))).status).toBe(404);
  });
});
