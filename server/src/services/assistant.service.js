import { adminClient } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { uploadPublicImage, removePublicImage } from '../utils/storage.js';
import { logActivity } from './activity.service.js';
import { loadAssistantContext, buildSystemPrompt, greetingFor } from './prompt.service.js';
import { chatCompletion } from '../integrations/openai.js';

// All queries are pinned to businessId, which loadBusiness already verified.

const FIELDS = 'id, name, tone, greeting_message, avatar_url, is_active, created_at, updated_at';
const DETAIL = `${FIELDS}, faqs:assistant_faqs(faq:faqs(id, question, answer)), services:assistant_services(service:services(id, name, price, duration_minutes))`;

// Assistants allowed per plan (Billing mockup). Soban's planLimits middleware
// (KAN-40) will centralise this; until then the rule lives here.
const ASSISTANT_LIMIT = { free: 1, starter: 1, growth: 1, pro: 3 };

const shape = (a) => ({
  ...a,
  faqs: a.faqs?.map((l) => l.faq).filter(Boolean) ?? [],
  services: a.services?.map((l) => l.service).filter(Boolean) ?? [],
});

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

export async function listAssistants(businessId) {
  const data = must(
    await adminClient
      .from('assistants')
      .select(`${FIELDS}, assistant_faqs(count), assistant_services(count)`)
      .eq('business_id', businessId)
      .order('created_at'),
  );
  return data.map(({ assistant_faqs, assistant_services, ...a }) => ({
    ...a,
    faq_count: assistant_faqs?.[0]?.count ?? 0,
    service_count: assistant_services?.[0]?.count ?? 0,
  }));
}

export async function getAssistant(businessId, assistantId) {
  const data = must(
    await adminClient.from('assistants').select(DETAIL).eq('business_id', businessId).eq('id', assistantId).maybeSingle(),
  );
  if (!data) throw AppError.notFound('Assistant not found');
  return shape(data);
}

async function checkAssistantLimit(businessId) {
  const [sub, existing] = await Promise.all([
    adminClient.from('subscriptions').select('plan_name').eq('business_id', businessId).maybeSingle().then(must),
    adminClient
      .from('assistants')
      .select('id', { count: 'exact', head: true })
      .eq('business_id', businessId)
      .then(({ count, error }) => {
        if (error) throw error;
        return count;
      }),
  ]);
  const plan = sub?.plan_name ?? 'free';
  const limit = ASSISTANT_LIMIT[plan] ?? 1;
  if (existing >= limit) {
    throw new AppError(
      `Your ${plan} plan allows ${limit} assistant${limit > 1 ? 's' : ''}. Upgrade to add more.`,
      403,
      'PLAN_LIMIT',
      { limit, used: existing, plan },
    );
  }
}

export async function createAssistant(businessId, input, actorId) {
  await checkAssistantLimit(businessId);
  const data = must(
    await adminClient
      .from('assistants')
      .insert({ ...input, business_id: businessId })
      .select(FIELDS)
      .single(),
  );
  await logActivity(businessId, actorId, 'assistant.created', `Assistant "${data.name}" created`);
  return { ...data, faqs: [], services: [] };
}

export async function updateAssistant(businessId, assistantId, changes) {
  const data = must(
    await adminClient
      .from('assistants')
      .update(changes)
      .eq('business_id', businessId)
      .eq('id', assistantId)
      .select('id')
      .maybeSingle(),
  );
  if (!data) throw AppError.notFound('Assistant not found');
  return getAssistant(businessId, assistantId);
}

export async function deleteAssistant(businessId, assistantId, actorId) {
  const data = must(
    await adminClient
      .from('assistants')
      .delete()
      .eq('business_id', businessId)
      .eq('id', assistantId)
      .select('name, avatar_url')
      .maybeSingle(),
  );
  if (!data) throw AppError.notFound('Assistant not found');
  await removePublicImage('avatars', data.avatar_url).catch(() => {});
  await logActivity(businessId, actorId, 'assistant.deleted', `Assistant "${data.name}" deleted`);
}

// Every id must belong to this business, so you can't link another business's FAQ.
async function assertOwned(table, businessId, ids) {
  if (!ids.length) return;
  const rows = must(await adminClient.from(table).select('id').eq('business_id', businessId).in('id', ids));
  if (rows.length !== new Set(ids).size) {
    throw AppError.badRequest(`Some ${table} don't exist in this business`);
  }
}

async function replaceLinks(table, column, assistantId, ids) {
  must(await adminClient.from(table).delete().eq('assistant_id', assistantId));
  const unique = [...new Set(ids)];
  if (unique.length) {
    must(await adminClient.from(table).insert(unique.map((id) => ({ assistant_id: assistantId, [column]: id }))));
  }
}

export async function setLinks(businessId, assistantId, { faqIds, serviceIds }) {
  await getAssistant(businessId, assistantId); // 404 if not in this business
  await Promise.all([
    faqIds && assertOwned('faqs', businessId, faqIds),
    serviceIds && assertOwned('services', businessId, serviceIds),
  ]);
  if (faqIds) await replaceLinks('assistant_faqs', 'faq_id', assistantId, faqIds);
  if (serviceIds) await replaceLinks('assistant_services', 'service_id', assistantId, serviceIds);
  return getAssistant(businessId, assistantId);
}

export async function setAvatar(businessId, assistantId, file) {
  const current = await getAssistant(businessId, assistantId);
  const { url } = await uploadPublicImage('avatars', `assistants/${businessId}/${assistantId}`, file);
  must(await adminClient.from('assistants').update({ avatar_url: url }).eq('id', assistantId).eq('business_id', businessId));
  await removePublicImage('avatars', current.avatar_url).catch(() => {});
  return getAssistant(businessId, assistantId);
}

// Live preview for the Assistant Builder (KAN-24): same prompt as the real widget,
// but nothing is stored (no conversation, no lead, no usage counted).
export async function previewAssistant(businessId, assistantId, { message, history, draft }) {
  const ctx = await loadAssistantContext(businessId, assistantId);
  const assistant = { ...ctx.assistant, ...draft };
  const system = buildSystemPrompt({ business: ctx.business, assistant });

  const { message: reply, ms, model } = await chatCompletion({
    messages: [{ role: 'system', content: system }, ...history, { role: 'user', content: message }],
  });

  return {
    reply: reply.content?.trim() || "Sorry, I didn't catch that. Could you rephrase?",
    greeting: greetingFor(assistant, ctx.business),
    response_ms: ms,
    model,
  };
}
