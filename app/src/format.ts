/** Number / date formatting helpers for the UI, in the chosen language. */
import { formatThaiDate, thaiMonthLong, thaiMonthShort, toLocalDate, type LocalDate } from '@nextwatt/shared';
import { LANG, tr } from './i18n.ts';

export const baht = (n: number | null | undefined, digits = 0): string =>
  n === null || n === undefined || !Number.isFinite(n) ? '–' : tr('฿{0}', n.toLocaleString('th-TH', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
export const baht2 = (n: number | null | undefined) => baht(n, 2);
export const num = (n: number | null | undefined, digits = 0): string =>
  n === null || n === undefined || !Number.isFinite(n) ? '–' : n.toLocaleString('th-TH', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const kwh = (n: number | null | undefined, digits = 1) => num(n, n !== null && n !== undefined && Math.abs(n) >= 100 ? 0 : digits);
export const pct = (f: number | null | undefined) =>
  f === null || f === undefined || !Number.isFinite(f) ? '–' : `${f >= 0 ? '+' : '−'}${Math.abs(Math.round(f * 100))}%`;
export const hours = (h: number) => (Number.isInteger(h) ? String(h) : h.toFixed(1));
const EN_MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const EN_MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Month names and years in the UI language: Buddhist era in Thai, Gregorian in English. */
export const monthShortOf = (m: number) => (LANG === 'en' ? (EN_MONTHS_SHORT[m - 1] ?? '') : thaiMonthShort(m));
export const monthLongOf = (m: number) => (LANG === 'en' ? (EN_MONTHS_LONG[m - 1] ?? '') : thaiMonthLong(m));
export const yearOf = (gregorian: number) => (LANG === 'en' ? gregorian : gregorian + 543);
/** "5 ธ.ค. 69" in Thai, "5 Dec 26" in English. */
function formatDate(d: LocalDate, withYear: boolean): string {
  if (LANG !== 'en') return formatThaiDate(d, withYear);
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  return `${day} ${monthShortOf(m)}${withYear ? ` ${String(y % 100).padStart(2, '0')}` : ''}`;
}
export const date = (d: LocalDate | null | undefined, withYear = false) => (d ? formatDate(d, withYear) : '–');
export const dateOf = (iso: string | null | undefined, withYear = false) => (iso ? formatDate(toLocalDate(iso), withYear) : '–');
export const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(LANG === 'en' ? 'en-GB' : 'th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
export const dateTimeOf = (iso: string | null | undefined) => (iso ? tr('{0} {1} น.', dateOf(iso, true), timeOf(iso)) : '–');
export const monthLong = (d: LocalDate) => monthLongOf(Number(d.slice(5, 7)));
export const monthShort = (d: LocalDate) => monthShortOf(Number(d.slice(5, 7)));

/** Parse a user-typed number ("1,234.5") → number, or null if invalid. */
export function parseNum(s: string): number | null {
  const t = s.replace(/,/g, '').trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function relative(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return tr('ยังไม่เคย');
  const s = Math.round((now - Date.parse(iso)) / 1000);
  if (s < 60) return tr('เมื่อสักครู่');
  if (s < 3600) return tr('{0} นาทีที่แล้ว', Math.floor(s / 60));
  if (s < 86400) return tr('{0} ชั่วโมงที่แล้ว', Math.floor(s / 3600));
  return dateTimeOf(iso);
}
