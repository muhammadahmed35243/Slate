import { jest } from '@jest/globals';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import app from '../../src/app.js';
import { adminClient } from '../../src/config/supabase.js';
import { env } from '../../src/config/env.js';
import * as vapi from '../../src/integrations/vapi.js';
import { createTestUser, deleteTestUser } from '../helpers/users.js';

jest.setTimeout(120000);

let owner, staff, bid, wk, aid;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const api = (path) => `/api/businesses/${bid}${path}`;
const vapiIdsToClean = new Set();

beforeAll(async () => {
  [owner, staff] = await Promise.all([createTestUser('vc-owner'), createTestUser('vc-staff')]);
  const biz = (await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Voice Clinic' })).body;
  bid = biz.id;
  wk = biz.widget_key;
  await adminClient.from('business_members').insert({ business_id: bid, user_id: staff.user.id, invited_email: staff.user.email, role: 'staff', status: 'active' });
  aid = (await request(app).post(api('/assistants')).set(as(owner)).send({ name: 'Vera', greeting_message: 'Hello, Voice Clinic here!' })).body.id;
});

afterAll(async () => {
  for (const id of vapiIdsToClean) await vapi.deleteAssistant(id).catch(() => {});
  await Promise.all([owner, staff].map((u) => deleteTestUser(u?.user)));
});

const live = env.VAPI_API_KEY ? describe : describe.skip;
live('Vapi assistant sync (live)', () => {
  let vapiId;

  test('sync creates the Vapi assistant from the chat prompt, adapted for voice', async () => {
    const res = await request(app).post(api(`/assistants/${aid}/voice`)).set(as(owner));
    expect(res.status).toBe(200);
    vapiId = res.body.vapi_assistant_id;
    vapiIdsToClean.add(vapiId);
    expect((await adminClient.from('assistants').select('vapi_assistant_id').eq('id', aid).single()).data.vapi_assistant_id).toBe(vapiId);

    const remote = await vapi.getAssistant(vapiId);
    expect(remote.firstMessage).toBe('Hello, Voice Clinic here!');
    expect(remote.metadata).toEqual({ business_id: bid, assistant_id: aid });
    const prompt = remote.model.messages[0].content;
    expect(prompt).toContain('You are Vera');
    expect(prompt).toContain('cannot book appointments directly on a call');
    expect(prompt).not.toContain('Current date and time');
  });

  test('saving again updates the same Vapi assistant', async () => {
    await request(app).patch(api(`/assistants/${aid}`)).set(as(owner)).send({ greeting_message: 'Hi, thanks for calling!' });
    const res = await request(app).post(api(`/assistants/${aid}/voice`)).set(as(owner));
    expect(res.body.vapi_assistant_id).toBe(vapiId);
    expect((await vapi.getAssistant(vapiId)).firstMessage).toBe('Hi, thanks for calling!');
  });

  test('the widget config exposes only what the Call button needs', async () => {
    const config = (await request(app).get(`/api/public/${wk}/config`)).body;
    if (env.VAPI_PUBLIC_KEY) expect(config.voice).toEqual({ enabled: true, public_key: env.VAPI_PUBLIC_KEY, assistant_id: vapiId });
    expect(JSON.stringify(config)).not.toContain(env.VAPI_API_KEY); // private key never leaves the server
  });

  test('deactivating removes it on Vapi; deleting the assistant cleans up too', async () => {
    await request(app).patch(api(`/assistants/${aid}`)).set(as(owner)).send({ is_active: false });
    expect((await request(app).post(api(`/assistants/${aid}/voice`)).set(as(owner))).body).toEqual({ vapi_assistant_id: null });
    await expect(vapi.getAssistant(vapiId)).rejects.toMatchObject({ status: 404 });
    expect((await request(app).get(`/api/public/${wk}/config`)).body.voice).toEqual({ enabled: false }); // offline widget

    await request(app).patch(api(`/assistants/${aid}`)).set(as(owner)).send({ is_active: true });
    const again = (await request(app).post(api(`/assistants/${aid}/voice`)).set(as(owner))).body.vapi_assistant_id;
    vapiIdsToClean.add(again);

    // Deleting an assistant also deletes its Vapi assistant (Pro allows a second one).
    await adminClient.from('subscriptions').update({ plan_name: 'pro' }).eq('business_id', bid);
    const doomed = (await request(app).post(api('/assistants')).set(as(owner)).send({ name: 'Doomed' })).body.id;
    const doomedVapi = (await request(app).post(api(`/assistants/${doomed}/voice`)).set(as(owner))).body.vapi_assistant_id;
    vapiIdsToClean.add(doomedVapi);
    expect((await request(app).delete(api(`/assistants/${doomed}`)).set(as(owner))).status).toBe(204);
    await expect(vapi.getAssistant(doomedVapi)).rejects.toMatchObject({ status: 404 });
  });

  test('staff cannot sync', async () => {
    expect((await request(app).post(api(`/assistants/${aid}/voice`)).set(as(staff))).status).toBe(403);
  });
});

describe('end-of-call webhook', () => {
  const fakeVapiId = `vapi-test-${randomBytes(4).toString('hex')}`;
  const callId = `call-${randomBytes(6).toString('hex')}`;
  const secret = () => ({ 'x-vapi-secret': env.VAPI_WEBHOOK_SECRET });
  const post = (body, headers = secret()) => request(app).post('/api/webhooks/vapi').set(headers).send(body);
  const report = (over = {}) => ({
    message: {
      type: 'end-of-call-report',
      startedAt: '2026-11-28T10:00:00.000Z',
      call: { id: callId, assistantId: fakeVapiId, customer: { number: '+923001234567' } },
      artifact: {
        messages: [
          { role: 'system', message: 'You are Vera…', secondsFromStart: 0 },
          { role: 'bot', message: 'Hello, Voice Clinic here!', secondsFromStart: 1 },
          { role: 'user', message: 'Do you open on Saturday?', secondsFromStart: 4 },
          { role: 'bot', message: 'Yes, 10am to 2pm.', secondsFromStart: 6 },
        ],
      },
      analysis: { summary: 'Caller asked about Saturday hours.', structuredData: { name: 'Kamran' } },
      ...over,
    },
  });

  beforeAll(async () => {
    await adminClient.from('assistants').update({ vapi_assistant_id: fakeVapiId }).eq('id', aid);
  });

  const withSecret = env.VAPI_WEBHOOK_SECRET ? test : test.skip;

  withSecret('stores the call as a voice conversation with transcript, summary and a lead', async () => {
    const res = await post(report());
    expect(res.status).toBe(200);
    expect(res.body.result).toMatch(/^stored .*: 3 lines, lead captured$/);

    const conv = (await adminClient.from('conversations').select('*').eq('vapi_call_id', callId).single()).data;
    expect(conv).toMatchObject({ business_id: bid, assistant_id: aid, channel: 'voice', visitor_name: 'Kamran', visitor_contact: '+923001234567', notes: 'Caller asked about Saturday hours.' });

    const thread = (await request(app).get(api(`/conversations/${conv.id}`)).set(as(staff))).body;
    expect(thread.messages.map((m) => [m.sender, m.content])).toEqual([
      ['assistant', 'Hello, Voice Clinic here!'],
      ['visitor', 'Do you open on Saturday?'],
      ['assistant', 'Yes, 10am to 2pm.'],
    ]);
    expect(thread.lead).toMatchObject({ name: 'Kamran', contact: '+923001234567', status: 'new' });

    const inbox = (await request(app).get(api('/conversations')).query({ channel: 'voice' }).set(as(staff))).body.items.map((c) => c.id);
    expect(inbox).toContain(conv.id);
    expect((await request(app).post(api(`/conversations/${conv.id}/messages`)).set(as(staff)).send({ content: 'hi' })).status).toBe(409);
  });

  withSecret('Vapi retries are stored once', async () => {
    expect((await post(report())).body.result).toMatch(/^duplicate/);
    const n = (await adminClient.from('conversations').select('id', { count: 'exact', head: true }).eq('vapi_call_id', callId)).count;
    expect(n).toBe(1);
  });

  withSecret('transcript-only reports, unknown assistants and other message types', async () => {
    const id2 = `call-${randomBytes(6).toString('hex')}`;
    const plain = await post(report({ call: { id: id2, assistantId: fakeVapiId }, artifact: { transcript: 'AI: Hi\nUser: Bye' }, analysis: {} }));
    expect(plain.body.result).toMatch(/: 1 lines$/); // no phone, no lead
    const msgs = (await adminClient.from('conversations').select('messages(content)').eq('vapi_call_id', id2).single()).data.messages;
    expect(msgs[0].content).toMatch(/^Call transcript:\nAI: Hi/);

    expect((await post(report({ call: { id: 'call-x', assistantId: 'vapi-nobody' } }))).body.result).toBe('ignored: unknown assistant');
    expect((await post({ message: { type: 'status-update', status: 'in-progress' } })).body.result).toBe('ignored: status-update');
  });

  test('a missing or wrong secret is rejected', async () => {
    expect((await post(report(), {})).status).toBe(env.VAPI_WEBHOOK_SECRET ? 401 : 503);
    expect((await post(report(), { 'x-vapi-secret': 'nope' })).status).toBe(env.VAPI_WEBHOOK_SECRET ? 401 : 503);
  });
});
