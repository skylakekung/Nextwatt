/**
 * Synchronisation between a user's LocalDb and the server.
 *
 *  push: send queued ops in order (≤200 per request, at most one op per
 *        record per request so each op's baseVersion is known). Ops are marked
 *        `attempted` and persisted before sending; retries reuse the same opId,
 *        which the server answers idempotently. A change is only considered
 *        synced when the server answers `applied`.
 *  pull: list homes (discovers homes shared with the user, notices removals),
 *        then fetch each home's changes since its cursor. Records that still
 *        have queued local changes are not overwritten — the push that follows
 *        detects the conflict and merges.
 *
 * Conflicts (server copy changed since our base version) are resolved with a
 * field-level three-way merge; fields both sides changed keep the server value
 * and are reported in SyncIssues with the local value, so nothing is lost.
 * Rejected ops (validation, lost permission) revert the record to the server
 * copy and are reported the same way.
 */
import type { HomeData, RecordEntity, Role, ServerRecord, SyncOpResult } from '@nextwatt/shared';
import { ApiError, NetworkError, type Api } from '../lib/api.ts';
import type { LocalDb, LocalHome, LocalRecord, OutboxOp } from './local-db.ts';
import { merge3 } from './merge.ts';
import { tr } from '../i18n.ts';

export type SyncState = 'idle' | 'syncing' | 'offline' | 'error';

export interface SyncStatus {
  state: SyncState;
  pending: number;
  lastSyncAt: string | null;
  lastError: string | null;
  issues: number;
}

export interface SyncReport {
  pushed: number;
  conflicts: number;
  rejected: number;
  pulled: number;
  removedHomes: string[];
}

interface HomesResponse {
  homes: { role: Role; memberCount: number; record: ServerRecord<HomeData> }[];
}
interface ChangesResponse {
  role: Role;
  home: ServerRecord<HomeData> | null;
  changes: ServerRecord[];
  cursor: number;
  hasMore: boolean;
}

const MAX_BATCH = 200;
const clone = <T>(v: T): T => (v === undefined || v === null ? v : (JSON.parse(JSON.stringify(v)) as T));

export class SyncEngine {
  db: LocalDb;
  api: Api;
  status: SyncStatus;
  private running: Promise<SyncReport> | null = null;
  private again = false;
  private listeners = new Set<() => void>();

  constructor(db: LocalDb, api: Api) {
    this.db = db;
    this.api = api;
    this.status = { state: 'idle', pending: db.pendingCount(), lastSyncAt: db.meta.lastSyncAt, lastError: null, issues: db.openIssues().length };
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(p: Partial<SyncStatus>) {
    this.status = { ...this.status, pending: this.db.pendingCount(), issues: this.db.openIssues().length, ...p };
    for (const fn of this.listeners) fn();
  }

  /** Run push + pull. Concurrent calls share one run (and schedule one more). */
  sync(): Promise<SyncReport> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      let report: SyncReport;
      do {
        this.again = false;
        report = await this.runOnce();
      } while (this.again && this.status.state === 'idle');
      return report;
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async runOnce(): Promise<SyncReport> {
    const report: SyncReport = { pushed: 0, conflicts: 0, rejected: 0, pulled: 0, removedHomes: [] };
    this.set({ state: 'syncing' });
    try {
      await this.push(report);
      await this.pull(report);
      // A pull can surface merges that need pushing.
      if (this.db.outbox.some((o) => !o.attempted)) await this.push(report);
      const at = new Date().toISOString();
      await this.db.setMeta({ lastSyncAt: at });
      this.set({ state: 'idle', lastSyncAt: at, lastError: null });
    } catch (e) {
      if (e instanceof NetworkError) this.set({ state: 'offline', lastError: e.message });
      else {
        this.set({ state: 'error', lastError: e instanceof Error ? e.message : String(e) });
        if (!(e instanceof ApiError)) console.error(e);
      }
      throw e;
    }
    return report;
  }

  // ---- push -----------------------------------------------------------------

  async push(report: SyncReport): Promise<void> {
    for (let guard = 0; guard < 1000 && this.db.outbox.length; guard++) {
      const batch: OutboxOp[] = [];
      const seen = new Set<string>();
      for (const op of this.db.outbox) {
        if (batch.length >= MAX_BATCH) break;
        if (seen.has(op.id)) continue;
        seen.add(op.id);
        batch.push(op);
      }
      await this.db.serial(async () => {
        for (const op of batch) {
          if (!op.attempted) {
            op.attempted = true;
            op.baseVersion = this.baseVersionOf(op);
          }
          op.tries++;
        }
        await this.db.saveOutbox();
      });
      let results: SyncOpResult[];
      try {
        const res = await this.api.post<{ results: SyncOpResult[] }>('/v1/sync/push', {
          ops: batch.map((o) => ({ opId: o.opId, entity: o.entity, id: o.id, homeId: o.homeId, op: o.op, baseVersion: o.baseVersion, data: o.op === 'delete' ? undefined : o.data })),
        });
        results = res.results;
      } catch (e) {
        await this.db.serial(async () => {
          for (const op of batch) op.lastError = e instanceof Error ? e.message : String(e);
          await this.db.saveOutbox();
        });
        throw e;
      }
      await this.db.serial(async () => {
        for (const r of results) {
          const op = batch.find((o) => o.opId === r.opId);
          if (!op) continue;
          this.db.outbox = this.db.outbox.filter((o) => o.opId !== op.opId);
          if (r.status === 'applied') {
            report.pushed++;
            await this.onApplied(op, r.version);
          } else if (r.status === 'conflict') {
            report.conflicts++;
            await this.onConflict(op, r.server);
          } else {
            report.rejected++;
            await this.onRejected(op, r.code, r.message);
          }
        }
        await this.db.saveOutbox();
      });
      this.db.notify('sync');
      this.set({});
    }
  }

  private baseVersionOf(op: OutboxOp): number | null {
    const local = op.entity === 'home' ? this.db.home(op.id) : this.db.record(op.homeId, op.id);
    // Deleted locally: the record is gone, use the version known when queued.
    return local ? local.version : (op.knownVersion ?? null);
  }

  private hasMoreOps(id: string) {
    return this.db.outbox.some((o) => o.id === id);
  }

  private async onApplied(op: OutboxOp, version: number) {
    // Later queued ops for the same record now build on this version.
    for (const o of this.db.outbox) if (o.id === op.id && !o.attempted) o.knownVersion = version;
    if (op.entity === 'home') {
      const h = this.db.home(op.id);
      if (op.op === 'delete') return; // already removed locally
      if (h) {
        h.version = version;
        h.serverData = clone(op.data as HomeData);
        if (!this.hasMoreOps(op.id)) h.data = clone(op.data as HomeData);
        await this.db.saveHomes();
      }
      return;
    }
    if (op.op === 'delete') return;
    const rec = this.db.record(op.homeId, op.id);
    if (rec) {
      rec.version = version;
      rec.serverData = clone(op.data) as never;
      await this.db.saveRecs(op.homeId);
    }
  }

  private async onConflict(op: OutboxOp, server: ServerRecord | null) {
    const isHome = op.entity === 'home';
    const local: LocalHome | LocalRecord | undefined = isHome ? this.db.home(op.id) : this.db.record(op.homeId, op.id);
    // Deleted on the server (or never existed there).
    if (!server || server.deleted) {
      if (op.op === 'delete') return;
      await this.db.addIssue({
        kind: 'deleted-remotely', homeId: op.homeId, entity: op.entity, recordId: op.id, fields: [], local: op.data, server: null,
        message: isHome ? tr('บ้านนี้ถูกลบจากอุปกรณ์อื่น') : tr('รายการนี้ถูกลบจากอุปกรณ์อื่นก่อนที่การแก้ไขของคุณจะซิงก์'),
      });
      this.db.outbox = this.db.outbox.filter((o) => o.id !== op.id);
      if (isHome) await this.db.dropHomeLocally(op.id);
      else await this.dropRecord(op.homeId, op.id);
      return;
    }
    // We tried to delete something someone else changed: keep their version.
    if (op.op === 'delete') {
      await this.db.addIssue({
        kind: 'delete-blocked', homeId: op.homeId, entity: op.entity, recordId: op.id, fields: [], local: null, server: server.data,
        message: tr('ไม่ได้ลบ เพราะมีคนแก้ไขรายการนี้ก่อน — ตรวจสอบแล้วลบอีกครั้งได้'),
      });
      await this.applyServer(server, true);
      return;
    }
    const base = (local?.serverData ?? null) as Record<string, unknown> | null;
    const m = merge3(base, op.data as Record<string, unknown>, server.data as Record<string, unknown>);
    // Adopt the server version as the new base, then queue the merged result.
    await this.applyServer(server, true);
    const target = isHome ? this.db.home(op.id) : this.db.record(op.homeId, op.id);
    if (target && m.needsPush) {
      target.data = m.merged as never;
      this.db.outbox.push({
        opId: crypto.randomUUID(), entity: op.entity, id: op.id, homeId: op.homeId, op: 'upsert', data: clone(m.merged), attempted: false,
        baseVersion: null, createdAt: new Date().toISOString(), tries: 0, lastError: null,
      });
      if (isHome) await this.db.saveHomes();
      else await this.db.saveRecs(op.homeId);
    }
    if (m.conflicts.length) {
      await this.db.addIssue({
        kind: 'server-won', homeId: op.homeId, entity: op.entity, recordId: op.id, fields: m.conflicts, local: op.data, server: server.data,
        message: tr('มีการแก้ไขจากอุปกรณ์อื่นพร้อมกัน ระบบเก็บค่าล่าสุดบนเซิร์ฟเวอร์ไว้สำหรับช่องที่ชนกัน'),
      });
    }
  }

  private async onRejected(op: OutboxOp, code: string, message: string) {
    const isHome = op.entity === 'home';
    await this.db.addIssue({
      kind: 'rejected', homeId: op.homeId, entity: op.entity, recordId: op.id, fields: [], local: op.data, server: null,
      message: code === 'FORBIDDEN' ? tr('คุณไม่มีสิทธิ์แก้ไขข้อมูลนี้แล้ว การแก้ไขจึงไม่ถูกบันทึก') : tr('เซิร์ฟเวอร์ไม่รับการแก้ไขนี้: {0}', message),
    });
    if (this.hasMoreOps(op.id)) return;
    // Revert to the last server-confirmed copy.
    if (isHome) {
      const h = this.db.home(op.id);
      if (!h) return;
      if (h.serverData && op.op === 'upsert') {
        h.data = clone(h.serverData);
        await this.db.saveHomes();
      } else if (h.version === null) {
        await this.db.dropHomeLocally(op.id);
      }
      return;
    }
    const rec = this.db.record(op.homeId, op.id);
    if (op.op === 'delete') {
      // The record was removed locally but still exists on the server: pull
      // this home from the start so it comes back (an incremental pull would
      // not return an unchanged record).
      const h = this.db.home(op.homeId);
      if (h) {
        h.cursor = 0;
        await this.db.saveHomes();
      }
      return;
    }
    if (rec?.serverData) {
      rec.data = clone(rec.serverData);
      await this.db.saveRecs(op.homeId);
    } else if (rec) {
      await this.dropRecord(op.homeId, op.id);
    }
  }

  private async dropRecord(homeId: string, id: string) {
    const list = this.db.recs.get(homeId);
    if (!list) return;
    this.db.recs.set(homeId, list.filter((r) => r.id !== id));
    await this.db.saveRecs(homeId);
  }

  /** Write a server copy into the local db. `force` also replaces local edits. */
  private async applyServer(s: ServerRecord, force: boolean): Promise<boolean> {
    if (!force && this.hasMoreOps(s.id)) return false;
    if (s.entity === 'home') {
      const h = this.db.home(s.id);
      if (!h) return false;
      if (s.deleted || !s.data) {
        await this.db.dropHomeLocally(s.id);
        return true;
      }
      h.version = s.version;
      h.serverData = clone(s.data as HomeData);
      h.data = clone(s.data as HomeData);
      await this.db.saveHomes();
      return true;
    }
    const list = this.db.recs.get(s.homeId);
    if (!list) return false;
    const i = list.findIndex((r) => r.id === s.id);
    if (s.deleted || s.data === null) {
      if (i >= 0) list.splice(i, 1);
    } else {
      const rec: LocalRecord = {
        id: s.id, homeId: s.homeId, entity: s.entity as RecordEntity, data: clone(s.data) as never, version: s.version, serverData: clone(s.data) as never, updatedAt: s.updatedAt,
      };
      if (i >= 0) list[i] = rec;
      else list.push(rec);
    }
    await this.db.saveRecs(s.homeId);
    return true;
  }

  // ---- pull -----------------------------------------------------------------

  async pull(report: SyncReport): Promise<void> {
    const res = await this.api.get<HomesResponse>('/v1/homes');
    await this.db.serial(async () => {
      const serverIds = new Set(res.homes.map((h) => h.record.id));
      for (const h of res.homes) {
        const local = this.db.home(h.record.id);
        if (!local) {
          if (this.db.outbox.some((o) => o.entity === 'home' && o.id === h.record.id && o.op === 'delete')) continue;
          this.db.homesList.push({
            id: h.record.id, data: clone(h.record.data!), version: h.record.version, serverData: clone(h.record.data!), role: h.role, memberCount: h.memberCount, cursor: 0, updatedAt: h.record.updatedAt,
          });
          this.db.recs.set(h.record.id, []);
          await this.db.saveRecs(h.record.id);
        } else {
          local.role = h.role;
          local.memberCount = h.memberCount;
        }
      }
      // Homes the server no longer lists for us: removed from the home or deleted.
      for (const local of [...this.db.homesList]) {
        if (local.version !== null && !serverIds.has(local.id) && !this.hasMoreOps(local.id)) {
          report.removedHomes.push(local.data.name);
          await this.db.addIssue({ kind: 'home-removed', homeId: local.id, entity: 'home', recordId: local.id, fields: [], local: null, server: null, message: tr('บ้าน “{0}” ถูกลบ หรือคุณไม่ได้เป็นสมาชิกแล้ว', local.data.name) });
          this.db.outbox = this.db.outbox.filter((o) => o.homeId !== local.id);
          await this.db.saveOutbox();
          await this.db.dropHomeLocally(local.id);
        }
      }
      await this.db.saveHomes();
      if (!this.db.home(this.db.meta.currentHomeId)) await this.db.setMeta({ currentHomeId: this.db.homesList[0]?.id ?? null });
    });
    for (const h of [...this.db.homesList]) {
      if (h.version === null) continue; // not on the server yet
      await this.pullHome(h.id, report);
    }
    await this.db.setMeta({ lastPullAt: new Date().toISOString() });
    this.db.notify('sync');
  }

  async pullHome(homeId: string, report: SyncReport): Promise<void> {
    for (let page = 0; page < 1000; page++) {
      const h = this.db.home(homeId);
      if (!h) return;
      let res: ChangesResponse;
      try {
        res = await this.api.get<ChangesResponse>(`/v1/sync/changes?homeId=${homeId}&since=${h.cursor}&limit=500`);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) {
          await this.db.serial(async () => {
            report.removedHomes.push(h.data.name);
            await this.db.addIssue({ kind: 'home-removed', homeId, entity: 'home', recordId: homeId, fields: [], local: null, server: null, message: tr('บ้าน “{0}” ถูกลบ หรือคุณไม่ได้เป็นสมาชิกแล้ว', h.data.name) });
            this.db.outbox = this.db.outbox.filter((o) => o.homeId !== homeId);
            await this.db.saveOutbox();
            await this.db.dropHomeLocally(homeId);
          });
          return;
        }
        throw e;
      }
      await this.db.serial(async () => {
        const home = this.db.home(homeId);
        if (!home) return;
        home.role = res.role;
        if (res.home) await this.applyServer(res.home, false);
        for (const c of res.changes) if (await this.applyServer(c, false)) report.pulled++;
        const hh = this.db.home(homeId);
        if (hh) hh.cursor = res.cursor;
        await this.db.saveHomes();
      });
      if (!res.hasMore) return;
    }
  }
}
