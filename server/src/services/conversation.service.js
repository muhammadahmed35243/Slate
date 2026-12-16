import { adminClient } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { removeAttachments, withAttachmentUrls } from '../utils/storage.js';
import { logActivity } from './activity.service.js';
import { canTransition } from '../utils/leadStateMachine.js';

// Conversations inbox (mockup 06). All queries are pinned to businessId,
// which loadBusiness already verified for the logged-in member.

const LIST_FIELDS =
  'id, visitor_name, visitor_contact, channel, status, started_at, last_message_at, assistant:assistants(id, name)';
const DETAIL_FIELDS =
  'id, visitor_name, visitor_contact, channel, status, notes, started_at, last_message_at, assistant:assistants(id, name, avatar_url)';
const MESSAGE_FIELDS = 'id, sender, content, attachment_path, response_ms, created_at, staff:profiles(id, full_name, avatar_url)';
const PREVIEW_LENGTH = 120;

const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

// PostgREST filter syntax uses , ( ) and * so strip them from user search text.
const safeSearch = (s) => s.replace(/[,()*%\\]/g, ' ').trim();

// Conversations whose messages contain the term (capped, newest first).
async function idsByMessageText(businessId, term) {
  const rows = must(
    await adminClient
      .from('messages')
      .select('conversation_id')
      .eq('business_id', businessId)
      .ilike('content', `%${term}%`)
      .order('created_at', { ascending: false })
      .limit(500),
  );
  return [...new Set(rows.map((r) => r.conversation_id))];
}

// Last message of each conversation, for the inbox preview line.
async function lastMessages(businessId, conversationIds) {
  if (!conversationIds.length) return new Map();
  const rows = must(
    await adminClient
      .from('messages')
      .select('conversation_id, sender, content, created_at')
      .eq('business_id', businessId)
      .in('conversation_id', conversationIds)
      .order('created_at', { ascending: false })
      .limit(conversationIds.length * 20),
  );
  const last = new Map();
  for (const m of rows) {
    if (!last.has(m.conversation_id)) {
      last.set(m.conversation_id, {
        sender: m.sender,
        content: m.content.length > PREVIEW_LENGTH ? `${m.content.slice(0, PREVIEW_LENGTH)}…` : m.content,
        created_at: m.created_at,
      });
    }
  }
  return last;
}

// GET /businesses/:bid/conversations?channel&status&from&to&search&limit&offset
export async function listConversations(businessId, { channel, status, from, to, search, limit, offset }) {
  let q = adminClient
    .from('conversations')
    .select(LIST_FIELDS, { count: 'exact' })
    .eq('business_id', businessId)
    .order('last_message_at', { ascending: false })
    .range(offset, offset + limit - 1);
  if (channel) q = q.eq('channel', channel);
  if (status) q = q.eq('status', status);
  if (from) q = q.gte('started_at', new Date(from).toISOString());
  if (to) q = q.lt('started_at', new Date(to).toISOString());

  const term = search && safeSearch(search);
  if (term) {
    const ids = await idsByMessageText(businessId, term);
    const clauses = [`visitor_name.ilike.*${term}*`, `visitor_contact.ilike.*${term}*`];
    if (ids.length) clauses.push(`id.in.(${ids.join(',')})`);
    q = q.or(clauses.join(','));
  }

  const { data, error, count } = await q;
  if (error) throw error;
  const previews = await lastMessages(businessId, data.map((c) => c.id));
  return {
    items: data.map((c) => ({ ...c, last_message: previews.get(c.id) ?? null })),
    total: count ?? 0,
    limit,
    offset,
  };
}

// GET /businesses/:bid/conversations/:cid  → conversation + full thread + its lead
export async function getConversation(businessId, conversationId) {
  const conversation = must(
    await adminClient
      .from('conversations')
      .select(DETAIL_FIELDS)
      .eq('business_id', businessId)
      .eq('id', conversationId)
      .maybeSingle(),
  );
  if (!conversation) throw AppError.notFound('Conversation not found');

  const [messages, lead] = await Promise.all([
    adminClient.from('messages').select(MESSAGE_FIELDS).eq('conversation_id', conversationId).order('created_at').limit(1000).then(must),
    adminClient
      .from('leads')
      .select('id, name, contact, status, service:services(id, name)')
      .eq('business_id', businessId)
      .eq('conversation_id', conversationId)
      .maybeSingle()
      .then(must),
  ]);
  return { ...conversation, messages: await withAttachmentUrls(messages), lead };
}

// PATCH /businesses/:bid/conversations/:cid  { status?, notes? }
export async function updateConversation(businessId, conversationId, changes, actorId) {
  const before = must(
    await adminClient.from('conversations').select('status, visitor_name').eq('business_id', businessId).eq('id', conversationId).maybeSingle(),
  );
  if (!before) throw AppError.notFound('Conversation not found');

  must(await adminClient.from('conversations').update(changes).eq('business_id', businessId).eq('id', conversationId));

  if (changes.status && changes.status !== before.status) {
    const who = before.visitor_name ? ` with ${before.visitor_name}` : '';
    await logActivity(businessId, actorId, `conversation.${changes.status === 'resolved' ? 'resolved' : 'reopened'}`, `Conversation${who} ${changes.status === 'resolved' ? 'resolved' : 'reopened'}`);
  }
  return getConversation(businessId, conversationId);
}

// DELETE /businesses/:bid/conversations/:cid  (messages cascade; a linked lead stays, unlinked)
export async function deleteConversation(businessId, conversationId, actorId) {
  const photos = must(
    await adminClient
      .from('messages')
      .select('attachment_path')
      .eq('business_id', businessId)
      .eq('conversation_id', conversationId)
      .not('attachment_path', 'is', null),
  );
  const deleted = must(
    await adminClient
      .from('conversations')
      .delete()
      .eq('business_id', businessId)
      .eq('id', conversationId)
      .select('id, visitor_name')
      .maybeSingle(),
  );
  if (!deleted) throw AppError.notFound('Conversation not found');
  await removeAttachments(photos.map((m) => m.attachment_path));
  await logActivity(businessId, actorId, 'conversation.deleted', `Conversation${deleted.visitor_name ? ` with ${deleted.visitor_name}` : ''} deleted`);
}

// POST /businesses/:bid/conversations/:cid/messages  { content }  (KAN-30)
// A team member answers the visitor. The widget picks it up by polling
// GET /public/:widgetKey/conversations/:cid/messages?after=…
// Replying counts as "team member reaches out" (D2 Fig. 14): a New lead becomes Contacted.
export async function replyAsStaff(businessId, conversationId, content, staffUserId) {
  const conversation = must(
    await adminClient
      .from('conversations')
      .select('id, channel, visitor_name')
      .eq('business_id', businessId)
      .eq('id', conversationId)
      .maybeSingle(),
  );
  if (!conversation) throw AppError.notFound('Conversation not found');
  if (conversation.channel !== 'chat') {
    throw new AppError('Voice calls are transcripts only and cannot be replied to', 409, 'CHANNEL_NOT_SUPPORTED');
  }

  const message = must(
    await adminClient
      .from('messages')
      .insert({ conversation_id: conversationId, business_id: businessId, sender: 'staff', staff_user_id: staffUserId, content })
      .select(MESSAGE_FIELDS)
      .single(),
  );

  const lead = must(
    await adminClient.from('leads').select('id, status').eq('business_id', businessId).eq('conversation_id', conversationId).maybeSingle(),
  );
  if (lead && canTransition(lead.status, 'contacted')) {
    must(await adminClient.from('leads').update({ status: 'contacted' }).eq('id', lead.id).eq('status', lead.status));
  }

  await logActivity(businessId, staffUserId, 'conversation.replied', `Replied to ${conversation.visitor_name ?? 'a visitor'}`);
  return (await withAttachmentUrls([message]))[0];
}
