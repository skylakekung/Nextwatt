/**
 * Smart tips and alerts, derived from the home's real data.
 * Thresholds are named constants so they can be tuned in one place.
 */
import { presetSize } from './appliances.ts';
import { diffDays, toLocalDate } from './dates.ts';
import {
  applianceEstimates,
  predictCycle,
  totalApplianceDaily,
  type CyclePrediction,
  type HomeInputs,
  type Rec,
} from './analytics.ts';
import type { ApplianceData, TipStateData, UserPrefs } from './schemas.ts';
import { computeBill, round2, type TariffBundle } from './tariffs.ts';
import { AVERAGE_MONTH_DAYS } from './appliances.ts';

export const TIP_THRESHOLDS = {
  /** AC hours per day above which we suggest cutting back, and the target. */
  acHours: 8,
  /** Fridge watts above typical-for-size × this factor. */
  fridgeFactor: 1.25,
  /** Meter vs appliance gap: at least this many kWh/day AND this share. */
  unexplainedKwhPerDay: 1,
  unexplainedShare: 0.2,
  /** Standby kWh per month worth mentioning. */
  standbyKwhPerMonth: 5,
  waterHeaterHours: 1,
};

export type TipKind = 'ac-hours' | 'unexplained' | 'fridge' | 'lighting' | 'standby' | 'water-heater' | 'tou-shift';

export interface Tip {
  id: string;
  kind: TipKind;
  applianceId: string | null;
  reasonTh: string;
  titleTh: string;
  /** Estimated baht saved per month (marginal, with Ft and VAT). */
  savingBaht: number | null;
  /** For the "unexplained usage" tip: monthly kWh gap. */
  gapKwh: number | null;
  /** Suggested new hours/day for the what-if screen. */
  suggestedHours: number | null;
  action: 'whatif' | 'add-appliance' | 'mark-done';
  done: boolean;
}

function fmtH(h: number): string {
  return Number.isInteger(h) ? String(h) : h.toFixed(1);
}

export function deriveTips(
  inputs: HomeInputs,
  tipStates: Rec<TipStateData>[],
  bundle: TariffBundle | null,
  now: Date | string | number = Date.now(),
): Tip[] {
  const pred = predictCycle(inputs, bundle, now);
  const tariff = pred.tariff;
  const baseKwh = pred.source !== 'none' ? (pred.projectedKwh / pred.cycle.days) * AVERAGE_MONTH_DAYS : 0;
  const isTou = inputs.home.tariffPlan === 'tou';
  const baseShare = pred.projectedKwh > 0 ? pred.projectedPeakKwh / pred.projectedKwh : 0;
  const saving = (kwhSaved: number, peakSaved = 0): number | null => {
    if (!tariff || kwhSaved <= 0) return tariff ? 0 : null;
    const bill = (k: number, p: number) => computeBill(tariff, { kwh: k, peakKwh: p, offPeakKwh: Math.max(0, k - p) }).total;
    const before = Math.max(baseKwh, kwhSaved);
    const peakBefore = before * baseShare;
    return round2(bill(before, peakBefore) - bill(before - kwhSaved, Math.max(0, peakBefore - peakSaved)));
  };
  const done = new Set(tipStates.filter((t) => t.data.status === 'done').map((t) => t.data.tipId));
  const dismissed = new Set(tipStates.filter((t) => t.data.status === 'dismissed').map((t) => t.data.tipId));
  const tips: Tip[] = [];
  const est = new Map(applianceEstimates(inputs.appliances).map((e) => [e.id, e]));

  for (const a of inputs.appliances) {
    const d = a.data;
    const e = est.get(a.id)!;
    if (d.kind === 'ac' && d.hoursPerDay > TIP_THRESHOLDS.acHours) {
      const target = TIP_THRESHOLDS.acHours;
      const ratio = (d.hoursPerDay - target) / d.hoursPerDay;
      const active = (d.watts * d.quantity * d.hoursPerDay) / 1000;
      const kwh = active * ratio * AVERAGE_MONTH_DAYS;
      tips.push({
        id: `ac-hours:${a.id}`,
        kind: 'ac-hours',
        applianceId: a.id,
        reasonTh: `${d.name}เปิด ${fmtH(d.hoursPerDay)} ชม. ต่อวัน`,
        titleTh: 'ลดชั่วโมงเปิดแอร์ หรือตั้งเวลาปิดตอนเช้า',
        savingBaht: saving(kwh, d.usagePeriod === 'day' ? kwh : 0),
        gapKwh: null,
        suggestedHours: target,
        action: 'whatif',
        done: false,
      });
    }
    if (d.kind === 'water_heater' && d.hoursPerDay > TIP_THRESHOLDS.waterHeaterHours) {
      const kwh = ((d.watts * d.quantity * (d.hoursPerDay - TIP_THRESHOLDS.waterHeaterHours)) / 1000) * AVERAGE_MONTH_DAYS;
      tips.push({
        id: `water-heater:${a.id}`,
        kind: 'water-heater',
        applianceId: a.id,
        reasonTh: `${d.name}เปิด ${fmtH(d.hoursPerDay)} ชม. ต่อวัน`,
        titleTh: 'อาบน้ำให้สั้นลง หรือลดอุณหภูมิน้ำอุ่น',
        savingBaht: saving(kwh),
        gapKwh: null,
        suggestedHours: TIP_THRESHOLDS.waterHeaterHours,
        action: 'whatif',
        done: false,
      });
    }
    if (d.kind === 'fridge') {
      const typical = presetSize('fridge', d.sizeId);
      if (typical && d.watts > typical.watts * TIP_THRESHOLDS.fridgeFactor) {
        const kwh = (((d.watts - typical.watts) * d.quantity * 24) / 1000) * AVERAGE_MONTH_DAYS;
        tips.push({
          id: `fridge:${a.id}`,
          kind: 'fridge',
          applianceId: a.id,
          reasonTh: 'ตู้เย็นใช้ไฟมากกว่าตู้ขนาดเดียวกันทั่วไป',
          titleTh: 'เช็กอุณหภูมิตู้และขอบยางประตู',
          savingBaht: saving(kwh),
          gapKwh: null,
          suggestedHours: null,
          action: 'mark-done',
          done: false,
        });
      }
    }
    if (d.kind === 'light' && (d.sizeId === 'incandescent' || d.sizeId === 'fluorescent')) {
      const led = presetSize('light', 'led')!.watts;
      const kwh = (((d.watts - led) * d.quantity * d.hoursPerDay) / 1000) * AVERAGE_MONTH_DAYS;
      if (kwh > 0) {
        tips.push({
          id: `lighting:${a.id}`,
          kind: 'lighting',
          applianceId: a.id,
          reasonTh: `${d.name} ${d.quantity} ดวง ยังไม่ใช่ LED`,
          titleTh: d.sizeId === 'incandescent' ? 'เปลี่ยนหลอดไส้เป็น LED' : 'เปลี่ยนหลอดฟลูออเรสเซนต์เป็น LED',
          savingBaht: saving(kwh),
          gapKwh: null,
          suggestedHours: null,
          action: 'mark-done',
          done: false,
        });
      }
    }
    if (isTou && d.usagePeriod === 'day' && e.dailyPeakKwh * AVERAGE_MONTH_DAYS >= 30 && tariff?.schedule.energy.type === 'tou') {
      const peakKwh = e.dailyPeakKwh * AVERAGE_MONTH_DAYS;
      const diff = tariff.schedule.energy.peakRate - tariff.schedule.energy.offPeakRate;
      tips.push({
        id: `tou-shift:${a.id}`,
        kind: 'tou-shift',
        applianceId: a.id,
        reasonTh: `${d.name}ใช้ไฟช่วง On-Peak ประมาณ ${Math.round(peakKwh)} หน่วยต่อเดือน`,
        titleTh: 'ย้ายไปใช้ช่วง Off-Peak (หลัง 22:00 หรือวันหยุด)',
        savingBaht: round2(peakKwh * diff * (1 + tariff.vat.rate)),
        gapKwh: null,
        suggestedHours: null,
        action: 'mark-done',
        done: false,
      });
    }
  }

  const standbyMonthly = inputs.appliances.reduce((s, a) => s + (est.get(a.id) ? dailyStandby(a) : 0), 0) * AVERAGE_MONTH_DAYS;
  if (standbyMonthly >= TIP_THRESHOLDS.standbyKwhPerMonth) {
    tips.push({
      id: 'standby',
      kind: 'standby',
      applianceId: null,
      reasonTh: `ไฟสแตนด์บายรวมประมาณ ${Math.round(standbyMonthly)} หน่วยต่อเดือน`,
      titleTh: 'ถอดปลั๊กเครื่องที่ไม่ได้ใช้ หรือใช้ปลั๊กพ่วงมีสวิตช์',
      savingBaht: saving(standbyMonthly),
      gapKwh: null,
      suggestedHours: null,
      action: 'mark-done',
      done: false,
    });
  }

  if (pred.source === 'meter') {
    const meterPerDay = pred.avgKwhPerDay;
    const appPerDay = totalApplianceDaily(inputs.appliances).kwh;
    const gap = meterPerDay - appPerDay;
    if (gap >= TIP_THRESHOLDS.unexplainedKwhPerDay && gap >= meterPerDay * TIP_THRESHOLDS.unexplainedShare) {
      tips.push({
        id: 'unexplained',
        kind: 'unexplained',
        applianceId: null,
        reasonTh: 'เลขมิเตอร์สูงกว่าที่เครื่องใช้ไฟฟ้าอธิบายได้',
        titleTh: 'ตรวจไฟสแตนด์บาย หรือเครื่องที่ยังไม่ได้เพิ่ม',
        savingBaht: null,
        gapKwh: gap * AVERAGE_MONTH_DAYS,
        suggestedHours: null,
        action: 'add-appliance',
        done: false,
      });
    }
  }

  return tips
    .filter((t) => !dismissed.has(t.id))
    .map((t) => ({ ...t, done: done.has(t.id) }))
    .sort((a, b) => Number(a.done) - Number(b.done) || (b.savingBaht ?? 0) - (a.savingBaht ?? 0));
}

function dailyStandby(a: Rec<ApplianceData>): number {
  const d = a.data;
  if (!d.standbyEnabled) return 0;
  const wd = Math.min(24, d.hoursPerDay);
  const we = d.weekendHours ?? wd;
  return ((5 * (24 - wd) + 2 * (24 - we)) * d.standbyWatts * d.quantity) / 7 / 1000;
}

export function totalTipSavings(tips: Tip[]): number {
  return round2(tips.filter((t) => !t.done).reduce((s, t) => s + (t.savingBaht ?? 0), 0));
}

// ---- Alerts ---------------------------------------------------------------------

export type AlertKind = 'bill' | 'tip' | 'reminder';

export interface DerivedAlert {
  key: string;
  kind: AlertKind;
  titleTh: string;
  bodyTh: string;
  /** In-app route the alert links to. */
  link: string | null;
}

const baht = (n: number) => `฿${n.toLocaleString('th-TH', { maximumFractionDigits: 0 })}`;
const pct = (f: number) => `${f >= 0 ? '+' : '−'}${Math.abs(Math.round(f * 100))}%`;

export function deriveAlerts(
  homeId: string,
  homeName: string,
  inputs: HomeInputs,
  tipStates: Rec<TipStateData>[],
  bundle: TariffBundle | null,
  prefs: UserPrefs,
  now: Date | string | number = Date.now(),
  precomputed?: CyclePrediction,
): DerivedAlert[] {
  const out: DerivedAlert[] = [];
  const pred = precomputed ?? predictCycle(inputs, bundle, now);
  const h = inputs.home;
  const prefix = `${homeId}:`;
  if (prefs.notifyNearTarget && pred.bill && h.target) {
    if (h.alertForecastEnabled && pred.bill.total > h.target) {
      out.push({
        key: `${prefix}forecast:${pred.cycle.start}`,
        kind: 'bill',
        titleTh: 'ค่าไฟอาจเกินเป้าหมาย',
        bodyTh: `${homeName}: ยอดประมาณการรอบนี้ ${baht(pred.bill.total)} สูงกว่าเป้า ${baht(h.target)}`,
        link: '/',
      });
    }
    if (h.alertPercentEnabled && pred.targetUsed !== null && pred.targetUsed >= h.alertPercent / 100) {
      out.push({
        key: `${prefix}percent:${pred.cycle.start}:${h.alertPercent}`,
        kind: 'bill',
        titleTh: `ใช้ไฟถึง ${h.alertPercent}% ของเป้าแล้ว`,
        bodyTh: `${homeName}: ถึงวันนี้ประมาณ ${baht(pred.costToDate ?? 0)} จากเป้า ${baht(h.target)} เหลืออีก ${pred.daysLeft} วัน`,
        link: '/',
      });
    }
  }
  if (prefs.notifyMonthlySummary && inputs.bills.length) {
    const bills = [...inputs.bills].sort((a, b) => (a.data.periodEnd < b.data.periodEnd ? 1 : -1));
    const [last, prev] = bills;
    const [y, m] = last.data.periodEnd.split('-').map(Number);
    const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const cmp = prev && prev.data.amount > 0 ? ` เทียบกับรอบก่อน ${pct((last.data.amount - prev.data.amount) / prev.data.amount)}` : '';
    out.push({
      key: `${prefix}summary:${last.id}`,
      kind: 'bill',
      titleTh: `สรุปค่าไฟเดือน${months[m - 1]} ${(y + 543) % 100}`,
      bodyTh: `${homeName}: ค่าไฟ ${baht(last.data.amount)} (${Math.round(last.data.kwh)} หน่วย)${cmp}`,
      link: '/insights',
    });
  }
  if (prefs.notifyTips) {
    const top = deriveTips(inputs, tipStates, bundle, now).find((t) => !t.done && (t.savingBaht ?? 0) >= 20);
    if (top) {
      out.push({
        key: `${prefix}tip:${top.id}`,
        kind: 'tip',
        titleTh: top.titleTh,
        bodyTh: `${top.reasonTh} ประหยัดได้ประมาณ ${baht(top.savingBaht ?? 0)} ต่อเดือน`,
        link: '/tips',
      });
    }
  }
  if (h.readingReminderDays && pred.lastReading) {
    const since = diffDays(pred.lastReading.date, toLocalDate(now));
    if (since >= h.readingReminderDays) {
      out.push({
        key: `${prefix}reading:${pred.lastReading.id}`,
        kind: 'reminder',
        titleTh: 'ถึงเวลาจดเลขมิเตอร์',
        bodyTh: `${homeName}: จดครั้งล่าสุดเมื่อ ${since} วันก่อน`,
        link: '/meter',
      });
    }
  }
  return out;
}
