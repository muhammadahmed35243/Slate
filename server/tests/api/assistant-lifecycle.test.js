import { jest } from '@jest/globals';
import request from 'supertest';
import app from '../../src/app.js';
import { executeTool, runChat } from '../../src/services/chat.service.js';
import { localDate } from '../../src/utils/slots.js';
import { loadAssistantContext } from '../../src/services/prompt.service.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

// How Assistants, FAQs and Services changes reach the public widget and the chat tools.
jest.setTimeout(90000);

let owner, bid, wk, aid, faqId, linkedSvc, unlinkedSvc;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const B = (path = '') => `/api/businesses/${bid}${path}`;
const allWeek = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [['09:00', '17:00']]]));
const DAY = localDate(new Date(Date.now() + 3 * 86_400_000), 'UTC');

beforeAll(async () => {
  owner = await createTestUser('al-owner');
  const biz = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Lifecycle Clinic', timezone: 'UTC', hours: allWeek })).body;
  bid = biz.id;
  wk = biz.widget_key;

  aid = (await request(app).post(B('/assistants')).set(as(owner)).send({ name: 'Lia' })).body.id;
  faqId = (await request(app).post(B('/faqs')).set(as(owner)).send({ question: 'Parking?', answer: 'Free parking out front.' })).body.id;
  linkedSvc = (await request(app).post(B('/services')).set(as(owner)).send({ name: 'Cleaning', price: 3500, duration_minutes: 45 })).body;
  unlinkedSvc = (await request(app).post(B('/services')).set(as(owner)).send({ name: 'Whitening', price: 12000 })).body;
  await request(app).put(B(`/assistants/${aid}/links`)).set(as(owner)).send({ faqIds: [faqId], serviceIds: [linkedSvc.id] });
});

afterAll(async () => {
  await deleteTestUser(owner?.user);
});

test('deactivating the assistant takes the widget offline, reactivating brings it back', async () => {
  expect((await request(app).patch(B(`/assistants/${aid}`)).set(as(owner)).send({ is_active: false })).status).toBe(200);
  expect((await request(app).get(`/api/public/${wk}/config`)).body).toMatchObject({ online: false, assistant: null });
  expect((await request(app).post(`/api/public/${wk}/conversations`).send({})).status).toBe(409);

  await request(app).patch(B(`/assistants/${aid}`)).set(as(owner)).send({ is_active: true });
  const config = (await request(app).get(`/api/public/${wk}/config`)).body;
  expect(config).toMatchObject({ online: true, assistant: expect.objectContaining({ name: 'Lia' }) });
});

test('the widget only shows services linked to the assistant', async () => {
  const names = (await request(app).get(`/api/public/${wk}/config`)).body.services.map((s) => s.name);
  expect(names).toEqual(['Cleaning']);
});

test('chat tools can only book linked services', async () => {
  const ctx = await loadAssistantContext(bid);
  const res = await executeTool('get_available_slots', { service: 'Whitening', date: DAY }, ctx);
  expect(res).toMatchObject({ error: 'unknown_service', services: ['Cleaning'] });

  const ok = await executeTool('get_available_slots', { service: 'Cleaning', date: DAY }, ctx);
  expect(ok).toMatchObject({ service: 'Cleaning', duration_minutes: 45 });
  expect(ok.slots.length).toBeGreaterThan(0);
});

test('deleting a linked FAQ or service unlinks it everywhere', async () => {
  expect((await request(app).delete(B(`/faqs/${faqId}`)).set(as(owner))).status).toBe(204);
  expect((await request(app).delete(B(`/services/${linkedSvc.id}`)).set(as(owner))).status).toBe(204);

  const assistant = (await request(app).get(B(`/assistants/${aid}`)).set(as(owner))).body;
  expect(assistant.faqs).toEqual([]);
  expect(assistant.services).toEqual([]);
  expect((await request(app).get(`/api/public/${wk}/config`)).body.services).toEqual([]);

  const ctx = await loadAssistantContext(bid);
  expect((await executeTool('get_available_slots', { service: 'Cleaning', date: DAY }, ctx)).error).toBe('unknown_service');
});

// Real model, real tools: checks that gpt-4o-mini actually decides to call a tool.
const live = process.env.OPENAI_API_KEY ? describe : describe.skip;
live('chat tools with the live model', () => {
  test('asking for free times makes the model call get_available_slots', async () => {
    await request(app).put(B(`/assistants/${aid}/links`)).set(as(owner)).send({ serviceIds: [unlinkedSvc.id] });
    const ctx = await loadAssistantContext(bid);
    const out = await runChat({
      ctx,
      conversationId: null,
      history: [{ role: 'user', content: `Which times are free for Whitening on ${DAY}?` }],
    });
    expect(out.toolsUsed).toContain('get_available_slots');
    expect(out.text).toMatch(/\d/); // mentions at least one time
  });
});
