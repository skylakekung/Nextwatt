/**
 * AppModel — the app's single non-React state container.
 *
 * Modes:
 *   loading  → reading local storage at start-up
 *   welcome  → nobody signed in and the guest has not started (Welcome screen)
 *   guest    → local-only data in the `guest` namespace; nothing is sent to
 *              the server except anonymous requests for tariff reference data
 *   user     → signed in; data in `user:<id>` with an offline sync queue
 *
 * The session token lives in secure storage; the cached profile lives in
 * Preferences so a signed-in user can open the app offline.
 */
import { DEFAULT_PREFS, deriveAlerts, type UserPrefs } from '@nextwatt/shared';
import { Api, ApiError, NetworkError } from '../lib/api.ts';
import { Connectivity } from '../lib/connectivity.ts';
import { getJson, setJson, type KVStore } from '../lib/kv.ts';
import type { SecretStore } from '../lib/secure.ts';
import { LocalDb } from './local-db.ts';
import { migrateGuest, pendingMigration, type MigrationResult, type MigrationStage } from './migration.ts';
import { ReferenceData } from './reference.ts';
import { SyncEngine } from './sync.ts';
import { homeInputs } from './selectors.ts';
import { tr } from '../i18n.ts';

export interface Profile {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  avatar: string | null;
  prefs: UserPrefs;
  emailVerified: boolean;
  termsVersion: string | null;
  createdAt: string;
}

export interface AppAlert {
  id: string;
  homeId: string | null;
  kind: 'bill' | 'tip' | 'reminder' | string;
  titleTh: string;
  bodyTh: string;
  link: string | null;
  createdAt: string;
  read: boolean;
}

export interface DeviceState {
  /** Guest confirmed the "data stays on this device" popup. */
  guestStarted: boolean;
  guestBannerHiddenUntil: string | null;
  guestPrefs: UserPrefs;
  guestAlerts: AppAlert[];
  lastUserId: string | null;
}

export type Mode = 'loading' | 'welcome' | 'guest' | 'user';

const TOKEN_KEY = 'nw.session.token';
const DEVICE_KEY = 'nw:device';
const DEFAULT_DEVICE: DeviceState = { guestStarted: false, guestBannerHiddenUntil: null, guestPrefs: DEFAULT_PREFS, guestAlerts: [], lastUserId: null };

export interface AppModelDeps {
  kv: KVStore;
  secrets: SecretStore;
  baseUrl: string;
  fetchImpl?: typeof fetch;
  connectivity?: Connectivity;
}

export class AppModel {
  kv: KVStore;
  secrets: SecretStore;
  api: Api;
  conn: Connectivity;
  ref: ReferenceData;
  guest: LocalDb;
  userDb: LocalDb | null = null;
  sync: SyncEngine | null = null;
  mode: Mode = 'loading';
  token: string | null = null;
  user: Profile | null = null;
  pendingEmail: string | null = null;
  device: DeviceState = DEFAULT_DEVICE;
  alerts: { list: AppAlert[]; fetchedAt: string | null; loading: boolean; error: string | null } = { list: [], fetchedAt: null, loading: false, error: null };
  /** Set when the server rejected our session (password reset elsewhere, account deleted). */
  sessionExpired = false;
  rev = 0;
  private listeners = new Set<() => void>();
  private unsubs: (() => void)[] = [];
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay = 5_000;

  constructor(deps: AppModelDeps) {
    this.kv = deps.kv;
    this.secrets = deps.secrets;
    this.conn = deps.connectivity ?? new Connectivity(() => this.probe());
    this.api = new Api({
      baseUrl: deps.baseUrl,
      fetchImpl: deps.fetchImpl,
      getToken: () => this.token,
      onUnauthorized: () => void this.onUnauthorized(),
      onReachability: (ok) => this.conn.reportReachability(ok),
    });
    this.ref = new ReferenceData(this.kv, this.api);
    this.guest = new LocalDb(this.kv, 'guest', false);
  }

  private async probe(): Promise<boolean> {
    try {
      await this.api.raw('GET', '/health', undefined, { auth: false, timeoutMs: 5_000 });
      return true;
    } catch (e) {
      return e instanceof ApiError; // any HTTP answer means the server is reachable
    }
  }

  // ---- subscription -----------------------------------------------------------

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  emit(): void {
    this.rev++;
    for (const fn of this.listeners) fn();
  }

  get db(): LocalDb {
    return this.mode === 'user' && this.userDb ? this.userDb : this.guest;
  }
  get prefs(): UserPrefs {
    return this.mode === 'user' && this.user ? this.user.prefs : this.device.guestPrefs;
  }
  get isGuest(): boolean {
    return this.mode !== 'user';
  }

  // ---- start-up ---------------------------------------------------------------

  async init(): Promise<void> {
    this.device = { ...DEFAULT_DEVICE, ...((await getJson<DeviceState>(this.kv, DEVICE_KEY)) ?? {}) };
    await this.ref.load();
    await this.guest.load();
    this.unsubs.push(
      this.guest.subscribe(() => {
        this.emit();
        this.scheduleGuestAlerts();
      }),
    );
    this.unsubs.push(this.ref.subscribe(() => this.emit()));
    this.unsubs.push(this.conn.subscribeAll(() => this.emit()));
    this.unsubs.push(this.conn.on('reconnect', () => void this.onReconnect()));
    await this.conn.start();

    this.token = await this.secrets.get(TOKEN_KEY);
    const cachedUser = this.device.lastUserId ? await getJson<Profile>(this.kv, `nw:user:${this.device.lastUserId}:profile`) : null;
    if (this.token && cachedUser) {
      this.user = cachedUser;
      await this.openUserDb(cachedUser.id);
      this.mode = 'user';
      void this.refreshMe();
    } else {
      if (this.token) await this.secrets.remove(TOKEN_KEY);
      this.token = null;
      this.mode = this.device.guestStarted || this.guest.homes().length ? 'guest' : 'welcome';
    }
    this.emit();
    // Reference data: refresh in the background; a failure leaves the cache.
    if (!this.ref.state.cached || this.ref.isOld()) void this.ref.refresh();
    if (this.mode === 'user') this.requestSync(0);
    else this.scheduleGuestAlerts(0);
  }

  private async openUserDb(userId: string): Promise<void> {
    this.closeUserDb();
    this.userDb = await new LocalDb(this.kv, `user:${userId}`, true).load();
    this.sync = new SyncEngine(this.userDb, this.api);
    const u1 = this.userDb.subscribe((c) => {
      this.emit();
      if (c.kind === 'local') this.requestSync(1_500);
    });
    const u2 = this.sync.subscribe(() => this.emit());
    this.userUnsubs = [u1, u2];
  }
  private userUnsubs: (() => void)[] = [];
  private closeUserDb() {
    for (const u of this.userUnsubs) u();
    this.userUnsubs = [];
    this.userDb = null;
    this.sync = null;
  }

  async saveDevice(p: Partial<DeviceState>): Promise<void> {
    this.device = { ...this.device, ...p };
    await setJson(this.kv, DEVICE_KEY, this.device);
    this.emit();
  }

  // ---- sync scheduling --------------------------------------------------------

  /** Ask for a sync soon. Coalesces requests; retries with backoff on failure. */
  requestSync(delayMs = 1_000): void {
    if (this.mode !== 'user' || !this.sync) return;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      void this.syncNow().catch(() => undefined);
    }, delayMs);
  }

  async syncNow(): Promise<void> {
    if (!this.sync) return;
    if (!this.conn.state.online) throw new NetworkError(tr('ออฟไลน์อยู่ จะซิงก์ให้เมื่อเชื่อมต่อได้'));
    try {
      await this.sync.sync();
      this.retryDelay = 5_000;
      if (this.sync.db.outbox.length) this.requestSync(2_000);
    } catch (e) {
      if (e instanceof NetworkError) {
        this.requestSync(this.retryDelay);
        this.retryDelay = Math.min(this.retryDelay * 2, 5 * 60_000);
      }
      throw e;
    }
  }

  /** Back online: resume sync, refresh reference data, reload alerts. */
  reconnectReport: { at: string; ok: boolean; message: string } | null = null;
  private async onReconnect(): Promise<void> {
    const problems: string[] = [];
    if (this.mode === 'user') {
      try {
        await this.sync?.sync();
      } catch (e) {
        problems.push(tr('ซิงก์ไม่สำเร็จ: {0}', (e as Error).message));
      }
    }
    const r = await this.ref.refresh();
    if (r === 'failed') problems.push(tr('อัปเดตอัตราค่าไฟไม่สำเร็จ'));
    if (this.mode === 'user') void this.loadAlerts();
    this.reconnectReport = { at: new Date().toISOString(), ok: problems.length === 0, message: problems.join(' · ') };
    this.emit();
  }

  /** App returned to the foreground. */
  onResume(): void {
    void this.conn.check();
    if (this.mode === 'user') {
      this.requestSync(300);
      void this.refreshMe();
    }
    if (this.ref.isOld()) void this.ref.refresh();
  }

  // ---- guest ----------------------------------------------------------------

  async startGuest(): Promise<void> {
    await this.saveDevice({ guestStarted: true });
    this.mode = 'guest';
    this.emit();
    if (!this.ref.state.cached) void this.ref.refresh();
  }

  hasGuestData(): boolean {
    return this.guest.homes().length > 0;
  }

  /** Permanently remove guest data from this device. */
  async wipeGuest(): Promise<void> {
    await this.guest.wipe();
    await this.kv.remove('nw:guest:migration');
    await this.saveDevice({ guestStarted: false, guestAlerts: [], guestBannerHiddenUntil: null, guestPrefs: DEFAULT_PREFS });
    if (this.mode === 'guest') this.mode = 'welcome';
    this.emit();
  }

  async migrateGuest(onStage?: (s: MigrationStage) => void): Promise<MigrationResult> {
    if (!this.user || !this.userDb || !this.sync) throw new Error(tr('ต้องเข้าสู่ระบบก่อน'));
    const r = await migrateGuest({ kv: this.kv, api: this.api, guest: this.guest, userId: this.user.id, userDb: this.userDb, sync: this.sync, onStage });
    await this.saveDevice({ guestStarted: false, guestAlerts: [] });
    return r;
  }

  pendingMigration() {
    return pendingMigration(this.kv);
  }

  // ---- auth -------------------------------------------------------------------

  private async startSession(token: string, user: Profile): Promise<void> {
    this.token = token;
    await this.secrets.set(TOKEN_KEY, token);
    await this.setUser(user);
    await this.openUserDb(user.id);
    await this.saveDevice({ lastUserId: user.id });
    this.sessionExpired = false;
    this.mode = 'user';
    this.emit();
    await this.syncNow().catch(() => undefined);
    void this.loadAlerts();
  }

  private async setUser(user: Profile) {
    this.user = user;
    await setJson(this.kv, `nw:user:${user.id}:profile`, user);
    this.emit();
  }

  async login(identifier: string, password: string): Promise<void> {
    const r = await this.api.post<{ token: string; user: Profile }>('/v1/auth/login', { identifier, password, device: deviceName() }, { auth: false });
    await this.startSession(r.token, r.user);
  }

  register(body: { name: string; email: string; phone: string | null; password: string }) {
    return this.api.post<{ email: string; resendAfterSeconds: number }>('/v1/auth/register', { ...body, acceptTerms: true }, { auth: false });
  }

  async verifyEmail(email: string, code: string): Promise<void> {
    const r = await this.api.post<{ token: string; user: Profile }>('/v1/auth/verify-email', { email, code, device: deviceName() }, { auth: false });
    await this.startSession(r.token, r.user);
  }

  resendCode(email: string) {
    return this.api.post<{ resendAfterSeconds: number }>('/v1/auth/resend-code', { email }, { auth: false });
  }

  forgotPassword(identifier: string) {
    return this.api.post<{ expiresInMinutes: number }>('/v1/auth/forgot-password', { identifier }, { auth: false });
  }

  /**
   * Sign out. The server session is revoked when online. The account's local
   * copy is removed from the device (it is safe on the server) — unless it has
   * unsynced changes and `discardUnsynced` is false, in which case this throws
   * so the UI can warn first.
   */
  async logout(opts: { discardUnsynced?: boolean } = {}): Promise<void> {
    const db = this.userDb;
    if (db && db.outbox.length && !opts.discardUnsynced) throw new UnsyncedChangesError(db.outbox.length);
    if (this.token) await this.api.post('/v1/auth/logout').catch(() => undefined);
    await this.clearSession(true);
  }

  private async clearSession(wipeLocal: boolean) {
    const uid = this.user?.id;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    if (wipeLocal && this.userDb) await this.userDb.wipe();
    if (wipeLocal && uid) await this.kv.remove(`nw:user:${uid}:profile`);
    this.closeUserDb();
    await this.secrets.remove(TOKEN_KEY);
    this.token = null;
    this.user = null;
    this.alerts = { list: [], fetchedAt: null, loading: false, error: null };
    this.mode = this.hasGuestData() || this.device.guestStarted ? 'guest' : 'welcome';
    this.emit();
  }

  /** The server rejected the token: sign out but KEEP local data and its queue,
   *  so signing in again as the same user resumes syncing it. */
  private async onUnauthorized() {
    if (this.mode !== 'user') return;
    this.sessionExpired = true;
    await this.clearSession(false);
  }

  async refreshMe(): Promise<void> {
    if (!this.token) return;
    try {
      const r = await this.api.get<{ user: Profile; pendingEmail: string | null }>('/v1/me');
      this.pendingEmail = r.pendingEmail;
      await this.setUser(r.user);
    } catch {
      /* offline: keep the cached profile */
    }
  }

  async updateProfile(p: { name?: string; avatar?: string | null; prefs?: Partial<UserPrefs> }): Promise<void> {
    if (this.mode !== 'user') {
      if (p.prefs) await this.saveDevice({ guestPrefs: { ...this.device.guestPrefs, ...p.prefs } });
      return;
    }
    const r = await this.api.patch<{ user: Profile }>('/v1/me', p);
    await this.setUser(r.user);
  }

  async changePhone(phone: string | null, currentPassword: string): Promise<void> {
    const r = await this.api.put<{ user: Profile }>('/v1/me/phone', { phone, currentPassword });
    await this.setUser(r.user);
  }

  async requestEmailChange(newEmail: string) {
    const r = await this.api.post<{ email: string; resendAfterSeconds: number }>('/v1/me/email', { newEmail });
    this.pendingEmail = r.email;
    this.emit();
    return r;
  }

  async confirmEmailChange(code: string): Promise<void> {
    const r = await this.api.post<{ user: Profile }>('/v1/me/email/confirm', { code });
    this.pendingEmail = null;
    await this.setUser(r.user);
  }

  changePassword(currentPassword: string, newPassword: string) {
    return this.api.post('/v1/me/password', { currentPassword, newPassword });
  }

  exportData() {
    return this.api.post<{ email: string }>('/v1/me/export');
  }

  async deleteAccount(password: string): Promise<void> {
    await this.api.del('/v1/me', { password, confirm: true });
    await this.clearSession(true);
  }

  // ---- alerts -----------------------------------------------------------------

  async loadAlerts(): Promise<void> {
    if (this.mode !== 'user') {
      this.refreshGuestAlerts();
      return;
    }
    this.alerts = { ...this.alerts, loading: true, error: null };
    this.emit();
    try {
      const r = await this.api.get<{ alerts: AppAlert[] }>('/v1/alerts');
      this.alerts = { list: r.alerts, fetchedAt: new Date().toISOString(), loading: false, error: null };
      if (this.user) await setJson(this.kv, `nw:user:${this.user.id}:alerts`, this.alerts);
    } catch (e) {
      const cached = this.user ? await getJson<typeof this.alerts>(this.kv, `nw:user:${this.user.id}:alerts`) : null;
      this.alerts = { ...(cached ?? this.alerts), loading: false, error: (e as Error).message };
    }
    this.emit();
  }

  private guestAlertTimer: ReturnType<typeof setTimeout> | null = null;
  /** Re-derive guest alerts shortly after guest data changes (debounced). */
  scheduleGuestAlerts(delayMs = 800): void {
    if (this.mode === 'user') return;
    if (this.guestAlertTimer) clearTimeout(this.guestAlertTimer);
    this.guestAlertTimer = setTimeout(() => {
      this.guestAlertTimer = null;
      if (this.mode !== 'user') this.refreshGuestAlerts();
    }, delayMs);
  }

  /** Guests: alerts are derived on the device from local data. */
  refreshGuestAlerts(now = new Date()): void {
    const bundle = this.ref.bundle;
    const existing = new Map(this.device.guestAlerts.map((a) => [a.id, a]));
    let changed = false;
    for (const h of this.guest.homes()) {
      const derived = deriveAlerts(h.id, h.data.name, homeInputs(this.guest, h.id)!, this.guest.records(h.id, 'tipstate'), bundle, this.device.guestPrefs, now);
      for (const d of derived) {
        if (existing.has(d.key)) continue;
        existing.set(d.key, { id: d.key, homeId: h.id, kind: d.kind, titleTh: tr(d.titleTh), bodyTh: tr(d.bodyTh), link: d.link, createdAt: now.toISOString(), read: false });
        changed = true;
      }
    }
    if (changed) void this.saveDevice({ guestAlerts: [...existing.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 200) });
  }

  get alertList(): AppAlert[] {
    return this.mode === 'user' ? this.alerts.list : this.device.guestAlerts;
  }

  async markAlertsRead(ids?: string[]): Promise<void> {
    if (this.mode !== 'user') {
      await this.saveDevice({ guestAlerts: this.device.guestAlerts.map((a) => (!ids || ids.includes(a.id) ? { ...a, read: true } : a)) });
      return;
    }
    this.alerts = { ...this.alerts, list: this.alerts.list.map((a) => (!ids || ids.includes(a.id) ? { ...a, read: true } : a)) };
    this.emit();
    await this.api.post('/v1/alerts/read', ids ? { ids } : {});
  }

  dispose(): void {
    for (const u of this.unsubs) u();
    this.closeUserDb();
    if (this.syncTimer) clearTimeout(this.syncTimer);
    if (this.guestAlertTimer) clearTimeout(this.guestAlertTimer);
  }
}

export class UnsyncedChangesError extends Error {
  count: number;
  constructor(count: number) {
    super(tr('มีการแก้ไข {0} รายการที่ยังไม่ได้ซิงก์', count));
    this.count = count;
  }
}

function deviceName(): string {
  if (typeof navigator === 'undefined') return 'unknown';
  return navigator.userAgent.slice(0, 180);
}
