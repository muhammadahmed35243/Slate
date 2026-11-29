import { adminClient } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { assertTransition } from '../utils/leadStateMachine.js';
import { logActivity } from './activity.service.js';

// Leads pipeline (mockup 07, kanban). Status changes follow D2 Fig. 14 through
// utils/leadStateMachine.js. All queries are pinned to the member's business.

const FIELDS =
  'id, name, contact, status, notes, created_at, status_changed_at, conversation_id, service:services(id, name, price, duration_minutes)';
const STATUS_LABEL = { new: 'New', contacted: 'Contacted', won: 'Won', lost: 'Lost' };

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

const safeSearch = (s) => s.replace(/[,()*%\\]/g, ' ').trim();

async function assertBelongs(table, businessId, id, label) {
  if (!id) return;
  const row = must(await adminClient.from(table).select('id').eq('business_id', businessId).eq('id', id).maybeSingle());
  if (!row) throw AppError.badRequest(`${label} does not belong to this business`);
}

// GET /businesses/:bid/leads?status=new,contacted&search=&limit=
export async function listLeads(businessId, { status, search, limit }) {
  let q = adminClient
    .from('leads')
    .select(FIELDS)
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (status?.length) q = q.in('status', status);
  const term = search && safeSearch(search);
  if (term) q = q.or(`name.ilike.*${term}*,contact.ilike.*${term}*`);
  return must(await q);
}

// GET /businesses/:bid/leads/:lid → lead + its conversation summary + appointments
export async function getLead(businessId, leadId) {
  const lead = must(await adminClient.from('leads').select(FIELDS).eq('business_id', businessId).eq('id', leadId).maybeSingle());
  if (!lead) throw AppError.notFound('Lead not found');

  const [conversation, appointments] = await Promise.all([
    lead.conversation_id
      ? adminClient.from('conversations').select('id, channel, status, started_at, last_message_at').eq('id', lead.conversation_id).maybeSingle().then(must)
      : null,
    adminClient
      .from('appointments')
      .select('id, scheduled_at, status, service:services(id, name)')
      .eq('business_id', businessId)
      .eq('lead_id', leadId)
      .order('scheduled_at')
      .then(must),
  ]);
  return { ...lead, conversation, appointments };
}

// POST /businesses/:bid/leads  (manual lead; always starts as New)
export async function createLead(businessId, body, actorId) {
  await assertBelongs('services', businessId, body.service_id, 'Service');
  await assertBelongs('conversations', businessId, body.conversation_id, 'Conversation');

  const { data, error } = await adminClient
    .from('leads')
    .insert({ ...body, business_id: businessId, status: 'new' })
    .select('id')
    .single();
  if (error?.code === '23505') throw new AppError('This conversation already has a lead', 409, 'LEAD_EXISTS');
  if (error) throw error;

  await logActivity(businessId, actorId, 'lead.created', `New lead "${body.name}" added`);
  return getLead(businessId, data.id);
}

// PATCH /businesses/:bid/leads/:lid  { status?, notes?, name?, contact?, service_id? }
export async function updateLead(businessId, leadId, changes, actorId) {
  const current = must(await adminClient.from('leads').select('id, name, status').eq('business_id', businessId).eq('id', leadId).maybeSingle());
  if (!current) throw AppError.notFound('Lead not found');
  if (changes.status) assertTransition(current.status, changes.status);
  await assertBelongs('services', businessId, changes.service_id, 'Service');

  // Guard on the status we validated against, so two people moving the same card
  // at once cannot skip a step.
  const updated = must(
    await adminClient
      .from('leads')
      .update(changes)
      .eq('business_id', businessId)
      .eq('id', leadId)
      .eq('status', current.status)
      .select('id')
      .maybeSingle(),
  );
  if (!updated) throw new AppError('This lead was just changed by someone else. Refresh and try again.', 409, 'STALE_LEAD');

  if (changes.status && changes.status !== current.status) {
    const name = changes.name ?? current.name;
    await logActivity(businessId, actorId, `lead.${changes.status}`, `Lead "${name}" marked ${STATUS_LABEL[changes.status]}`);
  }
  return getLead(businessId, leadId);
}

// DELETE /businesses/:bid/leads/:lid  (appointments stay, their lead_id becomes null)
export async function deleteLead(businessId, leadId, actorId) {
  const deleted = must(
    await adminClient.from('leads').delete().eq('business_id', businessId).eq('id', leadId).select('id, name').maybeSingle(),
  );
  if (!deleted) throw AppError.notFound('Lead not found');
  await logActivity(businessId, actorId, 'lead.deleted', `Lead "${deleted.name}" deleted`);
}

// Used by the chat tools (KAN-25): one lead per conversation, created once and then kept
// up to date with the visitor's details. Also copies them onto the conversation.
export async function upsertConversationLead({ businessId, conversationId, name, contact, serviceId }) {
  const existing = must(
    await adminClient.from('leads').select('id, status').eq('business_id', businessId).eq('conversation_id', conversationId).maybeSingle(),
  );
  const fields = { name, contact, ...(serviceId && { service_id: serviceId }) };

  await adminClient.from('conversations').update({ visitor_name: name, visitor_contact: contact }).eq('id', conversationId).eq('business_id', businessId);

  if (existing) {
    const lead = must(await adminClient.from('leads').update(fields).eq('id', existing.id).select('id, status').single());
    return { lead, created: false };
  }
  const lead = must(
    await adminClient.from('leads').insert({ business_id: businessId, conversation_id: conversationId, ...fields }).select('id, status').single(),
  );
  await logActivity(businessId, null, 'lead.created', `New lead "${name}" from chat`);
  return { lead, created: true };
}
