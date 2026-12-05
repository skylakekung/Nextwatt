/**
 * Local database for one namespace: `guest` (data that only ever lives on this
 * device) or `user:<id>` (a signed-in account's offline copy + sync queue).
 *
 * Layout in the KV store (prefix `nw:<ns>:`):
 *   homes          LocalHome[]
 *   recs:<homeId>  LocalRecord[]   (rooms, appliances, readings, bills, …)
 *   outbox         OutboxOp[]      (user namespaces only — pending changes)
 *   conflicts      SyncIssue[]     (conflicts / rejected changes to show the user)
 *   meta           NamespaceMeta
 *
 * Write ordering: for a user edit the outbox is persisted BEFORE the record.
 * If the app dies between the two writes the change is still sent (the op
 * carries the data) and the next pull brings the record up to date, so an
 * edit is never silently lost.
 */
import type { EntityDataMap, HomeData, RecordEntity, Role, SyncEntity } from '@nextwatt/shared';
import { getJson, setJson, type KVStore } from '../lib/kv.ts';

export interface LocalRecord<E extends RecordEntity = RecordEntity> {
  id: string;
  homeId: string;
  entity: E;
  data: EntityDataMap[E];
  /** Last version confirmed by the server; null = never confirmed (or guest). */
  version: number | null;
  /** Data as last confirmed by the server: the base for three-way merges. */
  serverData: EntityDataMap[E] | null;
  updatedAt: string;
}

export interface LocalHome {
  id: string;
  data: HomeData;
  version: number | null;
  serverData: HomeData | null;
  role: Role;
  memberCount: number;
  /** Pull cursor (server change sequence) for this home. */
  cursor: number;
  updatedAt: string;
}

export interface OutboxOp {
  opId: string;
  entity: SyncEntity;
  id: string;
  homeId: string;
  op: 'upsert' | 'delete';
  data: unknown;
  /** Set (and persisted) before the first send. An attempted op is never
   *  modified again, so a retry is byte-for-byte the same idempotent request. */
  attempted: boolean;
  baseVersion: number | null;
  /** Server version of the record when the op was queued (used for deletes,
   *  whose record is no longer in the local list when the op is sent). */
  knownVersion?: number | null;
  createdAt: string;
  tries: number;
  lastError: string | null;
}

export type IssueKind = 'server-won' | 'deleted-remotely' | 'delete-blocked' | 'rejected' | 'home-removed';

export interface SyncIssue {
  id: string;
  at: string;
  kind: IssueKind;
  homeId: string;
  entity: SyncEntity;
  recordId: string;
  /** Fields where the other device's value was kept. */
  fields: string[];
  local: unknown;
  server: unknown;
  message: string;
  resolved: boolean;
}

export interface NamespaceMeta {
  currentHomeId: string | null;
  lastSyncAt: string | null;
  lastPullAt: string | null;
  [k: string]: unknown;
}

export type DbChange = { kind: 'local' | 'sync' };

const uuid = () => crypto.randomUUID();
const nowIso = () => new Date().toISOString();
const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

export class LocalDb {
  readonly kv: KVStore;
  readonly ns: string;
  /** Guest namespaces keep no outbox: nothing is ever sent to the server. */
  readonly syncEnabled: boolean;
  homesList: LocalHome[] = [];
  recs = new Map<string, LocalRecord[]>();
  outbox: OutboxOp[] = [];
  issues: SyncIssue[] = [];
  meta: NamespaceMeta = { currentHomeId: null, lastSyncAt: null, lastPullAt: null };
  rev = 0;
  /** When set, user edits are refused with this message (e.g. while a guest
   *  migration is in progress, so the uploaded snapshot stays complete). */
  locked: string | null = null;
  private listeners = new Set<(c: DbChange) => void>();
  private chain: Promise<unknown> = Promise.resolve();

  constructor(kv: KVStore, ns: string, syncEnabled: boolean) {
    this.kv = kv;
    this.ns = ns;
    this.syncEnabled = syncEnabled;
  }

  key(k: string): string {
    return `nw:${this.ns}:${k}`;
  }

  async load(): Promise<this> {
    this.homesList = (await getJson<LocalHome[]>(this.kv, this.key('homes'))) ?? [];
    for (const h of this.homesList) this.recs.set(h.id, (await getJson<LocalRecord[]>(this.kv, this.key(`recs:${h.id}`))) ?? []);
    this.outbox = (await getJson<OutboxOp[]>(this.kv, this.key('outbox'))) ?? [];
    this.issues = (await getJson<SyncIssue[]>(this.kv, this.key('conflicts'))) ?? [];
    this.meta = { ...this.meta, ...((await getJson<NamespaceMeta>(this.kv, this.key('meta'))) ?? {}) };
    // Recover from a crash between "outbox written" and "record written".
    for (const op of this.outbox) {
      if (op.entity === 'home' || op.op !== 'upsert') continue;
      const list = this.recs.get(op.homeId);
      if (list && !list.some((r) => r.id === op.id)) {
        list.push({ id: op.id, homeId: op.homeId, entity: op.entity as RecordEntity, data: clone(op.data) as never, version: null, serverData: null, updatedAt: op.createdAt });
      }
    }
    return this;
  }

  subscribe(fn: (c: DbChange) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify(kind: DbChange['kind'] = 'local'): void {
    this.rev++;
    for (const fn of this.listeners) fn({ kind });
  }

  /** Serialise writes so two quick edits cannot interleave their KV writes. */
  serial<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.chain.then(fn, fn);
    this.chain = p.catch(() => undefined);
    return p;
  }

  // ---- reads --------------------------------------------------------------

  homes(): LocalHome[] {
    return this.homesList;
  }
  home(id: string | null | undefined): LocalHome | undefined {
    return this.homesList.find((h) => h.id === id);
  }
  records<E extends RecordEntity>(homeId: string, entity: E): LocalRecord<E>[] {
    return (this.recs.get(homeId) ?? []).filter((r) => r.entity === entity) as LocalRecord<E>[];
  }
  record(homeId: string, id: string): LocalRecord | undefined {
    return (this.recs.get(homeId) ?? []).find((r) => r.id === id);
  }
  pendingFor(id: string): OutboxOp[] {
    return this.outbox.filter((o) => o.id === id);
  }
  pendingCount(): number {
    return this.outbox.length;
  }
  openIssues(): SyncIssue[] {
    return this.issues.filter((i) => !i.resolved);
  }

  // ---- persistence helpers -------------------------------------------------

  async saveHomes() {
    await setJson(this.kv, this.key('homes'), this.homesList);
  }
  async saveRecs(homeId: string) {
    await setJson(this.kv, this.key(`recs:${homeId}`), this.recs.get(homeId) ?? []);
  }
  async saveOutbox() {
    if (this.syncEnabled) await setJson(this.kv, this.key('outbox'), this.outbox);
  }
  async saveIssues() {
    await setJson(this.kv, this.key('conflicts'), this.issues.slice(-200));
  }
  async saveMeta() {
    await setJson(this.kv, this.key('meta'), this.meta);
  }
  async setMeta(p: Partial<NamespaceMeta>) {
    this.meta = { ...this.meta, ...p };
    await this.saveMeta();
    this.notify('sync');
  }

  // ---- outbox --------------------------------------------------------------

  /**
   * Queue a change. A not-yet-sent upsert for the same record is replaced
   * (only the latest state needs to reach the server); a delete of a record the
   * server has never seen simply cancels its queued creation.
   */
  private enqueue(entity: SyncEntity, id: string, homeId: string, op: 'upsert' | 'delete', data: unknown, knownVersion: number | null): void {
    if (!this.syncEnabled) return;
    const everConfirmed = knownVersion !== null;
    const anyAttempted = this.outbox.some((o) => o.id === id && o.attempted);
    if (op === 'delete' && !everConfirmed && !anyAttempted) {
      this.outbox = this.outbox.filter((o) => o.id !== id);
      return;
    }
    this.outbox = this.outbox.filter((o) => !(o.id === id && !o.attempted));
    this.outbox.push({ opId: uuid(), entity, id, homeId, op, data: op === 'delete' ? null : clone(data), attempted: false, baseVersion: null, knownVersion, createdAt: nowIso(), tries: 0, lastError: null });
  }

  // ---- user edits -----------------------------------------------------------

  private guard() {
    if (this.locked) throw new Error(this.locked);
  }

  createHome(data: HomeData, id: string = uuid()): Promise<LocalHome> {
    this.guard();
    return this.serial(async () => {
      const h: LocalHome = { id, data: clone(data), version: null, serverData: null, role: 'owner', memberCount: 1, cursor: 0, updatedAt: nowIso() };
      this.enqueue('home', id, id, 'upsert', data, null);
      await this.saveOutbox();
      this.homesList.push(h);
      this.recs.set(id, this.recs.get(id) ?? []);
      await this.saveRecs(id);
      await this.saveHomes();
      if (!this.meta.currentHomeId) await this.setMeta({ currentHomeId: id });
      this.notify();
      return h;
    });
  }

  updateHome(id: string, data: HomeData): Promise<void> {
    this.guard();
    return this.serial(async () => {
      const h = this.home(id);
      if (!h) throw new Error('home not found');
      this.enqueue('home', id, id, 'upsert', data, h.version);
      await this.saveOutbox();
      h.data = clone(data);
      h.updatedAt = nowIso();
      await this.saveHomes();
      this.notify();
    });
  }

  deleteHome(id: string): Promise<void> {
    this.guard();
    return this.serial(async () => {
      const h = this.home(id);
      if (!h) return;
      // Records of the home go with it (the server deletes them too).
      this.outbox = this.outbox.filter((o) => o.homeId !== id || o.attempted);
      this.enqueue('home', id, id, 'delete', null, h.version);
      await this.saveOutbox();
      await this.dropHomeLocally(id);
      this.notify();
    });
  }

  async dropHomeLocally(id: string): Promise<void> {
    this.homesList = this.homesList.filter((h) => h.id !== id);
    this.recs.delete(id);
    await this.kv.remove(this.key(`recs:${id}`));
    await this.saveHomes();
    if (this.meta.currentHomeId === id) await this.setMeta({ currentHomeId: this.homesList[0]?.id ?? null });
  }

  upsert<E extends RecordEntity>(homeId: string, entity: E, data: EntityDataMap[E], id: string = uuid()): Promise<LocalRecord<E>> {
    this.guard();
    return this.serial(async () => {
      const list = this.recs.get(homeId);
      if (!list) throw new Error('home not found');
      const existing = list.find((r) => r.id === id) as LocalRecord<E> | undefined;
      this.enqueue(entity, id, homeId, 'upsert', data, existing?.version ?? null);
      await this.saveOutbox();
      let rec: LocalRecord<E>;
      if (existing) {
        existing.data = clone(data);
        existing.updatedAt = nowIso();
        rec = existing;
      } else {
        rec = { id, homeId, entity, data: clone(data), version: null, serverData: null, updatedAt: nowIso() };
        list.push(rec as LocalRecord);
      }
      await this.saveRecs(homeId);
      this.notify();
      return rec;
    });
  }

  remove(homeId: string, id: string): Promise<void> {
    this.guard();
    return this.serial(async () => {
      const list = this.recs.get(homeId);
      const existing = list?.find((r) => r.id === id);
      if (!list || !existing) return;
      this.enqueue(existing.entity, id, homeId, 'delete', null, existing.version);
      await this.saveOutbox();
      this.recs.set(homeId, list.filter((r) => r.id !== id));
      await this.saveRecs(homeId);
      this.notify();
    });
  }

  async addIssue(i: Omit<SyncIssue, 'id' | 'at' | 'resolved'>): Promise<void> {
    this.issues.push({ ...i, id: uuid(), at: nowIso(), resolved: false });
    await this.saveIssues();
  }

  resolveIssue(id: string): Promise<void> {
    return this.serial(async () => {
      const i = this.issues.find((x) => x.id === id);
      if (i) i.resolved = true;
      await this.saveIssues();
      this.notify('sync');
    });
  }

  /** Remove everything in this namespace from the device. */
  async wipe(): Promise<void> {
    const keys = (await this.kv.keys()).filter((k) => k.startsWith(`nw:${this.ns}:`));
    for (const k of keys) await this.kv.remove(k);
    this.homesList = [];
    this.recs.clear();
    this.outbox = [];
    this.issues = [];
    this.meta = { currentHomeId: null, lastSyncAt: null, lastPullAt: null };
    this.notify();
  }

  /** Count of live records per entity, across all homes (used by migration). */
  counts(): Record<string, number> {
    const c: Record<string, number> = {};
    for (const list of this.recs.values()) for (const r of list) c[r.entity] = (c[r.entity] ?? 0) + 1;
    return c;
  }
}

export async function namespaceExists(kv: KVStore, ns: string): Promise<boolean> {
  const homes = await getJson<LocalHome[]>(kv, `nw:${ns}:homes`);
  return !!homes && homes.length > 0;
}
