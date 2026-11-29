import { jest } from '@jest/globals';
import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { localDate } from '../../src/utils/slots.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

// End to end across Conversations, Leads and Appointments (KAN-29 … KAN-34), the way
// the front desk will use them: visitor chats → staff replies → lead moves through the
// pipeline → appointment is booked, moved, completed. No OpenAI calls.
jest.setTimeout(90000);

const TZ = 'Asia/Karachi';
const allWeek = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [['09:00', '17:00']]]));
const DAY = localDate(new Date(Date.now() + 5 * 86_400_000), TZ);

let owner, staff, bid, wk, svcId;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const api = (path) => `/api/businesses/${bid}${path}`;

beforeAll(async () => {
  [owner, staff] = await Promise.all([createTestUser('pf-owner'), createTestUser('pf-staff')]);
  const biz = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Flow Dental', timezone: TZ, hours: allWeek })).body;
  bid = biz.id;
  wk = biz.widget_key;
  await adminClient.from('business_members').insert({ business_id: bid, user_id: staff.user.id, invited_email: staff.user.email, role: 'staff', status: 'active' });
  const aid = (await request(app).post(api('/assistants')).set(as(owner)).send({ name: 'Flo' })).body.id;
  svcId = (await request(app).post(api('/services')).set(as(owner)).send({ name: 'Whitening', price: 12000, duration_minutes: 60 })).body.id;
  await request(app).put(api(`/assistants/${aid}/links`)).set(as(owner)).send({ serviceIds: [svcId] });
});

afterAll(async () => {
  await Promise.all([owner, staff].map((u) => deleteTestUser(u?.user)));
});

test('front-desk pipeline: chat → reply → lead → booking → reschedule → complete', async () => {
  // 1. A visitor opens the widget chat.
  const chat = (await request(app).post(`/api/public/${wk}/conversations`).send({ visitor_name: 'Mehwish', visitor_contact: '0301 2223334' })).body;
  const cid = chat.conversation_id;

  // 2. It shows in the staff inbox as open.
  const inbox = (await request(app).get(api('/conversations')).query({ status: 'open' }).set(as(staff))).body;
  expect(inbox.items.map((c) => c.id)).toContain(cid);

  // 3. Staff turn the visitor into a lead (New).
  const lead = (await request(app).post(api('/leads')).set(as(staff)).send({ name: 'Mehwish', contact: '0301 2223334', service_id: svcId, conversation_id: cid })).body;
  expect(lead.status).toBe('new');

  // 4. Staff reply → the visitor sees it, and the lead becomes Contacted.
  const reply = (await request(app).post(api(`/conversations/${cid}/messages`)).set(as(staff)).send({ content: 'Hi Mehwish, would you like to book whitening?' })).body;
  const polled = (await request(app).get(`/api/public/${wk}/conversations/${cid}/messages`).query({ after: chat.messages[0].created_at }).set('X-Visitor-Token', chat.visitor_token)).body;
  expect(polled.messages.map((m) => m.id)).toEqual([reply.id]);
  expect((await request(app).get(api(`/leads/${lead.id}`)).set(as(staff))).body.status).toBe('contacted');

  // 5. Staff pick a free slot and book it → the lead is Won.
  const slots = (await request(app).get(api('/appointments/slots')).query({ serviceId: svcId, date: DAY }).set(as(staff))).body.slots;
  const booked = await request(app).post(api('/appointments')).set(as(staff)).send({ service_id: svcId, scheduled_at: slots[2].start, lead_id: lead.id });
  expect(booked.status).toBe(201);
  expect(booked.body.lead.status).toBe('won');

  // 6. The visitor tries the same time in the widget slot picker: it's gone.
  const publicSlots = (await request(app).get(`/api/public/${wk}/slots`).query({ serviceId: svcId, date: DAY })).body.slots.map((s) => s.start);
  expect(publicSlots).not.toContain(slots[2].start);

  // 7. Reschedule to another free slot; the old one opens up again.
  const moved = await request(app).patch(api(`/appointments/${booked.body.id}`)).set(as(owner)).send({ scheduled_at: slots[8].start });
  expect(moved.status).toBe(200);
  const after = (await request(app).get(api('/appointments/slots')).query({ serviceId: svcId, date: DAY }).set(as(staff))).body.slots.map((s) => s.start);
  expect(after).toContain(slots[2].start);
  expect(after).not.toContain(slots[8].start);

  // 8. Resolve the conversation; the detail view ties everything together.
  await request(app).patch(api(`/conversations/${cid}`)).set(as(staff)).send({ status: 'resolved', notes: 'Booked whitening' });
  const detail = (await request(app).get(api(`/conversations/${cid}`)).set(as(owner))).body;
  expect(detail).toMatchObject({ status: 'resolved', notes: 'Booked whitening', lead: { id: lead.id, status: 'won' } });
  expect(detail.messages.map((m) => m.sender)).toEqual(['assistant', 'staff']);

  const leadDetail = (await request(app).get(api(`/leads/${lead.id}`)).set(as(owner))).body;
  expect(leadDetail.appointments).toEqual([expect.objectContaining({ id: booked.body.id, status: 'scheduled' })]);

  // 9. Won is final: the pipeline refuses to move it back.
  expect((await request(app).patch(api(`/leads/${lead.id}`)).set(as(staff)).send({ status: 'lost' })).status).toBe(409);

  // 10. The activity feed tells the story in order.
  const types = (await adminClient.from('activity_log').select('type').eq('business_id', bid).order('created_at')).data.map((a) => a.type);
  const story = ['conversation.started', 'lead.created', 'conversation.replied', 'appointment.booked', 'appointment.rescheduled', 'conversation.resolved'];
  expect(types.filter((t) => story.includes(t))).toEqual(story);
});

test('staff (front desk) can run the whole pipeline but cannot delete anything', async () => {
  const conv = (await adminClient.from('conversations').insert({ business_id: bid, channel: 'chat' }).select('id').single()).data.id;
  const leadId = (await request(app).post(api('/leads')).set(as(staff)).send({ name: 'Temp' })).body.id;
  const slot = (await request(app).get(api('/appointments/slots')).query({ serviceId: svcId, date: DAY }).set(as(staff))).body.slots[0].start;
  const apptId = (await request(app).post(api('/appointments')).set(as(staff)).send({ service_id: svcId, scheduled_at: slot })).body.id;

  expect((await request(app).delete(api(`/conversations/${conv}`)).set(as(staff))).status).toBe(403);
  expect((await request(app).delete(api(`/leads/${leadId}`)).set(as(staff))).status).toBe(403);
  expect((await request(app).delete(api(`/appointments/${apptId}`)).set(as(staff))).status).toBe(403);
  expect((await request(app).post(api(`/appointments/${apptId}/cancel`)).set(as(staff))).status).toBe(200);
});
