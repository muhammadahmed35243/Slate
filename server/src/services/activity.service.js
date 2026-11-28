import { adminClient } from '../config/supabase.js';

// Activity feed ("Recent activity" on the Overview dashboard).
// Every module calls logActivity after a meaningful change, e.g.
//   logActivity(bid, req.user.id, 'lead.won', 'Lead "Ali Khan" marked Won')
// Logging never breaks the main request: failures are only printed.

export async function logActivity(businessId, actorId, type, summary) {
  const { error } = await adminClient
    .from('activity_log')
    .insert({ business_id: businessId, actor_id: actorId ?? null, type, summary });
  if (error) console.error('activity log failed:', error.message);
}

export async function listActivity(businessId, limit = 10) {
  const { data, error } = await adminClient
    .from('activity_log')
    .select('id, type, summary, created_at, actor:profiles(id, full_name, avatar_url)')
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data;
}
