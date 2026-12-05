// @vitest-environment node
/** Session handling end to end: sign-in, persistence, expiry and sign-out. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { HomeData } from '@nextwatt/shared';
import { AppModel, UnsyncedChangesError } from '../src/data/app-model.ts';
import { Connectivity } from '../src/lib/connectivity.ts';
import { MemoryKV } from '../src/lib/kv.ts';
import { MemorySecretStore } from '../src/lib/secure.ts';
import { HOME, PASSWORD, control, createHarness, injectFetch, type FetchControl, type Harness } from './server.ts';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
  await h.signUp('session@example.com', { name: 'ผู้ใช้' });
});
afterAll(async () => h.close());

function model(kv = new MemoryKV(), secrets = new MemorySecretStore(), net: FetchControl = control()) {
  const m = new AppModel({ kv, secrets, baseUrl: 'https://api.nextwatt.test', fetchImpl: injectFetch(h, net), connectivity: new Connectivity() });
  return { m, kv, secrets, net };
}

describe('AppModel sessions', () => {
  it('first launch shows the welcome screen; guest mode is remembered across restarts', async () => {
    const { m, kv, secrets } = model();
    await m.init();
    expect(m.mode).toBe('welcome');
    await m.startGuest();
    m.dispose();
    const again = model(kv, secrets).m;
    await again.init();
    expect(again.mode).toBe('guest');
    again.dispose();
  });

  it('a signed-in session (token in secure storage, never in preferences) survives a restart', async () => {
    const { m, kv, secrets } = model();
    await m.init();
    await m.login('session@example.com', PASSWORD);
    expect(m.mode).toBe('user');
    expect(await secrets.get('nw.session.token')).toBeTruthy();
    const plain = [...kv.map.values()].join('\n');
    expect(plain).not.toContain((await secrets.get('nw.session.token'))!);
    m.dispose();
    const again = model(kv, secrets).m;
    await again.init();
    expect(again.mode).toBe('user');
    expect(again.user!.email).toBe('session@example.com');
    again.dispose();
  });

  it('wrong password and unknown users get the same answer', async () => {
    const { m } = model();
    await m.init();
    const a = await m.login('session@example.com', 'wrong-password-1').catch((e) => e);
    const b = await m.login('nobody@example.com', 'wrong-password-1').catch((e) => e);
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.message).toBe(b.message);
    m.dispose();
  });

  it('logout warns about unsynced changes, then removes the local account copy', async () => {
    const { m, kv, net } = model();
    await m.init();
    await m.login('session@example.com', PASSWORD);
    net.offline = true;
    await m.db.createHome({ ...(HOME as HomeData) });
    await expect(m.logout()).rejects.toBeInstanceOf(UnsyncedChangesError);
    expect(m.mode).toBe('user');
    net.offline = false;
    m.conn.reportReachability(true);
    await m.syncNow();
    await m.logout();
    expect(m.mode).toBe('welcome');
    expect((await kv.keys()).some((k) => k.startsWith('nw:user:'))).toBe(false);
    m.dispose();
  });

  it('an expired or revoked session signs out but keeps unsynced local data', async () => {
    const { m, kv, secrets, net } = model();
    await m.init();
    await m.login('session@example.com', PASSWORD);
    const token = (await secrets.get('nw.session.token'))!;
    net.offline = true;
    await m.db.upsert(m.db.homes()[0]?.id ?? (await m.db.createHome(HOME as HomeData)).id, 'room', { name: 'ห้องเก็บของ' });
    net.offline = false;
    m.conn.reportReachability(true);
    await h.api('POST', '/v1/auth/logout', {}, token); // revoked elsewhere
    await m.refreshMe().catch(() => undefined);
    await new Promise((r) => setTimeout(r, 20));
    expect(m.mode).not.toBe('user');
    expect(m.sessionExpired).toBe(true);
    expect(await secrets.get('nw.session.token')).toBeNull();
    expect((await kv.keys()).some((k) => k.startsWith('nw:user:') && k.endsWith(':outbox'))).toBe(true);
    // Signing in again as the same user resumes the queue.
    await m.login('session@example.com', PASSWORD);
    expect(m.db.pendingCount()).toBe(0);
    expect(m.db.homes().flatMap((x) => m.db.records(x.id, 'room')).some((r) => r.data.name === 'ห้องเก็บของ')).toBe(true);
    m.dispose();
  });
});
