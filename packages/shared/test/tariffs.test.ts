import { describe, expect, it } from 'vitest';
import {
  SEED_TARIFF_BUNDLE as B,
  computeBill,
  marginalCost,
  progressiveEnergy,
  resolveTariff,
  type TariffBundle,
} from '../src/index.ts';

const std = (date = '2026-12-20') => resolveTariff(B, { provider: 'MEA', plan: 'normal', meterClass: 'standard' }, date)!;

describe('tariff resolution', () => {
  it('picks the Sept-2026 MEA 1.2 schedule, Ft 16.23 and VAT 7% for a December 2026 bill', () => {
    const r = std();
    expect(r.schedule.code).toBe('1.2');
    expect(r.ft.satangPerKwh).toBe(16.23);
    expect(r.vat.rate).toBe(0.07);
    expect(r.stale).toEqual([]);
  });
  it('PEA uses its own category codes', () => {
    const r = resolveTariff(B, { provider: 'PEA', plan: 'normal', meterClass: 'small' }, '2026-12-01')!;
    expect(r.schedule.code).toBe('1.1.1');
    expect(r.schedule.serviceCharge).toBe(8.19);
    const t = resolveTariff(B, { provider: 'PEA', plan: 'tou', meterClass: 'small' }, '2026-12-01')!;
    expect(t.schedule.code).toBe('1.2.2');
  });
  it('flags Ft as stale once its period has ended instead of presenting it as current', () => {
    const r = std('2027-02-15');
    expect(r.stale).toContain('ft-expired');
    expect(r.ft.satangPerKwh).toBe(16.23);
  });
  it('flags a date before any schedule', () => {
    expect(std('2026-01-15').stale).toContain('no-schedule-for-date');
  });
  it('returns null when the bundle has no matching schedule', () => {
    const empty: TariffBundle = { ...B, schedules: [] };
    expect(resolveTariff(empty, { provider: 'MEA', plan: 'normal', meterClass: 'standard' }, '2026-12-01')).toBeNull();
  });
});

describe('progressive energy charge', () => {
  it('splits 450 kWh across 1.1.2 tiers', () => {
    const lines = progressiveEnergy(std().schedule.energy.type === 'progressive' ? (std().schedule.energy as any).tiers : [], 450);
    expect(lines.map((l) => l.kwh)).toEqual([200, 200, 50]);
    expect(lines.map((l) => l.amount)).toEqual([600, 831.68, 217.92]);
  });
  it('small-meter tiers 1–15 / 16–25 / 26–200', () => {
    const r = resolveTariff(B, { provider: 'MEA', plan: 'normal', meterClass: 'small' }, '2026-12-01')!;
    const bill = computeBill(r, { kwh: 100 });
    // 15×2.3488 + 10×2.9882 + 75×3.0000 = 35.23 + 29.88 + 225 = 290.11
    expect(bill.energyCharge).toBe(290.11);
    expect(bill.serviceCharge).toBe(8.19);
  });
});

describe('computeBill', () => {
  it('prices 300 kWh on MEA 1.2 with service charge, Ft and VAT', () => {
    const b = computeBill(std(), { kwh: 300 });
    // energy: 200×3 + 100×4.1584 = 600 + 415.84 = 1015.84
    expect(b.energyCharge).toBe(1015.84);
    expect(b.serviceCharge).toBe(24.62);
    expect(b.ftCharge).toBe(48.69); // 300 × 0.1623
    expect(b.subtotal).toBe(1089.15);
    expect(b.vat).toBe(76.24);
    expect(b.total).toBe(1165.39);
  });
  it('zero usage still pays the service charge plus VAT', () => {
    const b = computeBill(std(), { kwh: 0 });
    expect(b.total).toBe(26.34);
  });
  it('TOU splits On-Peak and Off-Peak', () => {
    const r = resolveTariff(B, { provider: 'MEA', plan: 'tou', meterClass: 'standard' }, '2026-12-01')!;
    const b = computeBill(r, { kwh: 400, peakKwh: 150, offPeakKwh: 250 });
    // 150×5.7982 = 869.73 ; 250×2.6369 = 659.23 (659.225 → 659.23)
    expect(b.energyCharge).toBe(1528.96);
    expect(b.tiers).toEqual([]);
    expect(b.ftCharge).toBe(64.92);
    expect(b.total).toBe(Math.round((1528.96 + 24.62 + 64.92) * 1.07 * 100) / 100);
  });
  it('marginal cost crosses a tier boundary', () => {
    // from 195 to 205 kWh: 5 kWh at 3.0000 and 5 kWh at 4.1584 plus Ft, then VAT
    const m = marginalCost(std(), 195, 10);
    const expected = (5 * 3 + 5 * 4.1584 + 10 * 0.1623) * 1.07;
    expect(m).toBeCloseTo(expected, 1);
  });
});
