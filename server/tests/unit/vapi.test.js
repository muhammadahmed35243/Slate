import { buildVapiAssistant, verifyWebhookSecret } from '../../src/integrations/vapi.js';
import { env } from '../../src/config/env.js';

const business = { id: 'b-1', name: 'Sunrise Dental Clinic and Orthodontics Centre' };
const assistant = { id: 'a-1', name: 'Ava' };

describe('buildVapiAssistant', () => {
  test('same prompt as chat, greeting, metadata, name within Vapi’s 40 chars', () => {
    const p = buildVapiAssistant({ business, assistant, systemPrompt: 'You are Ava…', greeting: 'Hi there!', serverUrl: 'https://api.example.com/api/' });
    expect(p.name.length).toBeLessThanOrEqual(40);
    expect(p.firstMessage).toBe('Hi there!');
    expect(p.model).toMatchObject({ provider: 'openai', model: env.OPENAI_MODEL, messages: [{ role: 'system', content: 'You are Ava…' }] });
    expect(p.metadata).toEqual({ business_id: 'b-1', assistant_id: 'a-1' });
    expect(p.server.url).toBe('https://api.example.com/api/webhooks/vapi');
    expect(p.serverMessages).toEqual(['end-of-call-report']);
  });

  test('without a public URL there is no webhook (local development)', () => {
    const p = buildVapiAssistant({ business, assistant, systemPrompt: 'x', greeting: 'Hi', serverUrl: undefined });
    expect(p.server).toBeUndefined();
    expect(p.serverMessages).toBeUndefined();
  });
});

const withSecret = env.VAPI_WEBHOOK_SECRET ? describe : describe.skip;
withSecret('verifyWebhookSecret', () => {
  test('accepts the shared secret, rejects anything else with 401', () => {
    expect(() => verifyWebhookSecret(env.VAPI_WEBHOOK_SECRET)).not.toThrow();
    for (const bad of ['', undefined, 'wrong', `${env.VAPI_WEBHOOK_SECRET}x`]) {
      expect(() => verifyWebhookSecret(bad)).toThrow(expect.objectContaining({ status: 401 }));
    }
  });
});
