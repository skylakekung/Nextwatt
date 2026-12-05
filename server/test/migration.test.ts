import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, HOME, uuid, type Harness } from './harness.ts';

let h: Harness;
let token: string;
beforeAll(async () => {
  h = await createHarness();
  token = (await h.signUp('guest-upgrade@example.com')).token;
});
afterAll(async () => h.close());

function guestHome() {
  const homeId = uuid();
  const roomId = uuid();
  return {
    homeId,
    payload: {
      home: { id: homeId, data: { ...HOME, name: 'บ้านในเครื่อง' } },
      records: [
        { id: roomId, entity: 'room', data: { name: 'ห้องนอน' } },
        {
          id: uuid(), entity: 'appliance',
          data: { name: 'แอร์', kind: 'ac', sizeId: '12000', watts: 1000, quantity: 1, roomId, hoursPerDay: 8, weekendHours: null, standbyEnabled: false, standbyWatts: 0, usagePeriod: 'night' },
        },
        { id: uuid(), entity: 'reading', data: { readAt: '2026-11-20T00:00:00+07:00', value: 1000, peak: null, offPeak: null, source: 'bill' } },
        { id: uuid(), entity: 'reading', data: { readAt: '2026-12-01T08:00:00+07:00', value: 1110, peak: null, offPeak: null, source: 'manual' } },
        {
          id: uuid(), entity: 'bill',
          data: { periodStart: '2026-10-20', periodEnd: '2026-11-20', kwh: 300, amount: 1165.39, meterReading: 1000, peakKwh: null, offPeakKwh: null, ftSatang: null, vatAmount: null },
        },
      ],
    },
  };
}

describe('guest → account migration', () => {
  it('moves homes, rooms, appliances and readings into the account', async () => {
    const g = guestHome();
    const migrationId = uuid();
    const r = await h.api('POST', '/v1/migrations/guest', { migrationId, homes: [g.payload] }, token);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ homeIds: [g.homeId], counts: { room: 1, appliance: 1, reading: 2, bill: 1 }, skipped: [], replayed: false });
    const homes = await h.api('GET', '/v1/homes', undefined, token);
    expect(homes.body.homes[0]).toMatchObject({ role: 'owner', record: { id: g.homeId, data: { name: 'บ้านในเครื่อง' } } });
    const pulled = await h.api('GET', `/v1/sync/changes?homeId=${g.homeId}&since=0`, undefined, token);
    expect(pulled.body.changes).toHaveLength(5);
    // Room links survive because ids are preserved.
    const app = pulled.body.changes.find((c: { entity: string }) => c.entity === 'appliance');
    expect(app.data.roomId).toBe(g.payload.records[0].id);

    // Replaying the same migration (e.g. the response was lost) does not duplicate anything.
    const again = await h.api('POST', '/v1/migrations/guest', { migrationId, homes: [g.payload] }, token);
    expect(again.body).toMatchObject({ homeIds: [g.homeId], replayed: true });
    expect((await h.db.query('SELECT 1 FROM records WHERE home_id = $1', [g.homeId])).rowCount).toBe(5);
  });

  it('is all-or-nothing: a failure leaves no partial data, and a retry succeeds', async () => {
    const good = guestHome();
    const bad = guestHome();
    (bad.payload.home.data as Record<string, unknown>).meterReadDay = 99;
    const migrationId = uuid();
    const r = await h.api('POST', '/v1/migrations/guest', { migrationId, homes: [good.payload, bad.payload] }, token);
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('INVALID_HOME');
    expect((await h.db.query('SELECT 1 FROM homes WHERE id = $1', [good.homeId])).rowCount).toBe(0);
    expect((await h.db.query('SELECT 1 FROM records WHERE home_id = $1', [good.homeId])).rowCount).toBe(0);
    (bad.payload.home.data as Record<string, unknown>).meterReadDay = 15;
    const retry = await h.api('POST', '/v1/migrations/guest', { migrationId, homes: [good.payload, bad.payload] }, token);
    expect(retry.status).toBe(200);
    expect(retry.body.homeIds).toEqual([good.homeId, bad.homeId]);
  });

  it('reports invalid records instead of silently dropping them', async () => {
    const g = guestHome();
    g.payload.records.push({ id: uuid(), entity: 'appliance', data: { name: '' } as never });
    const r = await h.api('POST', '/v1/migrations/guest', { migrationId: uuid(), homes: [g.payload] }, token);
    expect(r.status).toBe(200);
    expect(r.body.skipped).toHaveLength(1);
    expect(r.body.counts.appliance).toBe(1);
  });

  it('refuses data that was already migrated under another migration id', async () => {
    const g = guestHome();
    await h.api('POST', '/v1/migrations/guest', { migrationId: uuid(), homes: [g.payload] }, token);
    const r = await h.api('POST', '/v1/migrations/guest', { migrationId: uuid(), homes: [g.payload] }, token);
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('ID_CONFLICT');
  });

  it('requires an account', async () => {
    const g = guestHome();
    expect((await h.api('POST', '/v1/migrations/guest', { migrationId: uuid(), homes: [g.payload] })).status).toBe(401);
  });
});

describe('reference data, support and web pages', () => {
  it('serves the tariff bundle publicly with sources, effective dates and an ETag', async () => {
    const r = await h.api('GET', '/v1/reference/tariffs');
    expect(r.status).toBe(200);
    const b = r.body.bundle;
    expect(b.schedules.length).toBe(6);
    for (const s of b.schedules) {
      expect(s.source.url).toMatch(/^https:\/\//);
      expect(s.effectiveFrom).toBe('2026-09-01');
    }
    expect(b.ft.at(-1)).toMatchObject({ satangPerKwh: 16.23, until: '2027-01-01' });
    const etag = r.headers.etag as string;
    const cached = await h.app.inject({ method: 'GET', url: '/v1/reference/tariffs', headers: { 'if-none-match': etag } });
    expect(cached.statusCode).toBe(304);
  });

  it('sends support messages to the team by SMTP; guests must give a reply address', async () => {
    const noReply = await h.api('POST', '/v1/support', { kind: 'report', message: 'กราฟไม่ขึ้นครับ' });
    expect(noReply.status).toBe(400);
    const before = h.mail.length;
    const g = await h.api('POST', '/v1/support', { kind: 'report', message: 'กราฟไม่ขึ้นครับ', replyEmail: 'guest@example.com' });
    expect(g.status).toBe(202);
    await h.waitForMail(before + 1);
    expect(h.lastMailTo('support@nextwatt.test').text).toContain('กราฟไม่ขึ้นครับ');
    const u = await h.api('POST', '/v1/support', { kind: 'contact', message: 'สอบถามเรื่องบิล' }, token);
    expect(u.body.replyTo).toBe('guest-upgrade@example.com');
  });

  it('web pages carry a strict CSP and never put tokens in the query string', async () => {
    for (const url of ['/reset-password', '/invite', '/legal/terms', '/legal/privacy', '/delete-account']) {
      const r = await h.app.inject({ method: 'GET', url });
      expect(r.statusCode, url).toBe(200);
      expect(String(r.headers['content-security-policy'])).toContain("default-src 'none'");
    }
    const page = await h.app.inject({ method: 'GET', url: '/reset-password' });
    expect(page.body).toContain('location.hash');
  });

  it('answers unknown routes and bad JSON with the standard error shape', async () => {
    expect((await h.api('GET', '/v1/nope')).body.error.code).toBe('NOT_FOUND');
    const bad = await h.app.inject({ method: 'POST', url: '/v1/auth/login', payload: '{bad', headers: { 'content-type': 'application/json' } });
    expect(JSON.parse(bad.body).error.code).toBe('BAD_REQUEST');
  });
});
