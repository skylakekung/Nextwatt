import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, HOME, tokenFrom, uuid, type Harness } from './harness.ts';

let h: Harness;
let owner: string;
let editor: string;
let viewer: string;
let outsider: string;
let ownerId: string;
let editorId: string;
let homeId: string;

const op = (entity: string, id: string, data: unknown, baseVersion: number | null = null, o: 'upsert' | 'delete' = 'upsert', home = homeId) => ({
  opId: uuid(),
  entity,
  id,
  homeId: home,
  op: o,
  baseVersion,
  data,
});
const push = async (token: string, ...ops: unknown[]) => (await h.api('POST', '/v1/sync/push', { ops }, token)).body.results;

const appliance = (name = 'แอร์') => ({
  name,
  kind: 'ac',
  sizeId: '12000',
  watts: 1000,
  quantity: 1,
  roomId: null,
  hoursPerDay: 8,
  weekendHours: null,
  standbyEnabled: false,
  standbyWatts: 0,
  usagePeriod: 'night',
});

beforeAll(async () => {
  h = await createHarness();
  const o = await h.signUp('owner@example.com', { name: 'เจ้าของ' });
  owner = o.token;
  ownerId = o.user.id;
  const e = await h.signUp('editor@example.com', { name: 'คนแก้ไข', phone: '0811110000' });
  editor = e.token;
  editorId = e.user.id;
  viewer = (await h.signUp('viewer@example.com', { name: 'คนดู' })).token;
  outsider = (await h.signUp('outsider@example.com', { name: 'คนนอก' })).token;
  homeId = uuid();
  const r = await push(owner, op('home', homeId, HOME, null, 'upsert', homeId));
  expect(r[0].status).toBe('applied');
});
afterAll(async () => h.close());

describe('household invitations', () => {
  it('invites by email; the email link token joins with the chosen role', async () => {
    const before = h.mail.length;
    const inv = await h.api('POST', `/v1/homes/${homeId}/invites`, { kind: 'contact', target: 'Editor@Example.com', role: 'editor' }, owner);
    expect(inv.status).toBe(201);
    await h.waitForMail(before + 1);
    const m = h.lastMailTo('editor@example.com');
    expect(m.subject).toContain('เจ้าของ ชวนคุณเข้าร่วมบ้าน');
    const token = tokenFrom(m);
    // The invitation also shows inside the invitee's app.
    const listed = await h.api('GET', '/v1/invites', undefined, editor);
    expect(listed.body.invites[0]).toMatchObject({ homeName: 'บ้านทดสอบ', role: 'editor', inviterName: 'เจ้าของ' });
    // Another account cannot use an email invitation addressed to someone else.
    expect((await h.api('POST', '/v1/invites/accept', { token }, outsider)).status).toBe(403);
    const preview = await h.api('POST', '/v1/invites/preview', { token }, editor);
    expect(preview.body.invite.homeName).toBe('บ้านทดสอบ');
    const acc = await h.api('POST', '/v1/invites/accept', { token }, editor);
    expect(acc.body).toEqual({ homeId, role: 'editor' });
    expect((await h.api('POST', '/v1/invites/accept', { token }, editor)).status).toBe(410);
  });

  it('invite links work for anyone signed in until they expire', async () => {
    const inv = await h.api('POST', `/v1/homes/${homeId}/invites`, { kind: 'link', role: 'viewer' }, owner);
    const token = /#token=(.+)$/.exec(inv.body.link)![1];
    expect((await h.api('POST', '/v1/invites/accept', { token }, viewer)).body.role).toBe('viewer');
    h.clock.now = new Date(h.clock.now.getTime() + 8 * 86400_000);
    expect((await h.api('POST', '/v1/invites/accept', { token }, outsider)).body.error.code).toBe('INVITE_EXPIRED');
    h.clock.now = new Date(h.clock.now.getTime() - 8 * 86400_000);
  });

  it('phone invites only reach existing accounts with that number (no SMS)', async () => {
    const miss = await h.api('POST', `/v1/homes/${homeId}/invites`, { kind: 'contact', target: '0899990000', role: 'viewer' }, owner);
    expect(miss.status).toBe(404);
    const dup = await h.api('POST', `/v1/homes/${homeId}/invites`, { kind: 'contact', target: '081-111-0000', role: 'viewer' }, owner);
    expect(dup.body.error.code).toBe('ALREADY_MEMBER');
  });

  it('only the owner can invite or see invitations', async () => {
    expect((await h.api('POST', `/v1/homes/${homeId}/invites`, { kind: 'link', role: 'editor' }, editor)).status).toBe(403);
    expect((await h.api('POST', `/v1/homes/${homeId}/invites`, { kind: 'link', role: 'editor' }, outsider)).status).toBe(404);
    const m = await h.api('GET', `/v1/homes/${homeId}/members`, undefined, editor);
    expect(m.body.invites).toEqual([]);
    expect(m.body.members.map((x: { role: string }) => x.role)).toEqual(['owner', 'editor', 'viewer']);
    expect(m.body.members.find((x: { role: string }) => x.role === 'viewer').email).toBeNull();
  });
});

describe('permissions are enforced by the server', () => {
  let applianceId: string;

  it('editors write appliances, readings and bills', async () => {
    applianceId = uuid();
    const r = await push(editor, op('appliance', applianceId, appliance()));
    expect(r[0].status).toBe('applied');
  });

  it('editors cannot change home settings; viewers cannot write anything', async () => {
    const home = await h.api('GET', `/v1/sync/changes?homeId=${homeId}&since=0`, undefined, editor);
    const r1 = await push(editor, op('home', homeId, { ...HOME, name: 'ยึดบ้าน' }, home.body.home.version, 'upsert', homeId));
    expect(r1[0]).toMatchObject({ status: 'rejected', code: 'FORBIDDEN' });
    const r2 = await push(viewer, op('appliance', uuid(), appliance()));
    expect(r2[0]).toMatchObject({ status: 'rejected', code: 'FORBIDDEN' });
    const r3 = await push(viewer, op('appliance', applianceId, null, 1, 'delete'));
    expect(r3[0]).toMatchObject({ status: 'rejected', code: 'FORBIDDEN' });
  });

  it('viewers can read; non-members cannot see the home at all', async () => {
    const v = await h.api('GET', `/v1/sync/changes?homeId=${homeId}&since=0`, undefined, viewer);
    expect(v.status).toBe(200);
    expect(v.body.role).toBe('viewer');
    expect(v.body.changes.some((c: { id: string }) => c.id === applianceId)).toBe(true);
    const o = await h.api('GET', `/v1/sync/changes?homeId=${homeId}&since=0`, undefined, outsider);
    expect(o.status).toBe(404);
    const w = await push(outsider, op('appliance', uuid(), appliance()));
    expect(w[0]).toMatchObject({ status: 'rejected', code: 'NOT_FOUND' });
  });

  it('the owner changes roles; a downgraded editor loses write access', async () => {
    expect((await h.api('PATCH', `/v1/homes/${homeId}/members/${editorId}`, { role: 'viewer' }, editor)).status).toBe(403);
    expect((await h.api('PATCH', `/v1/homes/${homeId}/members/${editorId}`, { role: 'viewer' }, owner)).status).toBe(200);
    const r = await push(editor, op('appliance', uuid(), appliance()));
    expect(r[0].code).toBe('FORBIDDEN');
    expect((await h.api('PATCH', `/v1/homes/${homeId}/members/${ownerId}`, { role: 'viewer' }, owner)).status).toBe(404);
  });

  it('removing a member keeps the data they entered', async () => {
    expect((await h.api('DELETE', `/v1/homes/${homeId}/members/${editorId}`, undefined, owner)).status).toBe(204);
    expect((await h.api('GET', `/v1/sync/changes?homeId=${homeId}&since=0`, undefined, editor)).body.error.code).toBe('NOT_A_MEMBER');
    const data = await h.api('GET', `/v1/sync/changes?homeId=${homeId}&since=0`, undefined, owner);
    expect(data.body.changes.find((c: { id: string }) => c.id === applianceId).data.name).toBe('แอร์');
  });

  it('members can leave; the owner cannot', async () => {
    expect((await h.api('POST', `/v1/homes/${homeId}/leave`, undefined, owner)).body.error.code).toBe('OWNER_CANNOT_LEAVE');
    expect((await h.api('POST', `/v1/homes/${homeId}/leave`, undefined, viewer)).status).toBe(204);
    expect((await h.api('GET', '/v1/homes', undefined, viewer)).body.homes).toEqual([]);
  });

  it('blocks deleting the last remaining home and deletes others with their records', async () => {
    const home = (await h.api('GET', `/v1/sync/changes?homeId=${homeId}&since=0`, undefined, owner)).body.home;
    const r = await push(owner, op('home', homeId, null, home.version, 'delete', homeId));
    expect(r[0]).toMatchObject({ status: 'rejected', code: 'LAST_HOME' });
    const second = uuid();
    await push(owner, op('home', second, { ...HOME, name: 'คอนโด' }, null, 'upsert', second));
    const a = uuid();
    await push(owner, op('appliance', a, appliance(), null, 'upsert', second));
    const del = await push(owner, op('home', second, null, 1, 'delete', second));
    expect(del[0].status).toBe('applied');
    expect((await h.db.query('SELECT 1 FROM records WHERE home_id = $1', [second])).rowCount).toBe(0);
    expect((await h.api('GET', '/v1/homes', undefined, owner)).body.homes).toHaveLength(1);
  });
});
