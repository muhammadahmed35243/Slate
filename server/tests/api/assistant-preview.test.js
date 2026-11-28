import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

let owner, staff, bid, aid;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const url = () => `/api/businesses/${bid}/assistants/${aid}/preview`;
const countRows = async (table) =>
  (await adminClient.from(table).select('id', { count: 'exact', head: true }).eq('business_id', bid)).count;

beforeAll(async () => {
  [owner, staff] = await Promise.all([createTestUser('pv-owner'), createTestUser('pv-staff')]);
  bid = (
    await request(app)
      .post('/api/businesses')
      .set(as(owner))
      .send({ name: 'Glow Salon', category: 'Hair salon', timezone: 'Asia/Karachi', hours: { mon: [['10:00', '19:00']] } })
  ).body.id;
  await adminClient
    .from('business_members')
    .insert({ business_id: bid, user_id: staff.user.id, invited_email: staff.user.email, role: 'staff', status: 'active' });

  aid = (await request(app).post(`/api/businesses/${bid}/assistants`).set(as(owner)).send({ name: 'Gia' })).body.id;
  const faq = (
    await request(app)
      .post(`/api/businesses/${bid}/faqs`)
      .set(as(owner))
      .send({ question: 'Do you do bridal makeup?', answer: 'Yes, bridal packages start at Rs 25,000.' })
  ).body;
  const svc = (
    await request(app).post(`/api/businesses/${bid}/services`).set(as(owner)).send({ name: 'Haircut', price: 1800, duration_minutes: 45 })
  ).body;
  await request(app).put(`/api/businesses/${bid}/assistants/${aid}/links`).set(as(owner)).send({ faqIds: [faq.id], serviceIds: [svc.id] });
});

afterAll(async () => {
  await Promise.all([owner, staff].map((u) => deleteTestUser(u?.user)));
});

describe('validation and access (no OpenAI call)', () => {
  test('empty message → 400', async () => {
    expect((await request(app).post(url()).set(as(owner)).send({ message: '' })).status).toBe(400);
  });

  test('too much history → 400', async () => {
    const history = Array.from({ length: 21 }, () => ({ role: 'user', content: 'hi' }));
    expect((await request(app).post(url()).set(as(owner)).send({ message: 'x', history })).status).toBe(400);
  });

  test('staff cannot use the builder preview', async () => {
    expect((await request(app).post(url()).set(as(staff)).send({ message: 'hi' })).status).toBe(403);
  });
});

const live = process.env.OPENAI_API_KEY ? describe : describe.skip;

live('live preview (OpenAI)', () => {
  test('answers from linked FAQ and services, stores nothing', async () => {
    const before = { conversations: await countRows('conversations'), messages: await countRows('messages') };

    const res = await request(app)
      .post(url())
      .set(as(owner))
      .send({ message: 'How much is a haircut, and do you do bridal makeup?' });

    expect(res.status).toBe(200);
    expect(res.body.reply).toMatch(/1,?800/);
    expect(res.body.reply).toMatch(/25,?000/);
    expect(res.body.greeting).toBe("Hi! I'm Gia from Glow Salon. How can I help you today?");
    expect(typeof res.body.response_ms).toBe('number');

    expect(await countRows('conversations')).toBe(before.conversations);
    expect(await countRows('messages')).toBe(before.messages);
  });

  test('draft changes apply without saving', async () => {
    const res = await request(app)
      .post(url())
      .set(as(owner))
      .send({ message: 'What is your name?', draft: { name: 'Zara', greeting_message: 'Welcome to Glow!' } });
    expect(res.status).toBe(200);
    expect(res.body.reply).toMatch(/Zara/);
    expect(res.body.greeting).toBe('Welcome to Glow!');

    const saved = await request(app).get(`/api/businesses/${bid}/assistants/${aid}`).set(as(owner));
    expect(saved.body.name).toBe('Gia');
  });

  test('uses conversation history', async () => {
    const res = await request(app)
      .post(url())
      .set(as(owner))
      .send({
        message: 'And how long does it take?',
        history: [
          { role: 'user', content: 'How much is a haircut?' },
          { role: 'assistant', content: 'A haircut is Rs 1,800.' },
        ],
      });
    expect(res.status).toBe(200);
    expect(res.body.reply).toMatch(/45/);
  });
});
