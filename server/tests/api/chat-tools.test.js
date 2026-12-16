import { jest } from '@jest/globals';

// OpenAI is mocked here so the tool-calling loop is deterministic and free.
// (widget.test.js still exercises the real model end to end when a key is set.)
const replies = [];
const chatCompletion = jest.fn(async () => {
  const next = replies.shift();
  if (next instanceof Error) throw next;
  return next ?? { message: { role: 'assistant', content: 'OK' }, ms: 1 };
});
jest.unstable_mockModule('../../src/integrations/openai.js', () => ({ chatCompletion }));

const { default: request } = await import('supertest');
const { default: app } = await import('../../src/app.js');
const { adminClient } = await import('../../src/config/supabase.js');
const { executeTool, runChat } = await import('../../src/services/chat.service.js');
const { localDate } = await import('../../src/utils/slots.js');
const { loadAssistantContext } = await import('../../src/services/prompt.service.js');
const { createTestUser, deleteTestUser } = await import('../helpers/users.js');

jest.setTimeout(60000);

let owner, bid, wk, ctx;
const as = (u) => ({ Authorization: `Bearer ${u.token}` });
const allWeek = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [['09:00', '17:00']]]));
const DAY = localDate(new Date(Date.now() + 2 * 86_400_000), 'UTC'); // two days ahead, always open
const at = (hhmm) => `${DAY}T${hhmm}:00.000Z`;

const text = (content, ms = 10) => ({ message: { role: 'assistant', content }, ms });
const call = (name, args, id = `call_${name}`) => ({
  message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] },
  ms: 10,
});

async function newConversation() {
  const res = await request(app).post(`/api/public/${wk}/conversations`).send({});
  return { cid: res.body.conversation_id, token: res.body.visitor_token };
}

beforeAll(async () => {
  owner = await createTestUser('chat-owner');
  const biz = (
    await request(app).post('/api/businesses').set(as(owner)).send({ name: 'Tool Dental', timezone: 'UTC', hours: allWeek })
  ).body;
  bid = biz.id;
  wk = biz.widget_key;
  await adminClient.from('subscriptions').update({ plan_name: 'pro' }).eq('business_id', bid);

  const aid = (await request(app).post(`/api/businesses/${bid}/assistants`).set(as(owner)).send({ name: 'Tia' })).body.id;
  const svc = (
    await request(app).post(`/api/businesses/${bid}/services`).set(as(owner)).send({ name: 'Checkup', price: 1500, duration_minutes: 60 })
  ).body;
  await request(app).put(`/api/businesses/${bid}/assistants/${aid}/links`).set(as(owner)).send({ serviceIds: [svc.id] });
  ctx = await loadAssistantContext(bid);
});

afterAll(async () => {
  await deleteTestUser(owner?.user);
});

beforeEach(() => {
  replies.length = 0;
  chatCompletion.mockClear();
});

describe('get_available_slots', () => {
  test('lists free start times in the business timezone', async () => {
    const res = await executeTool('get_available_slots', { service: 'checkup', date: DAY }, ctx);
    expect(res).toMatchObject({ service: 'Checkup', duration_minutes: 60, date: DAY });
    expect(res.slots[0]).toEqual({ start: at('09:00'), time: '9:00 AM' });
    expect(res.slots).toHaveLength(12); // 09:00 … 16:00 every 30 min = 15, capped at 12
    expect(res.more_available).toBe(3);
  });

  test('unknown service, bad and past dates come back as errors the model can explain', async () => {
    expect(await executeTool('get_available_slots', { service: 'Braces', date: DAY }, ctx)).toMatchObject({
      error: 'unknown_service',
      services: ['Checkup'],
    });
    expect((await executeTool('get_available_slots', { service: 'Checkup', date: 'tomorrow' }, ctx)).error).toBe('invalid_date');
    expect((await executeTool('get_available_slots', { service: 'Checkup', date: '2020-01-01' }, ctx)).error).toBe('date_in_past');
    expect((await executeTool('get_available_slots', { service: 'Checkup', date: '2099-01-01' }, ctx)).error).toBe('date_too_far');
  });
});

describe('capture_lead', () => {
  test('creates one lead per conversation and keeps it updated', async () => {
    const { cid } = await newConversation();
    const tctx = { ...ctx, conversationId: cid };

    expect((await executeTool('capture_lead', { name: 'Ali' }, tctx)).error).toBe('missing_details');
    expect(await executeTool('capture_lead', { name: 'Ali', contact: '0300 1234567' }, tctx)).toEqual({ saved: true, updated: false });
    expect(await executeTool('capture_lead', { name: 'Ali Khan', contact: '0300 1234567', service: 'Checkup' }, tctx)).toEqual({
      saved: true,
      updated: true,
    });

    const leads = (await adminClient.from('leads').select('name, contact, status, service_id').eq('conversation_id', cid)).data;
    expect(leads).toEqual([expect.objectContaining({ name: 'Ali Khan', contact: '0300 1234567', status: 'new' })]);
    expect(leads[0].service_id).toBeTruthy();

    const conv = (await adminClient.from('conversations').select('visitor_name, visitor_contact').eq('id', cid).single()).data;
    expect(conv).toEqual({ visitor_name: 'Ali Khan', visitor_contact: '0300 1234567' });
  });
});

describe('book_appointment', () => {
  let first;

  test('books a free slot, links the lead and marks it Won', async () => {
    first = await newConversation();
    const res = await executeTool(
      'book_appointment',
      { service: 'Checkup', start: at('10:00'), name: 'Sara', contact: 'sara@example.com' },
      { ...ctx, conversationId: first.cid },
    );
    expect(res).toMatchObject({ booked: true, service: 'Checkup', when: expect.stringContaining('10:00 AM') });

    const appt = (await adminClient.from('appointments').select('scheduled_at, status, lead:leads(name, status, conversation_id)').eq('id', res.appointment_id).single()).data;
    expect(new Date(appt.scheduled_at).toISOString()).toBe(at('10:00'));
    expect(appt.status).toBe('scheduled');
    expect(appt.lead).toEqual({ name: 'Sara', status: 'won', conversation_id: first.cid });
  });

  test('booked time and its overlaps disappear from the free slots', async () => {
    const starts = (await executeTool('get_available_slots', { service: 'Checkup', date: DAY }, ctx)).slots.map((s) => s.start);
    expect(starts).toContain(at('09:00'));
    expect(starts).not.toContain(at('09:30'));
    expect(starts).not.toContain(at('10:00'));
    expect(starts).not.toContain(at('10:30'));
    expect(starts).toContain(at('11:00'));
  });

  test('no double booking (NFR-6), and only real slot times are accepted', async () => {
    const { cid } = await newConversation();
    const tctx = { ...ctx, conversationId: cid };
    const base = { service: 'Checkup', name: 'Omar', contact: '0311 7654321' };

    expect((await executeTool('book_appointment', { ...base, start: at('10:00') }, tctx)).error).toBe('slot_unavailable');
    expect((await executeTool('book_appointment', { ...base, start: at('10:10') }, tctx)).error).toBe('slot_unavailable');
    expect((await executeTool('book_appointment', { ...base, start: 'soon' }, tctx)).error).toBe('invalid_start');

    const count = (await adminClient.from('appointments').select('id', { count: 'exact', head: true }).eq('business_id', bid)).count;
    expect(count).toBe(1);
  });

  test('unknown tool names are rejected', async () => {
    expect(await executeTool('delete_everything', {}, ctx)).toEqual({ error: 'unknown_tool' });
  });
});

describe('runChat tool loop', () => {
  test('model calls a tool, gets the result, then answers in text', async () => {
    const { cid } = await newConversation();
    replies.push(call('get_available_slots', { service: 'Checkup', date: DAY }), text('We have 9am, 11am and later.', 20));

    const out = await runChat({ ctx, conversationId: cid, history: [{ role: 'user', content: 'Free times for a checkup?' }] });
    expect(out).toEqual({ text: 'We have 9am, 11am and later.', ms: 30, toolsUsed: ['get_available_slots'] });

    const second = chatCompletion.mock.calls[1][0].messages;
    const toolMsg = second.find((m) => m.role === 'tool');
    expect(toolMsg.tool_call_id).toBe('call_get_available_slots');
    expect(JSON.parse(toolMsg.content).slots[0].start).toBe(at('09:00'));
  });

  test('stops after 3 tool rounds and forces a text answer', async () => {
    const { cid } = await newConversation();
    for (let i = 0; i < 4; i += 1) replies.push(call('get_available_slots', { service: 'Checkup', date: DAY }, `c${i}`));
    replies.push(text('never used'));

    const out = await runChat({ ctx, conversationId: cid, history: [{ role: 'user', content: 'loop' }] });
    expect(chatCompletion).toHaveBeenCalledTimes(4);
    expect(chatCompletion.mock.calls[3][0].toolChoice).toBe('none');
    expect(out.toolsUsed).toHaveLength(3);
  });
});

describe('widget chat with tools (end to end, OpenAI mocked)', () => {
  test('a visitor books through the chat: lead, appointment and reply are stored', async () => {
    const { cid, token } = await newConversation();
    replies.push(
      call('book_appointment', { service: 'Checkup', start: at('14:00'), name: 'Hina', contact: '0333 1112223' }),
      text("You're booked for a Checkup at 2pm. See you then, Hina!"),
    );

    const res = await request(app)
      .post(`/api/public/${wk}/conversations/${cid}/messages`)
      .set('X-Visitor-Token', token)
      .send({ content: 'Yes please book 2pm, I am Hina, 0333 1112223' });
    expect(res.status).toBe(200);
    expect(res.body.messages[1]).toMatchObject({ sender: 'assistant', content: expect.stringContaining('booked') });

    const lead = (await adminClient.from('leads').select('id, name, status').eq('conversation_id', cid).single()).data;
    expect(lead).toMatchObject({ name: 'Hina', status: 'won' });
    const appt = (await adminClient.from('appointments').select('scheduled_at').eq('lead_id', lead.id).single()).data;
    expect(new Date(appt.scheduled_at).toISOString()).toBe(at('14:00'));

    const activity = (await adminClient.from('activity_log').select('type').eq('business_id', bid)).data.map((a) => a.type);
    expect(activity).toEqual(expect.arrayContaining(['lead.created', 'appointment.booked']));
  });

  test('if OpenAI fails the visitor still gets the fallback reply (NFR-6)', async () => {
    const { cid, token } = await newConversation();
    replies.push(new Error('boom'));
    const res = await request(app)
      .post(`/api/public/${wk}/conversations/${cid}/messages`)
      .set('X-Visitor-Token', token)
      .send({ content: 'hello?' });
    expect(res.status).toBe(200);
    expect(res.body.messages[1].content).toMatch(/leave your name and phone number/);
  });

  test('if OpenAI fails right after booking, the visitor still gets a confirmation (NFR-6)', async () => {
    const { cid, token } = await newConversation();
    replies.push(
      call('book_appointment', { service: 'Checkup', start: at('16:00'), name: 'Omar', contact: '0300 9998887' }),
      new Error('boom'),
    );
    const res = await request(app)
      .post(`/api/public/${wk}/conversations/${cid}/messages`)
      .set('X-Visitor-Token', token)
      .send({ content: 'Book 4pm please, Omar, 0300 9998887' });
    expect(res.status).toBe(200);
    expect(res.body.messages[1].content).toMatch(/^You're booked: Checkup, .*4:00/);
    expect(res.body.messages[1].content).not.toMatch(/leave your name/);
    const lead = (await adminClient.from('leads').select('status').eq('conversation_id', cid).single()).data;
    expect(lead.status).toBe('won');
  });
});
