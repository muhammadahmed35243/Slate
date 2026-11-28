import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

// 1×1 transparent PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

let owner, staff, outsider, bid, otherBid;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const url = (path = '') => `/api/businesses/${bid}/assistants${path}`;

beforeAll(async () => {
  [owner, staff, outsider] = await Promise.all([
    createTestUser('as-owner'),
    createTestUser('as-staff'),
    createTestUser('as-out'),
  ]);
  bid = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Assistant Test Clinic' })).body.id;
  otherBid = (await request(app).post('/api/businesses').set(as(outsider)).send({ name: 'Other Clinic' })).body.id;
  await adminClient
    .from('business_members')
    .insert({ business_id: bid, user_id: staff.user.id, invited_email: staff.user.email, role: 'staff', status: 'active' });
});

afterAll(async () => {
  await Promise.all([owner, staff, outsider].map((u) => deleteTestUser(u?.user)));
});

let aid;
let faqIds;
let serviceIds;

test('owner creates an assistant (defaults applied)', async () => {
  const res = await request(app).post(url()).set(as(owner)).send({ name: 'Sunny', greeting_message: 'Hi there!' });
  expect(res.status).toBe(201);
  expect(res.body).toMatchObject({ name: 'Sunny', tone: 'friendly', is_active: true, faqs: [], services: [] });
  aid = res.body.id;
});

test('free plan allows only 1 assistant', async () => {
  const res = await request(app).post(url()).set(as(owner)).send({ name: 'Second' });
  expect(res.status).toBe(403);
  expect(res.body.error.code).toBe('PLAN_LIMIT');
  expect(res.body.error.details).toMatchObject({ limit: 1, used: 1, plan: 'free' });
});

test('pro plan allows 3', async () => {
  await adminClient.from('subscriptions').update({ plan_name: 'pro' }).eq('business_id', bid);
  expect((await request(app).post(url()).set(as(owner)).send({ name: 'Two' })).status).toBe(201);
  expect((await request(app).post(url()).set(as(owner)).send({ name: 'Three' })).status).toBe(201);
  expect((await request(app).post(url()).set(as(owner)).send({ name: 'Four' })).status).toBe(403);
});

test('invalid tone → 400', async () => {
  expect((await request(app).patch(url(`/${aid}`)).set(as(owner)).send({ tone: 'angry' })).status).toBe(400);
});

test('link FAQs and services, then read them back', async () => {
  faqIds = (
    await request(app)
      .post(`/api/businesses/${bid}/faqs/bulk`)
      .set(as(owner))
      .send({ items: [{ question: 'Open Sunday?', answer: 'No.' }, { question: 'Parking?', answer: 'Yes.' }] })
  ).body.map((f) => f.id);
  serviceIds = (
    await request(app).post(`/api/businesses/${bid}/services`).set(as(owner)).send({ name: 'Cleaning', price: 3500 })
  ).body.id;

  const res = await request(app)
    .put(url(`/${aid}/links`))
    .set(as(owner))
    .send({ faqIds, serviceIds: [serviceIds] });
  expect(res.status).toBe(200);
  expect(res.body.faqs).toHaveLength(2);
  expect(res.body.services.map((s) => s.name)).toEqual(['Cleaning']);

  const list = await request(app).get(url()).set(as(staff));
  const sunny = list.body.find((a) => a.id === aid);
  expect(sunny).toMatchObject({ faq_count: 2, service_count: 1 });
});

test('links replace the previous set', async () => {
  const res = await request(app).put(url(`/${aid}/links`)).set(as(owner)).send({ faqIds: [faqIds[0]] });
  expect(res.body.faqs).toHaveLength(1);
  expect(res.body.services).toHaveLength(1); // untouched because serviceIds wasn't sent
});

test("cannot link another business's FAQ", async () => {
  const foreign = (
    await request(app).post(`/api/businesses/${otherBid}/faqs`).set(as(outsider)).send({ question: 'Theirs?', answer: 'x' })
  ).body.id;
  const res = await request(app).put(url(`/${aid}/links`)).set(as(owner)).send({ faqIds: [foreign] });
  expect(res.status).toBe(400);
});

test('avatar upload: PNG works, other files rejected', async () => {
  const ok = await request(app).post(url(`/${aid}/avatar`)).set(as(owner)).attach('file', PNG, { filename: 'a.png', contentType: 'image/png' });
  expect(ok.status).toBe(200);
  expect(ok.body.avatar_url).toMatch(/\/storage\/v1\/object\/public\/avatars\/assistants\//);
  expect((await fetch(ok.body.avatar_url)).status).toBe(200);

  const bad = await request(app)
    .post(url(`/${aid}/avatar`))
    .set(as(owner))
    .attach('file', Buffer.from('hello'), { filename: 'a.txt', contentType: 'text/plain' });
  expect(bad.status).toBe(400);

  expect((await request(app).post(url(`/${aid}/avatar`)).set(as(owner))).status).toBe(400); // no file
});

test('staff can read but not change', async () => {
  expect((await request(app).get(url(`/${aid}`)).set(as(staff))).status).toBe(200);
  expect((await request(app).patch(url(`/${aid}`)).set(as(staff)).send({ name: 'Nope' })).status).toBe(403);
  expect((await request(app).delete(url(`/${aid}`)).set(as(staff))).status).toBe(403);
});

test('outsider gets 404', async () => {
  expect((await request(app).get(url(`/${aid}`)).set(as(outsider))).status).toBe(404);
});

test('update then delete (removes avatar file too)', async () => {
  const upd = await request(app).patch(url(`/${aid}`)).set(as(owner)).send({ tone: 'professional', is_active: false });
  expect(upd.body).toMatchObject({ tone: 'professional', is_active: false });
  expect((await request(app).delete(url(`/${aid}`)).set(as(owner))).status).toBe(204);
  expect((await request(app).get(url(`/${aid}`)).set(as(owner))).status).toBe(404);
});
