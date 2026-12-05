import { describe, expect, it } from 'vitest';
import type { HomeData } from '@nextwatt/shared';
import { LocalDb } from '../src/data/local-db.ts';
import { MemoryKV } from '../src/lib/kv.ts';
import { planReminders } from '../src/lib/notify.ts';

const HOME: HomeData = {
  name: 'บ้าน', type: 'house', province: 'BKK', provider: 'MEA', tariffPlan: 'normal', meterClass: 'standard', meterReadDay: 20,
  target: null, alertPercent: 80, alertPercentEnabled: true, alertForecastEnabled: true, readingReminderDays: 7,
};

describe('meter-reading reminders', () => {
  it('schedules 09:00 Bangkok time N days after the last reading, only for homes that asked', async () => {
    const db = await new LocalDb(new MemoryKV(), 'guest', false).load();
    const h = await db.createHome(HOME);
    await db.createHome({ ...HOME, readingReminderDays: null });
    await db.upsert(h.id, 'reading', { readAt: '2026-12-01T20:15:00+07:00', value: 100, peak: null, offPeak: null, source: 'manual' });
    const plan = planReminders(db, Date.parse('2026-12-02T00:00:00Z'));
    expect(plan).toHaveLength(1);
    expect(plan[0].homeId).toBe(h.id);
    expect(plan[0].at.toISOString()).toBe('2026-12-08T02:00:00.000Z'); // 8 Dec 09:00 +07
  });

  it('a reminder already due moves to the next morning instead of the past', async () => {
    const db = await new LocalDb(new MemoryKV(), 'guest', false).load();
    const h = await db.createHome(HOME);
    await db.upsert(h.id, 'reading', { readAt: '2026-10-01T08:00:00+07:00', value: 1, peak: null, offPeak: null, source: 'manual' });
    const now = Date.parse('2026-12-05T05:00:00Z'); // 12:00 Bangkok
    expect(planReminders(db, now)[0].at.toISOString()).toBe('2026-12-06T02:00:00.000Z');
  });
});
