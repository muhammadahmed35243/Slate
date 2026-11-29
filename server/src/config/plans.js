import { env } from './env.js';

// Plans from the Billing mockup (PLAN.md §3). The single source of truth for prices,
// limits and Stripe price ids. `null` limit = unlimited.
//
//   Plan     Price  Conversations/month  Assistants  Team seats
//   free     $0     50                   1           2
//   starter  $19    150                  1           2
//   growth   $49    500                  1           5
//   pro      $99    unlimited            3           unlimited

export const PLAN_ORDER = ['free', 'starter', 'growth', 'pro'];
export const LIMIT_KEYS = ['conversations', 'assistants', 'seats'];

const PLANS = Object.freeze({
  free: { name: 'free', label: 'Free', priceMonthly: 0, limits: { conversations: 50, assistants: 1, seats: 2 } },
  starter: { name: 'starter', label: 'Starter', priceMonthly: 19, limits: { conversations: 150, assistants: 1, seats: 2 } },
  growth: { name: 'growth', label: 'Growth', priceMonthly: 49, limits: { conversations: 500, assistants: 1, seats: 5 } },
  pro: { name: 'pro', label: 'Pro', priceMonthly: 99, limits: { conversations: null, assistants: 3, seats: null } },
});

// Stripe price ids come from env (scripts/stripe-setup.js creates them in test mode).
const priceIds = () => ({
  starter: env.STRIPE_PRICE_STARTER || null,
  growth: env.STRIPE_PRICE_GROWTH || null,
  pro: env.STRIPE_PRICE_PRO || null,
});

export const isPlan = (name) => PLAN_ORDER.includes(name);

export function getPlan(name) {
  const plan = PLANS[name] ?? PLANS.free;
  return { ...plan, limits: { ...plan.limits }, stripePriceId: priceIds()[plan.name] ?? null };
}

export const listPlans = () => PLAN_ORDER.map(getPlan);

// Limit for one of 'conversations' | 'assistants' | 'seats'. Returns Infinity for unlimited.
export function limitFor(planName, key) {
  if (!LIMIT_KEYS.includes(key)) throw new Error(`Unknown plan limit "${key}"`);
  const value = getPlan(planName).limits[key];
  return value === null ? Infinity : value;
}

// Stripe webhook → which plan did they buy?
export function planForPriceId(priceId) {
  if (!priceId) return null;
  const hit = Object.entries(priceIds()).find(([, id]) => id === priceId);
  return hit ? hit[0] : null;
}

export const isUpgrade = (from, to) => PLAN_ORDER.indexOf(to) > PLAN_ORDER.indexOf(from);

// Downgrade rule (PLAN.md): blocked while the business uses more than the new plan allows.
// usage: { assistants, seats } → list of { key, used, limit } that would be exceeded.
export function downgradeBlockers(toPlan, usage) {
  return ['assistants', 'seats']
    .map((key) => ({ key, used: usage[key] ?? 0, limit: limitFor(toPlan, key) }))
    .filter(({ used, limit }) => used > limit);
}
