import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

// 1×1 transparent PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const png = { filename: 'logo.png', contentType: 'image/png' };

let owner, manager, outsider, bid;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const logo = () => `/api/businesses/${bid}/logo`;
const upload = (u) => request(app).post(logo()).set(as(u)).attach('file', PNG, png);

beforeAll(async () => {
  [owner, manager, outsider] = await Promise.all([
    createTestUser('logo-owner'),
    createTestUser('logo-manager'),
    createTestUser('logo-out'),
  ]);
  bid = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Logo Test Clinic' })).body.id;
  await adminClient
    .from('business_members')
    .insert({ business_id: bid, user_id: manager.user.id, invited_email: manager.user.email, role: 'manager', status: 'active' });
});

afterAll(async () => {
  if (bid) await request(app).delete(logo()).set(as(owner)); // leave no file behind
  await Promise.all([owner, manager, outsider].map((u) => deleteTestUser(u?.user)));
});

test('owner uploads a logo; a second upload replaces the first', async () => {
  const first = await upload(owner);
  expect(first.status).toBe(200);
  expect(first.body.logo_url).toMatch(/\/storage\/v1\/object\/public\/logos\/businesses\//);
  expect((await fetch(first.body.logo_url)).status).toBe(200);

  const second = await upload(owner);
  expect(second.status).toBe(200);
  expect(second.body.logo_url).not.toBe(first.body.logo_url);

  const saved = await request(app).get(`/api/businesses/${bid}`).set(as(owner));
  expect(saved.body.logo_url).toBe(second.body.logo_url);

  const { data: files } = await adminClient.storage.from('logos').list(`businesses/${bid}`);
  expect(files).toHaveLength(1);
});

test('missing or non-image files are rejected', async () => {
  expect((await request(app).post(logo()).set(as(owner))).status).toBe(400);
  const txt = await request(app)
    .post(logo())
    .set(as(owner))
    .attach('file', Buffer.from('hello'), { filename: 'a.txt', contentType: 'text/plain' });
  expect(txt.status).toBe(400);
});

test('only the owner can change it: manager 403, outsider 404, no token 401', async () => {
  expect((await request(app).delete(logo()).set(as(manager))).status).toBe(403);
  expect((await request(app).delete(logo()).set(as(outsider))).status).toBe(404);
  expect((await request(app).delete(logo())).status).toBe(401);
});

test('owner removes the logo and its file', async () => {
  expect((await request(app).delete(logo()).set(as(owner))).status).toBe(204);
  const saved = await request(app).get(`/api/businesses/${bid}`).set(as(owner));
  expect(saved.body.logo_url).toBeNull();
  const { data: files } = await adminClient.storage.from('logos').list(`businesses/${bid}`);
  expect(files).toHaveLength(0);
});
