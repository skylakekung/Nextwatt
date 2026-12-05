/**
 * Tariff reference data model and the bill engine.
 *
 * Everything here is pure: it takes a reference bundle (downloaded from the
 * API and cached on the device) plus usage, and returns a priced bill. No rate
 * is hard-coded in the engine; rates live in dated tables (see tariff-data.ts)
 * so Ft or VAT changes are a data update, not an app release.
 */
import type { LocalDate } from './dates.ts';
import { tr } from './i18n.ts';

export type Provider = 'MEA' | 'PEA';
export type TariffPlan = 'normal' | 'tou';
/** 1.1.1 (meter ≤5 A, ≤150 kWh/month) or 1.1.2 (everything else). */
export type MeterClass = 'small' | 'standard';

export interface SourceRef {
  title: string;
  url: string;
  publisher: string;
  /** When the NEXTWATT maintainers last checked the figures against the source. */
  verifiedAt: LocalDate;
}

export interface ProgressiveTier {
  /** Upper bound (inclusive, cumulative kWh) of this tier; null = no limit. */
  upTo: number | null;
  /** Baht per kWh, before Ft and VAT. */
  rate: number;
}

export interface TariffSchedule {
  id: string;
  provider: Provider;
  /** Utility's own category code, e.g. "1.1.2" (MEA) / "1.1.2" (PEA). */
  code: string;
  plan: TariffPlan;
  meterClass: MeterClass | null;
  nameTh: string;
  effectiveFrom: LocalDate;
  /** Exclusive end; null while still in force. */
  effectiveUntil: LocalDate | null;
  serviceCharge: number;
  energy:
    | { type: 'progressive'; tiers: ProgressiveTier[] }
    | { type: 'tou'; peakRate: number; offPeakRate: number };
  source: SourceRef;
  notes?: string;
}

export interface FtPeriod {
  /** First bill month covered (inclusive). */
  from: LocalDate;
  /** Exclusive end. */
  until: LocalDate;
  /** Satang per kWh (1 baht = 100 satang), before VAT. */
  satangPerKwh: number;
  source: SourceRef;
}

export interface VatPeriod {
  from: LocalDate;
  until: LocalDate | null;
  rate: number;
  source: SourceRef;
}

export interface TouWindow {
  /** Weekdays (0 = Sun) when the peak window applies. */
  peakDays: number[];
  peakStartHour: number;
  peakEndHour: number;
  description: string;
}

export interface TariffBundle {
  schemaVersion: 1;
  /** Bundle revision; increases whenever the data changes. */
  revision: number;
  publishedAt: string;
  schedules: TariffSchedule[];
  ft: FtPeriod[];
  vat: VatPeriod[];
  touWindow: TouWindow;
}

export interface TariffSelection {
  provider: Provider;
  plan: TariffPlan;
  meterClass: MeterClass;
}

export type StaleReason = 'ft-expired' | 'vat-expired' | 'schedule-expired' | 'no-schedule-for-date';

export interface ResolvedTariff {
  schedule: TariffSchedule;
  ft: FtPeriod;
  vat: VatPeriod;
  /** Reasons the data might not apply to the requested date. Empty = current. */
  stale: StaleReason[];
}

function covers(from: LocalDate, until: LocalDate | null, d: LocalDate): boolean {
  return from <= d && (until === null || d < until);
}

function latest<T extends { from?: LocalDate; effectiveFrom?: LocalDate }>(xs: T[]): T | undefined {
  return [...xs].sort((a, b) => ((a.from ?? a.effectiveFrom ?? '') < (b.from ?? b.effectiveFrom ?? '') ? 1 : -1))[0];
}

/**
 * Pick the schedule, Ft and VAT that apply on `billDate` (normally the end of
 * the billing cycle). If nothing covers the date, the most recent entry is used
 * and the result is flagged stale, so the UI can say the numbers may be out of
 * date instead of silently presenting them as current.
 */
export function resolveTariff(bundle: TariffBundle, sel: TariffSelection, billDate: LocalDate): ResolvedTariff | null {
  const stale: StaleReason[] = [];
  const candidates = bundle.schedules.filter(
    (s) => s.provider === sel.provider && s.plan === sel.plan && (s.plan === 'tou' || s.meterClass === sel.meterClass),
  );
  if (candidates.length === 0) return null;
  let schedule = candidates.find((s) => covers(s.effectiveFrom, s.effectiveUntil, billDate));
  if (!schedule) {
    const earlier = candidates.filter((s) => s.effectiveFrom <= billDate);
    schedule = latest(earlier.length ? earlier : candidates)!;
    stale.push(earlier.length ? 'schedule-expired' : 'no-schedule-for-date');
  }
  let ft = bundle.ft.find((f) => covers(f.from, f.until, billDate));
  if (!ft) {
    ft = latest(bundle.ft);
    stale.push('ft-expired');
  }
  let vat = bundle.vat.find((v) => covers(v.from, v.until, billDate));
  if (!vat) {
    vat = latest(bundle.vat);
    stale.push('vat-expired');
  }
  if (!ft || !vat) return null;
  return { schedule, ft, vat, stale };
}

/**
 * Round to satang, half away from zero, on the decimal value. Products such as
 * 250 × 2.6369 = 659.225 are 659.22499… in binary floating point; going through
 * a 12-significant-digit decimal string first removes that error.
 */
export function round2(n: number): number {
  const cents = Number((n * 100).toPrecision(12));
  return (Math.sign(cents) * Math.round(Math.abs(cents))) / 100;
}

export interface TierLine {
  from: number;
  to: number | null;
  kwh: number;
  rate: number;
  amount: number;
}

export interface BillBreakdown {
  kwh: number;
  plan: TariffPlan;
  tiers: TierLine[];
  peakKwh?: number;
  offPeakKwh?: number;
  energyCharge: number;
  serviceCharge: number;
  ftRateSatang: number;
  ftCharge: number;
  subtotal: number;
  vatRate: number;
  vat: number;
  total: number;
  scheduleId: string;
  scheduleCode: string;
  effectiveFrom: LocalDate;
  ftPeriod: { from: LocalDate; until: LocalDate };
  stale: StaleReason[];
}

export function progressiveEnergy(tiers: ProgressiveTier[], kwh: number): TierLine[] {
  const lines: TierLine[] = [];
  let prev = 0;
  for (const t of tiers) {
    const cap = t.upTo ?? Infinity;
    const inTier = Math.max(0, Math.min(kwh, cap) - prev);
    lines.push({ from: prev + 1, to: t.upTo, kwh: inTier, rate: t.rate, amount: round2(inTier * t.rate) });
    prev = cap;
    if (cap === Infinity) break;
  }
  return lines;
}

export interface UsageInput {
  /** Total kWh in the cycle (normal plan). */
  kwh: number;
  /** TOU registers; required for the TOU plan. */
  peakKwh?: number;
  offPeakKwh?: number;
}

/**
 * Price one monthly bill: energy charge (progressive tiers or TOU), monthly
 * service charge, Ft on every kWh, then VAT on the subtotal. Each component is
 * rounded to satang, as on the utility bill.
 */
export function computeBill(resolved: ResolvedTariff, usage: UsageInput): BillBreakdown {
  const { schedule, ft, vat } = resolved;
  let kwh = Math.max(0, usage.kwh);
  let tiers: TierLine[] = [];
  let energyCharge: number;
  let peakKwh: number | undefined;
  let offPeakKwh: number | undefined;
  if (schedule.energy.type === 'progressive') {
    tiers = progressiveEnergy(schedule.energy.tiers, kwh);
    energyCharge = round2(tiers.reduce((s, t) => s + t.amount, 0));
  } else {
    peakKwh = Math.max(0, usage.peakKwh ?? 0);
    offPeakKwh = Math.max(0, usage.offPeakKwh ?? Math.max(0, kwh - peakKwh));
    kwh = peakKwh + offPeakKwh;
    energyCharge = round2(round2(peakKwh * schedule.energy.peakRate) + round2(offPeakKwh * schedule.energy.offPeakRate));
  }
  const serviceCharge = schedule.serviceCharge;
  const ftCharge = round2((kwh * ft.satangPerKwh) / 100);
  const subtotal = round2(energyCharge + serviceCharge + ftCharge);
  const vatAmount = round2(subtotal * vat.rate);
  return {
    kwh,
    plan: schedule.plan,
    tiers,
    peakKwh,
    offPeakKwh,
    energyCharge,
    serviceCharge,
    ftRateSatang: ft.satangPerKwh,
    ftCharge,
    subtotal,
    vatRate: vat.rate,
    vat: vatAmount,
    total: round2(subtotal + vatAmount),
    scheduleId: schedule.id,
    scheduleCode: schedule.code,
    effectiveFrom: schedule.effectiveFrom,
    ftPeriod: { from: ft.from, until: ft.until },
    stale: resolved.stale,
  };
}

/**
 * How much adding `extraKwh` changes the bill, given the household's other
 * usage. Progressive rates mean an appliance has no cost of its own; this is
 * the marginal cost the calculator shows.
 */
export function marginalCost(resolved: ResolvedTariff, baseKwh: number, extraKwh: number, peakShare = 0): number {
  const bill = (k: number) =>
    computeBill(resolved, { kwh: k, peakKwh: k * peakShare, offPeakKwh: k * (1 - peakShare) }).total;
  return round2(bill(baseKwh + extraKwh) - bill(baseKwh));
}

export const STALE_MESSAGES_TH: Record<StaleReason, string> = {
  'ft-expired': tr('ค่า Ft ที่มีอยู่หมดงวดแล้ว อาจไม่ใช่ค่าปัจจุบัน'),
  'vat-expired': tr('อัตราภาษีที่มีอยู่หมดช่วงที่ประกาศไว้แล้ว'),
  'schedule-expired': tr('ตารางอัตราค่าไฟอาจไม่ใช่ฉบับปัจจุบัน'),
  'no-schedule-for-date': tr('ไม่มีตารางอัตราสำหรับช่วงวันที่นี้'),
};
