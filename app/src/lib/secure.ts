/**
 * Session token storage.
 *
 * Native: capacitor-secure-storage-plugin keeps the value in the iOS Keychain
 * and in Android EncryptedSharedPreferences / Keystore-backed AES. The token
 * is never written to Preferences or logs.
 *
 * Web (development only): the plugin's web fallback is localStorage, which is
 * not secure storage — acceptable for browser debugging, documented in
 * docs/LIMITATIONS.md.
 */
import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin';

export interface SecretStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export const secureStore: SecretStore = {
  async get(key) {
    try {
      return (await SecureStoragePlugin.get({ key })).value;
    } catch {
      return null; // "Item with given key does not exist"
    }
  },
  async set(key, value) {
    await SecureStoragePlugin.set({ key, value });
  },
  async remove(key) {
    try {
      await SecureStoragePlugin.remove({ key });
    } catch {
      /* already gone */
    }
  },
};

export class MemorySecretStore implements SecretStore {
  map = new Map<string, string>();
  async get(key: string) {
    return this.map.get(key) ?? null;
  }
  async set(key: string, value: string) {
    this.map.set(key, value);
  }
  async remove(key: string) {
    this.map.delete(key);
  }
}
