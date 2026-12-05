import { describe, expect, it } from 'vitest';
import { merge3 } from '../src/data/merge.ts';

describe('merge3', () => {
  const base = { name: 'แอร์', watts: 1000, hours: 8 };
  it('keeps edits to different fields from both sides', () => {
    const m = merge3(base, { ...base, hours: 10 }, { ...base, watts: 1200 });
    expect(m.merged).toEqual({ name: 'แอร์', watts: 1200, hours: 10 });
    expect(m.conflicts).toEqual([]);
    expect(m.needsPush).toBe(true);
  });
  it('the server value wins a true conflict, and the field is reported', () => {
    const m = merge3(base, { ...base, hours: 10 }, { ...base, hours: 4 });
    expect(m.merged.hours).toBe(4);
    expect(m.conflicts).toEqual(['hours']);
    expect(m.needsPush).toBe(false);
  });
  it('identical edits are not a conflict', () => {
    const m = merge3(base, { ...base, hours: 6 }, { ...base, hours: 6 });
    expect(m.conflicts).toEqual([]);
    expect(m.needsPush).toBe(false);
  });
  it('without a common base the server copy is kept', () => {
    const m = merge3(null, { a: 1 }, { a: 2 });
    expect(m.merged).toEqual({ a: 2 });
    expect(m.conflicts).toEqual(['a']);
  });
});
