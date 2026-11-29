import cron from 'node-cron';
import { adminClient } from '../config/supabase.js';
import { env } from '../config/env.js';
import { canTransition } from '../utils/leadStateMachine.js';
import { logActivity } from '../services/activity.service.js';

// D2 Fig. 14: "New → Lost: no follow up within window".
// A lead that is still New after LEAD_EXPIRY_DAYS (nobody contacted it, it was never
// booked) is marked Lost. Leads with a scheduled appointment are never expired.
// Runs on a schedule (LEAD_EXPIRY_CRON, hourly by default) and once at startup.

if (!canTransition('new', 'lost')) throw new Error('leadExpiry: new → lost must be allowed by the state machine');

const BATCH = 500;

// Returns { expired, byBusiness: { [businessId]: count } }.
// businessId limits the run to one business (used by tests and manual runs).
export async function expireStaleLeads({ now = new Date(), days = env.LEAD_EXPIRY_DAYS, businessId } = {}) {
  const cutoff = new Date(now.getTime() - days * 86_400_000).toISOString();

  let q = adminClient
    .from('leads')
    .select('id, business_id, appointments(id, status)')
    .eq('status', 'new')
    .lt('status_changed_at', cutoff)
    .limit(BATCH);
  if (businessId) q = q.eq('business_id', businessId);
  const { data: stale, error } = await q;
  if (error) throw error;

  const toExpire = stale.filter((l) => !(l.appointments ?? []).some((a) => a.status === 'scheduled'));
  if (!toExpire.length) return { expired: 0, byBusiness: {} };

  // status='new' again in the update: a lead someone contacted a moment ago is left alone.
  const { data: updated, error: upErr } = await adminClient
    .from('leads')
    .update({ status: 'lost' })
    .in('id', toExpire.map((l) => l.id))
    .eq('status', 'new')
    .select('id, business_id');
  if (upErr) throw upErr;

  const byBusiness = {};
  for (const l of updated) byBusiness[l.business_id] = (byBusiness[l.business_id] ?? 0) + 1;
  await Promise.all(
    Object.entries(byBusiness).map(([bid, n]) =>
      logActivity(bid, null, 'lead.expired', `${n} lead${n === 1 ? '' : 's'} marked Lost (no follow-up in ${days} days)`),
    ),
  );
  return { expired: updated.length, byBusiness };
}

async function runSafely() {
  try {
    const { expired } = await expireStaleLeads();
    if (expired) console.log(`[leadExpiry] ${expired} stale lead(s) marked Lost`);
  } catch (err) {
    console.error('[leadExpiry] failed:', err.message); // never crash the API
  }
}

// Called from server.js. Returns the cron task (tests/shutdown can .stop() it).
export function startLeadExpiryJob({ schedule = env.LEAD_EXPIRY_CRON, runNow = true } = {}) {
  if (!cron.validate(schedule)) throw new Error(`Invalid LEAD_EXPIRY_CRON "${schedule}"`);
  const task = cron.schedule(schedule, runSafely);
  if (runNow) runSafely();
  return task;
}
