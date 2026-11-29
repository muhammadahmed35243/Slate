import { jest } from '@jest/globals';
import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { zonedTimeToUtc, localDate } from '../../src/utils/slots.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

jest.setTimeout(90000);

const TZ = 'Asia/Karachi'; // UTC+5
const DAY = localDate(new Date(Date.now() + 3 * 86_400_000), TZ);
const at = (hhmm, day = DAY) => zonedTimeToUtc(day, hhmm, TZ).toISOString();
const allWeek = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [['09:00', '17:00']]]));

let owner, manager, staff, outsider, bid, cleaning, checkup, foreignSvc, leadId, otherAppt;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const url = (path = '') => `/api/businesses/${bid}/appointments${path}`;
const book = (user, body) => request(app).post(url()).set(as(user)).send(body);
const ids = {};

beforeAll(async () => {
  [owner, manager, staff, outsider] = await Promise.all([
    createTestUser('ap-owner'),
    createTestUser('ap-manager'),
    createTestUser('ap-staff'),
    createTestUser('ap-out'),
  ]);
  bid = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Booking Clinic', timezone: TZ, hours: allWeek })).body.id;
  await adminClient.from('business_members').insert([
    { business_id: bid, user_id: manager.user.id, invited_email: manager.user.email, role: 'manager', status: 'active' },
    { business_id: bid, user_id: staff.user.id, invited_email: staff.user.email, role: 'staff', status: 'active' },
  ]);
  cleaning = (await request(app).post(`/api/businesses/${bid}/services`).set(as(owner)).send({ name: 'Cleaning', duration_minutes: 60 })).body;
  checkup = (await request(app).post(`/api/businesses/${bid}/services`).set(as(owner)).send({ name: 'Checkup', duration_minutes: 30 })).body;
  leadId = (await adminClient.from('leads').insert({ business_id: bid, name: 'Nadia', contact: '0345 1112233' }).select('id').single()).data.id;

  const otherBid = (await request(app).post('/api/businesses').set(as(outsider)).send({ name: 'Rival', timezone: TZ, hours: allWeek })).body.id;
  foreignSvc = (await request(app).post(`/api/businesses/${otherBid}/services`).set(as(outsider)).send({ name: 'Theirs' })).body;
  otherAppt = (await adminClient.from('appointments').insert({ business_id: otherBid, service_id: foreignSvc.id, scheduled_at: at('09:00') }).select('id').single()).data.id;
});

afterAll(async () => {
  await Promise.all([owner, manager, staff, outsider].map((u) => deleteTestUser(u?.user)));
});

describe('slots', () => {
  test('free times in the business timezone; the whole service must fit', async () => {
    const res = await request(app).get(url('/slots')).query({ serviceId: cleaning.id, date: DAY }).set(as(staff));
    expect(res.status).toBe(200);
    expect(res.body.service).toEqual({ id: cleaning.id, name: 'Cleaning', duration_minutes: 60 });
    expect(res.body.slots[0]).toEqual({ start: at('09:00'), time: '9:00 AM' });
    expect(res.body.slots.at(-1).start).toBe(at('16:00')); // 16:00 + 60 min = closing
    expect(res.body.slots).toHaveLength(15);
  });

  test('date window and ownership checks', async () => {
    const q = (query) => request(app).get(url('/slots')).query(query).set(as(owner));
    expect((await q({ serviceId: cleaning.id, date: '2020-01-01' })).body.error.code).toBe('DATE_IN_PAST');
    expect((await q({ serviceId: cleaning.id, date: '2099-01-01' })).body.error.code).toBe('DATE_TOO_FAR');
    expect((await q({ serviceId: cleaning.id, date: '01-12-2026' })).status).toBe(400);
    expect((await q({ serviceId: foreignSvc.id, date: DAY })).status).toBe(400);
    expect((await q({ date: DAY })).status).toBe(400);
  });
});

describe('book', () => {
  test('staff books for a lead: lead becomes Won, activity logged', async () => {
    const res = await book(staff, { service_id: cleaning.id, scheduled_at: at('10:00'), lead_id: leadId });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'scheduled', service: { id: cleaning.id }, lead: { id: leadId, name: 'Nadia', status: 'won' } });
    expect(new Date(res.body.scheduled_at).toISOString()).toBe(at('10:00'));
    ids.cleaning = res.body.id;

    const log = (await adminClient.from('activity_log').select('summary, actor_id').eq('business_id', bid).eq('type', 'appointment.booked')).data;
    expect(log).toEqual([{ actor_id: staff.user.id, summary: expect.stringContaining('Nadia booked Cleaning') }]);
  });

  test('no double booking (NFR-6): same time or any overlap → 409', async () => {
    for (const hhmm of ['10:00', '10:30', '09:45']) {
      const res = await book(owner, { service_id: checkup.id, scheduled_at: at(hhmm) });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('SLOT_UNAVAILABLE');
    }
    expect((await book(owner, { service_id: checkup.id, scheduled_at: at('11:00') })).status).toBe(201); // ends exactly when cleaning ends
  });

  test('two bookings for the same free time at the same moment: exactly one wins', async () => {
    const body = { service_id: checkup.id, scheduled_at: at('14:00') };
    const results = await Promise.all([book(owner, body), book(manager, body), book(staff, body)]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409]);
    for (const r of results.filter((x) => x.status === 409)) expect(['SLOT_UNAVAILABLE', 'SLOT_TAKEN']).toContain(r.body.error.code);
    const count = (await adminClient.from('appointments').select('id', { count: 'exact', head: true }).eq('business_id', bid).eq('scheduled_at', at('14:00'))).count;
    expect(count).toBe(1);
  });

  test('staff may book outside opening hours if nothing overlaps', async () => {
    const res = await book(owner, { service_id: checkup.id, scheduled_at: at('19:30') });
    expect(res.status).toBe(201);
    ids.evening = res.body.id;
  });

  test('validation', async () => {
    expect((await book(owner, { service_id: checkup.id, scheduled_at: '2020-01-01T09:00:00Z' })).body.error.code).toBe('DATE_IN_PAST');
    expect((await book(owner, { service_id: foreignSvc.id, scheduled_at: at('12:00') })).status).toBe(400);
    expect((await book(owner, { service_id: checkup.id, scheduled_at: at('12:00'), lead_id: '00000000-0000-4000-8000-000000000000' })).status).toBe(400);
    expect((await book(owner, { service_id: checkup.id, scheduled_at: 'tomorrow 9am' })).status).toBe(400);
    expect((await book(owner, { service_id: checkup.id, scheduled_at: at('12:00'), status: 'completed' })).status).toBe(400);
  });

  test('booked times disappear from the slots', async () => {
    const starts = (await request(app).get(url('/slots')).query({ serviceId: checkup.id, date: DAY }).set(as(owner))).body.slots.map((s) => s.start);
    expect(starts).toContain(at('09:30'));
    expect(starts).not.toContain(at('10:00'));
    expect(starts).not.toContain(at('10:30'));
    expect(starts).not.toContain(at('11:00'));
    expect(starts).toContain(at('11:30'));
    expect(starts).not.toContain(at('14:00'));
  });
});

describe('list and get', () => {
  test('ordered by time, with filters', async () => {
    const all = (await request(app).get(url()).set(as(staff))).body;
    expect(all.map((a) => new Date(a.scheduled_at).toISOString())).toEqual([at('10:00'), at('11:00'), at('14:00'), at('19:30')]);

    const q = async (query) => (await request(app).get(url()).query(query).set(as(owner))).body.length;
    expect(await q({ lead_id: leadId })).toBe(1);
    expect(await q({ from: at('12:00'), to: at('20:00') })).toBe(2);
    expect(await q({ status: 'cancelled' })).toBe(0);
    expect((await request(app).get(url()).query({ status: 'done' }).set(as(owner))).status).toBe(400);
  });

  test('get one; other business / outsider → 404', async () => {
    const res = await request(app).get(url(`/${ids.cleaning}`)).set(as(staff));
    expect(res.body).toMatchObject({ id: ids.cleaning, lead: { name: 'Nadia' }, service: { name: 'Cleaning' } });
    expect((await request(app).get(url(`/${otherAppt}`)).set(as(owner))).status).toBe(404);
    expect((await request(app).get(url(`/${ids.cleaning}`)).set(as(outsider))).status).toBe(404);
  });
});

describe('reschedule, cancel, complete', () => {
  test('reschedule frees the old time; moving onto another appointment → 409', async () => {
    const moved = await request(app).patch(url(`/${ids.cleaning}`)).set(as(staff)).send({ scheduled_at: at('15:00') });
    expect(moved.status).toBe(200);
    expect(new Date(moved.body.scheduled_at).toISOString()).toBe(at('15:00'));
    expect((await book(owner, { service_id: checkup.id, scheduled_at: at('10:00') })).status).toBe(201);

    const clash = await request(app).patch(url(`/${ids.cleaning}`)).set(as(owner)).send({ scheduled_at: at('13:30') }); // overlaps 14:00
    expect(clash.status).toBe(409);
    // changing only the service keeps the time; the appointment doesn't clash with itself
    expect((await request(app).patch(url(`/${ids.cleaning}`)).set(as(owner)).send({ service_id: checkup.id })).status).toBe(200);
    expect((await request(app).patch(url(`/${ids.cleaning}`)).set(as(owner)).send({})).status).toBe(400);
  });

  test('cancel frees the time; a cancelled appointment cannot be changed again', async () => {
    const res = await request(app).post(url(`/${ids.evening}/cancel`)).set(as(staff));
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('cancelled');
    expect((await request(app).post(url(`/${ids.evening}/cancel`)).set(as(staff))).body.error.code).toBe('NOT_SCHEDULED');
    expect((await request(app).patch(url(`/${ids.evening}`)).set(as(owner)).send({ scheduled_at: at('19:00') })).status).toBe(409);
    expect((await book(owner, { service_id: checkup.id, scheduled_at: at('19:30') })).status).toBe(201); // partial unique index
  });

  test('complete only after the appointment has started', async () => {
    expect((await request(app).post(url(`/${ids.cleaning}/complete`)).set(as(owner))).body.error.code).toBe('NOT_STARTED');
    const past = (await adminClient.from('appointments').insert({ business_id: bid, service_id: checkup.id, scheduled_at: new Date(Date.now() - 3_600_000).toISOString() }).select('id').single()).data.id;
    const res = await request(app).post(url(`/${past}/complete`)).set(as(staff));
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('completed');
  });
});

describe('delete', () => {
  test('staff cannot delete; manager can; other business → 404', async () => {
    expect((await request(app).delete(url(`/${ids.cleaning}`)).set(as(staff))).status).toBe(403);
    expect((await request(app).delete(url(`/${ids.cleaning}`)).set(as(manager))).status).toBe(204);
    expect((await request(app).get(url(`/${ids.cleaning}`)).set(as(owner))).status).toBe(404);
    expect((await request(app).delete(url(`/${otherAppt}`)).set(as(owner))).status).toBe(404);
  });
});
