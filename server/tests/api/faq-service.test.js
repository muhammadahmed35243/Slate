import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

let owner, manager, staff, outsider, bid;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const url = (path = '') => `/api/businesses/${bid}${path}`;

beforeAll(async () => {
  [owner, manager, staff, outsider] = await Promise.all([
    createTestUser('fs-owner'),
    createTestUser('fs-manager'),
    createTestUser('fs-staff'),
    createTestUser('fs-out'),
  ]);
  bid = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'FAQ Test Clinic' })).body.id;
  // Team API isn't built yet (Soban), so add members directly.
  await adminClient.from('business_members').insert([
    { business_id: bid, user_id: manager.user.id, invited_email: manager.user.email, role: 'manager', status: 'active' },
    { business_id: bid, user_id: staff.user.id, invited_email: staff.user.email, role: 'staff', status: 'active' },
  ]);
});

afterAll(async () => {
  await Promise.all([owner, manager, staff, outsider].map((u) => deleteTestUser(u?.user)));
});

describe('FAQs', () => {
  let faqId;

  test('owner creates an FAQ', async () => {
    const res = await request(app)
      .post(url('/faqs'))
      .set(as(owner))
      .send({ question: 'Do you take walk-ins?', answer: 'Yes, until 4pm.' });
    expect(res.status).toBe(201);
    expect(res.body.question).toBe('Do you take walk-ins?');
    faqId = res.body.id;
  });

  test('manager bulk-creates FAQs', async () => {
    const res = await request(app)
      .post(url('/faqs/bulk'))
      .set(as(manager))
      .send({
        items: [
          { question: 'Is parking available?', answer: 'Free parking in front.' },
          { question: 'Do you treat children?', answer: 'Yes, from age 3.' },
        ],
      });
    expect(res.status).toBe(201);
    expect(res.body).toHaveLength(2);
  });

  test('validation: empty answer → 400', async () => {
    const res = await request(app).post(url('/faqs')).set(as(owner)).send({ question: 'Hello?', answer: '' });
    expect(res.status).toBe(400);
  });

  test('staff can read but not write', async () => {
    expect((await request(app).get(url('/faqs')).set(as(staff))).status).toBe(200);
    const res = await request(app).post(url('/faqs')).set(as(staff)).send({ question: 'Staff q?', answer: 'a' });
    expect(res.status).toBe(403);
  });

  test('search matches question or answer', async () => {
    const byQuestion = await request(app).get(url('/faqs')).query({ search: 'parking' }).set(as(owner));
    expect(byQuestion.body.map((f) => f.question)).toEqual(['Is parking available?']);
    const byAnswer = await request(app).get(url('/faqs')).query({ search: 'age 3' }).set(as(owner));
    expect(byAnswer.body).toHaveLength(1);
    const weird = await request(app).get(url('/faqs')).query({ search: 'a,b(c)*' }).set(as(owner));
    expect(weird.status).toBe(200);
  });

  test('update + get + delete', async () => {
    const upd = await request(app).patch(url(`/faqs/${faqId}`)).set(as(owner)).send({ answer: 'Yes, until 5pm.' });
    expect(upd.status).toBe(200);
    expect(upd.body.answer).toBe('Yes, until 5pm.');

    expect((await request(app).get(url(`/faqs/${faqId}`)).set(as(staff))).body.answer).toBe('Yes, until 5pm.');
    expect((await request(app).delete(url(`/faqs/${faqId}`)).set(as(owner))).status).toBe(204);
    expect((await request(app).get(url(`/faqs/${faqId}`)).set(as(owner))).status).toBe(404);
  });

  test('outsider gets 404 for everything', async () => {
    expect((await request(app).get(url('/faqs')).set(as(outsider))).status).toBe(404);
  });
});

describe('Services', () => {
  let serviceId;

  test('owner creates a service with defaults', async () => {
    const res = await request(app).post(url('/services')).set(as(owner)).send({ name: 'Teeth Cleaning', price: 3500 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Teeth Cleaning', price: 3500, duration_minutes: 30 });
    serviceId = res.body.id;
  });

  test('bulk create (e.g. from website import)', async () => {
    const res = await request(app)
      .post(url('/services/bulk'))
      .set(as(owner))
      .send({ items: [{ name: 'Checkup', price: 1500, duration_minutes: 30 }, { name: 'Whitening', duration_minutes: 60 }] });
    expect(res.status).toBe(201);
    expect(res.body).toHaveLength(2);
  });

  test('validation: negative price and tiny duration → 400', async () => {
    expect((await request(app).post(url('/services')).set(as(owner)).send({ name: 'Bad', price: -1 })).status).toBe(400);
    expect((await request(app).post(url('/services')).set(as(owner)).send({ name: 'Bad', duration_minutes: 2 })).status).toBe(400);
  });

  test('staff can list but not delete', async () => {
    const list = await request(app).get(url('/services')).set(as(staff));
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(3);
    expect((await request(app).delete(url(`/services/${serviceId}`)).set(as(staff))).status).toBe(403);
  });

  test('manager updates, owner deletes', async () => {
    const upd = await request(app).patch(url(`/services/${serviceId}`)).set(as(manager)).send({ duration_minutes: 45 });
    expect(upd.body.duration_minutes).toBe(45);
    expect((await request(app).delete(url(`/services/${serviceId}`)).set(as(owner))).status).toBe(204);
    expect((await request(app).get(url(`/services/${serviceId}`)).set(as(owner))).status).toBe(404);
  });

  test('cannot touch another business’s service', async () => {
    const other = (await request(app).post('/api/businesses').set(as(outsider)).send({ name: 'Other Biz' })).body.id;
    const svc = (await request(app).post(`/api/businesses/${other}/services`).set(as(outsider)).send({ name: 'Secret' })).body;
    // owner of FAQ Test Clinic tries to edit it through their own business URL
    const res = await request(app).patch(url(`/services/${svc.id}`)).set(as(owner)).send({ name: 'Hacked' });
    expect(res.status).toBe(404);
  });
});
