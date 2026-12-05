/** Sync status & conflict review (accounts), guest → account migration. */
import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import type { SyncEntity } from '@nextwatt/shared';
import type { SyncIssue } from '../data/local-db.ts';
import { MigrationError, type MigrationResult, type MigrationStage, type PendingMigration } from '../data/migration.ts';
import { errorMessage } from '../lib/api.ts';
import { dateTimeOf, relative } from '../format.ts';
import { useApp, useToast } from '../state.tsx';
import { Banner, Button, ConfirmDialog, Empty, Screen, TopBar } from '../ui/kit.tsx';
import { Icon } from '../ui/icons.tsx';
import { tr } from '../i18n.ts';

const ENTITY_TH: Record<SyncEntity, string> = { home: tr('บ้าน'), room: tr('ห้อง'), appliance: tr('เครื่องใช้ไฟฟ้า'), reading: tr('เลขมิเตอร์'), bill: tr('บิล'), calc: tr('การคำนวณที่บันทึกไว้'), tipstate: tr('สถานะคำแนะนำ') };

function describe(i: SyncIssue): string {
  const d = (i.local ?? i.server) as Record<string, unknown> | null;
  const name = d && typeof d.name === 'string' ? ` “${d.name}”` : d && typeof d.value === 'number' ? ` ${d.value}` : d && typeof d.periodEnd === 'string' ? tr(' รอบ {0}', d.periodEnd) : '';
  return `${tr(ENTITY_TH[i.entity]) ?? i.entity}${name}`;
}

export function SyncStatus() {
  const app = useApp();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState<SyncIssue | null>(null);
  if (app.isGuest || !app.userDb || !app.sync) return <Navigate to="/settings" replace />;
  const db = app.userDb;
  const s = app.sync.status;
  const online = app.conn.state.online;
  const pending = db.pendingCount();
  const issues = db.openIssues();
  const homeName = (id: string) => db.home(id)?.data.name ?? tr('บ้านที่ไม่อยู่ในบัญชีแล้ว');

  const syncNow = async () => {
    setBusy(true);
    try {
      await app.syncNow();
      toast(tr('ซิงก์เรียบร้อย'), 'ok');
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  /** Re-apply this device's values for the fields the other device won. */
  const useMine = async (i: SyncIssue) => {
    const local = i.local as Record<string, unknown>;
    const pick = Object.fromEntries(i.fields.map((f) => [f, local[f]]));
    if (i.entity === 'home') {
      const h = db.home(i.recordId);
      if (h) await db.updateHome(h.id, { ...h.data, ...pick } as never);
    } else {
      const r = db.record(i.homeId, i.recordId);
      if (r) await db.upsert(i.homeId, r.entity, { ...(r.data as object), ...pick } as never, r.id);
    }
    await db.resolveIssue(i.id);
    app.requestSync(0);
    toast(tr('ใช้ค่าจากเครื่องนี้แล้ว จะซิงก์ให้อัตโนมัติ'), 'ok');
  };
  const restore = async (i: SyncIssue) => {
    if (i.entity !== 'home' && db.home(i.homeId)) await db.upsert(i.homeId, i.entity, i.local as never);
    await db.resolveIssue(i.id);
    app.requestSync(0);
    toast(tr('เพิ่มกลับเป็นรายการใหม่แล้ว'), 'ok');
  };
  const deleteAgain = async (i: SyncIssue) => {
    if (i.entity === 'home') await db.deleteHome(i.recordId);
    else await db.remove(i.homeId, i.recordId);
    await db.resolveIssue(i.id);
    app.requestSync(0);
    setConfirmDel(null);
    toast(tr('ลบแล้ว'), 'ok');
  };

  return (
    <Screen>
      <TopBar back title={tr('การซิงก์ข้อมูล')} />
      <section className="card" aria-label={tr('สถานะ')}>
        <div className="row">
          <Icon name={!online ? 'cloudOff' : pending ? 'cloudUp' : 'cloudDone'} color="var(--accent)" size={28} />
          <div className="grow stack tight" style={{ gap: 2 }}>
            <strong>{!online ? tr('ออฟไลน์') : s.state === 'syncing' ? tr('กำลังซิงก์…') : pending ? tr('รอส่ง {0} รายการ', pending) : tr('ข้อมูลตรงกับบัญชีแล้ว')}</strong>
            <span className="tiny muted">{tr('ซิงก์สำเร็จล่าสุด')} {s.lastSyncAt ? `${relative(s.lastSyncAt)} (${dateTimeOf(s.lastSyncAt)})` : tr('ยังไม่เคย')}</span>
          </div>
        </div>
        {!online && <p className="small sub">{tr('การแก้ไขทั้งหมดบันทึกในเครื่องแล้ว และจะส่งขึ้นบัญชีให้อัตโนมัติเมื่อเชื่อมต่ออินเทอร์เน็ต')}</p>}
        {s.lastError && online && <Banner kind="error">{tr('ซิงก์ครั้งล่าสุดไม่สำเร็จ:')} {s.lastError}</Banner>}
        <Button icon="sync" onClick={() => void syncNow()} busy={busy || s.state === 'syncing'} disabled={!online}>{tr('ซิงก์ตอนนี้')}</Button>
      </section>
      {pending > 0 && (
        <section className="stack" aria-labelledby="pend">
          <h2 id="pend" className="section-title">{tr('รอส่งขึ้นบัญชี')}</h2>
          <ul className="card list" style={{ listStyle: 'none', margin: 0 }}>
            {db.outbox.slice(0, 50).map((o) => (
              <li key={o.opId} className="list-row">
                <Icon name={o.op === 'delete' ? 'delete' : 'cloudUp'} size={20} color="#C4D6D2" />
                <span className="grow stack tight" style={{ gap: 1 }}>
                  <span className="small">{tr(o.op === 'delete' ? 'ลบ{0}' : 'บันทึก{0}', tr(ENTITY_TH[o.entity]))} · {homeName(o.homeId)}</span>
                  <span className="tiny muted">{dateTimeOf(o.createdAt)}{o.lastError ? ` · ${o.lastError}` : ''}</span>
                </span>
              </li>
            ))}
          </ul>
          {pending > 50 && <p className="hint">{tr('และอีก')} {pending - 50}  {tr('รายการ')}</p>}
        </section>
      )}
      <section className="stack" aria-labelledby="iss">
        <h2 id="iss" className="section-title">{tr('ต้องตรวจสอบ')}</h2>
        {!issues.length ? (
          <Empty icon="cloudDone" title={tr('ไม่มีรายการที่ต้องตรวจสอบ')}>{tr('ถ้ามีการแก้ไขชนกันระหว่างอุปกรณ์ จะแสดงที่นี่')}</Empty>
        ) : (
          issues.map((i) => (
            <div key={i.id} className="card compact" role="group" aria-label={describe(i)}>
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <Icon name="warning" color="var(--warn, #F3CD7A)" />
                <div className="grow stack tight" style={{ gap: 2 }}>
                  <strong className="small">{describe(i)} · {homeName(i.homeId)}</strong>
                  <span className="small sub">{i.message}</span>
                  {i.fields.length > 0 && <span className="tiny muted">{tr('ช่องที่ชนกัน:')} {i.fields.join(', ')}</span>}
                  <span className="tiny muted">{dateTimeOf(i.at)}</span>
                </div>
              </div>
              <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                {i.kind === 'server-won' && i.fields.length > 0 && (db.record(i.homeId, i.recordId) || i.entity === 'home') && (
                  <Button kind="ghost" onClick={() => void useMine(i)}>{tr('ใช้ค่าของเครื่องนี้')}</Button>
                )}
                {i.kind === 'deleted-remotely' && i.entity !== 'home' && i.local != null && db.home(i.homeId) && (
                  <Button kind="ghost" onClick={() => void restore(i)}>{tr('เพิ่มกลับ')}</Button>
                )}
                {i.kind === 'delete-blocked' && <Button kind="danger-outline" onClick={() => setConfirmDel(i)}>{tr('ลบอีกครั้ง')}</Button>}
                <Button kind="ghost" onClick={() => void db.resolveIssue(i.id)}>{tr('รับทราบ')}</Button>
              </div>
            </div>
          ))
        )}
      </section>
      {confirmDel && (
        <ConfirmDialog
          title={tr('ลบ{0}?', describe(confirmDel))}
          body={tr('รายการนี้ถูกแก้ไขจากอุปกรณ์อื่นหลังจากที่คุณลบ ถ้าลบอีกครั้ง การแก้ไขนั้นจะหายไปด้วย')}
          confirmLabel={tr('ลบ')}
          onCancel={() => setConfirmDel(null)}
          onConfirm={() => deleteAgain(confirmDel)}
        />
      )}
    </Screen>
  );
}

const STAGE_TH: Record<MigrationStage, string> = {
  preparing: tr('เตรียมข้อมูลในเครื่อง'),
  uploading: tr('ส่งข้อมูลขึ้นบัญชี'),
  verifying: tr('ตรวจสอบว่าข้อมูลครบ'),
  cleaning: tr('ลบสำเนาในเครื่อง'),
  done: tr('เสร็จแล้ว'),
};
const STAGES: MigrationStage[] = ['preparing', 'uploading', 'verifying', 'cleaning'];

export function Migrate() {
  const app = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const [stage, setStage] = useState<MigrationStage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MigrationResult | null>(null);
  const [pending, setPending] = useState<PendingMigration | null | undefined>(undefined);
  const [confirmWipe, setConfirmWipe] = useState(false);
  useEffect(() => {
    void app.pendingMigration().then(setPending);
  }, [app]);
  if (app.isGuest) return <Navigate to="/" replace />;
  const guestHomes = app.guest.homes();
  const counts = app.guest.counts();
  if (!result && stage === null && !guestHomes.length && pending === null) return <Navigate to="/" replace />;

  const run = async () => {
    setError(null);
    try {
      const r = await app.migrateGuest(setStage);
      setResult(r);
      toast(tr('ย้ายข้อมูลเข้าบัญชีแล้ว'), 'ok');
    } catch (e) {
      setError(e instanceof MigrationError ? e.message : errorMessage(e));
      setStage(null);
    }
  };
  const running = stage !== null && stage !== 'done' && !error;

  if (result)
    return (
      <Screen>
        <div className="stack center" style={{ paddingTop: 40, gap: 12 }}>
          <Icon name="cloudDone" size={56} color="var(--accent)" />
          <h1 style={{ fontSize: 24, margin: 0 }}>{tr('ย้ายข้อมูลเรียบร้อย')}</h1>
          <p className="sub">
            {result.homeIds.length}  {tr('บ้าน ·')} {result.counts.appliance ?? 0}  {tr('เครื่องใช้ไฟฟ้า ·')} {result.counts.reading ?? 0}  {tr('เลขมิเตอร์ ·')} {result.counts.bill ?? 0}  {tr('บิล อยู่ในบัญชีแล้ว และลบสำเนาในเครื่องเรียบร้อย')}
          </p>
        </div>
        {result.skipped.length > 0 && (
          <Banner kind="warn">
            
            {tr('มี')} {result.skipped.length}  {tr('รายการที่ข้อมูลไม่ถูกต้องจึงไม่ได้ย้าย:')} {result.skipped.slice(0, 5).map((s) => `${tr(ENTITY_TH[s.entity as SyncEntity]) ?? s.entity} (${s.reason})`).join(', ')}
          </Banner>
        )}
        <Button onClick={() => nav('/', { replace: true })}>{tr('ไปหน้าหลัก')}</Button>
      </Screen>
    );

  return (
    <Screen>
      <TopBar title={tr('ย้ายข้อมูลในเครื่องเข้าบัญชี')} />
      <p className="sub">{tr('เครื่องนี้มีข้อมูลจากโหมดผู้เยี่ยมชม ย้ายเข้าบัญชี')} {app.user?.email}  {tr('เพื่อสำรองและใช้ได้ทุกเครื่อง')}</p>
      <div className="card compact">
        <span className="small">{guestHomes.map((h) => h.data.name).join(', ') || tr('ข้อมูลที่เตรียมไว้')}</span>
        <span className="tiny muted">{counts.appliance ?? 0}  {tr('เครื่องใช้ไฟฟ้า ·')} {counts.room ?? 0}  {tr('ห้อง ·')} {counts.reading ?? 0}  {tr('เลขมิเตอร์ ·')} {counts.bill ?? 0}  {tr('บิล')}</span>
      </div>
      <p className="hint">{tr('ย้ายเป็นบ้านแยกในบัญชี บ้านที่มีอยู่ในบัญชีแล้วไม่ถูกแก้ไข ข้อมูลในเครื่องจะถูกลบหลังเซิร์ฟเวอร์ยืนยันว่าได้รับครบแล้วเท่านั้น ถ้าการย้ายสะดุด กดลองอีกครั้งได้โดยข้อมูลไม่ซ้ำ')}</p>
      {pending?.uploadedAt && !running && <Banner>{tr('ส่งข้อมูลขึ้นบัญชีแล้วเมื่อ')} {relative(pending.uploadedAt)}  {tr('เหลือขั้นตรวจสอบ กดดำเนินการต่อเพื่อให้เสร็จ')}</Banner>}
      {(running || error) && (
        <ol className="stack tight" style={{ listStyle: 'none', padding: 0, margin: 0 }} aria-live="polite">
          {STAGES.map((s) => {
            const idx = STAGES.indexOf(s);
            const cur = stage ? STAGES.indexOf(stage) : -1;
            const state = cur > idx ? 'done' : cur === idx ? 'now' : 'todo';
            return (
              <li key={s} className="row small">
                <Icon name={state === 'done' ? 'check' : state === 'now' ? 'sync' : 'clock'} size={18} color={state === 'todo' ? '#6F8F8A' : 'var(--accent)'} />
                <span className={state === 'todo' ? 'muted' : ''}>{tr(STAGE_TH[s])}</span>
              </li>
            );
          })}
        </ol>
      )}
      {error && <Banner kind="error">{error}  {tr('ข้อมูลในเครื่องยังอยู่ครบ')}</Banner>}
      <Button onClick={() => void run()} busy={running} disabled={!app.conn.state.online}>
        {error ? tr('ลองอีกครั้ง') : pending ? tr('ดำเนินการต่อ') : tr('ย้ายข้อมูลเข้าบัญชี')}
      </Button>
      {!app.conn.state.online && <p className="hint center">{tr('ต้องเชื่อมต่ออินเทอร์เน็ตเพื่อย้ายข้อมูล')}</p>}
      {!running && (
        <>
          <Button kind="ghost" onClick={() => nav('/', { replace: true })}>{tr('ไว้ทีหลัง (เก็บไว้ในเครื่อง)')}</Button>
          {!pending?.uploadedAt && <Button kind="danger-outline" onClick={() => setConfirmWipe(true)}>{tr('ไม่ย้าย ลบข้อมูลในเครื่อง')}</Button>}
        </>
      )}
      {confirmWipe && (
        <ConfirmDialog
          title={tr('ลบข้อมูลในเครื่องโดยไม่ย้าย?')}
          body={tr('บ้านและข้อมูลทั้งหมดจากโหมดผู้เยี่ยมชมจะถูกลบถาวร กู้คืนไม่ได้ บัญชีของคุณไม่ได้รับผลกระทบ')}
          confirmLabel={tr('ลบถาวร')}
          onCancel={() => setConfirmWipe(false)}
          onConfirm={async () => {
            await app.guest.wipe();
            await app.kv.remove('nw:guest:migration');
            app.emit();
            nav('/', { replace: true });
          }}
        />
      )}
    </Screen>
  );
}
