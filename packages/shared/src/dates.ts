/**
 * Date helpers. NEXTWATT works in Thai local time (Asia/Bangkok, UTC+7, no DST)
 * on every device and on the server, so billing-cycle boundaries are identical
 * no matter where the code runs.
 */

export const BKK_OFFSET_MS = 7 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

/** A calendar date in Bangkok time, formatted YYYY-MM-DD. */
export type LocalDate = string;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isLocalDate(s: unknown): s is LocalDate {
  if (typeof s !== 'string') return false;
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= daysInMonth(y, mo);
}

export function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** Bangkok calendar date for an instant. */
export function toLocalDate(instant: Date | string | number): LocalDate {
  const t = new Date(instant).getTime() + BKK_OFFSET_MS;
  return new Date(t).toISOString().slice(0, 10);
}

/** Midnight (start of day) Bangkok time for a local date, as epoch ms. */
export function localDateStartMs(d: LocalDate): number {
  const m = DATE_RE.exec(d);
  if (!m) throw new Error(`Invalid date ${d}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - BKK_OFFSET_MS;
}

export function addDays(d: LocalDate, n: number): LocalDate {
  return toLocalDate(localDateStartMs(d) + n * DAY_MS + 12 * 3600 * 1000);
}

/** Whole days from a to b (b - a). */
export function diffDays(a: LocalDate, b: LocalDate): number {
  return Math.round((localDateStartMs(b) - localDateStartMs(a)) / DAY_MS);
}

/** Fractional days between two instants. */
export function diffDaysExact(a: Date | string | number, b: Date | string | number): number {
  return (new Date(b).getTime() - new Date(a).getTime()) / DAY_MS;
}

export function parts(d: LocalDate): { y: number; m: number; d: number } {
  const m = DATE_RE.exec(d);
  if (!m) throw new Error(`Invalid date ${d}`);
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

function fmt(y: number, m: number, d: number): LocalDate {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Day of week in Bangkok time, 0 = Sunday. */
export function dayOfWeek(d: LocalDate): number {
  const { y, m, d: dd } = parts(d);
  return new Date(Date.UTC(y, m - 1, dd)).getUTCDay();
}

/** The read day clamped to the length of the given month (e.g. 31 -> 28 in Feb). */
function readDayIn(y: number, m: number, readDay: number): LocalDate {
  return fmt(y, m, Math.min(readDay, daysInMonth(y, m)));
}

function shiftMonth(y: number, m: number, delta: number): { y: number; m: number } {
  const idx = y * 12 + (m - 1) + delta;
  return { y: Math.floor(idx / 12), m: (idx % 12) + 1 };
}

export interface BillingCycle {
  /** First day of the cycle (the utility's meter-reading day). */
  start: LocalDate;
  /** Day the next reading happens; the cycle covers [start, end). */
  end: LocalDate;
  days: number;
}

/**
 * The billing cycle that contains `today`. A cycle starts on the utility's
 * meter-reading day for the home (not the calendar month) and ends on the next
 * month's reading day.
 */
export function billingCycleFor(today: LocalDate, meterReadDay: number, offset = 0): BillingCycle {
  const rd = Math.min(Math.max(Math.round(meterReadDay), 1), 31);
  const { y, m } = parts(today);
  let startYm = { y, m };
  if (readDayIn(y, m, rd) > today) startYm = shiftMonth(y, m, -1);
  startYm = shiftMonth(startYm.y, startYm.m, offset);
  const endYm = shiftMonth(startYm.y, startYm.m, 1);
  const start = readDayIn(startYm.y, startYm.m, rd);
  const end = readDayIn(endYm.y, endYm.m, rd);
  return { start, end, days: diffDays(start, end) };
}

const TH_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const TH_MONTHS_LONG = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

export function thaiMonthShort(month1: number): string {
  return TH_MONTHS_SHORT[month1 - 1] ?? '';
}
export function thaiMonthLong(month1: number): string {
  return TH_MONTHS_LONG[month1 - 1] ?? '';
}
/** e.g. "5 ธ.ค. 69" (Buddhist era, 2-digit). */
export function formatThaiDate(d: LocalDate, withYear = true): string {
  const p = parts(d);
  const be = (p.y + 543) % 100;
  return `${p.d} ${thaiMonthShort(p.m)}${withYear ? ` ${String(be).padStart(2, '0')}` : ''}`;
}
