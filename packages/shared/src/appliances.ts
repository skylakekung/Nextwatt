/**
 * Appliance presets and energy maths.
 *
 * Preset wattages are TYPICAL starting values only (see docs/LIMITATIONS.md):
 * the UI always shows them as editable suggestions and tells the user to read
 * the rating plate. BTU is cooling capacity, not electrical input, so AC watts
 * come from the preset table per size, never from a BTU formula.
 */

export type ApplianceKind =
  | 'ac'
  | 'fridge'
  | 'water_heater'
  | 'washer'
  | 'tv'
  | 'fan'
  | 'light'
  | 'computer'
  | 'custom';

export type UsagePeriod = 'day' | 'night' | 'both';

export interface PresetSize {
  id: string;
  labelTh: string;
  watts: number;
  standbyWatts: number;
}

export interface AppliancePreset {
  kind: Exclude<ApplianceKind, 'custom'>;
  nameTh: string;
  hintTh: string;
  sizeLabelTh: string;
  sizes: PresetSize[];
  defaultSize: string;
  defaultHours: number;
  defaultRoom: string | null;
  defaultPeriod: UsagePeriod;
  /** Hours per day above which a "long usage" tip fires (null = never). */
  longUseHours: number | null;
}

export const APPLIANCE_PRESETS: AppliancePreset[] = [
  {
    kind: 'ac',
    nameTh: 'เครื่องปรับอากาศ',
    hintTh: 'เลือกขนาด BTU',
    sizeLabelTh: 'ขนาด (BTU)',
    sizes: [
      { id: '9000', labelTh: '9,000', watts: 750, standbyWatts: 3 },
      { id: '12000', labelTh: '12,000', watts: 1000, standbyWatts: 3 },
      { id: '18000', labelTh: '18,000', watts: 1550, standbyWatts: 3 },
      { id: '24000', labelTh: '24,000', watts: 2100, standbyWatts: 3 },
    ],
    defaultSize: '12000',
    defaultHours: 8,
    defaultRoom: 'ห้องนอน',
    defaultPeriod: 'night',
    longUseHours: 8,
  },
  {
    kind: 'fridge',
    nameTh: 'ตู้เย็น',
    hintTh: 'เลือกขนาดคิว',
    sizeLabelTh: 'ขนาด (คิว)',
    sizes: [
      { id: '5', labelTh: '5 คิว', watts: 30, standbyWatts: 0 },
      { id: '7', labelTh: '7 คิว', watts: 35, standbyWatts: 0 },
      { id: '10', labelTh: '10 คิว', watts: 45, standbyWatts: 0 },
      { id: '14', labelTh: '14 คิว', watts: 60, standbyWatts: 0 },
      { id: '20', labelTh: '20 คิว', watts: 80, standbyWatts: 0 },
    ],
    defaultSize: '7',
    defaultHours: 24,
    defaultRoom: 'ครัว',
    defaultPeriod: 'both',
    longUseHours: null,
  },
  {
    kind: 'water_heater',
    nameTh: 'เครื่องทำน้ำอุ่น',
    hintTh: 'เลือกกำลังไฟ',
    sizeLabelTh: 'กำลังไฟ',
    sizes: [
      { id: '3500', labelTh: '3,500 W', watts: 3500, standbyWatts: 0 },
      { id: '4500', labelTh: '4,500 W', watts: 4500, standbyWatts: 0 },
      { id: '6000', labelTh: '6,000 W', watts: 6000, standbyWatts: 0 },
    ],
    defaultSize: '4500',
    defaultHours: 0.5,
    defaultRoom: 'ห้องน้ำ',
    defaultPeriod: 'both',
    longUseHours: 1,
  },
  {
    kind: 'washer',
    nameTh: 'เครื่องซักผ้า',
    hintTh: '',
    sizeLabelTh: 'ประเภท',
    sizes: [
      { id: 'top', labelTh: 'ฝาบน', watts: 450, standbyWatts: 1 },
      { id: 'front', labelTh: 'ฝาหน้า', watts: 600, standbyWatts: 1 },
    ],
    defaultSize: 'top',
    defaultHours: 1,
    defaultRoom: null,
    defaultPeriod: 'day',
    longUseHours: null,
  },
  {
    kind: 'tv',
    nameTh: 'โทรทัศน์',
    hintTh: 'เลือกขนาดจอ',
    sizeLabelTh: 'ขนาดจอ',
    sizes: [
      { id: '32', labelTh: '32"', watts: 50, standbyWatts: 1 },
      { id: '43', labelTh: '43"', watts: 80, standbyWatts: 1 },
      { id: '55', labelTh: '55"', watts: 120, standbyWatts: 1 },
      { id: '65', labelTh: '65"', watts: 160, standbyWatts: 1 },
    ],
    defaultSize: '43',
    defaultHours: 4,
    defaultRoom: 'ห้องนั่งเล่น',
    defaultPeriod: 'both',
    longUseHours: null,
  },
  {
    kind: 'fan',
    nameTh: 'พัดลม',
    hintTh: 'ตั้งโต๊ะ ตั้งพื้น เพดาน',
    sizeLabelTh: 'ชนิด',
    sizes: [
      { id: 'desk', labelTh: 'ตั้งโต๊ะ', watts: 40, standbyWatts: 0 },
      { id: 'floor', labelTh: 'ตั้งพื้น', watts: 55, standbyWatts: 0 },
      { id: 'ceiling', labelTh: 'เพดาน', watts: 70, standbyWatts: 0 },
    ],
    defaultSize: 'floor',
    defaultHours: 8,
    defaultRoom: 'ห้องนอน',
    defaultPeriod: 'both',
    longUseHours: null,
  },
  {
    kind: 'light',
    nameTh: 'หลอดไฟ',
    hintTh: 'LED ฟลูออเรสเซนต์ หลอดไส้',
    sizeLabelTh: 'ชนิดหลอด',
    sizes: [
      { id: 'led', labelTh: 'LED', watts: 10, standbyWatts: 0 },
      { id: 'fluorescent', labelTh: 'ฟลูออเรสเซนต์', watts: 40, standbyWatts: 0 },
      { id: 'incandescent', labelTh: 'หลอดไส้', watts: 60, standbyWatts: 0 },
    ],
    defaultSize: 'led',
    defaultHours: 6,
    defaultRoom: null,
    defaultPeriod: 'night',
    longUseHours: null,
  },
  {
    kind: 'computer',
    nameTh: 'คอมพิวเตอร์',
    hintTh: '',
    sizeLabelTh: 'ชนิด',
    sizes: [
      { id: 'laptop', labelTh: 'โน้ตบุ๊ก', watts: 50, standbyWatts: 2 },
      { id: 'desktop', labelTh: 'ตั้งโต๊ะ', watts: 200, standbyWatts: 3 },
    ],
    defaultSize: 'desktop',
    defaultHours: 6,
    defaultRoom: null,
    defaultPeriod: 'day',
    longUseHours: null,
  },
];

export function presetFor(kind: ApplianceKind): AppliancePreset | undefined {
  return APPLIANCE_PRESETS.find((p) => p.kind === kind);
}

export function presetSize(kind: ApplianceKind, sizeId: string | null | undefined): PresetSize | undefined {
  const p = presetFor(kind);
  return p?.sizes.find((s) => s.id === sizeId);
}

export interface ApplianceUsage {
  watts: number;
  quantity: number;
  hoursPerDay: number;
  /** Separate Saturday/Sunday hours, or null to use hoursPerDay every day. */
  weekendHours: number | null;
  standbyEnabled: boolean;
  standbyWatts: number;
  usagePeriod: UsagePeriod;
}

/** Average hours on per day across a week. */
export function averageHours(a: Pick<ApplianceUsage, 'hoursPerDay' | 'weekendHours'>): number {
  if (a.weekendHours === null || a.weekendHours === undefined) return a.hoursPerDay;
  return (5 * a.hoursPerDay + 2 * a.weekendHours) / 7;
}

export interface DailyEnergy {
  /** Average kWh per day (week-averaged). */
  kwh: number;
  /** Of which consumed in the TOU On-Peak window. */
  peakKwh: number;
  activeKwh: number;
  standbyKwh: number;
}

const PEAK_HOURS = 13; // 09:00–22:00

/**
 * Average daily energy of one appliance entry (all units), including standby
 * for the hours it is off. kWh = W × h × quantity / 1000.
 *
 * TOU split (estimate only — actual TOU bills come from the meter registers):
 * "day" use is assumed to fall inside the weekday peak window, "night" outside
 * it, "both" spread evenly over 24 h. Weekends are always off-peak.
 */
export function dailyEnergy(a: ApplianceUsage): DailyEnergy {
  const q = Math.max(0, a.quantity);
  const wd = clampHours(a.hoursPerDay);
  const we = a.weekendHours === null || a.weekendHours === undefined ? wd : clampHours(a.weekendHours);
  const sb = a.standbyEnabled ? Math.max(0, a.standbyWatts) : 0;
  const activeWeek = (5 * wd + 2 * we) * a.watts * q;
  const standbyWeek = (5 * (24 - wd) + 2 * (24 - we)) * sb * q;
  let peakActiveWeek = 0;
  if (a.usagePeriod === 'day') peakActiveWeek = 5 * Math.min(wd, PEAK_HOURS) * a.watts * q;
  else if (a.usagePeriod === 'both') peakActiveWeek = 5 * wd * (PEAK_HOURS / 24) * a.watts * q;
  const peakStandbyWeek = 5 * (24 - wd) * (PEAK_HOURS / 24) * sb * q;
  const activeKwh = activeWeek / 7 / 1000;
  const standbyKwh = standbyWeek / 7 / 1000;
  return {
    kwh: activeKwh + standbyKwh,
    peakKwh: (peakActiveWeek + peakStandbyWeek) / 7 / 1000,
    activeKwh,
    standbyKwh,
  };
}

function clampHours(h: number): number {
  return Math.min(24, Math.max(0, Number.isFinite(h) ? h : 0));
}

/** Days per "month" used for per-month figures on the appliance screens. */
export const AVERAGE_MONTH_DAYS = 30;
