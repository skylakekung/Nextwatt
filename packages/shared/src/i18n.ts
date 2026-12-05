/**
 * Translation hook for the few shared modules that produce user-facing text
 * (tips, tariff warnings, validation messages). The Thai text is the key.
 *
 * The app installs a translator on globalThis before any shared module loads
 * (app/src/i18n.ts). The server installs none, so it keeps Thai.
 * Placeholders {0}, {1}… are filled from the extra arguments.
 */
type Translator = (s: string, args: readonly unknown[]) => string;

export function fill(s: string, args: readonly unknown[]): string {
  return args.length ? s.replace(/\{(\d+)\}/g, (m, i: string) => (Number(i) < args.length ? String(args[Number(i)]) : m)) : s;
}

export function tr(s: string, ...args: unknown[]): string;
export function tr<T extends null | undefined>(s: string | T, ...args: unknown[]): string | T;
export function tr(s: string | null | undefined, ...args: unknown[]): string | null | undefined {
  if (typeof s !== 'string') return s;
  const f = (globalThis as { __nextwattTr?: Translator }).__nextwattTr;
  return f ? f(s, args) : fill(s, args);
}
