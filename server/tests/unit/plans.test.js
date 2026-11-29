import { getPlan, listPlans, limitFor, planForPriceId, isUpgrade, downgradeBlockers, isPlan, PLAN_ORDER } from '../../src/config/plans.js';

describe('plans (Billing mockup)', () => {
  test('prices and limits match the mockup', () => {
    expect(listPlans().map((p) => [p.name, p.priceMonthly, p.limits])).toEqual([
      ['free', 0, { conversations: 50, assistants: 1, seats: 2 }],
      ['starter', 19, { conversations: 150, assistants: 1, seats: 2 }],
      ['growth', 49, { conversations: 500, assistants: 1, seats: 5 }],
      ['pro', 99, { conversations: null, assistants: 3, seats: null }],
    ]);
  });

  test('limitFor turns unlimited into Infinity; unknown plans fall back to free', () => {
    expect(limitFor('pro', 'conversations')).toBe(Infinity);
    expect(limitFor('pro', 'assistants')).toBe(3);
    expect(limitFor('growth', 'seats')).toBe(5);
    expect(limitFor('mystery', 'conversations')).toBe(50);
    expect(() => limitFor('pro', 'storage')).toThrow(/Unknown plan limit/);
    expect(isPlan('pro')).toBe(true);
    expect(isPlan('enterprise')).toBe(false);
  });

  test('getPlan returns copies (callers cannot change the table)', () => {
    getPlan('free').limits.conversations = 9999;
    expect(limitFor('free', 'conversations')).toBe(50);
  });

  test('price id ↔ plan round trip; free has no price', () => {
    expect(getPlan('free').stripePriceId).toBeNull();
    for (const plan of ['starter', 'growth', 'pro']) {
      const id = getPlan(plan).stripePriceId;
      if (id) expect(planForPriceId(id)).toBe(plan); // set once scripts/stripe-setup.js ran
    }
    expect(planForPriceId('price_unknown')).toBeNull();
    expect(planForPriceId(undefined)).toBeNull();
  });

  test('upgrade order and downgrade blockers', () => {
    expect(PLAN_ORDER).toEqual(['free', 'starter', 'growth', 'pro']);
    expect(isUpgrade('free', 'growth')).toBe(true);
    expect(isUpgrade('pro', 'starter')).toBe(false);
    expect(downgradeBlockers('starter', { assistants: 3, seats: 4 })).toEqual([
      { key: 'assistants', used: 3, limit: 1 },
      { key: 'seats', used: 4, limit: 2 },
    ]);
    expect(downgradeBlockers('growth', { assistants: 1, seats: 5 })).toEqual([]);
    expect(downgradeBlockers('pro', { assistants: 3, seats: 40 })).toEqual([]);
  });
});
