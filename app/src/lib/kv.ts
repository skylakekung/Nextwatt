/**
 * Key-value persistence used for all local app data.
 *
 * On devices this is @capacitor/preferences (SharedPreferences on Android,
 * UserDefaults on iOS); in a browser the same plugin falls back to
 * localStorage. Tests use MemoryKV. Values survive app restarts.
 *
 * Secrets (the session token) never go here — see secure.ts.
 */
import { Preferences } from '@capacitor/preferences';

export interface KVStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export const preferencesKV: KVStore = {
  async get(key) {
    return (await Preferences.get({ key })).value;
  },
  async set(key, value) {
    await Preferences.set({ key, value });
  },
  async remove(key) {
    await Preferences.remove({ key });
  },
  async keys() {
    return (await Preferences.keys()).keys;
  },
};

export class MemoryKV implements KVStore {
  map = new Map<string, string>();
  /** Test hook: throw on the next N writes to simulate a crash mid-operation. */
  failWrites = 0;
  async get(key: string) {
    return this.map.get(key) ?? null;
  }
  async set(key: string, value: string) {
    if (this.failWrites > 0) {
      this.failWrites--;
      throw new Error('simulated storage failure');
    }
    this.map.set(key, value);
  }
  async remove(key: string) {
    this.map.delete(key);
  }
  async keys() {
    return [...this.map.keys()];
  }
}

export async function getJson<T>(kv: KVStore, key: string): Promise<T | null> {
  const raw = await kv.get(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function setJson(kv: KVStore, key: string, value: unknown): Promise<void> {
  await kv.set(key, JSON.stringify(value));
}
