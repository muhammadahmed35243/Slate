import { adminClient } from '../config/supabase.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import * as vapi from '../integrations/vapi.js';
import { loadAssistantContext, buildSystemPrompt, greetingFor } from './prompt.service.js';
import { upsertConversationLead } from './lead.service.js';
import { logActivity } from './activity.service.js';

// Voice (KAN-42). Each active Slate assistant has a matching Vapi assistant built from
// the SAME system prompt as chat. The widget's Call button (frontend, KAN-65) starts a
// browser call with VAPI_PUBLIC_KEY + that Vapi assistant id. When the call ends, Vapi
// posts an end-of-call report to /api/webhooks/vapi, which becomes a voice conversation.

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

// Voice-specific changes to the chat prompt: a long-lived Vapi assistant can't carry
// "today's date", and voice has no booking tools.
export function voicePrompt(ctx) {
  return buildSystemPrompt(ctx)
    .replace(/^Current date and time at the business:.*$/m, 'You are speaking with a caller on the phone or through the website.')
    .concat(
      '\n- This is a voice call: speak naturally in short sentences, no lists or symbols.',
      "\n- You cannot book appointments directly on a call. Take the caller's name, phone number and preferred day and time, and say the team will confirm shortly.",
    );
}

const setVapiId = (assistantId, vapiId) =>
  adminClient.from('assistants').update({ vapi_assistant_id: vapiId }).eq('id', assistantId).then(must);

// Creates/updates the Vapi assistant for an ACTIVE assistant; removes it for an inactive one.
// Returns { vapi_assistant_id } (null when removed).
export async function syncVoiceAssistant(businessId, assistantId) {
  if (!vapi.isConfigured()) throw new AppError('Voice is not configured', 503, 'SERVICE_UNAVAILABLE');
  const ctx = await loadAssistantContext(businessId, assistantId);
  const current = ctx.assistant.vapi_assistant_id;

  if (!ctx.assistant.is_active) {
    if (current) await vapi.deleteAssistant(current);
    if (current) await setVapiId(assistantId, null);
    return { vapi_assistant_id: null };
  }

  const payload = vapi.buildVapiAssistant({
    business: ctx.business,
    assistant: ctx.assistant,
    systemPrompt: voicePrompt(ctx),
    greeting: greetingFor(ctx.assistant, ctx.business),
  });

  let vapiId = current;
  if (current) {
    try {
      await vapi.updateAssistant(current, payload);
    } catch (err) {
      if (err.status !== 404) throw err;
      vapiId = null; // deleted on Vapi's side: create a fresh one
    }
  }
  if (!vapiId) {
    vapiId = (await vapi.createAssistant(payload)).id;
    await setVapiId(assistantId, vapiId);
  }
  return { vapi_assistant_id: vapiId };
}

// Fire-and-forget after an assistant is saved. Never blocks or fails the save.
export function autoSync(businessId, assistantId) {
  if (env.VAPI_AUTO_SYNC !== 'true' || env.NODE_ENV === 'test' || !vapi.isConfigured()) return;
  syncVoiceAssistant(businessId, assistantId).catch((err) => console.error('[voice] sync failed:', err.message));
}

export async function removeVoiceAssistant(vapiAssistantId) {
  if (!vapiAssistantId || !vapi.isConfigured()) return;
  await vapi.deleteAssistant(vapiAssistantId).catch((err) => console.error('[voice] delete failed:', err.message));
}

// What the widget needs for its Call button (public, no secrets: the public key is
// meant for browsers).
export function widgetVoice(assistant) {
  const enabled = Boolean(env.VAPI_PUBLIC_KEY && assistant?.vapi_assistant_id);
  return enabled ? { enabled, public_key: env.VAPI_PUBLIC_KEY, assistant_id: assistant.vapi_assistant_id } : { enabled: false };
}

// ───────────── end-of-call webhook ─────────────

const ROLE = { user: 'visitor', customer: 'visitor', bot: 'assistant', assistant: 'assistant' };

// Vapi has used both artifact.messages and messages over versions; system/tool lines are skipped.
function transcriptLines(msg) {
  const raw = msg.artifact?.messages ?? msg.messages ?? [];
  const lines = raw
    .filter((m) => ROLE[m.role] && (m.message ?? m.content)?.trim())
    .map((m) => ({ sender: ROLE[m.role], content: String(m.message ?? m.content).trim().slice(0, 4000), seconds: m.secondsFromStart ?? null }));
  if (lines.length) return lines;
  const transcript = msg.artifact?.transcript ?? msg.transcript;
  return transcript?.trim() ? [{ sender: 'assistant', content: `Call transcript:\n${transcript.trim().slice(0, 8000)}`, seconds: 0 }] : [];
}

async function findAssistant(msg) {
  const vapiId = msg.call?.assistantId ?? msg.assistant?.id;
  const metaBid = msg.assistant?.metadata?.business_id ?? msg.call?.assistant?.metadata?.business_id;
  if (vapiId) {
    const row = must(await adminClient.from('assistants').select('id, business_id').eq('vapi_assistant_id', vapiId).maybeSingle());
    if (row) return row;
  }
  const metaAid = msg.assistant?.metadata?.assistant_id;
  if (metaBid && metaAid) {
    const row = must(await adminClient.from('assistants').select('id, business_id').eq('id', metaAid).eq('business_id', metaBid).maybeSingle());
    if (row) return row;
  }
  return null;
}

// POST /api/webhooks/vapi body: { message: { type, call, assistant, artifact, startedAt, analysis } }
// Returns a short description; unknown calls and other message types are acknowledged.
export async function handleVapiEvent(body) {
  const msg = body?.message ?? {};
  if (msg.type !== 'end-of-call-report') return `ignored: ${msg.type ?? 'no type'}`;
  const callId = msg.call?.id;
  if (!callId) return 'ignored: no call id';

  const seen = must(await adminClient.from('conversations').select('id').eq('vapi_call_id', callId).maybeSingle());
  if (seen) return `duplicate: ${seen.id}`; // Vapi retries; store each call once

  const assistant = await findAssistant(msg);
  if (!assistant) return 'ignored: unknown assistant';

  const lines = transcriptLines(msg);
  const startedAt = new Date(msg.startedAt ?? msg.call?.startedAt ?? Date.now());
  const phone = msg.call?.customer?.number ?? null;
  const data = msg.analysis?.structuredData ?? {};
  const name = typeof data.name === 'string' ? data.name.trim().slice(0, 120) : null;
  const contact = phone ?? (typeof data.phone === 'string' ? data.phone.trim().slice(0, 120) : null);

  const { data: conversation, error } = await adminClient
    .from('conversations')
    .insert({
      business_id: assistant.business_id,
      assistant_id: assistant.id,
      channel: 'voice',
      vapi_call_id: callId,
      visitor_name: name,
      visitor_contact: contact,
      notes: msg.analysis?.summary ?? msg.summary ?? null,
      started_at: startedAt.toISOString(),
      last_message_at: startedAt.toISOString(),
    })
    .select('id')
    .single();
  if (error?.code === '23505') return 'duplicate'; // two deliveries at once
  if (error) throw error;

  if (lines.length) {
    must(
      await adminClient.from('messages').insert(
        lines.map((l, i) => ({
          conversation_id: conversation.id,
          business_id: assistant.business_id,
          sender: l.sender,
          content: l.content,
          created_at: new Date(startedAt.getTime() + (l.seconds != null ? l.seconds * 1000 : i * 1000)).toISOString(),
        })),
      ),
    );
  }

  await logActivity(assistant.business_id, null, 'conversation.started', `New voice call${name ? ` from ${name}` : contact ? ` from ${contact}` : ''}`);
  if (contact) {
    await upsertConversationLead({ businessId: assistant.business_id, conversationId: conversation.id, name: name ?? 'Caller', contact });
  }
  return `stored ${conversation.id}: ${lines.length} lines${contact ? ', lead captured' : ''}`;
}
