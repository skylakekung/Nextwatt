/**
 * Validation schemas shared by the API (authoritative) and the app (early
 * feedback). The server re-validates everything it receives.
 */
import { z } from 'zod';
import { isLocalDate } from './dates.ts';
import { tr } from './i18n.ts';

export const localDate = z.string().refine(isLocalDate, tr('ต้องเป็นวันที่ YYYY-MM-DD'));
const money = z.number().finite().min(0).max(10_000_000);
const kwh = z.number().finite().min(0).max(1_000_000);
const name = (max: number) => z.string().trim().min(1, tr('กรุณากรอกชื่อ')).max(max);

export const HOME_TYPES = ['house', 'townhome', 'condo', 'other'] as const;
export const HOME_TYPE_TH: Record<(typeof HOME_TYPES)[number], string> = {
  house: tr('บ้านเดี่ยว'),
  townhome: tr('ทาวน์โฮม'),
  condo: tr('คอนโด'),
  other: tr('อื่น ๆ'),
};

export const homeData = z.object({
  name: name(60),
  type: z.enum(HOME_TYPES),
  province: z.string().min(2).max(4),
  provider: z.enum(['MEA', 'PEA']),
  tariffPlan: z.enum(['normal', 'tou']),
  meterClass: z.enum(['small', 'standard']),
  meterReadDay: z.number().int().min(1).max(31),
  target: money.nullable(),
  alertPercent: z.number().int().min(10).max(100),
  alertPercentEnabled: z.boolean(),
  alertForecastEnabled: z.boolean(),
  readingReminderDays: z.number().int().min(1).max(31).nullable(),
});
export type HomeData = z.infer<typeof homeData>;

export const roomData = z.object({ name: name(40) });
export type RoomData = z.infer<typeof roomData>;

export const applianceData = z.object({
  name: name(60),
  kind: z.enum(['ac', 'fridge', 'water_heater', 'washer', 'tv', 'fan', 'light', 'computer', 'custom']),
  sizeId: z.string().max(20).nullable(),
  watts: z.number().finite().min(0.1).max(50_000),
  quantity: z.number().int().min(1).max(200),
  roomId: z.uuid().nullable(),
  hoursPerDay: z.number().finite().min(0).max(24),
  weekendHours: z.number().finite().min(0).max(24).nullable(),
  standbyEnabled: z.boolean(),
  standbyWatts: z.number().finite().min(0).max(500),
  usagePeriod: z.enum(['day', 'night', 'both']),
});
export type ApplianceData = z.infer<typeof applianceData>;

export const readingData = z
  .object({
    readAt: z.iso.datetime({ offset: true }),
    /** Normal (single-register) meter value. */
    value: kwh.nullable(),
    /** TOU meters: On-Peak and Off-Peak registers. */
    peak: kwh.nullable(),
    offPeak: kwh.nullable(),
    source: z.enum(['manual', 'bill']),
  })
  .refine((r) => r.value !== null || (r.peak !== null && r.offPeak !== null), {
    message: tr('ต้องมีเลขมิเตอร์'),
  });
export type ReadingData = z.infer<typeof readingData>;

export const billData = z
  .object({
    periodStart: localDate,
    periodEnd: localDate,
    kwh,
    amount: money,
    meterReading: kwh.nullable(),
    peakKwh: kwh.nullable(),
    offPeakKwh: kwh.nullable(),
    ftSatang: z.number().finite().min(-500).max(500).nullable(),
    vatAmount: money.nullable(),
  })
  .refine((b) => b.periodStart < b.periodEnd, { message: tr('วันเริ่มต้องก่อนวันสิ้นสุดรอบบิล'), path: ['periodEnd'] });
export type BillData = z.infer<typeof billData>;

export const calcData = z.object({
  name: name(60),
  watts: z.number().finite().min(0.1).max(50_000),
  hoursPerDay: z.number().finite().min(0).max(24),
  days: z.number().int().min(1).max(31),
  quantity: z.number().int().min(1).max(200),
});
export type CalcData = z.infer<typeof calcData>;

export const tipStateData = z.object({
  tipId: z.string().min(1).max(120),
  status: z.enum(['done', 'dismissed']),
});
export type TipStateData = z.infer<typeof tipStateData>;

export const RECORD_ENTITIES = ['room', 'appliance', 'reading', 'bill', 'calc', 'tipstate'] as const;
export type RecordEntity = (typeof RECORD_ENTITIES)[number];
export type SyncEntity = RecordEntity | 'home';

export const ENTITY_SCHEMAS = {
  home: homeData,
  room: roomData,
  appliance: applianceData,
  reading: readingData,
  bill: billData,
  calc: calcData,
  tipstate: tipStateData,
} as const;

export interface EntityDataMap {
  home: HomeData;
  room: RoomData;
  appliance: ApplianceData;
  reading: ReadingData;
  bill: BillData;
  calc: CalcData;
  tipstate: TipStateData;
}

/** Minimum role needed to write each entity. */
export const ENTITY_WRITE_ROLE: Record<SyncEntity, 'owner' | 'editor'> = {
  home: 'owner',
  room: 'editor',
  appliance: 'editor',
  reading: 'editor',
  bill: 'editor',
  calc: 'editor',
  tipstate: 'editor',
};

export const syncOp = z.object({
  opId: z.uuid(),
  entity: z.enum(['home', ...RECORD_ENTITIES]),
  id: z.uuid(),
  homeId: z.uuid(),
  op: z.enum(['upsert', 'delete']),
  /** Version the client last saw; null when creating. */
  baseVersion: z.number().int().min(0).nullable(),
  data: z.unknown().optional(),
});
export type SyncOp = z.infer<typeof syncOp>;

export type SyncOpResult =
  | { opId: string; status: 'applied'; version: number; seq: number }
  | { opId: string; status: 'conflict'; server: ServerRecord | null }
  | { opId: string; status: 'rejected'; code: string; message: string };

export interface ServerRecord<D = unknown> {
  id: string;
  homeId: string;
  entity: SyncEntity;
  version: number;
  seq: number;
  data: D | null;
  deleted: boolean;
  updatedAt: string;
  updatedBy: string | null;
}

export type Role = 'owner' | 'editor' | 'viewer';
export const ROLE_RANK: Record<Role, number> = { viewer: 1, editor: 2, owner: 3 };
export const ROLE_TH: Record<Role, string> = { owner: tr('เจ้าของบ้าน'), editor: tr('แก้ไขได้'), viewer: tr('ดูอย่างเดียว') };

// ---- Accounts -------------------------------------------------------------

export const PASSWORD_MIN = 8;
export const password = z
  .string()
  .min(PASSWORD_MIN, tr('รหัสผ่านอย่างน้อย {0} ตัวอักษร', PASSWORD_MIN))
  .max(128, tr('รหัสผ่านยาวเกินไป'));
export const email = z.string().trim().toLowerCase().pipe(z.email(tr('อีเมลไม่ถูกต้อง')).max(254));

/** Thai phone numbers are stored normalised as +66XXXXXXXXX (no leading 0). */
export function normalizeThaiPhone(input: string): string | null {
  const digits = input.replace(/[\s\-()]/g, '');
  let national: string;
  if (/^\+66\d{8,9}$/.test(digits)) national = digits.slice(3);
  else if (/^66\d{8,9}$/.test(digits)) national = digits.slice(2);
  else if (/^0\d{8,9}$/.test(digits)) national = digits.slice(1);
  else if (/^\d{8,9}$/.test(digits)) national = digits;
  else return null;
  if (national.startsWith('0')) return null;
  return `+66${national}`;
}

export const phone = z.string().transform((v, ctx) => {
  const n = normalizeThaiPhone(v);
  if (!n) {
    ctx.addIssue({ code: 'custom', message: tr('เบอร์โทรศัพท์ไม่ถูกต้อง') });
    return z.NEVER;
  }
  return n;
});

export function looksLikeEmail(s: string): boolean {
  return s.includes('@');
}

export const userPrefs = z.object({
  notifyNearTarget: z.boolean(),
  notifyMonthlySummary: z.boolean(),
  notifyTips: z.boolean(),
  consentAnalytics: z.boolean(),
  consentMarketing: z.boolean(),
});
export type UserPrefs = z.infer<typeof userPrefs>;
export const DEFAULT_PREFS: UserPrefs = {
  notifyNearTarget: true,
  notifyMonthlySummary: true,
  notifyTips: true,
  consentAnalytics: false,
  consentMarketing: false,
};

export const TERMS_VERSION = '2026-12-01';
export const PRIVACY_VERSION = '2026-12-01';
