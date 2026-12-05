import { describe, expect, it } from 'vitest';
import { addDays, billingCycleFor, diffDays, toLocalDate } from '../src/index.ts';

describe('dates', () => {
  it('uses Bangkok time for the calendar date', () => {
    expect(toLocalDate('2026-12-05T18:30:00Z')).toBe('2026-12-06');
    expect(toLocalDate('2026-12-05T16:59:00Z')).toBe('2026-12-05');
  });
  it('billing cycle runs from the read day to the next month read day', () => {
    expect(billingCycleFor('2026-12-05', 20)).toEqual({ start: '2026-11-20', end: '2026-12-20', days: 30 });
    expect(billingCycleFor('2026-12-20', 20)).toEqual({ start: '2026-12-20', end: '2027-01-20', days: 31 });
  });
  it('clamps day 31 to short months', () => {
    expect(billingCycleFor('2027-02-28', 31)).toEqual({ start: '2027-02-28', end: '2027-03-31', days: 31 });
    expect(billingCycleFor('2027-02-27', 31)).toEqual({ start: '2027-01-31', end: '2027-02-28', days: 28 });
  });
  it('previous cycles via offset', () => {
    expect(billingCycleFor('2026-12-05', 20, -1).start).toBe('2026-10-20');
  });
  it('addDays / diffDays round-trip', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(diffDays('2026-02-01', '2026-03-01')).toBe(28);
  });
});
