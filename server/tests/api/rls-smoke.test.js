import { jest } from '@jest/globals';
import request from 'supertest';
import { createClient } from '@supabase/supabase-js';
import app from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { createTestUser, deleteTestUser, dbAs } from '../helpers/users.js';

// KAN-38: 002_rls.sql is applied to the live database. (The full role matrix is KAN-43.)
jest.setTimeout(60000);

let owner, outsider, bid;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });

beforeAll(async () => {
  [owner, outsider] = await Promise.all([createTestUser('rs-owner'), createTestUser('rs-out')]);
  bid = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'RLS Smoke Clinic' })).body.id;
});

afterAll(async () => {
  await Promise.all([owner, outsider].map((u) => deleteTestUser(u?.user)));
});

test('helper functions exist and answer for the logged-in user', async () => {
  expect((await dbAs(owner).rpc('is_member', { bid })).data).toBe(true);
  expect((await dbAs(outsider).rpc('is_member', { bid })).data).toBe(false);
  expect((await dbAs(owner).rpc('has_role', { bid, roles: ['owner'] })).data).toBe(true);
  expect((await dbAs(owner).rpc('has_role', { bid, roles: ['staff'] })).data).toBe(false);
});

test('a member reads their business through RLS; an outsider sees nothing', async () => {
  const mine = await dbAs(owner).from('businesses').select('id, name');
  expect(mine.error).toBeNull();
  expect(mine.data).toEqual([{ id: bid, name: 'RLS Smoke Clinic' }]);
  expect((await dbAs(outsider).from('businesses').select('id').eq('id', bid)).data).toEqual([]);
});

test('anonymous requests (public anon key, no login) get nothing', async () => {
  const anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  const { data, error } = await anon.from('businesses').select('id').eq('id', bid);
  expect(error ? [] : data).toEqual([]);
  expect((await anon.rpc('is_member', { bid })).error).toBeTruthy(); // execute revoked from anon
});
