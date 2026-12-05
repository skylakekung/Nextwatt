/** Homes list, add/edit home, household members & invitations, join a home. */
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  HOME_TYPES, HOME_TYPE_TH, PROVIDER_NAME_TH, ROLE_TH, homeData, predictCycle, providerForProvince, provinceByCode,
  type HomeData, type Role,
} from '@nextwatt/shared';
import { createHomeWithDefaults, defaultHome } from '../data/actions.ts';
import { homeInputs } from '../data/selectors.ts';
import { ApiError, errorMessage } from '../lib/api.ts';
import { copyText, shareText } from '../lib/device.ts';
import { baht, date, parseNum } from '../format.ts';
import { useAction, useApp, useToast } from '../state.tsx';
import { OnlineOnlyHint, planLabel } from '../ui/common.tsx';
import { Banner, Brand, Button, ConfirmDialog, Empty, ErrorState, ListRow, Loading, OptionGroup, Screen, Sheet, TextInput, TopBar } from '../ui/kit.tsx';
import { Icon } from '../ui/icons.tsx';
import { ProvinceSheet } from './setup.tsx';
import { tr } from '../i18n.ts';

export function Homes() {
  const app = useApp();
  const nav = useNavigate();
  const db = app.db;
  const homes = db.homes();
  const current = db.meta.currentHomeId ?? homes[0]?.id;
  let total = 0;
  let anyBill = false;
  const rows = homes.map((h) => {
    const inputs = homeInputs(db, h.id)!;
    const pred = predictCycle(inputs, app.ref.bundle);
    if (pred.bill) {
      total += pred.bill.total;
      anyBill = true;
    }
    return { h, pred, appliances: inputs.appliances.length };
  });
  return (
    <Screen>
      <TopBar back="/profile" title={tr('บ้านของฉัน')} end={<Link to="/homes/new" className="icon-btn round plain" aria-label={tr('เพิ่มบ้าน')}><Icon name="add" /></Link>} />
      <p className="small sub">{tr('แต่ละบ้านมีเครื่องใช้ไฟฟ้า เลขมิเตอร์ บิล และอัตราค่าไฟแยกกัน')}</p>
      {!homes.length && <Empty icon="home" title={tr('ยังไม่มีบ้าน')} action={<Button onClick={() => nav('/homes/new')}>{tr('เพิ่มบ้าน')}</Button>}>{tr('เพิ่มบ้านเพื่อเริ่มคำนวณค่าไฟ')}</Empty>}
      <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {rows.map(({ h, pred, appliances }) => {
          const isCurrent = h.id === current;
          const prov = provinceByCode(h.data.province);
          return (
            <li key={h.id}>
              <div className={`card compact ${isCurrent ? 'gold' : ''}`}>
                <button
                  type="button"
                  className="row"
                  style={{ border: 0, background: 'transparent', color: 'inherit', padding: 0, textAlign: 'left', alignItems: 'flex-start', width: '100%' }}
                  onClick={async () => {
                    await db.setMeta({ currentHomeId: h.id });
                    nav('/');
                  }}
                  aria-label={tr('{0}{1} แตะเพื่อดูบ้านนี้', h.data.name, isCurrent ? tr(' (กำลังดู)') : '')}
                >
                  <span aria-hidden style={{ display: 'flex', alignItems: 'center', height: 24, flex: '0 0 auto' }}>
                    <Icon name={h.data.type === 'condo' ? 'apartment' : 'home'} size={22} color={isCurrent ? 'var(--accent)' : undefined} />
                  </span>
                  <span className="grow stack tight" style={{ gap: 2 }}>
                    <span className="row" style={{ gap: 6, alignItems: 'center', minHeight: 24 }}>
                      <span style={{ fontSize: 16, fontWeight: 600, lineHeight: '24px' }}>{h.data.name}</span>
                      {isCurrent && <Icon name="check" size={18} color="var(--accent)" />}
                      {!app.isGuest && h.role !== 'owner' && <span className="chip" style={{ padding: '2px 8px', fontSize: 12 }}>{tr(ROLE_TH[h.role])}</span>}
                    </span>
                    <span className="tiny muted">{tr(HOME_TYPE_TH[h.data.type])} · {tr(prov?.nameTh) ?? h.data.province}</span>
                    <span className="tiny muted">{planLabel(h.data.provider, h.data.tariffPlan)}  {tr('· รอบบิลสิ้นสุด')} {date(pred.cycle.end)}</span>
                    <span className="tiny muted">{appliances}  {tr('เครื่องใช้ไฟฟ้า')}{!app.isGuest ? tr(' · สมาชิก {0} คน', h.memberCount) : ''}</span>
                  </span>
                  <span style={{ fontWeight: 600, lineHeight: '24px' }}>{pred.bill ? baht(pred.bill.total) : '–'}</span>
                </button>
                <div className="row" style={{ justifyContent: 'flex-end', gap: 16 }}>
                  {!app.isGuest && <Link to={`/homes/${h.id}/members`} className="small">{tr('สมาชิก')}</Link>}
                  <Link to={`/homes/${h.id}`} className="small">{app.isGuest || h.role === 'owner' ? tr('แก้ไข') : tr('รายละเอียด')}</Link>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {homes.length > 1 && (
        <div className="card compact between">
          <span className="small sub">{tr('รวมทุกบ้าน รอบนี้')}</span>
          <span style={{ fontSize: 20, fontWeight: 600 }}>{anyBill ? baht(total) : '–'}</span>
        </div>
      )}
      {!app.isGuest && <PendingInvites />}
      {!app.isGuest && <Button kind="ghost" icon="link" onClick={() => nav('/join')}>{tr('เข้าร่วมบ้านด้วยลิงก์เชิญ')}</Button>}
    </Screen>
  );
}

interface InviteSummary {
  id: string;
  homeId: string;
  homeName: string;
  inviterName: string;
  role: 'editor' | 'viewer';
  kind: string;
  expiresAt: string;
}

/** Invitations addressed to my email/phone (no link needed). */
function PendingInvites() {
  const app = useApp();
  const toast = useToast();
  const [list, setList] = useState<InviteSummary[] | null>(null);
  const online = app.conn.state.online;
  useEffect(() => {
    if (!online) return;
    let alive = true;
    app.api.get<{ invites: InviteSummary[] }>('/v1/invites').then((r) => alive && setList(r.invites), () => alive && setList([]));
    return () => {
      alive = false;
    };
  }, [app, online]);
  const act = useAction(async (inv: InviteSummary, accept: boolean) => {
    if (accept) {
      await app.api.post('/v1/invites/accept', { inviteId: inv.id });
      await app.syncNow();
      await app.db.setMeta({ currentHomeId: inv.homeId });
      toast(tr('เข้าร่วม “{0}” แล้ว', inv.homeName), 'ok');
    } else {
      await app.api.post(`/v1/invites/${inv.id}/decline`, {});
      toast(tr('ปฏิเสธคำเชิญแล้ว'));
    }
    setList((l) => l?.filter((x) => x.id !== inv.id) ?? null);
  });
  if (!list?.length) return null;
  return (
    <section className="stack" aria-labelledby="inv">
      <h2 id="inv" className="section-title">{tr('คำเชิญถึงคุณ')}</h2>
      {list.map((inv) => (
        <div key={inv.id} className="card compact">
          <p className="small"><strong>{inv.inviterName}</strong>  {tr('ชวนคุณเข้าร่วม')} <strong>{inv.homeName}</strong> · {tr(ROLE_TH[inv.role])}</p>
          <p className="tiny muted">{tr('หมดอายุ')} {date(inv.expiresAt)}</p>
          <div className="row">
            <Button kind="ghost" onClick={() => void act.run(inv, false)} disabled={act.busy}>{tr('ไม่เข้าร่วม')}</Button>
            <Button onClick={() => void act.run(inv, true)} busy={act.busy}>{tr('เข้าร่วม')}</Button>
          </div>
        </div>
      ))}
      {act.error ? <Banner kind="error">{errorMessage(act.error)}</Banner> : null}
    </section>
  );
}

export function HomeForm() {
  const { id } = useParams();
  const app = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const db = app.db;
  const existing = id && id !== 'new' ? db.home(id) : undefined;
  const role: Role = app.isGuest ? 'owner' : existing?.role ?? 'owner';
  const readOnly = !!existing && role !== 'owner';
  const [d, setD] = useState<HomeData>(() => existing?.data ?? defaultHome({ name: db.homes().length ? tr('บ้าน {0}', db.homes().length + 1) : tr('บ้านของฉัน'), type: 'house', province: '', provider: 'MEA' }));
  const [target, setTarget] = useState(existing?.data.target ? String(existing.data.target) : '');
  const [readDay, setReadDay] = useState(existing ? String(existing.data.meterReadDay) : '');
  const [errs, setErrs] = useState<Record<string, string | undefined>>({});
  const [sheet, setSheet] = useState<null | 'province' | 'delete' | 'leave'>(null);
  const [busy, setBusy] = useState(false);
  if (id && id !== 'new' && !existing) return <Navigate to="/homes" replace />;
  const rooms = existing ? db.records(existing.id, 'room').length : 4;
  const isLast = db.homes().length <= 1;
  const set = (p: Partial<HomeData>) => setD((x) => ({ ...x, ...p }));

  const save = async () => {
    const e: Record<string, string | undefined> = {};
    if (!d.name.trim()) e.name = tr('กรุณาตั้งชื่อบ้าน');
    if (!d.province) e.province = tr('กรุณาเลือกจังหวัด');
    const day = parseNum(readDay);
    if (day === null || !Number.isInteger(day) || day < 1 || day > 31) e.readDay = tr('ใส่วันที่ 1–31');
    const t = target.trim() ? parseNum(target) : null;
    if (target.trim() && (t === null || t <= 0)) e.target = tr('ใส่จำนวนเงินที่มากกว่า 0');
    setErrs(e);
    if (Object.values(e).some(Boolean)) return;
    const data: HomeData = { ...d, name: d.name.trim(), meterReadDay: day!, target: t };
    const parsed = homeData.safeParse(data);
    if (!parsed.success) {
      toast(tr('ข้อมูลบ้านไม่ถูกต้อง ตรวจสอบอีกครั้ง'), 'error');
      return;
    }
    setBusy(true);
    try {
      if (existing) {
        await db.updateHome(existing.id, parsed.data);
        toast(tr('บันทึกบ้านแล้ว'), 'ok');
        nav(-1);
      } else {
        const hid = await createHomeWithDefaults(db, parsed.data, { lastBill: null, appliances: [] });
        await db.setMeta({ currentHomeId: hid });
        toast(tr('เพิ่มบ้านแล้ว'), 'ok');
        nav('/', { replace: true });
      }
      app.requestSync();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const prov = provinceByCode(d.province);
  return (
    <Screen>
      <TopBar back title={existing ? (readOnly ? tr('รายละเอียดบ้าน') : tr('แก้ไขบ้าน')) : tr('เพิ่มบ้าน')} />
      {readOnly && <Banner icon="lock">{tr('คุณเป็น{0}ในบ้านนี้ เจ้าของบ้านเท่านั้นที่แก้ข้อมูลบ้านได้', tr(ROLE_TH[role]))}</Banner>}
      <fieldset disabled={readOnly} className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
        <TextInput label={tr('ชื่อบ้าน')} value={d.name} onChange={(v) => set({ name: v })} error={errs.name} maxLength={60} />
        <OptionGroup label={tr('ประเภท')} value={d.type} options={HOME_TYPES.map((t) => ({ value: t, label: tr(HOME_TYPE_TH[t]) }))} onChange={(v) => set({ type: v })} />
        <div className="field">
          <span className="label" id="prov-l">{tr('จังหวัด')}</span>
          <button type="button" className="input select" aria-labelledby="prov-l" aria-invalid={!!errs.province || undefined} onClick={() => setSheet('province')}>
            <span className="grow" style={{ textAlign: 'left', color: prov ? undefined : '#B8CCC8' }}>{tr(prov?.nameTh) ?? tr('เลือกจังหวัด')}</span>
            <Icon name="chevronDown" size={20} />
          </button>
          {errs.province && <p className="field-error" role="alert">{errs.province}</p>}
        </div>
        <div className="card compact">
          <span className="small muted">{tr('อัตราค่าไฟ')}</span>
          <span>{tr(PROVIDER_NAME_TH[d.provider])} · {d.tariffPlan === 'tou' ? tr('อัตรา TOU') : tr('อัตราปกติ')}</span>
          <span className="hint">{tr('เลือกการไฟฟ้าให้ตามจังหวัดแล้ว')}{existing ? tr(' เปลี่ยนแผนอัตราได้ที่หน้าอัตราค่าไฟ') : tr(' เปลี่ยนเป็น TOU ได้หลังเพิ่มบ้าน')}</span>
          {existing && !readOnly && (
            <Link
              to="/tariff"
              onClick={() => void db.setMeta({ currentHomeId: existing.id })}
              className="small"
            >
              
              {tr('ตั้งค่าอัตราค่าไฟของบ้านนี้')}
            </Link>
          )}
        </div>
        {existing && (
          <div className="card list">
            <ListRow icon="door" title={tr('ห้อง')} value={tr('{0} ห้อง', rooms)} onClick={async () => { await db.setMeta({ currentHomeId: existing.id }); nav('/rooms'); }} />
            {!app.isGuest && <ListRow icon="people" title={tr('สมาชิก')} value={tr('{0} คน', existing.memberCount)} to={`/homes/${existing.id}/members`} />}
          </div>
        )}
        {!existing && <p className="hint">{tr('จะสร้างห้องเริ่มต้น')} {rooms}  {tr('ห้อง (ห้องนอน ห้องนั่งเล่น ครัว ห้องน้ำ) แก้ไขได้ภายหลัง')}</p>}
        <div className="field">
          <label htmlFor="rd">{tr('การไฟฟ้ามาจดมิเตอร์ประมาณวันที่')}</label>
          <div className="row">
            <input id="rd" className="input" inputMode="numeric" style={{ width: 96 }} value={readDay} onChange={(e) => setReadDay(e.target.value)} placeholder={tr('เช่น 15')} aria-invalid={!!errs.readDay || undefined} aria-describedby="rd-h" />
            <span className="sub">{tr('ของทุกเดือน')}</span>
          </div>
          <p id="rd-h" className="hint">{tr('ดูจากวันที่อ่านหน่วยบนใบแจ้งค่าไฟ ใช้กำหนดรอบบิลของบ้านนี้')}</p>
          {errs.readDay && <p className="field-error" role="alert">{errs.readDay}</p>}
        </div>
        <TextInput label={tr('เป้าหมายค่าไฟต่อรอบบิล (ไม่บังคับ)')} prefix={tr('฿')} inputMode="decimal" value={target} onChange={setTarget} error={errs.target} placeholder={tr('เช่น 1,500')} />
      </fieldset>
      {!readOnly && <Button onClick={() => void save()} busy={busy}>{tr('บันทึกบ้าน')}</Button>}
      {existing && !readOnly && (
        <>
          <Button kind="danger-outline" icon="delete" onClick={() => setSheet('delete')} disabled={isLast}>{tr('ลบบ้านนี้')}</Button>
          {isLast && <p className="hint center">{tr('ต้องมีบ้านอย่างน้อย 1 หลัง เพิ่มบ้านใหม่ก่อนจึงจะลบบ้านนี้ได้')}</p>}
        </>
      )}
      {existing && readOnly && <Button kind="danger-outline" icon="logout" onClick={() => setSheet('leave')}>{tr('ออกจากบ้านนี้')}</Button>}
      {sheet === 'province' && (
        <ProvinceSheet
          value={d.province}
          onClose={() => setSheet(null)}
          onPick={(code) => {
            set({ province: code, provider: providerForProvince(code) });
            setSheet(null);
          }}
        />
      )}
      {sheet === 'delete' && existing && (
        <ConfirmDialog
          title={tr('ลบ {0}?', existing.data.name)}
          body={<>{tr('เครื่องใช้ไฟฟ้า เลขมิเตอร์ บิล และการตั้งค่าทั้งหมดของบ้านนี้จะถูกลบถาวร กู้คืนไม่ได้')}{!app.isGuest && existing.memberCount > 1 ? tr(' สมาชิกอีก {0} คนจะเข้าบ้านนี้ไม่ได้อีก', existing.memberCount - 1) : ''}<br />{tr('บ้านอื่นในบัญชีไม่ได้รับผลกระทบ')}</>}
          confirmLabel={tr('ลบบ้านถาวร')}
          onCancel={() => setSheet(null)}
          onConfirm={async () => {
            await db.deleteHome(existing.id);
            app.requestSync(0);
            toast(tr('ลบบ้านแล้ว'), 'ok');
            nav('/homes', { replace: true });
          }}
        />
      )}
      {sheet === 'leave' && existing && <LeaveDialog homeId={existing.id} name={existing.data.name} onClose={() => setSheet(null)} />}
    </Screen>
  );
}

function LeaveDialog({ homeId, name, onClose }: { homeId: string; name: string; onClose: () => void }) {
  const app = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const act = useAction(async () => {
    await app.api.post(`/v1/homes/${homeId}/leave`, {});
    const db = app.db;
    db.outbox = db.outbox.filter((o) => o.homeId !== homeId || o.attempted);
    await db.saveOutbox();
    await db.dropHomeLocally(homeId);
    db.notify();
    toast(tr('ออกจาก “{0}” แล้ว', name), 'ok');
    nav('/homes', { replace: true });
  });
  return (
    <ConfirmDialog
      title={tr('ออกจาก {0}?', name)}
      body={tr('คุณจะดูหรือแก้ข้อมูลบ้านนี้ไม่ได้อีก ข้อมูลที่คุณบันทึกไว้ยังอยู่ในบ้านนี้ เข้าร่วมใหม่ได้เมื่อเจ้าของเชิญอีกครั้ง')}
      confirmLabel={tr('ออกจากบ้าน')}
      busy={act.busy}
      error={act.error ? errorMessage(act.error) : !app.conn.state.online ? tr('ต้องเชื่อมต่ออินเทอร์เน็ต') : null}
      onCancel={onClose}
      onConfirm={() => void act.run()}
    />
  );
}

// ---- members ------------------------------------------------------------------

interface Member {
  userId: string;
  role: Role;
  name: string;
  email: string | null;
  isYou: boolean;
}
interface OpenInvite {
  id: string;
  kind: 'email' | 'phone' | 'link';
  role: 'editor' | 'viewer';
  target: string | null;
  expiresAt: string;
}

const ROLE_DESC: Record<Role, string> = {
  editor: tr('เพิ่มเครื่องใช้ไฟฟ้า จดมิเตอร์ บันทึกบิล'),
  viewer: tr('ดูค่าไฟและการวิเคราะห์'),
  owner: tr('ทำได้ทุกอย่าง รวมถึงจัดการสมาชิกและลบบ้าน'),
};
const daysLeft = (iso: string) => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000));

export function Members() {
  const { id = '' } = useParams();
  const app = useApp();
  const toast = useToast();
  const home = app.db.home(id);
  const [data, setData] = useState<{ role: Role; members: Member[]; invites: OpenInvite[] } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [sheet, setSheet] = useState<null | { kind: 'invite' } | { kind: 'member'; m: Member } | { kind: 'remove'; m: Member } | { kind: 'revoke'; i: OpenInvite }>(null);
  const online = app.conn.state.online;
  const load = async () => {
    setLoading(true);
    setErr(null);
    try {
      setData(await app.api.get(`/v1/homes/${id}/members`));
    } catch (e) {
      setErr(e);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    if (online && !app.isGuest) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, online]);
  if (app.isGuest)
    return (
      <Screen>
        <TopBar back title={tr('สมาชิกในบ้าน')} />
        <Empty icon="people" title={tr('แชร์บ้านได้เมื่อมีบัญชี')} action={<Link to="/signup" className="btn">{tr('สมัครสมาชิก')}</Link>}>{tr('สมัครสมาชิกเพื่อเชิญคนในครอบครัวมาดูและบันทึกค่าไฟบ้านเดียวกัน')}</Empty>
      </Screen>
    );
  if (!home) return <Navigate to="/homes" replace />;
  const isOwner = (data?.role ?? home.role) === 'owner';
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast(ok, 'ok');
      setSheet(null);
      await load();
      app.requestSync(0);
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  return (
    <Screen>
      <TopBar back title={tr('สมาชิกในบ้าน')} />
      <p className="small sub">{home.data.name}  {tr('· ทุกคนเห็นค่าไฟและข้อมูลชุดเดียวกัน')}</p>
      {!online ? (
        <ErrorState title={tr('ต้องเชื่อมต่ออินเทอร์เน็ต')} body={tr('รายชื่อสมาชิกและคำเชิญอยู่บนเซิร์ฟเวอร์ เชื่อมต่ออินเทอร์เน็ตแล้วลองอีกครั้ง')} />
      ) : loading && !data ? (
        <Loading label={tr('กำลังโหลดสมาชิก')} />
      ) : err ? (
        <ErrorState title={tr('โหลดรายชื่อสมาชิกไม่สำเร็จ')} body={errorMessage(err)} onRetry={() => void load()} busy={loading} />
      ) : data ? (
        <>
          <ul className="card list" style={{ listStyle: 'none', margin: 0 }} aria-label={tr('สมาชิก')}>
            {data.members.map((m) => (
              <li key={m.userId}>
                <ListRow
                  icon="person"
                  iconGold={m.role === 'owner'}
                  title={`${m.name}${m.isYou ? tr(' (คุณ)') : ''}`}
                  meta={[tr(ROLE_TH[m.role]), m.email].filter(Boolean).join(' · ')}
                  chevron={isOwner && !m.isYou && m.role !== 'owner'}
                  onClick={isOwner && !m.isYou && m.role !== 'owner' ? () => setSheet({ kind: 'member', m }) : undefined}
                />
              </li>
            ))}
            {data.invites.map((i) => (
              <li key={i.id} className="list-row">
                <Icon name={i.kind === 'link' ? 'link' : 'mail'} color="#C4D6D2" />
                <span className="grow stack tight" style={{ gap: 1 }}>
                  <span>{i.kind === 'link' ? tr('ลิงก์เชิญ') : i.target}</span>
                  <span className="tiny muted">{tr(ROLE_TH[i.role])}  {tr('· รอตอบรับ · หมดอายุใน')} {daysLeft(i.expiresAt)}  {tr('วัน')}</span>
                </span>
                <button type="button" className="text-btn" onClick={() => setSheet({ kind: 'revoke', i })}>{tr('ยกเลิกคำเชิญ')}</button>
              </li>
            ))}
          </ul>
          <dl className="card compact stack tight" style={{ margin: 0 }}>
            {(['editor', 'viewer', 'owner'] as Role[]).map((r) => (
              <div key={r} className="row" style={{ alignItems: 'baseline' }}>
                <dt style={{ fontWeight: 500, minWidth: 92 }}>{tr(ROLE_TH[r])}</dt>
                <dd className="small sub" style={{ margin: 0 }}>{ROLE_DESC[r]}</dd>
              </div>
            ))}
          </dl>
          {isOwner ? (
            <Button icon="add" onClick={() => setSheet({ kind: 'invite' })}>{tr('เชิญสมาชิก')}</Button>
          ) : (
            <p className="hint center">{tr('เจ้าของบ้านเท่านั้นที่เชิญหรือจัดการสมาชิกได้')}</p>
          )}
        </>
      ) : null}
      {sheet?.kind === 'invite' && <InviteSheet homeId={id} onClose={() => setSheet(null)} onSent={() => void load()} />}
      {sheet?.kind === 'member' && (
        <Sheet title={sheet.m.name} onClose={() => setSheet(null)}>
          <div role="radiogroup" aria-label={tr('สิทธิ์')}>
            {(['editor', 'viewer'] as const).map((r) => (
              <button key={r} type="button" role="radio" aria-checked={sheet.m.role === r} className="radio-row" onClick={() => void act(() => app.api.patch(`/v1/homes/${id}/members/${sheet.m.userId}`, { role: r }), tr('เปลี่ยนสิทธิ์เป็น{0}แล้ว', tr(ROLE_TH[r])))}>
                <span className="grow stack tight" style={{ gap: 1, textAlign: 'left' }}>
                  <span>{tr(ROLE_TH[r])}</span>
                  <span className="tiny muted">{ROLE_DESC[r]}</span>
                </span>
                {sheet.m.role === r && <Icon name="check" color="var(--accent)" />}
              </button>
            ))}
          </div>
          <Button kind="danger-outline" icon="delete" onClick={() => setSheet({ kind: 'remove', m: sheet.m })}>{tr('นำออกจากบ้าน')}</Button>
        </Sheet>
      )}
      {sheet?.kind === 'remove' && (
        <ConfirmDialog
          title={tr('นำ {0} ออก?', sheet.m.name)}
          body={tr('เขาจะดูหรือแก้ข้อมูลบ้านนี้ไม่ได้อีก ข้อมูลที่เขาบันทึกไว้แล้วยังอยู่ในบ้าน')}
          confirmLabel={tr('นำออกจากบ้าน')}
          onCancel={() => setSheet(null)}
          onConfirm={() => act(() => app.api.del(`/v1/homes/${id}/members/${sheet.m.userId}`), tr('นำ {0} ออกแล้ว', sheet.m.name))}
        />
      )}
      {sheet?.kind === 'revoke' && (
        <ConfirmDialog
          title={tr('ยกเลิกคำเชิญนี้?')}
          body={sheet.i.kind === 'link' ? tr('ลิงก์นี้จะใช้เข้าร่วมบ้านไม่ได้อีก') : tr('{0} จะเข้าร่วมด้วยคำเชิญนี้ไม่ได้อีก', sheet.i.target)}
          confirmLabel={tr('ยกเลิกคำเชิญ')}
          onCancel={() => setSheet(null)}
          onConfirm={() => act(() => app.api.del(`/v1/homes/${id}/invites/${sheet.i.id}`), tr('ยกเลิกคำเชิญแล้ว'))}
        />
      )}
    </Screen>
  );
}

function InviteSheet({ homeId, onClose, onSent }: { homeId: string; onClose: () => void; onSent: () => void }) {
  const app = useApp();
  const toast = useToast();
  const [target, setTarget] = useState('');
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const [err, setErr] = useState<string>();
  const [link, setLink] = useState<string | null>(null);
  const send = useAction(async () => {
    if (!target.trim()) return setErr(tr('ใส่อีเมลหรือเบอร์โทรศัพท์'));
    setErr(undefined);
    try {
      const r = await app.api.post<{ kind: string; target: string }>(`/v1/homes/${homeId}/invites`, { kind: 'contact', target: target.trim(), role });
      toast(r.kind === 'email' ? tr('ส่งคำเชิญไปที่ {0} แล้ว', r.target) : tr('ส่งคำเชิญแล้ว จะแสดงในแอปของเขา'), 'ok');
      onSent();
      onClose();
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 409 || e.code === 'INVALID_TARGET' || e.code === 'VALIDATION_ERROR')) return setErr(e.message);
      throw e;
    }
  });
  const mkLink = useAction(async () => {
    const r = await app.api.post<{ link: string }>(`/v1/homes/${homeId}/invites`, { kind: 'link', role });
    setLink(r.link);
    onSent();
    if (await copyText(r.link)) toast(tr('คัดลอกลิงก์เชิญแล้ว'), 'ok');
  });
  return (
    <Sheet title={tr('เชิญสมาชิก')} onClose={onClose}>
      <TextInput label={tr('อีเมลหรือเบอร์โทรศัพท์')} value={target} onChange={setTarget} error={err} inputMode="email" autoFocus hint={tr('เชิญด้วยเบอร์โทรได้เฉพาะคนที่มีบัญชีและผูกเบอร์นี้ไว้แล้ว คำเชิญจะไปที่แอปของเขา')} />
      <OptionGroup label={tr('สิทธิ์')} value={role} options={[{ value: 'editor', label: tr('แก้ไขได้') }, { value: 'viewer', label: tr('ดูอย่างเดียว') }]} onChange={(v) => { setRole(v); setLink(null); }} />
      {send.error || mkLink.error ? <Banner kind="error">{errorMessage(send.error ?? mkLink.error)}</Banner> : null}
      <OnlineOnlyHint />
      <Button onClick={() => void send.run()} busy={send.busy} disabled={!app.conn.state.online}>{tr('ส่งคำเชิญ')}</Button>
      <div className="divider-text" aria-hidden>{tr('หรือ')}</div>
      {link ? (
        <div className="card compact">
          <span className="small" style={{ overflowWrap: 'anywhere' }}>{link}</span>
          <div className="row">
            <Button kind="ghost" icon="copy" onClick={async () => toast((await copyText(link)) ? tr('คัดลอกแล้ว') : tr('คัดลอกไม่ได้ กดค้างที่ลิงก์เพื่อคัดลอก'), 'ok')}>{tr('คัดลอก')}</Button>
            <Button kind="ghost" icon="share" onClick={() => void shareText(tr('เข้าร่วมบ้านใน NEXTWATT'), tr('เปิดลิงก์นี้เพื่อเข้าร่วมบ้านของฉันใน NEXTWATT'), link)}>{tr('แชร์')}</Button>
          </div>
        </div>
      ) : (
        <Button kind="ghost" icon="link" onClick={() => void mkLink.run()} busy={mkLink.busy} disabled={!app.conn.state.online}>{tr('คัดลอกลิงก์เชิญ')}</Button>
      )}
      <p className="hint">{tr('ลิงก์ใช้ได้ 7 วัน ใครที่มีลิงก์เข้าร่วมได้ด้วยสิทธิ์ที่เลือกไว้')}</p>
    </Sheet>
  );
}

// ---- join -----------------------------------------------------------------------

/** Pull the invite token out of a pasted link, deep link or raw token. */
export function extractInviteToken(s: string): string | null {
  const t = s.trim();
  const m = /[#?&]token=([A-Za-z0-9_-]{20,100})/.exec(t);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{20,100}$/.test(t) ? t : null;
}

export function JoinHome() {
  const app = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const loc = useLocation();
  const [params] = useSearchParams();
  const fromUrl = params.get('token') ?? extractInviteToken(loc.hash);
  const [token, setToken] = useState<string | null>(fromUrl);
  const [paste, setPaste] = useState('');
  const [pasteErr, setPasteErr] = useState<string>();
  const [inv, setInv] = useState<InviteSummary | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const online = app.conn.state.online;

  useEffect(() => {
    if (!token || app.isGuest || !online) return;
    let alive = true;
    setLoading(true);
    setErr(null);
    app.api
      .post<{ invite: InviteSummary }>('/v1/invites/preview', { token })
      .then((r) => alive && setInv(r.invite), (e) => alive && setErr(e))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [token, app, online]);

  const accept = useAction(async () => {
    const r = await app.api.post<{ homeId: string }>('/v1/invites/accept', { token });
    await app.syncNow();
    await app.db.setMeta({ currentHomeId: r.homeId });
    toast(tr('เข้าร่วม “{0}” แล้ว', inv?.homeName ?? tr('บ้าน')), 'ok');
    nav('/', { replace: true });
  });

  if (app.isGuest) {
    if (token) sessionStorage.setItem('nw.pendingInvite', token);
    return (
      <Screen auth>
        <div className="center" style={{ paddingTop: 24 }}><Brand size={22} /></div>
        <Empty icon="people" title={tr('เข้าสู่ระบบเพื่อเข้าร่วมบ้าน')} action={<><Link to="/login" className="btn">{tr('เข้าสู่ระบบ')}</Link><Link to="/signup" className="btn ghost">{tr('สมัครสมาชิก')}</Link></>}>
          
          {tr('คำเชิญใช้ได้กับบัญชี NEXTWATT เท่านั้น หลังเข้าสู่ระบบ แอปจะพากลับมาที่คำเชิญนี้')}
        </Empty>
        <Button kind="ghost" onClick={() => nav('/')}>{tr('ไว้ทีหลัง')}</Button>
      </Screen>
    );
  }

  if (!token)
    return (
      <Screen>
        <TopBar back title={tr('เข้าร่วมบ้าน')} />
        <p className="small sub">{tr('วางลิงก์เชิญที่ได้รับจากเจ้าของบ้าน')}</p>
        <TextInput label={tr('ลิงก์เชิญ')} value={paste} onChange={setPaste} error={pasteErr} placeholder="https://…/invite#token=…" autoFocus />
        <Button
          onClick={() => {
            const t = extractInviteToken(paste);
            if (!t) return setPasteErr(tr('ลิงก์เชิญไม่ถูกต้อง คัดลอกลิงก์ทั้งหมดมาวางอีกครั้ง'));
            setPasteErr(undefined);
            setToken(t);
          }}
        >
          
          {tr('ดูคำเชิญ')}
        </Button>
      </Screen>
    );

  return (
    <Screen auth>
      <div className="center" style={{ paddingTop: 24 }}><Brand size={22} /></div>
      {!online ? (
        <ErrorState title={tr('ต้องเชื่อมต่ออินเทอร์เน็ต')} body={tr('เชื่อมต่ออินเทอร์เน็ตเพื่อดูและตอบรับคำเชิญ')} />
      ) : loading ? (
        <Loading label={tr('กำลังเปิดคำเชิญ')} />
      ) : err ? (
        <>
          <ErrorState title={tr('เปิดคำเชิญไม่ได้')} body={errorMessage(err)} />
          <Button kind="ghost" onClick={() => nav('/', { replace: true })}>{tr('กลับหน้าหลัก')}</Button>
        </>
      ) : inv ? (
        <>
          <div className="stack center" style={{ gap: 6, marginTop: 24 }}>
            <span className="sub">{inv.inviterName}  {tr('ชวนคุณเข้าร่วม')}</span>
            <h1 style={{ fontSize: 28, margin: 0 }}>{inv.homeName}</h1>
            <span className="chip on" style={{ alignSelf: 'center' }}>{tr('สิทธิ์:')} {tr(ROLE_TH[inv.role])}</span>
          </div>
          <ul className="card stack tight small" style={{ listStyle: 'none', margin: 0, gap: 12 }}>
            <li className="row"><Icon name="check" color="var(--accent)" />{tr('ดูค่าไฟ การคาดการณ์ และการวิเคราะห์ของบ้านนี้')}</li>
            <li className="row"><Icon name={inv.role === 'editor' ? 'check' : 'close'} color={inv.role === 'editor' ? 'var(--accent)' : '#C4D6D2'} />{inv.role === 'editor' ? tr('เพิ่มเครื่องใช้ไฟฟ้า จดมิเตอร์ และบันทึกบิล') : tr('แก้ไขข้อมูลไม่ได้ (ดูอย่างเดียว)')}</li>
            <li className="row"><Icon name="lock" color="var(--accent)" />{tr('บ้านอื่นของคุณไม่ถูกแชร์')}</li>
          </ul>
          {accept.error ? <Banner kind="error">{errorMessage(accept.error)}</Banner> : null}
          <Button onClick={() => void accept.run()} busy={accept.busy}>{tr('เข้าร่วมบ้าน')}</Button>
          <Button kind="ghost" onClick={() => nav('/', { replace: true })}>{tr('ไม่เข้าร่วม')}</Button>
        </>
      ) : null}
    </Screen>
  );
}
