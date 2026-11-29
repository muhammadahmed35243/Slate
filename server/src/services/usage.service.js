import { adminClient } from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';
import { getPlan, limitFor, LIMIT_KEYS } from '../config/plans.js';

// Plan usage per business: what counts against each limit in config/plans.js.
//   conversations: started this calendar month (UTC)
//   assistants:    all assistants of the business
//   seats:         team members, active AND pending invites (the owner counts)

const count = async (query) => {
  const { count: n, error } = await query;
  if (error) throw error;
  return n ?? 0;
};

export const monthStart = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

export async function getPlanName(businessId) {
  const { data, error } = await adminClient.from('subscriptions').select('plan_name').eq('business_id', businessId).maybeSingle();
  if (error) throw error;
  return data?.plan_name ?? 'free';
}

export function countUsage(businessId, key) {
  const head = { count: 'exact', head: true };
  switch (key) {
    case 'conversations':
      return count(adminClient.from('conversations').select('id', head).eq('business_id', businessId).gte('started_at', monthStart().toISOString()));
    case 'assistants':
      return count(adminClient.from('assistants').select('id', head).eq('business_id', businessId));
    case 'seats':
      return count(adminClient.from('business_members').select('id', head).eq('business_id', businessId));
    default:
      throw new Error(`Unknown plan limit "${key}"`);
  }
}

// For the Billing page: { plan, period_start, usage: { key: { used, limit } } }; limit null = unlimited.
export async function getUsage(businessId) {
  const plan = await getPlanName(businessId);
  const used = await Promise.all(LIMIT_KEYS.map((k) => countUsage(businessId, k)));
  const usage = Object.fromEntries(LIMIT_KEYS.map((k, i) => [k, { used: used[i], limit: getPlan(plan).limits[k] }]));
  return { plan, period_start: monthStart().toISOString(), usage };
}

const MESSAGES = {
  // A website visitor sees this one, so it doesn't talk about plans.
  conversations: () => 'This chat is temporarily unavailable. Please call the business directly.',
  assistants: (plan, limit) => `Your ${plan} plan allows ${limit} assistant${limit === 1 ? '' : 's'}. Upgrade to add more.`,
  seats: (plan, limit) => `Your ${plan} plan allows ${limit} team seat${limit === 1 ? '' : 's'}. Upgrade to invite more.`,
};

// Throws 403 PLAN_LIMIT { limit, used, plan } when one more would exceed the plan.
export async function assertWithinLimit(businessId, key) {
  const plan = await getPlanName(businessId);
  const limit = limitFor(plan, key);
  if (limit === Infinity) return;
  const used = await countUsage(businessId, key);
  if (used >= limit) throw new AppError(MESSAGES[key](plan, limit), 403, 'PLAN_LIMIT', { limit, used, plan, resource: key });
}
