/** Thai number / date formatting helpers for the UI. */
import { formatThaiDate, thaiMonthLong, thaiMonthShort, toLocalDate, type LocalDate } from '@nextwatt/shared';

export const baht = (n: number | null | undefined, digits = 0): string =>
  n === null || n === undefined || !Number.isFinite(n) ? '–' : `฿${n.toLocaleString('th-TH', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
export const baht2 = (n: number | null | undefined) => baht(n, 2);
export const num = (n: number | null | undefined, digits = 0): string =>
  n === null || n === undefined || !Number.isFinite(n) ? '–' : n.toLocaleString('th-TH', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const kwh = (n: number | null | undefined, digits = 1) => num(n, n !== null && n !== undefined && Math.abs(n) >= 100 ? 0 : digits);
export const pct = (f: number | null | undefined) =>
  f === null || f === undefined || !Number.isFinite(f) ? '–' : `${f >= 0 ? '+' : '−'}${Math.abs(Math.round(f * 100))}%`;
export const hours = (h: number) => (Number.isInteger(h) ? String(h) : h.toFixed(1));
export const date = (d: LocalDate | null | undefined, withYear = false) => (d ? formatThaiDate(d, withYear) : '–');
export const dateOf = (iso: string | null | undefined, withYear = false) => (iso ? formatThaiDate(toLocalDate(iso), withYear) : '–');
export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
export const dateTimeOf = (iso: string | null | undefined) => (iso ? `${dateOf(iso, true)} ${timeOf(iso)} น.` : '–');
export const monthLong = (d: LocalDate) => thaiMonthLong(Number(d.slice(5, 7)));
export const monthShort = (d: LocalDate) => thaiMonthShort(Number(d.slice(5, 7)));

/** Parse a user-typed number ("1,234.5") → number, or null if invalid. */
export function parseNum(s: string): number | null {
  const t = s.replace(/,/g, '').trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function relative(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'ยังไม่เคย';
  const s = Math.round((now - Date.parse(iso)) / 1000);
  if (s < 60) return 'เมื่อสักครู่';
  if (s < 3600) return `${Math.floor(s / 60)} นาทีที่แล้ว`;
  if (s < 86400) return `${Math.floor(s / 3600)} ชั่วโมงที่แล้ว`;
  return dateTimeOf(iso);
}
