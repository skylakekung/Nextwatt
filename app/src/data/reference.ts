/**
 * Tariff reference data cache (shared by guests and signed-in users).
 *
 * The app ships with NO built-in tariff table: rates come from the server
 * (`GET /v1/reference/tariffs`) and are cached with the time they were
 * retrieved. The cached copy is used offline, but the UI always shows its
 * effective date and retrieval time, warns when it is old or does not cover
 * the current billing cycle, and offers a refresh. If nothing has ever been
 * downloaded, bill calculations are disabled with an explanation.
 */
import type { TariffBundle } from '@nextwatt/shared';
import { getJson, setJson, type KVStore } from '../lib/kv.ts';
import type { Api } from '../lib/api.ts';
import { tr } from '../i18n.ts';

export interface CachedTariffs {
  bundle: TariffBundle;
  etag: string | null;
  /** When this device downloaded (or re-validated) the data. */
  retrievedAt: string;
  servedAt: string | null;
}

export interface ReferenceState {
  cached: CachedTariffs | null;
  refreshing: boolean;
  lastError: string | null;
  lastAttemptAt: string | null;
}

const KEY = 'nw:ref:tariffs';
/** After this long without a successful check the data is labelled "may be out of date". */
export const REFERENCE_MAX_AGE_MS = 7 * 24 * 3600_000;

export class ReferenceData {
  kv: KVStore;
  api: Api;
  state: ReferenceState = { cached: null, refreshing: false, lastError: null, lastAttemptAt: null };
  private listeners = new Set<() => void>();
  private inflight: Promise<'updated' | 'unchanged' | 'failed'> | null = null;

  constructor(kv: KVStore, api: Api) {
    this.kv = kv;
    this.api = api;
  }

  async load(): Promise<void> {
    this.set({ cached: await getJson<CachedTariffs>(this.kv, KEY) });
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(p: Partial<ReferenceState>) {
    this.state = { ...this.state, ...p };
    for (const fn of this.listeners) fn();
  }

  get bundle(): TariffBundle | null {
    return this.state.cached?.bundle ?? null;
  }

  /** True when the last successful check is older than REFERENCE_MAX_AGE_MS. */
  isOld(now = Date.now()): boolean {
    const c = this.state.cached;
    return !!c && now - Date.parse(c.retrievedAt) > REFERENCE_MAX_AGE_MS;
  }

  refresh(): Promise<'updated' | 'unchanged' | 'failed'> {
    if (this.inflight) return this.inflight;
    this.inflight = (async () => {
      this.set({ refreshing: true, lastAttemptAt: new Date().toISOString() });
      try {
        const c = this.state.cached;
        const res = await this.api.raw<{ bundle: TariffBundle; servedAt: string }>('GET', '/v1/reference/tariffs', undefined, {
          auth: false,
          headers: c?.etag ? { 'if-none-match': c.etag } : {},
        });
        const now = new Date().toISOString();
        if (res.status === 304 && c) {
          const next = { ...c, retrievedAt: now };
          await setJson(this.kv, KEY, next);
          this.set({ cached: next, refreshing: false, lastError: null });
          return 'unchanged' as const;
        }
        if (!res.body?.bundle || res.body.bundle.schemaVersion !== 1) throw new Error(tr('รูปแบบข้อมูลอัตราค่าไฟไม่รองรับ อัปเดตแอปเป็นเวอร์ชันล่าสุด'));
        const next: CachedTariffs = { bundle: res.body.bundle, etag: res.headers.get('etag'), retrievedAt: now, servedAt: res.body.servedAt ?? null };
        await setJson(this.kv, KEY, next);
        this.set({ cached: next, refreshing: false, lastError: null });
        return 'updated' as const;
      } catch (e) {
        this.set({ refreshing: false, lastError: e instanceof Error ? e.message : String(e) });
        return 'failed' as const;
      }
    })().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }
}
