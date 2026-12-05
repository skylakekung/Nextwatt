/**
 * Server-side alert generation for registered users. After every change to a
 * home (and when alerts are listed) the server recomputes the home's state
 * with the shared engine and stores new alerts for each member according to
 * their own notification preferences. Each alert has a stable key, so the same
 * condition never creates duplicates.
 */
import { randomUUID } from 'node:crypto';
import type { AppContext } from '../context.ts';
import { aad } from '../crypto/field-crypto.ts';
import { decHome, decRecord, type HomeRow, type RecordRow } from './homes.ts';
import { toProfile, userById } from './users.ts';
import { latestBundle } from './tariffs.ts';
import {
  deriveAlerts,
  type ApplianceData,
  type BillData,
  type HomeInputs,
  type ReadingData,
  type Rec,
  type TipStateData,
} from '@nextwatt/shared';

export async function loadHomeInputs(ctx: AppContext, homeId: string): Promise<{ inputs: HomeInputs; tipStates: Rec<TipStateData>[]; name: string } | null> {
  const h = (await ctx.db.query<HomeRow>('SELECT id, data_enc, deleted_at FROM homes WHERE id = $1', [homeId])).rows[0];
  if (!h || h.deleted_at) return null;
  const home = decHome(ctx, h);
  if (!home) return null;
  const rows = await ctx.db.query<RecordRow>(
    "SELECT id, entity, data_enc FROM records WHERE home_id = $1 AND deleted_at IS NULL AND entity IN ('appliance','reading','bill','tipstate')",
    [homeId],
  );
  const by = <T>(entity: string): Rec<T>[] =>
    rows.rows.filter((r) => r.entity === entity).map((r) => ({ id: r.id, data: decRecord<T>(ctx, r.id, r.entity, r.data_enc)! }));
  return {
    name: home.name,
    inputs: { home, appliances: by<ApplianceData>('appliance'), readings: by<ReadingData>('reading'), bills: by<BillData>('bill') },
    tipStates: by<TipStateData>('tipstate'),
  };
}

export async function refreshHomeAlerts(ctx: AppContext, homeId: string): Promise<void> {
  const loaded = await loadHomeInputs(ctx, homeId);
  if (!loaded) return;
  const bundle = await latestBundle(ctx);
  const members = await ctx.db.query<{ user_id: string }>('SELECT user_id FROM home_members WHERE home_id = $1', [homeId]);
  const now = ctx.now();
  for (const m of members.rows) {
    const user = await userById(ctx.db, m.user_id);
    if (!user) continue;
    const prefs = toProfile(ctx, user).prefs;
    const alerts = deriveAlerts(homeId, loaded.name, loaded.inputs, loaded.tipStates, bundle, prefs, now);
    for (const a of alerts) {
      const id = randomUUID();
      await ctx.db.query(
        'INSERT INTO alerts(id, user_id, home_id, key, kind, data_enc, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (user_id, key) DO NOTHING',
        [id, m.user_id, homeId, a.key, a.kind, ctx.crypto.encryptJson({ titleTh: a.titleTh, bodyTh: a.bodyTh, link: a.link }, aad('alerts', 'data_enc', id)), now],
      );
    }
  }
}
