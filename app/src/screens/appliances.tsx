/** Appliances list, add (preset picker), appliance form, rooms. */
import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import {
  APPLIANCE_PRESETS,
  AVERAGE_MONTH_DAYS,
  applianceData,
  applianceShares,
  dailyEnergy,
  marginalCost,
  presetFor,
  presetSize,
  type ApplianceData,
  type ApplianceKind,
} from '@nextwatt/shared';
import { deleteRoom } from '../data/actions.ts';
import { presetAppliance } from '../data/actions.ts';
import { baht, dateTimeOf, hours, kwh, num, parseNum } from '../format.ts';
import { useApp, useCurrentHome, useToast, type HomeView } from '../state.tsx';
import { NoTariffData, ReadOnlyNotice, TabBar } from '../ui/common.tsx';
import { Banner, Button, ConfirmDialog, Empty, Screen, Segmented, Sheet, Stepper, Switch, TextInput, TopBar } from '../ui/kit.tsx';
import { APPLIANCE_ICON, Icon } from '../ui/icons.tsx';
import { tr } from '../i18n.ts';

export function applianceSubtitle(a: ApplianceData): string {
  const size = presetSize(a.kind as ApplianceKind, a.sizeId);
  const preset = presetFor(a.kind as ApplianceKind);
  const parts: string[] = [];
  if (a.quantity > 1) parts.push(`×${a.quantity}`);
  if (size && preset && a.kind === 'ac') parts.push(`${tr(size.labelTh)} BTU`);
  else parts.push(tr('{0} วัตต์', num(a.watts)));
  parts.push(tr('{0} ชม./วัน', hours(a.hoursPerDay)));
  return parts.join(' · ');
}

function SyncFallbackBanner() {
  const app = useApp();
  if (app.isGuest || !app.sync) return null;
  const st = app.sync.status.state;
  if (st !== 'offline' && st !== 'error' && app.conn.state.online) return null;
  return (
    <Banner
      kind="warn"
      icon="cloudOff"
      action={
        <button type="button" className="text-btn" onClick={() => void app.conn.check().then(() => app.syncNow()).catch(() => undefined)}>
          
          {tr('ลองอีกครั้ง')}
        </button>
      }
    >
      
      {tr('อัปเดตไม่สำเร็จ แสดงข้อมูลเมื่อ')} {dateTimeOf(app.userDb?.meta.lastPullAt)}
      <div className="tiny muted">{tr('ยังเพิ่มหรือแก้ไขเครื่องได้ จะซิงก์ให้เมื่อเชื่อมต่อได้')}</div>
    </Banner>
  );
}

export function Appliances() {
  const app = useApp();
  const hv = useCurrentHome();
  const nav = useNavigate();
  const [room, setRoom] = useState<string>('all');
  const shares = useMemo(() => (hv ? applianceShares(hv.inputs, app.ref.bundle) : null), [hv, app.ref.bundle]);
  if (!hv) return <Navigate to="/" replace />;
  const rooms = hv.db.records(hv.home.id, 'room');
  const apps = hv.db.records(hv.home.id, 'appliance');
  const byId = new Map(shares?.items.map((s) => [s.id, s]));
  const roomIds = new Set(rooms.map((r) => r.id));
  const filtered = apps.filter((a) => room === 'all' || (room === 'none' ? !a.data.roomId || !roomIds.has(a.data.roomId) : a.data.roomId === room));
  const usedRooms = rooms.filter((r) => apps.some((a) => a.data.roomId === r.id));
  const hasUnassigned = apps.some((a) => !a.data.roomId || !roomIds.has(a.data.roomId));
  const totalUnits = apps.reduce((s, a) => s + a.data.quantity, 0);
  return (
    <Screen tabs>
      <header className="between" style={{ minHeight: 44 }}>
        <h1 className="page-title">{tr('เครื่องใช้ไฟฟ้า')}</h1>
        {hv.canEdit && (
          <Link to="/appliances/add" className="icon-btn round" aria-label={tr('เพิ่มเครื่องใช้ไฟฟ้า')}>
            <Icon name="add" />
          </Link>
        )}
      </header>
      <SyncFallbackBanner />
      {apps.length === 0 ? (
        <Empty icon="plug" title={tr('ยังไม่มีเครื่องใช้ไฟฟ้าในบ้านนี้')} action={hv.canEdit ? <Button onClick={() => nav('/appliances/add')}>{tr('เพิ่มเครื่องใช้ไฟฟ้า')}</Button> : undefined}>
          
          {tr('เริ่มจากเครื่องที่ใช้ไฟมาก เช่น แอร์ ตู้เย็น เครื่องทำน้ำอุ่น ค่าไฟที่คาดการณ์จะแม่นขึ้นทันที')}
        </Empty>
      ) : (
        <>
          <div className="stack tight">
            <p className="num" style={{ fontSize: 15 }}>
              {num(totalUnits)}  {tr('เครื่อง ·')} {kwh(shares?.totalKwh)} kWh · {shares?.totalCost !== null && shares ? tr('{0} ต่อเดือน', baht(shares.totalCost)) : tr('ยังคำนวณเป็นเงินไม่ได้')}
            </p>
            <p className="tiny muted">{tr('ค่าไฟแต่ละเครื่องคือส่วนแบ่งจากบิลทั้งบ้าน (ประมาณ')} {AVERAGE_MONTH_DAYS}  {tr('วัน)')}</p>
          </div>
          {!app.ref.bundle && <NoTariffData compact />}
          {!hv.canEdit && <ReadOnlyNotice />}
          <div className="room-filter">
            <div className="chips" role="group" aria-label={tr('กรองตามห้อง')}>
              <button type="button" className="chip" aria-pressed={room === 'all'} onClick={() => setRoom('all')}>{tr('ทั้งหมด')}</button>
              {usedRooms.map((r) => (
                <button key={r.id} type="button" className="chip" aria-pressed={room === r.id} onClick={() => setRoom(r.id)}>{r.data.name}</button>
              ))}
              {hasUnassigned && <button type="button" className="chip" aria-pressed={room === 'none'} onClick={() => setRoom('none')}>{tr('ไม่ระบุห้อง')}</button>}
            </div>
            <Link to="/rooms" className="room-filter-edit">{tr('แก้ไขห้อง')}</Link>
          </div>
          <div className="stack" style={{ gap: 10 }}>
            {filtered.map((a) => {
              const s = byId.get(a.id);
              const roomName = rooms.find((r) => r.id === a.data.roomId)?.data.name;
              return (
                <button key={a.id} type="button" className="radio-card" onClick={() => nav(`/appliances/${a.id}`)} aria-label={`${a.data.name}${roomName ? ` ${roomName}` : ''} ${applianceSubtitle(a.data)} ${s?.monthlyCost != null ? tr('{0} ต่อเดือน', baht(s.monthlyCost)) : ''}`}>
                  <span aria-hidden style={{ flex: '0 0 44px', height: 44, borderRadius: 14, background: 'rgba(243,205,122,0.14)', color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={APPLIANCE_ICON[a.data.kind] ?? 'power'} />
                  </span>
                  <span className="grow stack tight" style={{ gap: 1 }}>
                    <span style={{ fontSize: 15, fontWeight: 500 }}>{a.data.name}{roomName ? <span className="muted" style={{ fontWeight: 400 }}> · {roomName}</span> : null}</span>
                    <span className="tiny muted">{applianceSubtitle(a.data)}</span>
                  </span>
                  <span className="stack tight" style={{ alignItems: 'flex-end', gap: 0 }}>
                    <span className="num" style={{ fontWeight: 600 }}>{s?.monthlyCost != null ? baht(s.monthlyCost) : `${kwh(s?.monthlyKwh)} kWh`}</span>
                    <span className="tiny muted">{tr('ต่อเดือน')}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
      <TabBar />
    </Screen>
  );
}

export function AddAppliance() {
  const [q, setQ] = useState('');
  const list = APPLIANCE_PRESETS.filter((p) => !q.trim() || tr(p.nameTh).includes(q.trim()) || tr(p.hintTh).includes(q.trim()) || (p.kind === 'ac' && tr('แอร์').includes(q.trim())));
  return (
    <Screen>
      <TopBar back="/appliances" title={tr('เพิ่มเครื่องใช้ไฟฟ้า')} />
      <div className="input-wrap">
        <span className="affix pre" aria-hidden><Icon name="search" size={18} /></span>
        <input type="search" aria-label={tr('ค้นหาเครื่องใช้ไฟฟ้า')} placeholder={tr('ค้นหา เช่น แอร์ ตู้เย็น')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <h2 className="section-title">{tr('เครื่องใช้ไฟฟ้าทั่วไป')}</h2>
      <div className="card list">
        {list.map((p) => (
          <Link key={p.kind} to={`/appliances/new/${p.kind}`} className="list-row">
            <span className="ico gold" aria-hidden><Icon name={APPLIANCE_ICON[p.kind]} /></span>
            <span className="grow stack tight" style={{ gap: 1 }}>
              <span>{tr(p.nameTh)}</span>
              <span className="meta">{tr(p.hintTh)}</span>
            </span>
            <Icon name="chevronRight" size={20} color="#C4D6D2" />
          </Link>
        ))}
        {!list.length && <p className="hint" style={{ padding: '16px 0' }}>{tr('ไม่พบในรายการ ลองเพิ่มแบบกำหนดเอง')}</p>}
      </div>
      <Link to="/appliances/new/custom" className="btn dashed">
        <Icon name="add" size={20} />
        
        {tr('ไม่มีในรายการ? เพิ่มแบบกำหนดเอง')}
      </Link>
    </Screen>
  );
}

export function RoomPicker({ hv, value, onPick, onClose }: { hv: HomeView; value: string | null; onPick: (id: string | null) => void; onClose: () => void }) {
  const rooms = hv.db.records(hv.home.id, 'room');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [err, setErr] = useState<string>();
  return (
    <Sheet title={tr('เลือกห้อง')} onClose={onClose} headerEnd={<Link to="/rooms" style={{ padding: '10px 0', fontSize: 14 }}>{tr('จัดการห้อง')}</Link>}>
      <div role="radiogroup" aria-label={tr('เลือกห้อง')}>
        {rooms.map((r) => (
          <button key={r.id} type="button" role="radio" aria-checked={value === r.id} className="radio-row" onClick={() => onPick(r.id)}>
            <span className="grow">{r.data.name}</span>
            {value === r.id && <Icon name="check" color="var(--accent)" />}
          </button>
        ))}
        <button type="button" role="radio" aria-checked={value === null} className="radio-row" style={{ color: 'var(--text-3)' }} onClick={() => onPick(null)}>
          <span className="grow">{tr('ไม่ระบุห้อง')}</span>
          {value === null && <Icon name="check" color="var(--accent)" />}
        </button>
      </div>
      {adding ? (
        <div className="stack">
          <TextInput label={tr('ชื่อห้อง')} placeholder={tr('เช่น ห้องทำงาน ห้องลูก')} value={name} onChange={setName} error={err} maxLength={40} autoFocus />
          <Button
            onClick={async () => {
              if (!name.trim()) return setErr(tr('กรุณาใส่ชื่อห้อง'));
              const r = await hv.db.upsert(hv.home.id, 'room', { name: name.trim() });
              onPick(r.id);
            }}
          >
            
            {tr('เพิ่มห้องและเลือก')}
          </Button>
        </div>
      ) : (
        <Button kind="dashed" icon="add" onClick={() => setAdding(true)}>{tr('เพิ่มห้อง')}</Button>
      )}
    </Sheet>
  );
}

export function ApplianceForm() {
  const { kind, id } = useParams();
  const app = useApp();
  const hv = useCurrentHome();
  const nav = useNavigate();
  const toast = useToast();
  const existing = id ? hv?.db.record(hv.home.id, id) : undefined;
  const initKind = (existing?.data as ApplianceData | undefined)?.kind ?? (kind as ApplianceKind | undefined) ?? 'custom';
  const preset = presetFor(initKind);
  const rooms = hv ? hv.db.records(hv.home.id, 'room') : [];
  const defaultRoom = preset?.defaultRoom ? (rooms.find((r) => r.data.name === preset.defaultRoom || r.data.name === tr(preset.defaultRoom!))?.id ?? null) : null;
  const [d, setD] = useState<ApplianceData>(() =>
    existing
      ? { ...(existing.data as ApplianceData) }
      : preset
        ? presetAppliance(preset.kind, 1, defaultRoom)
        : { name: '', kind: 'custom', sizeId: null, watts: 0, quantity: 1, roomId: null, hoursPerDay: 4, weekendHours: null, standbyEnabled: false, standbyWatts: 0, usagePeriod: 'both' },
  );
  const [wattsText, setWattsText] = useState(d.watts ? String(d.watts) : '');
  const [sbText, setSbText] = useState(String(d.standbyWatts));
  const [errs, setErrs] = useState<Record<string, string | undefined>>({});
  const [roomOpen, setRoomOpen] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!hv) return <Navigate to="/" replace />;
  if (id && !existing) return <Navigate to="/appliances" replace />;
  const ro = !hv.canEdit;
  const watts = parseNum(wattsText) ?? 0;
  const sb = parseNum(sbText) ?? 0;
  const current: ApplianceData = { ...d, watts, standbyWatts: sb };
  const energy = dailyEnergy(current);
  const monthKwh = energy.kwh * AVERAGE_MONTH_DAYS;
  // Cost of this entry = bill(home) − bill(home without it), at the margin.
  const tariff = hv.pred.tariff;
  const baseMonthly = hv.pred.source !== 'none' ? (hv.pred.projectedKwh / hv.pred.cycle.days) * AVERAGE_MONTH_DAYS : 0;
  const ownShare = existing ? dailyEnergy(existing.data as ApplianceData).kwh * AVERAGE_MONTH_DAYS : 0;
  const peakShare = energy.kwh > 0 ? energy.peakKwh / energy.kwh : 0;
  const cost = tariff && watts > 0 ? marginalCost(tariff, Math.max(0, baseMonthly - ownShare), monthKwh, hv.home.data.tariffPlan === 'tou' ? peakShare : 0) : null;
  const size = presetSize(d.kind as ApplianceKind, d.sizeId);
  const roomName = rooms.find((r) => r.id === d.roomId)?.data.name ?? tr('ไม่ระบุห้อง');

  const save = async () => {
    const r = applianceData.safeParse({ ...current, name: current.name.trim() || tr(preset?.nameTh) || '' });
    if (!r.success) {
      const e: Record<string, string> = {};
      for (const i of r.error.issues) e[String(i.path[0])] = i.path[0] === 'watts' ? tr('ใส่กำลังไฟเป็นตัวเลขมากกว่า 0') : i.path[0] === 'name' ? tr('กรุณาใส่ชื่อเครื่องใช้ไฟฟ้า') : i.message;
      setErrs(e);
      return;
    }
    setBusy(true);
    try {
      await hv.db.upsert(hv.home.id, 'appliance', r.data, existing?.id);
      toast(existing ? tr('บันทึกการแก้ไขแล้ว') : tr('เพิ่มเครื่องใช้ไฟฟ้าแล้ว'), 'ok');
      nav('/appliances', { replace: true });
    } finally {
      setBusy(false);
    }
  };

  const nameLabel = tr(preset?.nameTh) ?? tr('เครื่องใช้ไฟฟ้าแบบกำหนดเอง');
  return (
    <Screen>
      <TopBar back title={existing ? tr('แก้ไข{0}', d.name || nameLabel) : preset ? nameLabel : tr('เพิ่มแบบกำหนดเอง')} />
      {ro && <ReadOnlyNotice />}
      <fieldset disabled={ro} className="stack loose" style={{ border: 0, padding: 0, margin: 0 }}>
        <TextInput label={tr('ชื่อเครื่องใช้ไฟฟ้า')} placeholder={preset ? tr(preset.nameTh) : tr('เช่น ปั๊มน้ำ ตู้ปลา')} value={d.name} onChange={(v) => setD({ ...d, name: v })} error={errs.name} maxLength={60} />
        {preset && (
          <div role="group" aria-labelledby="size-label" className="stack tight" style={{ gap: 8 }}>
            <span id="size-label" className="small sub">{tr(preset.sizeLabelTh)}</span>
            <div className="opt-grid">
              {preset.sizes.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="opt"
                  aria-pressed={d.sizeId === s.id}
                  onClick={() => {
                    setD({ ...d, sizeId: s.id, standbyEnabled: s.standbyWatts > 0 ? true : d.standbyEnabled });
                    setWattsText(String(s.watts));
                    setSbText(String(s.standbyWatts));
                  }}
                >
                  {tr(s.labelTh)}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="field">
          <label htmlFor="watt">{tr('กำลังไฟ')}</label>
          <div className="input-wrap" data-invalid={!!errs.watts}>
            <input id="watt" inputMode="decimal" placeholder={preset ? tr('วัตต์') : tr('ดูจากป้ายบนเครื่อง')} value={wattsText} onChange={(e) => setWattsText(e.target.value)} aria-describedby="watt-hint" aria-invalid={!!errs.watts || undefined} />
            <span className="affix">{tr('วัตต์')}</span>
          </div>
          {errs.watts && <p className="field-error" role="alert">{errs.watts}</p>}
          <p id="watt-hint" className="hint-box">
            <Icon name="info" size={18} color="var(--accent)" />
            <span>
              {size && preset
                ? tr('ค่าแนะนำ {0} วัตต์ สำหรับ{1} {2}{3} ทั่วไป ไฟที่ใช้จริงขึ้นกับรุ่นและประสิทธิภาพ ดูตัวเลขที่แม่นกว่าได้จากป้ายข้างเครื่อง', num(size.watts), tr(preset.nameTh), tr(size.labelTh), preset.kind === 'ac' ? ' BTU' : '')
                : tr('มักเขียนว่า W หรือ วัตต์ บนป้ายหลังเครื่องหรือที่อะแดปเตอร์')}
            </span>
          </p>
        </div>
        <section aria-label={tr('จำนวนและห้อง')} className="card list">
          <div className="setting-row">
            <span className="grow" style={{ fontSize: 15 }}>{tr('จำนวนเครื่อง')}</span>
            <Stepper value={d.quantity} min={1} max={200} onChange={(v) => setD({ ...d, quantity: v })} labelDec={tr('ลดจำนวน')} labelInc={tr('เพิ่มจำนวน')} />
          </div>
          <button type="button" aria-haspopup="dialog" className="list-row" onClick={() => setRoomOpen(true)}>
            <span className="grow">{tr('ห้อง')}</span>
            <span className="value">{roomName}</span>
            <Icon name="chevronRight" size={20} color="#C4D6D2" />
          </button>
        </section>
        <section aria-label={tr('เวลาใช้งาน')} className="card list">
          <div className="setting-row">
            <span className="grow" style={{ fontSize: 15 }}>{d.weekendHours !== null ? tr('ชั่วโมงต่อวัน (จ.–ศ.)') : tr('ชั่วโมงที่เปิดต่อวัน')}</span>
            <Stepper value={d.hoursPerDay} min={0} max={24} step={0.5} onChange={(v) => setD({ ...d, hoursPerDay: v })} labelDec={tr('ลดชั่วโมง')} labelInc={tr('เพิ่มชั่วโมง')} format={hours} />
          </div>
          {d.weekendHours !== null && (
            <div className="setting-row">
              <span className="grow" style={{ fontSize: 15 }}>{tr('ชั่วโมงต่อวัน (ส.–อา.)')}</span>
              <Stepper value={d.weekendHours} min={0} max={24} step={0.5} onChange={(v) => setD({ ...d, weekendHours: v })} labelDec={tr('ลดชั่วโมงวันหยุด')} labelInc={tr('เพิ่มชั่วโมงวันหยุด')} format={hours} />
            </div>
          )}
          <div className="setting-row">
            <span className="text" id="split">
              <span className="t">{tr('แยกวันธรรมดากับวันหยุด')}</span>
              <span className="d">{tr('ตั้งชั่วโมงของเสาร์–อาทิตย์แยกได้')}</span>
            </span>
            <Switch checked={d.weekendHours !== null} onChange={(v) => setD({ ...d, weekendHours: v ? d.hoursPerDay : null })} labelledBy="split" />
          </div>
          <div className="stack tight" style={{ padding: '12px 0 16px' }}>
            <span className="small sub" id="period">{tr('ช่วงเวลาที่ใช้ส่วนใหญ่')}{hv.home.data.tariffPlan === 'tou' ? tr(' (สำคัญสำหรับอัตรา TOU)') : ''}</span>
            <Segmented label={tr('ช่วงเวลาที่ใช้ส่วนใหญ่')} value={d.usagePeriod} onChange={(v) => setD({ ...d, usagePeriod: v })} options={[{ value: 'day', label: tr('กลางวัน') }, { value: 'night', label: tr('กลางคืน') }, { value: 'both', label: tr('ทั้งวัน') }]} />
          </div>
        </section>
        <section aria-label={tr('ไฟสแตนด์บาย')} className="card list" style={{ paddingBottom: 16 }}>
          <div className="setting-row" style={{ borderBottom: 0 }}>
            <span className="text" id="standby">
              <span className="t">{tr('นับไฟสแตนด์บาย')}</span>
              <span className="d">{tr('ไฟที่ใช้ตอนปิดเครื่องแต่ยังเสียบปลั๊ก')}</span>
            </span>
            <Switch checked={d.standbyEnabled} onChange={(v) => setD({ ...d, standbyEnabled: v })} labelledBy="standby" />
          </div>
          {d.standbyEnabled && (
            <div className="between">
              <label htmlFor="sb-watt" className="small sub">{tr('กำลังไฟตอนสแตนด์บาย')}</label>
              <div className="input-wrap" style={{ width: 132, height: 48 }}>
                <input id="sb-watt" inputMode="decimal" value={sbText} onChange={(e) => setSbText(e.target.value)} style={{ textAlign: 'right', padding: '0 12px', height: 46 }} />
                <span className="affix" style={{ padding: '0 12px 0 4px' }}>{tr('วัตต์')}</span>
              </div>
            </div>
          )}
          {errs.standbyWatts && <p className="field-error">{errs.standbyWatts}</p>}
        </section>
      </fieldset>
      <section aria-label={tr('ผลโดยประมาณ')} className="card gold" style={{ gap: 4 }} aria-live="polite">
        <span className="small muted">{tr('รวม')} {d.quantity}  {tr('เครื่อง')}{d.standbyEnabled ? tr(' และไฟสแตนด์บาย') : ''}</span>
        <span className="num" style={{ fontSize: 20, fontWeight: 600 }}>
          {kwh(monthKwh)} <span className="sub" style={{ fontSize: 14, fontWeight: 400 }}>{tr('kWh ต่อเดือน')}</span>
        </span>
        {cost !== null ? (
          <span style={{ fontSize: 15 }}>
            {existing ? tr('คิดเป็นค่าไฟประมาณ') : tr('ทำให้ค่าไฟเพิ่มขึ้นประมาณ')} <span className="gold num" style={{ fontWeight: 600 }}>{baht(cost)}</span>  {tr('ต่อเดือน')}
          </span>
        ) : (
          <span className="small muted">{app.ref.bundle ? tr('ใส่กำลังไฟเพื่อดูค่าไฟ') : tr('ต้องมีข้อมูลอัตราค่าไฟก่อนจึงคำนวณเป็นเงินได้')}</span>
        )}
      </section>
      {!ro && (
        <>
          <Button onClick={() => void save()} busy={busy}>{existing ? tr('บันทึกการแก้ไข') : tr('เพิ่มเครื่องใช้ไฟฟ้า')}</Button>
          {existing && <Button kind="danger-outline" icon="delete" onClick={() => setConfirmDel(true)}>{tr('ลบเครื่องนี้')}</Button>}
        </>
      )}
      {roomOpen && <RoomPicker hv={hv} value={d.roomId} onClose={() => setRoomOpen(false)} onPick={(r) => { setD({ ...d, roomId: r }); setRoomOpen(false); }} />}
      {confirmDel && existing && (
        <ConfirmDialog
          title={tr('ลบ{0}?', d.name)}
          body={tr('เครื่องนี้จะถูกนำออกจากการคาดการณ์ค่าไฟของบ้าน')}
          confirmLabel={tr('ลบเครื่อง')}
          onCancel={() => setConfirmDel(false)}
          onConfirm={async () => {
            await hv.db.remove(hv.home.id, existing.id);
            toast(tr('ลบเครื่องใช้ไฟฟ้าแล้ว'), 'ok');
            nav('/appliances', { replace: true });
          }}
        />
      )}
    </Screen>
  );
}

export function Rooms() {
  const app = useApp();
  const hv = useCurrentHome();
  const toast = useToast();
  const [modal, setModal] = useState<{ kind: 'add' | 'rename' | 'delete'; id?: string } | null>(null);
  const [name, setName] = useState('');
  const [err, setErr] = useState<string>();
  const shares = useMemo(() => (hv ? applianceShares(hv.inputs, app.ref.bundle) : null), [hv, app.ref.bundle]);
  if (!hv) return <Navigate to="/" replace />;
  const rooms = hv.db.records(hv.home.id, 'room');
  const apps = hv.db.records(hv.home.id, 'appliance');
  const roomIds = new Set(rooms.map((r) => r.id));
  const stat = (filter: (roomId: string | null) => boolean) => {
    const list = apps.filter((a) => filter(a.data.roomId));
    const cost = list.reduce((s, a) => s + (shares?.items.find((x) => x.id === a.id)?.monthlyCost ?? 0), 0);
    return tr('{0} เครื่อง{1}', list.reduce((s, a) => s + a.data.quantity, 0), shares?.totalCost != null ? tr(' · {0}/เดือน', baht(cost)) : '');
  };
  const target = rooms.find((r) => r.id === modal?.id);
  const close = () => {
    setModal(null);
    setErr(undefined);
  };
  const ro = !hv.canEdit;
  const saveRoom = async () => {
    if (modal?.kind !== 'add' && modal?.kind !== 'rename') return;
    const n = name.trim();
    if (!n) return setErr(tr('กรุณาใส่ชื่อห้อง'));
    if (rooms.some((r) => r.data.name === n && r.id !== modal.id)) return setErr(tr('มีห้องชื่อนี้แล้ว'));
    await hv.db.upsert(hv.home.id, 'room', { name: n }, modal.id);
    toast(modal.kind === 'add' ? tr('เพิ่มห้องแล้ว') : tr('เปลี่ยนชื่อห้องแล้ว'), 'ok');
    close();
  };
  return (
    <Screen>
      <TopBar back title={tr('ห้องในบ้าน')} />
      <p className="small muted">{hv.home.data.name}  {tr('· ใช้จัดกลุ่มเครื่องใช้ไฟฟ้าและดูค่าไฟรายห้อง')}</p>
      {ro && <ReadOnlyNotice />}
      <div className="card list">
        {rooms.map((r) => (
          <div key={r.id} className="list-row">
            <span className="ico" aria-hidden><Icon name="door" /></span>
            <span className="grow stack tight" style={{ gap: 1 }}>
              <span>{r.data.name}</span>
              <span className="meta">{stat((id) => id === r.id)}</span>
            </span>
            {!ro && (
              <>
                <button type="button" className="icon-btn" aria-label={tr('เปลี่ยนชื่อ{0}', r.data.name)} onClick={() => { setName(r.data.name); setModal({ kind: 'rename', id: r.id }); }}>
                  <Icon name="edit" size={20} />
                </button>
                <button type="button" className="icon-btn" aria-label={tr('ลบ{0}', r.data.name)} onClick={() => setModal({ kind: 'delete', id: r.id })}>
                  <Icon name="delete" size={20} color="var(--danger)" />
                </button>
              </>
            )}
          </div>
        ))}
        <div className="list-row">
          <span className="ico" aria-hidden><Icon name="door" /></span>
          <span className="grow stack tight" style={{ gap: 1 }}>
            <span className="muted">{tr('ไม่ระบุห้อง')}</span>
            <span className="meta">{stat((id) => !id || !roomIds.has(id))}  {tr('· ลบหรือเปลี่ยนชื่อไม่ได้')}</span>
          </span>
        </div>
      </div>
      {!ro && <Button kind="dashed" icon="add" onClick={() => { setName(''); setModal({ kind: 'add' }); }}>{tr('เพิ่มห้อง')}</Button>}
      <p className="hint">{tr('ลบห้องแล้ว เครื่องใช้ไฟฟ้าในห้องนั้นจะย้ายไปที่ ไม่ระบุห้อง ไม่ถูกลบ')}</p>
      {(modal?.kind === 'add' || modal?.kind === 'rename') && (
        <Sheet title={modal.kind === 'add' ? tr('เพิ่มห้อง') : tr('เปลี่ยนชื่อห้อง')} onClose={close} closeLabel={tr('ยกเลิก')}>
          <TextInput label={tr('ชื่อห้อง')} placeholder={tr('เช่น ห้องทำงาน ห้องลูก')} value={name} onChange={setName} error={err} maxLength={40} autoFocus onEnter={() => void saveRoom()} />
          <div className="row">
            <Button kind="ghost" onClick={close}>{tr('ยกเลิก')}</Button>
            <Button onClick={() => void saveRoom()}>
              {modal.kind === 'add' ? tr('เพิ่มห้อง') : tr('บันทึก')}
            </Button>
          </div>
        </Sheet>
      )}
      {modal?.kind === 'delete' && target && (
        <ConfirmDialog
          title={tr('ลบ{0}?', target.data.name)}
          body={tr('เครื่องใช้ไฟฟ้า {0} เครื่องในห้องนี้จะย้ายไปที่ ไม่ระบุห้อง ข้อมูลและค่าไฟของเครื่องไม่หาย', apps.filter((a) => a.data.roomId === target.id).length)}
          confirmLabel={tr('ลบห้อง')}
          onCancel={close}
          onConfirm={async () => {
            await deleteRoom(hv.db, hv.home.id, target.id);
            toast(tr('ลบห้องแล้ว'), 'ok');
            close();
          }}
        />
      )}
    </Screen>
  );
}
