import { jest } from '@jest/globals';
import request from 'supertest';
import app from '../../src/app.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

jest.setTimeout(90000);

let owner;
let widgetKey;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });

beforeAll(async () => {
  owner = await createTestUser('maps');
  const res = await request(app)
    .post('/api/businesses')
    .set(as(owner))
    .send({ name: 'Map Test Clinic', address: 'Air University, E-9, Islamabad', lat: 33.7137, lng: 73.0247 });
  widgetKey = res.body.widget_key;
});

afterAll(async () => {
  await deleteTestUser(owner?.user);
});

describe('/api/maps (Google Places, live)', () => {
  test('requires login', async () => {
    expect((await request(app).get('/api/maps/autocomplete?q=air')).status).toBe(401);
  });

  test('autocomplete validates q', async () => {
    const res = await request(app).get('/api/maps/autocomplete?q=a').set(as(owner));
    expect(res.status).toBe(400);
  });

  let placeId;
  test('autocomplete returns suggestions', async () => {
    const res = await request(app)
      .get('/api/maps/autocomplete')
      .query({ q: 'Air University Islamabad' })
      .set(as(owner));
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThan(0);
    expect(res.body[0]).toHaveProperty('place_id');
    expect(res.body[0]).toHaveProperty('description');
    placeId = res.body[0].place_id;
  });

  test('place details returns address + coordinates', async () => {
    const res = await request(app).get(`/api/maps/place/${placeId}`).set(as(owner));
    expect(res.status).toBe(200);
    expect(res.body.address).toMatch(/Islamabad/);
    expect(typeof res.body.lat).toBe('number');
    expect(typeof res.body.lng).toBe('number');
  });

  test('unknown place id → 4xx, not 500', async () => {
    const res = await request(app).get('/api/maps/place/ChIJ_this_is_not_real_123').set(as(owner));
    expect([400, 404]).toContain(res.status);
  });
});

describe('/api/public/:widgetKey/map (static map proxy)', () => {
  test('bad widget key format → 400', async () => {
    expect((await request(app).get('/api/public/nope/map')).status).toBe(400);
  });

  test('unknown widget key → 404', async () => {
    expect((await request(app).get(`/api/public/wk_${'0'.repeat(24)}/map`)).status).toBe(404);
  });

  test('returns a PNG without login', async () => {
    const res = await request(app).get(`/api/public/${widgetKey}/map?w=300&h=150`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^image\//);
    expect(res.body.length).toBeGreaterThan(1000);
  });
});

describe('POST /api/businesses/import (Firecrawl)', () => {
  test('requires login', async () => {
    expect((await request(app).post('/api/businesses/import').send({ url: 'https://example.com' })).status).toBe(401);
  });

  test.each(['not a url', 'ftp://example.com', 'http://localhost:3000', 'http://192.168.1.1'])(
    'rejects %s',
    async (url) => {
      const res = await request(app).post('/api/businesses/import').set(as(owner)).send({ url });
      expect(res.status).toBe(400);
    },
  );

  // Live call costs Firecrawl credits: run with LIVE_FIRECRAWL=1
  (process.env.LIVE_FIRECRAWL ? test : test.skip)('imports a real website (live)', async () => {
    const res = await request(app).post('/api/businesses/import').set(as(owner)).send({ url: 'https://example.com' });
    expect(res.status).toBe(200);
    expect(res.body.business.website_url).toBe('https://example.com');
    expect(res.body.business.name).toBeTruthy();
    expect(Array.isArray(res.body.services)).toBe(true);
    expect(Array.isArray(res.body.faqs)).toBe(true);
  });
});
