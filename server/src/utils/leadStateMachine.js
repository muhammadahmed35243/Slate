import { AppError } from './AppError.js';

// Lead lifecycle from D2 Figure 14 (Lead State Diagram):
//
//   [*] → New        conversation generates a lead
//   New → Contacted  a team member reaches out
//   New → Lost       no follow-up within the window (leadExpiry job)
//   Contacted → Won  appointment booked / sale made
//   Contacted → Lost visitor does not respond
//   Won, Lost        final
//
// Matches the lead_status enum in 001_schema.sql.

export const LEAD_STATUSES = ['new', 'contacted', 'won', 'lost'];

export const TRANSITIONS = Object.freeze({
  new: Object.freeze(['contacted', 'lost']),
  contacted: Object.freeze(['won', 'lost']),
  won: Object.freeze([]),
  lost: Object.freeze([]),
});

export const isFinal = (status) => TRANSITIONS[status]?.length === 0;

export const allowedNext = (status) => [...(TRANSITIONS[status] ?? [])];

export function canTransition(from, to) {
  return Boolean(TRANSITIONS[from]?.includes(to));
}

// Throws 409 INVALID_TRANSITION (with the allowed moves) for anything the diagram forbids.
// Setting the same status again is a no-op, not an error.
export function assertTransition(from, to) {
  if (!LEAD_STATUSES.includes(to)) throw AppError.badRequest(`Unknown lead status "${to}"`);
  if (from === to || canTransition(from, to)) return;
  throw new AppError(`A ${from} lead cannot be moved to ${to}`, 409, 'INVALID_TRANSITION', {
    from,
    to,
    allowed: allowedNext(from),
  });
}

// Shortest legal route from one status to another, e.g. new → won = ['contacted', 'won'].
// Used by system events: a visitor who books in the chat has been contacted (by the
// assistant) and won in one step. Returns null when the diagram has no route.
export function pathTo(from, to) {
  if (from === to) return [];
  const queue = [[from, []]];
  const seen = new Set([from]);
  while (queue.length) {
    const [state, path] = queue.shift();
    for (const next of TRANSITIONS[state] ?? []) {
      if (seen.has(next)) continue;
      const route = [...path, next];
      if (next === to) return route;
      seen.add(next);
      queue.push([next, route]);
    }
  }
  return null;
}
