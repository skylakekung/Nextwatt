/**
 * UI language. The Thai text is the key: `tr('บันทึกบิล')` returns the English
 * entry from i18n/en.ts when English is chosen, or the Thai text itself.
 * Placeholders {0}, {1}… are filled from the extra arguments.
 *
 * The language is read once at start-up; changing it reloads the app, so text
 * built when modules load is always in the chosen language. This module must
 * be imported first in main.tsx (before any @nextwatt/shared module), because
 * it installs the translator shared modules use.
 */
import { EN } from './i18n/en.ts';

export type Lang = 'th' | 'en';
const KEY = 'nextwatt.lang';

function stored(): Lang {
  try {
    return globalThis.localStorage?.getItem(KEY) === 'en' ? 'en' : 'th';
  } catch {
    return 'th';
  }
}

export const LANG: Lang = stored();

function fill(s: string, args: readonly unknown[]): string {
  return args.length ? s.replace(/\{(\d+)\}/g, (m, i: string) => (Number(i) < args.length ? String(args[Number(i)]) : m)) : s;
}

const THAI = /[\u0E01-\u0E3A\u0E40-\u0E5B]/;
let templates: { re: RegExp; key: string; literal: number }[] | null = null;
const matched = new Map<string, string>();

/**
 * Text that was filled in before it reached the app (notifications the server
 * wrote in Thai) has no exact entry. Match it against the Thai templates with
 * placeholders, translate the pieces that are known text themselves (month
 * names), keep the rest (home names, amounts) and fill the English template.
 */
function fromTemplate(s: string): string {
  const hit = matched.get(s);
  if (hit !== undefined) return hit;
  templates ??= Object.keys(EN).flatMap((key) => {
    const literal = key.replace(/\{\d+\}/g, '').replace(/[^\u0E01-\u0E3A\u0E40-\u0E5B]/g, '').length;
    // Only templates with enough fixed Thai text, so a user's own name never matches by accident.
    if (!/\{\d+\}/.test(key) || literal < 6) return [];
    const parts = key.split(/(\{\d+\})/).map((p) => (/^\{\d+\}$/.test(p) ? `(?<p${p.slice(1, -1)}>[\\s\\S]+?)` : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    try {
      return [{ key, literal, re: new RegExp(`^${parts.join('')}$`) }];
    } catch {
      return []; // a placeholder used twice
    }
  }).sort((a, b) => b.literal - a.literal);
  let out = s;
  for (const t of templates) {
    const m = t.re.exec(s);
    if (!m?.groups) continue;
    const args: string[] = [];
    for (const [name, v] of Object.entries(m.groups)) args[Number(name.slice(1))] = EN[v] ?? v; // names, amounts: as written
    out = fill(EN[t.key]!, args);
    break;
  }
  matched.set(s, out);
  return out;
}

function translate(s: string, args: readonly unknown[]): string {
  if (LANG !== 'en') return fill(s, args);
  const en = EN[s];
  if (en !== undefined) return fill(en, args);
  return args.length || !THAI.test(s) ? fill(s, args) : fromTemplate(s);
}

(globalThis as { __nextwattTr?: typeof translate }).__nextwattTr = translate;

export function tr(s: string, ...args: unknown[]): string;
export function tr<T extends null | undefined>(s: string | T, ...args: unknown[]): string | T;
export function tr(s: string | null | undefined, ...args: unknown[]): string | null | undefined {
  return typeof s === 'string' ? translate(s, args) : s;
}

/** Saves the choice and restarts the UI in that language. */
export function setLang(lang: Lang): void {
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    /* private mode: nothing to keep */
  }
  location.reload();
}

if (typeof document !== 'undefined') document.documentElement.lang = LANG;
