import {
  LEAD_STATUSES,
  TRANSITIONS,
  canTransition,
  assertTransition,
  allowedNext,
  isFinal,
  pathTo,
} from '../../src/utils/leadStateMachine.js';

// D2 Figure 14: New → Contacted | Lost, Contacted → Won | Lost, Won and Lost are final.

describe('lead state machine (D2 Fig. 14)', () => {
  test('statuses match the lead_status enum', () => {
    expect(LEAD_STATUSES).toEqual(['new', 'contacted', 'won', 'lost']);
    expect(Object.keys(TRANSITIONS).sort()).toEqual([...LEAD_STATUSES].sort());
  });

  test.each([
    ['new', 'contacted'],
    ['new', 'lost'],
    ['contacted', 'won'],
    ['contacted', 'lost'],
  ])('%s → %s is allowed', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
    expect(() => assertTransition(from, to)).not.toThrow();
  });

  test.each([
    ['new', 'won'],
    ['contacted', 'new'],
    ['won', 'lost'],
    ['won', 'new'],
    ['lost', 'contacted'],
    ['lost', 'won'],
  ])('%s → %s is rejected with 409 and the allowed moves', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
    try {
      assertTransition(from, to);
      throw new Error('should have thrown');
    } catch (err) {
      expect(err).toMatchObject({ status: 409, code: 'INVALID_TRANSITION', details: { from, to, allowed: allowedNext(from) } });
    }
  });

  test('same status again is a no-op, an unknown status is 400', () => {
    expect(() => assertTransition('contacted', 'contacted')).not.toThrow();
    expect(() => assertTransition('new', 'archived')).toThrow(expect.objectContaining({ status: 400 }));
  });

  test('won and lost are final', () => {
    expect(isFinal('won')).toBe(true);
    expect(isFinal('lost')).toBe(true);
    expect(isFinal('new')).toBe(false);
    expect(allowedNext('won')).toEqual([]);
  });

  test('the transition table cannot be changed at runtime', () => {
    expect(() => TRANSITIONS.new.push('won')).toThrow();
    expect(canTransition('new', 'won')).toBe(false);
  });

  test('pathTo finds the legal route used by system events', () => {
    expect(pathTo('new', 'won')).toEqual(['contacted', 'won']); // booked in the chat
    expect(pathTo('contacted', 'won')).toEqual(['won']);
    expect(pathTo('new', 'new')).toEqual([]);
    expect(pathTo('lost', 'won')).toBeNull();
    expect(pathTo('won', 'lost')).toBeNull();
  });
});
