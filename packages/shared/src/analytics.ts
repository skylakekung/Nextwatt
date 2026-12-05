/**
 * Home analytics: bill prediction, usage history, appliance shares.
 *
 * Inputs are the home's own records (appliances, meter readings, bills) and a
 * tariff bundle. The same functions run on the server and on the device, so a
 * registered user offline and a guest see figures computed the same way.
 *
 * Three numbers are always kept apart: estimated kWh, estimated bill and the
 * actual bill the user typed in from the utility's invoice.
 */
import {
  addDays,
  billingCycleFor,
  diffDays,
  diffDaysExact,
  localDateStartMs,
  toLocalDate,
  type BillingCycle,
  type LocalDate,
} from './dates.ts';
import { AVERAGE_MONTH_DAYS, dailyEnergy } from './appliances.ts';
import type { ApplianceData, BillData, HomeData, ReadingData } from './schemas.ts';
import { computeBill, resolveTariff, round2, type BillBreakdown, type ResolvedTariff, type TariffBundle } from './tariffs.ts';

export interface Rec<D> {
  id: string;
  data: D;
}

export interface HomeInputs {
  home: HomeData;
  appliances: Rec<ApplianceData>[];
  readings: Rec<ReadingData>[];
  bills: Rec<BillData>[];
}

// ---- Appliances -------------------------------------------------------------

export interface ApplianceEstimate {
  id: string;
  dailyKwh: number;
  dailyPeakKwh: number;
  monthlyKwh: number;
}

export function applianceEstimates(appliances: Rec<ApplianceData>[]): ApplianceEstimate[] {
  return appliances.map((a) => {
    const e = dailyEnergy(a.data);
    return { id: a.id, dailyKwh: e.kwh, dailyPeakKwh: e.peakKwh, monthlyKwh: e.kwh * AVERAGE_MONTH_DAYS };
  });
}

export function totalApplianceDaily(appliances: Rec<ApplianceData>[]): { kwh: number; peakKwh: number } {
  return applianceEstimates(appliances).reduce(
    (s, e) => ({ kwh: s.kwh + e.dailyKwh, peakKwh: s.peakKwh + e.dailyPeakKwh }),
    { kwh: 0, peakKwh: 0 },
  );
}

// ---- Meter readings -----------------------------------------------------------

export interface ReadingPoint {
  id: string;
  at: number; // epoch ms
  date: LocalDate;
  total: number;
  peak: number | null;
  offPeak: number | null;
  source: 'manual' | 'bill';
}

export function readingTotal(r: ReadingData): number {
  if (r.value !== null) return r.value;
  return (r.peak ?? 0) + (r.offPeak ?? 0);
}

export function readingPoints(readings: Rec<ReadingData>[]): ReadingPoint[] {
  return readings
    .map((r) => ({
      id: r.id,
      at: new Date(r.data.readAt).getTime(),
      date: toLocalDate(r.data.readAt),
      total: readingTotal(r.data),
      peak: r.data.peak,
      offPeak: r.data.offPeak,
      source: r.data.source,
    }))
    .sort((a, b) => a.at - b.at || a.total - b.total);
}

export interface ReadingInterval {
  from: ReadingPoint;
  to: ReadingPoint;
  days: number;
  kwh: number;
  perDay: number;
  /** A later reading lower than an earlier one (typo, meter swap). */
  invalid: boolean;
}

export function readingIntervals(points: ReadingPoint[]): ReadingInterval[] {
  const out: ReadingInterval[] = [];
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1];
    const to = points[i];
    const days = diffDaysExact(from.at, to.at);
    const kwh = to.total - from.total;
    const invalid = kwh < 0 || days <= 0;
    out.push({ from, to, days, kwh, perDay: !invalid && days > 0 ? kwh / days : 0, invalid });
  }
  return out;
}

/** Meter value at instant t, interpolated between the readings around it. */
function valueAt(points: ReadingPoint[], t: number, key: 'total' | 'peak' | 'offPeak'): number | null {
  const get = (p: ReadingPoint) => (key === 'total' ? p.total : p[key]);
  let before: ReadingPoint | undefined;
  let after: ReadingPoint | undefined;
  for (const p of points) {
    if (p.at <= t) before = p;
    else {
      after = p;
      break;
    }
  }
  if (before && before.at === t) return get(before);
  if (before && after) {
    const a = get(before);
    const b = get(after);
    if (a === null || b === null || b < a) return null;
    return a + ((b - a) * (t - before.at)) / (after.at - before.at);
  }
  return null;
}

// ---- Prediction ---------------------------------------------------------------

export type PredictionSource = 'meter' | 'appliances' | 'none';

export interface CyclePrediction {
  cycle: BillingCycle;
  source: PredictionSource;
  /** kWh used from cycle start up to the latest data point. */
  usedKwh: number;
  usedPeakKwh: number;
  /** Projected kWh for the whole cycle. */
  projectedKwh: number;
  projectedPeakKwh: number;
  avgKwhPerDay: number;
  /** Calibration factor applied to appliance estimates (1 = none). */
  calibration: number;
  bill: BillBreakdown | null;
  /** Share of the projected bill attributable to usage so far. */
  costToDate: number | null;
  avgCostPerDay: number | null;
  daysLeft: number;
  daysElapsed: number;
  target: number | null;
  /** (projected − target) / target, e.g. 0.12 = 12 % over. */
  vsTarget: number | null;
  /** costToDate / target. */
  targetUsed: number | null;
  lastReading: ReadingPoint | null;
  tariff: ResolvedTariff | null;
}

const CAL_MIN = 0.5;
const CAL_MAX = 2;

/**
 * Calibration from the most recent bill: actual kWh ÷ appliance-estimated kWh
 * for that bill's cycle, clamped to [0.5, 2]. Used only when the prediction
 * falls back to the appliance estimate.
 */
export function calibrationFactor(inputs: HomeInputs): { factor: number; bill: Rec<BillData> | null; estimateKwh: number | null } {
  const bills = [...inputs.bills].sort((a, b) => (a.data.periodEnd < b.data.periodEnd ? 1 : -1));
  const last = bills[0];
  if (!last) return { factor: 1, bill: null, estimateKwh: null };
  const days = diffDays(last.data.periodStart, last.data.periodEnd);
  const est = totalApplianceDaily(inputs.appliances).kwh * days;
  if (est <= 0 || last.data.kwh <= 0) return { factor: 1, bill: last, estimateKwh: est || null };
  const f = Math.min(CAL_MAX, Math.max(CAL_MIN, last.data.kwh / est));
  return { factor: f, bill: last, estimateKwh: est };
}

export function tariffFor(home: HomeData, bundle: TariffBundle | null, billDate: LocalDate): ResolvedTariff | null {
  if (!bundle) return null;
  return resolveTariff(bundle, { provider: home.provider, plan: home.tariffPlan, meterClass: home.meterClass }, billDate);
}

export function predictCycle(inputs: HomeInputs, bundle: TariffBundle | null, now: Date | string | number = Date.now()): CyclePrediction {
  const nowMs = new Date(now).getTime();
  const today = toLocalDate(nowMs);
  const cycle = billingCycleFor(today, inputs.home.meterReadDay);
  const startMs = localDateStartMs(cycle.start);
  const endMs = localDateStartMs(cycle.end);
  const daysElapsed = Math.min(cycle.days, Math.max(0, (nowMs - startMs) / 86_400_000));
  const daysLeft = Math.max(0, diffDays(today, cycle.end));
  const points = readingPoints(inputs.readings);
  const lastReading = points.length ? points[points.length - 1] : null;
  const isTou = inputs.home.tariffPlan === 'tou';

  let source: PredictionSource = 'none';
  let usedKwh = 0;
  let usedPeakKwh = 0;
  let projectedKwh = 0;
  let projectedPeakKwh = 0;
  let calibration = 1;

  // Meter-based: average kWh/day from readings that reach into this cycle.
  const inCycle = points.filter((p) => p.at >= startMs && p.at < endMs);
  const latest = inCycle.length ? inCycle[inCycle.length - 1] : null;
  if (latest) {
    const startValue = valueAt(points, startMs, 'total');
    let baseline: { at: number; total: number; peak: number | null; offPeak: number | null } | null = null;
    if (startValue !== null) {
      baseline = {
        at: startMs,
        total: startValue,
        peak: isTou ? valueAt(points, startMs, 'peak') : null,
        offPeak: isTou ? valueAt(points, startMs, 'offPeak') : null,
      };
    } else if (inCycle.length >= 2) {
      baseline = inCycle[0];
    }
    if (baseline && latest.at > baseline.at && latest.total >= baseline.total) {
      const spanDays = (latest.at - baseline.at) / 86_400_000;
      const perDay = (latest.total - baseline.total) / spanDays;
      const sinceStartDays = (latest.at - startMs) / 86_400_000;
      usedKwh = perDay * sinceStartDays;
      projectedKwh = perDay * cycle.days;
      if (isTou && baseline.peak !== null && latest.peak !== null && latest.peak >= baseline.peak) {
        const peakPerDay = (latest.peak - baseline.peak) / spanDays;
        usedPeakKwh = peakPerDay * sinceStartDays;
        projectedPeakKwh = peakPerDay * cycle.days;
      }
      source = 'meter';
    }
  }

  if (source === 'none' && inputs.appliances.length > 0) {
    calibration = calibrationFactor(inputs).factor;
    const d = totalApplianceDaily(inputs.appliances);
    const perDay = d.kwh * calibration;
    usedKwh = perDay * daysElapsed;
    projectedKwh = perDay * cycle.days;
    usedPeakKwh = d.peakKwh * calibration * daysElapsed;
    projectedPeakKwh = d.peakKwh * calibration * cycle.days;
    source = 'appliances';
  }

  const tariff = tariffFor(inputs.home, bundle, addDays(cycle.end, -1));
  let bill: BillBreakdown | null = null;
  if (tariff && source !== 'none') {
    bill = computeBill(tariff, {
      kwh: projectedKwh,
      peakKwh: projectedPeakKwh,
      offPeakKwh: Math.max(0, projectedKwh - projectedPeakKwh),
    });
  }
  const costToDate = bill && projectedKwh > 0 ? round2((bill.total * usedKwh) / projectedKwh) : null;
  const target = inputs.home.target;
  return {
    cycle,
    source,
    usedKwh,
    usedPeakKwh,
    projectedKwh,
    projectedPeakKwh,
    avgKwhPerDay: cycle.days ? projectedKwh / cycle.days : 0,
    calibration,
    bill,
    costToDate,
    avgCostPerDay: bill ? round2(bill.total / cycle.days) : null,
    daysLeft,
    daysElapsed,
    target,
    vsTarget: bill && target ? (bill.total - target) / target : null,
    targetUsed: costToDate !== null && target ? costToDate / target : null,
    lastReading,
    tariff,
  };
}

// ---- Last bill vs estimate ------------------------------------------------------

export interface BillComparison {
  bill: Rec<BillData>;
  estimateKwh: number | null;
  estimateAmount: number | null;
  /** (estimate − actual) / actual. */
  diff: number | null;
}

/**
 * Compare the most recent saved bill with what NEXTWATT would have estimated
 * for that cycle: from meter readings covering it when available, otherwise
 * from the appliance list, priced with the tariff in force at the bill date.
 */
export function lastBillComparison(inputs: HomeInputs, bundle: TariffBundle | null): BillComparison | null {
  const bills = [...inputs.bills].sort((a, b) => (a.data.periodEnd < b.data.periodEnd ? 1 : -1));
  const bill = bills[0];
  if (!bill) return null;
  const s = localDateStartMs(bill.data.periodStart);
  const e = localDateStartMs(bill.data.periodEnd);
  const points = readingPoints(inputs.readings.filter((r) => r.data.source === 'manual'));
  const a = valueAt(points, s, 'total');
  const b = valueAt(points, e, 'total');
  let estimateKwh: number | null = null;
  if (a !== null && b !== null && b >= a) estimateKwh = b - a;
  else if (inputs.appliances.length) {
    estimateKwh = totalApplianceDaily(inputs.appliances).kwh * diffDays(bill.data.periodStart, bill.data.periodEnd);
  }
  const tariff = tariffFor(inputs.home, bundle, addDays(bill.data.periodEnd, -1));
  let estimateAmount: number | null = null;
  if (estimateKwh !== null && tariff) {
    const peakShare = inputs.home.tariffPlan === 'tou' ? touPeakShare(inputs.appliances) : 0;
    estimateAmount = computeBill(tariff, {
      kwh: estimateKwh,
      peakKwh: estimateKwh * peakShare,
      offPeakKwh: estimateKwh * (1 - peakShare),
    }).total;
  }
  const diff = estimateAmount !== null && bill.data.amount > 0 ? (estimateAmount - bill.data.amount) / bill.data.amount : null;
  return { bill, estimateKwh, estimateAmount, diff };
}

export function touPeakShare(appliances: Rec<ApplianceData>[]): number {
  const d = totalApplianceDaily(appliances);
  return d.kwh > 0 ? d.peakKwh / d.kwh : 0;
}

// ---- Shares, rooms -------------------------------------------------------------

export interface ApplianceShare {
  id: string;
  monthlyKwh: number;
  /** Share of the household's appliance-estimated bill, baht per month. */
  monthlyCost: number | null;
  share: number;
}

/**
 * Progressive tariffs mean an appliance has no cost of its own: each one shows
 * its share (by kWh) of the bill for the whole appliance list.
 */
export function applianceShares(inputs: HomeInputs, bundle: TariffBundle | null, now: Date | string | number = Date.now()): {
  items: ApplianceShare[];
  totalKwh: number;
  totalCost: number | null;
} {
  const est = applianceEstimates(inputs.appliances);
  const totalKwh = est.reduce((s, e) => s + e.monthlyKwh, 0);
  const totalPeak = est.reduce((s, e) => s + e.dailyPeakKwh * AVERAGE_MONTH_DAYS, 0);
  const tariff = tariffFor(inputs.home, bundle, toLocalDate(now));
  const totalCost =
    tariff && totalKwh > 0
      ? computeBill(tariff, { kwh: totalKwh, peakKwh: totalPeak, offPeakKwh: totalKwh - totalPeak }).total
      : tariff
        ? 0
        : null;
  return {
    totalKwh,
    totalCost,
    items: est.map((e) => ({
      id: e.id,
      monthlyKwh: e.monthlyKwh,
      share: totalKwh > 0 ? e.monthlyKwh / totalKwh : 0,
      monthlyCost: totalCost !== null && totalKwh > 0 ? round2((totalCost * e.monthlyKwh) / totalKwh) : null,
    })),
  };
}

// ---- Insights -------------------------------------------------------------------

export interface DailyBar {
  date: LocalDate;
  kwh: number | null;
}

/**
 * Daily usage for the last `days` days. Each day takes the average kWh/day of
 * the reading interval that covers it, so every day in one interval has the
 * same height. Days not covered by an interval are null.
 */
export function dailySeries(inputs: HomeInputs, days: number, now: Date | string | number = Date.now()): DailyBar[] {
  const intervals = readingIntervals(readingPoints(inputs.readings)).filter((i) => !i.invalid);
  const today = toLocalDate(now);
  const out: DailyBar[] = [];
  for (let k = days - 1; k >= 0; k--) {
    const d = addDays(today, -k);
    const mid = localDateStartMs(d) + 12 * 3600 * 1000;
    const iv = intervals.find((i) => i.from.at <= mid && mid < i.to.at);
    out.push({ date: d, kwh: iv ? iv.perDay : null });
  }
  return out;
}

export interface CycleBar {
  periodStart: LocalDate;
  periodEnd: LocalDate;
  kwh: number;
  amount: number | null;
  kind: 'bill' | 'current';
  projectedKwh?: number;
  projectedAmount?: number | null;
}

export function cycleSeries(inputs: HomeInputs, pred: CyclePrediction, count = 6): CycleBar[] {
  const bills = [...inputs.bills]
    .sort((a, b) => (a.data.periodEnd < b.data.periodEnd ? -1 : 1))
    .filter((b) => b.data.periodEnd <= pred.cycle.start || b.data.periodStart < pred.cycle.start);
  const bars: CycleBar[] = bills.map((b) => ({
    periodStart: b.data.periodStart,
    periodEnd: b.data.periodEnd,
    kwh: b.data.kwh,
    amount: b.data.amount,
    kind: 'bill',
  }));
  if (pred.source !== 'none') {
    bars.push({
      periodStart: pred.cycle.start,
      periodEnd: pred.cycle.end,
      kwh: pred.usedKwh,
      amount: pred.costToDate,
      kind: 'current',
      projectedKwh: pred.projectedKwh,
      projectedAmount: pred.bill?.total ?? null,
    });
  }
  return bars.slice(-count);
}

export interface YearComparison {
  thisKwh: number;
  lastYearKwh: number;
  change: number;
  lastYearBill: Rec<BillData>;
}

/** Same cycle last year — only once there is a bill from ~12 months ago. */
export function yearOverYear(inputs: HomeInputs, pred: CyclePrediction): YearComparison | null {
  if (pred.source === 'none') return null;
  const target = addDays(pred.cycle.start, -365);
  const match = inputs.bills.find((b) => Math.abs(diffDays(b.data.periodStart, target)) <= 10);
  if (!match || match.data.kwh <= 0) return null;
  return {
    thisKwh: pred.projectedKwh,
    lastYearKwh: match.data.kwh,
    change: (pred.projectedKwh - match.data.kwh) / match.data.kwh,
    lastYearBill: match,
  };
}

/** Insights is empty until there are 2 meter readings or 1 bill. */
export function hasEnoughForInsights(inputs: HomeInputs): boolean {
  return inputs.bills.length >= 1 || inputs.readings.length >= 2;
}

export interface MonthTotal {
  year: number;
  month: number;
  kwh: number;
  amount: number;
}

export function billsByMonth(inputs: HomeInputs): MonthTotal[] {
  return [...inputs.bills]
    .sort((a, b) => (a.data.periodEnd < b.data.periodEnd ? -1 : 1))
    .map((b) => {
      const [y, m] = b.data.periodEnd.split('-').map(Number);
      return { year: y, month: m, kwh: b.data.kwh, amount: b.data.amount };
    });
}

export function peakInterval(inputs: HomeInputs): ReadingInterval | null {
  const iv = readingIntervals(readingPoints(inputs.readings)).filter((i) => !i.invalid && i.days >= 0.5);
  if (!iv.length) return null;
  return iv.reduce((m, i) => (i.perDay > m.perDay ? i : m));
}
