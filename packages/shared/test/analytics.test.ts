import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PREFS,
  SEED_TARIFF_BUNDLE as B,
  applianceShares,
  cycleSeries,
  dailyEnergy,
  dailySeries,
  deriveAlerts,
  deriveTips,
  hasEnoughForInsights,
  lastBillComparison,
  predictCycle,
  readingIntervals,
  readingPoints,
  yearOverYear,
  type ApplianceData,
  type BillData,
  type HomeData,
  type HomeInputs,
  type ReadingData,
  type Rec,
} from '../src/index.ts';

const home: HomeData = {
  name: 'บ้านทดสอบ',
  type: 'house',
  province: 'BKK',
  provider: 'MEA',
  tariffPlan: 'normal',
  meterClass: 'standard',
  meterReadDay: 20,
  target: 1200,
  alertPercent: 80,
  alertPercentEnabled: true,
  alertForecastEnabled: true,
  readingReminderDays: 7,
};

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const appliance = (p: Partial<ApplianceData>): Rec<ApplianceData> => ({
  id: id(),
  data: {
    name: 'แอร์ห้องนอน',
    kind: 'ac',
    sizeId: '12000',
    watts: 1000,
    quantity: 1,
    roomId: null,
    hoursPerDay: 10,
    weekendHours: null,
    standbyEnabled: false,
    standbyWatts: 0,
    usagePeriod: 'night',
    ...p,
  },
});
const reading = (readAt: string, value: number, source: 'manual' | 'bill' = 'manual'): Rec<ReadingData> => ({
  id: id(),
  data: { readAt, value, peak: null, offPeak: null, source },
});
const bill = (periodStart: string, periodEnd: string, kwh: number, amount: number): Rec<BillData> => ({
  id: id(),
  data: { periodStart, periodEnd, kwh, amount, meterReading: null, peakKwh: null, offPeakKwh: null, ftSatang: null, vatAmount: null },
});

const NOW = '2026-12-05T05:00:00Z'; // 12:00 Bangkok, cycle 20 Nov – 20 Dec (30 days)

describe('appliance energy', () => {
  it('W × h × qty / 1000 per day, with standby for the off hours', () => {
    const e = dailyEnergy({ watts: 100, quantity: 2, hoursPerDay: 5, weekendHours: null, standbyEnabled: true, standbyWatts: 1, usagePeriod: 'both' });
    expect(e.activeKwh).toBeCloseTo(1.0, 6);
    expect(e.standbyKwh).toBeCloseTo((19 * 1 * 2) / 1000, 6);
  });
  it('weekend hours are averaged across the week', () => {
    const e = dailyEnergy({ watts: 1000, quantity: 1, hoursPerDay: 2, weekendHours: 9, standbyEnabled: false, standbyWatts: 0, usagePeriod: 'night' });
    expect(e.kwh).toBeCloseTo((5 * 2 + 2 * 9) / 7, 6);
    expect(e.peakKwh).toBe(0);
  });
  it('daytime use counts as On-Peak on weekdays only', () => {
    const e = dailyEnergy({ watts: 1000, quantity: 1, hoursPerDay: 7, weekendHours: null, standbyEnabled: false, standbyWatts: 0, usagePeriod: 'day' });
    expect(e.peakKwh).toBeCloseTo((5 * 7) / 7, 6);
  });
});

describe('prediction', () => {
  it('returns no prediction with no appliances and no readings', () => {
    const p = predictCycle({ home, appliances: [], readings: [], bills: [] }, B, NOW);
    expect(p.source).toBe('none');
    expect(p.bill).toBeNull();
  });

  it('falls back to the appliance estimate and prices it', () => {
    const inputs: HomeInputs = { home, appliances: [appliance({})], readings: [], bills: [] };
    const p = predictCycle(inputs, B, NOW);
    expect(p.source).toBe('appliances');
    expect(p.cycle).toEqual({ start: '2026-11-20', end: '2026-12-20', days: 30 });
    expect(p.projectedKwh).toBeCloseTo(300, 6); // 10 kWh/day × 30
    expect(p.bill!.total).toBe(1165.39);
    expect(p.daysLeft).toBe(15);
    expect(p.vsTarget).toBeCloseTo((1165.39 - 1200) / 1200, 6);
  });

  it('uses meter readings: average kWh/day × cycle days', () => {
    const inputs: HomeInputs = {
      home,
      appliances: [appliance({})],
      readings: [
        reading('2026-11-20T00:00:00+07:00', 10000, 'bill'),
        reading('2026-12-05T00:00:00+07:00', 10180),
      ],
      bills: [],
    };
    const p = predictCycle(inputs, B, NOW);
    expect(p.source).toBe('meter');
    expect(p.usedKwh).toBeCloseTo(180, 6);
    expect(p.avgKwhPerDay).toBeCloseTo(12, 6);
    expect(p.projectedKwh).toBeCloseTo(360, 6);
    expect(p.costToDate).toBeCloseTo((p.bill!.total * 180) / 360, 1);
  });

  it('interpolates the cycle-start value when readings straddle the start', () => {
    const inputs: HomeInputs = {
      home,
      appliances: [],
      readings: [reading('2026-11-10T00:00:00+07:00', 1000), reading('2026-11-30T00:00:00+07:00', 1200)],
      bills: [],
    };
    const p = predictCycle(inputs, B, NOW);
    expect(p.source).toBe('meter');
    expect(p.usedKwh).toBeCloseTo(100, 6); // 10 kWh/day × 10 days since 20 Nov
    expect(p.projectedKwh).toBeCloseTo(300, 6);
  });

  it('ignores a reading lower than the previous one', () => {
    const inputs: HomeInputs = {
      home,
      appliances: [appliance({})],
      readings: [reading('2026-11-20T00:00:00+07:00', 5000), reading('2026-12-01T00:00:00+07:00', 4000)],
      bills: [],
    };
    expect(predictCycle(inputs, B, NOW).source).toBe('appliances');
    expect(readingIntervals(readingPoints(inputs.readings))[0].invalid).toBe(true);
  });

  it('calibrates the appliance estimate with the last actual bill', () => {
    const inputs: HomeInputs = {
      home,
      appliances: [appliance({})], // 10 kWh/day
      readings: [],
      bills: [bill('2026-10-20', '2026-11-20', 465, 1800)], // 31 days → est 310, actual 465 → ×1.5
    };
    const p = predictCycle(inputs, B, NOW);
    expect(p.calibration).toBeCloseTo(1.5, 6);
    expect(p.projectedKwh).toBeCloseTo(450, 6);
    const cmp = lastBillComparison(inputs, B)!;
    expect(cmp.estimateKwh).toBeCloseTo(310, 6);
    expect(cmp.diff).toBeLessThan(0);
  });

  it('marks the result stale when there is no tariff bundle', () => {
    const p = predictCycle({ home, appliances: [appliance({})], readings: [], bills: [] }, null, NOW);
    expect(p.bill).toBeNull();
    expect(p.projectedKwh).toBeGreaterThan(0);
  });

  it('TOU homes project On-Peak from the peak register', () => {
    const tou = { ...home, tariffPlan: 'tou' as const };
    const r = (at: string, peak: number, off: number): Rec<ReadingData> => ({
      id: id(),
      data: { readAt: at, value: null, peak, offPeak: off, source: 'manual' },
    });
    const p = predictCycle(
      { home: tou, appliances: [], readings: [r('2026-11-20T00:00:00+07:00', 100, 200), r('2026-11-30T00:00:00+07:00', 150, 300)], bills: [] },
      B,
      NOW,
    );
    expect(p.projectedKwh).toBeCloseTo(450, 6);
    expect(p.projectedPeakKwh).toBeCloseTo(150, 6);
    expect(p.bill!.plan).toBe('tou');
  });
});

describe('insights', () => {
  it('needs 2 readings or 1 bill', () => {
    expect(hasEnoughForInsights({ home, appliances: [], readings: [reading(NOW, 1)], bills: [] })).toBe(false);
    expect(hasEnoughForInsights({ home, appliances: [], readings: [], bills: [bill('2026-10-20', '2026-11-20', 300, 1000)] })).toBe(true);
  });
  it('daily bars have the same height within one reading interval', () => {
    const inputs: HomeInputs = {
      home,
      appliances: [],
      readings: [reading('2026-11-28T08:00:00+07:00', 100), reading('2026-12-02T08:00:00+07:00', 140)],
      bills: [],
    };
    const s = dailySeries(inputs, 14, NOW);
    expect(s).toHaveLength(14);
    const covered = s.filter((d) => d.kwh !== null);
    expect(covered.length).toBe(4);
    expect(new Set(covered.map((d) => d.kwh))).toEqual(new Set([10]));
  });
  it('cycle bars combine saved bills with the current cycle', () => {
    const inputs: HomeInputs = {
      home,
      appliances: [appliance({})],
      readings: [],
      bills: [bill('2026-09-20', '2026-10-20', 280, 1000), bill('2026-10-20', '2026-11-20', 310, 1150)],
    };
    const p = predictCycle(inputs, B, NOW);
    const bars = cycleSeries(inputs, p);
    expect(bars.map((b) => b.kind)).toEqual(['bill', 'bill', 'current']);
    expect(bars[2].projectedKwh).toBeCloseTo(p.projectedKwh, 6);
    expect(yearOverYear(inputs, p)).toBeNull();
  });
  it('appliance shares add up to the whole-list bill', () => {
    const inputs: HomeInputs = { home, appliances: [appliance({}), appliance({ kind: 'fridge', watts: 40, hoursPerDay: 24 })], readings: [], bills: [] };
    const s = applianceShares(inputs, B, NOW);
    const sum = s.items.reduce((a, b) => a + (b.monthlyCost ?? 0), 0);
    expect(sum).toBeCloseTo(s.totalCost!, 1);
  });
});

describe('tips and alerts', () => {
  it('flags long AC hours with a real marginal saving', () => {
    const inputs: HomeInputs = { home, appliances: [appliance({ hoursPerDay: 12 })], readings: [], bills: [] };
    const tips = deriveTips(inputs, [], B, NOW);
    const t = tips.find((x) => x.kind === 'ac-hours')!;
    expect(t.suggestedHours).toBe(8);
    expect(t.savingBaht).toBeGreaterThan(400);
  });
  it('flags meter usage that appliances do not explain', () => {
    const inputs: HomeInputs = {
      home,
      appliances: [appliance({ hoursPerDay: 2 })],
      readings: [reading('2026-11-20T00:00:00+07:00', 0, 'bill'), reading('2026-12-05T00:00:00+07:00', 300)],
      bills: [],
    };
    const t = deriveTips(inputs, [], B, NOW).find((x) => x.kind === 'unexplained')!;
    expect(t.gapKwh).toBeCloseTo((20 - 2) * 30, 6);
  });
  it('done tips sink to the bottom and dismissed ones disappear', () => {
    const lights = appliance({ kind: 'light', sizeId: 'incandescent', watts: 60, quantity: 10, hoursPerDay: 6 });
    const inputs: HomeInputs = { home, appliances: [appliance({ hoursPerDay: 12 }), lights], readings: [], bills: [] };
    const tips = deriveTips(inputs, [{ id: id(), data: { tipId: `ac-hours:${inputs.appliances[0].id}`, status: 'done' } }], B, NOW);
    expect(tips[tips.length - 1].done).toBe(true);
    const gone = deriveTips(inputs, [{ id: id(), data: { tipId: `lighting:${lights.id}`, status: 'dismissed' } }], B, NOW);
    expect(gone.some((t) => t.kind === 'lighting')).toBe(false);
  });
  it('alerts when the forecast exceeds the target and respects preferences', () => {
    const inputs: HomeInputs = { home: { ...home, target: 800 }, appliances: [appliance({})], readings: [reading('2026-12-01T00:00:00+07:00', 1)], bills: [] };
    const alerts = deriveAlerts('h1', 'บ้าน', inputs, [], B, DEFAULT_PREFS, NOW);
    expect(alerts.some((a) => a.key.startsWith('h1:forecast:2026-11-20'))).toBe(true);
    const muted = deriveAlerts('h1', 'บ้าน', inputs, [], B, { ...DEFAULT_PREFS, notifyNearTarget: false }, NOW);
    expect(muted.some((a) => a.kind === 'bill' && a.key.includes('forecast'))).toBe(false);
    expect(alerts.some((a) => a.kind === 'reminder')).toBe(false);
    const late = deriveAlerts('h1', 'บ้าน', inputs, [], B, DEFAULT_PREFS, '2026-12-10T05:00:00Z');
    expect(late.some((a) => a.kind === 'reminder')).toBe(true);
  });
});
