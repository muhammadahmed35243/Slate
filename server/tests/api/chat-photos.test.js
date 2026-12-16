import { jest } from '@jest/globals';

// Visitor photos (proposal §4.3). OpenAI is mocked; Supabase and Storage are real.
const chatCompletion = jest.fn();
jest.unstable_mockModule('../../src/integrations/openai.js', () => ({ chatCompletion }));

const request = (await import('supertest')).default;
const app = (await import('../../src/app.js')).default;
const { adminClient } = await import('../../src/config/supabase.js');
const { createTestUser, deleteTestUser } = await import('../helpers/users.js');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let owner, bid, wk, cid, token;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const photos = () => `/api/public/${wk}/conversations/${cid}/photos`;
const thread = () => `/api/businesses/${bid}/conversations/${cid}`;

beforeAll(async () => {
  chatCompletion.mockResolvedValue({ message: { role: 'assistant', content: 'Thanks, the team will look.' }, text: 'Thanks, the team will look.', ms: 5 });
  owner = await createTestUser('photo-owner');
  const biz = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Photo Dental' })).body;
  bid = biz.id;
  wk = biz.widget_key;
  await request(app).post(`/api/businesses/${bid}/assistants`).set(as(owner)).send({ name: 'Dee' });
  const chat = (await request(app).post(`/api/public/${wk}/conversations`).send({})).body;
  cid = chat.conversation_id;
  token = chat.visitor_token;
});

afterAll(async () => {
  await deleteTestUser(owner?.user);
});

test('needs the visitor token and a real image type', async () => {
  expect((await request(app).post(photos()).attach('file', PNG, 'a.png')).status).toBe(401);
  const post = () => request(app).post(photos()).set('X-Visitor-Token', token);
  expect((await post().attach('file', Buffer.from('<svg/>'), { filename: 'a.svg', contentType: 'image/svg+xml' })).status).toBe(400);
  expect((await post().field('caption', 'no file')).status).toBe(400);
  expect((await post().attach('file', Buffer.alloc(2 * 1024 * 1024 + 1), { filename: 'a.png', contentType: 'image/png' })).status).toBe(400);
});

test('visitor sends a photo; staff see it through a private link; deleting removes the file', async () => {
  const res = await request(app).post(photos()).set('X-Visitor-Token', token).field('caption', 'My tooth').attach('file', PNG, 'a.png');
  expect(res.status).toBe(201);
  const [sent, reply] = res.body.messages;
  expect(sent).toMatchObject({ sender: 'visitor', content: 'My tooth' });
  expect(sent.attachment_path).toBeUndefined();
  expect(reply).toMatchObject({ sender: 'assistant', attachment_url: null });
  expect(JSON.stringify(chatCompletion.mock.calls.at(-1))).toMatch(/sent a photo/);

  const img = await fetch(sent.attachment_url);
  expect(img.status).toBe(200);
  expect(Buffer.from(await img.arrayBuffer()).equals(PNG)).toBe(true);

  const seen = (await request(app).get(thread()).set(as(owner))).body.messages.find((m) => m.id === sent.id);
  expect(seen.attachment_url).toMatch(/token=/);

  const { attachment_path: path } = (await adminClient.from('messages').select('attachment_path').eq('id', sent.id).single()).data;
  const open = await fetch(adminClient.storage.from('attachments').getPublicUrl(path).data.publicUrl);
  expect(open.ok).toBe(false); // the bucket is private

  expect((await request(app).delete(thread()).set(as(owner))).status).toBe(204);
  expect((await adminClient.storage.from('attachments').download(path)).error).toBeTruthy();
});
