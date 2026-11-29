import { timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

// Vapi (voice assistant), called ONLY from the server with the PRIVATE key.
// The browser uses VAPI_PUBLIC_KEY with @vapi-ai/web to start a call (frontend, KAN-65).
// Each Slate assistant gets a matching Vapi assistant with the SAME system prompt as chat.

const BASE = 'https://api.vapi.ai';
const TIMEOUT_MS = 15000;

export const isConfigured = () => Boolean(env.VAPI_API_KEY);

async function request(method, path, body) {
  if (!env.VAPI_API_KEY) throw new AppError('Voice is not configured', 503, 'SERVICE_UNAVAILABLE');
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers: { Authorization: `Bearer ${env.VAPI_API_KEY}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    if (err.name === 'TimeoutError') throw new AppError('Voice service took too long', 504, 'UPSTREAM_TIMEOUT');
    throw new AppError('Voice service is unavailable', 502, 'UPSTREAM_ERROR');
  }
  if (res.status === 404) throw AppError.notFound('Voice assistant not found');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('Vapi error:', res.status, data.message);
    throw new AppError('Voice service rejected the request', 502, 'UPSTREAM_ERROR');
  }
  return data;
}

// Pure: Slate assistant + its system prompt → Vapi assistant payload.
// The end-of-call report is sent to our webhook with the shared secret (x-vapi-secret).
export function buildVapiAssistant({ business, assistant, systemPrompt, greeting, serverUrl = env.PUBLIC_API_URL }) {
  return {
    name: `${business.name} – ${assistant.name}`.slice(0, 40),
    firstMessage: greeting,
    model: {
      provider: 'openai',
      model: env.OPENAI_MODEL,
      temperature: 0.4,
      messages: [{ role: 'system', content: systemPrompt }],
    },
    ...(serverUrl && {
      server: { url: `${serverUrl.replace(/\/$/, '')}/webhooks/vapi`, ...(env.VAPI_WEBHOOK_SECRET && { secret: env.VAPI_WEBHOOK_SECRET }) },
      serverMessages: ['end-of-call-report'],
    }),
    metadata: { business_id: business.id, assistant_id: assistant.id },
  };
}

export const createAssistant = (payload) => request('POST', '/assistant', payload);
export const updateAssistant = (vapiAssistantId, payload) => request('PATCH', `/assistant/${encodeURIComponent(vapiAssistantId)}`, payload);
export const getAssistant = (vapiAssistantId) => request('GET', `/assistant/${encodeURIComponent(vapiAssistantId)}`);

// Deleting something already gone is fine (idempotent).
export async function deleteAssistant(vapiAssistantId) {
  try {
    await request('DELETE', `/assistant/${encodeURIComponent(vapiAssistantId)}`);
  } catch (err) {
    if (err.status !== 404) throw err;
  }
}

// Webhook check: Vapi sends the assistant's server.secret in the x-vapi-secret header.
export function verifyWebhookSecret(headerValue) {
  if (!env.VAPI_WEBHOOK_SECRET) throw new AppError('Voice webhook is not configured', 503, 'SERVICE_UNAVAILABLE');
  const a = Buffer.from(String(headerValue ?? ''));
  const b = Buffer.from(env.VAPI_WEBHOOK_SECRET);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw AppError.unauthorized('Invalid webhook secret');
}
