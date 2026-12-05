/** Meter reading entry and history. */
import { useMemo, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { diffDaysExact, peakInterval, readingData, readingIntervals, readingPoints, toLocalDate } from '@nextwatt/shared';
import { date, kwh, num, parseNum, timeOf } from '../format.ts';
import { useApp, useCurrentHome, useToast } from '../state.tsx';
import { ReadOnlyNotice } from '../ui/common.tsx';
import { Banner, Button, ConfirmDialog, Empty, Screen, SettingSwitch, Stepper, TextInput, TopBar } from '../ui/kit.tsx';
import { Icon } from '../ui/icons.tsx';
import { ensureNotificationPermission } from '../lib/notify.ts';
import { tr } from '../i18n.ts';

function bangkokIso(localDateTime: string): string {
  // "2026-12-05T08:30" (device shows Bangkok time) → ISO with +07:00.
  return `${localDateTime.length === 16 ? `${localDateTime}:00` : localDateTime}+07:00`;
}
function nowLocalInput(): string {
  const d = new Date(Date.now() + 7 * 3600_000);
  return d.toISOString().slice(0, 16);
}

export function MeterReading() {
  const app = useApp();
  const hv = useCurrentHome();
  const nav = useNavigate();
  const toast = useToast();
  const [value, setValue] = useState('');
  const [peak, setPeak] = useState('');
  const [off, setOff] = useState('');
  const [when, setWhen] = useState(nowLocalInput);
  const [errs, setErrs] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const [confirmLower, setConfirmLower] = useState(false);
  if (!hv) return <Navigate to="/" replace />;
  const isTou = hv.home.data.tariffPlan === 'tou';
  const pts = readingPoints(hv.inputs.readings);
  const last = pts.at(-1);
  const total = isTou ? (parseNum(peak) ?? 0) + (parseNum(off) ?? 0) : parseNum(value);
  const at = Date.parse(bangkokIso(when));
  const daysSince = last && Number.isFinite(at) ? diffDaysExact(last.at, at) : null;
  const used = last && total !== null ? total - last.total : null;
  const reminder = hv.home.data.readingReminderDays;

  const save = async (force = false) => {
    const data = { readAt: bangkokIso(when), value: isTou ? null : parseNum(value), peak: isTou ? parseNum(peak) : null, offPeak: isTou ? parseNum(off) : null, source: 'manual' as const };
    const r = readingData.safeParse(data);
    const e: Record<string, string | undefined> = {};
    if (!r.success || (isTou ? data.peak === null || data.offPeak === null : data.value === null)) {
      if (isTou) {
        if (data.peak === null) e.peak = tr('ใส่เลข On-Peak');
        if (data.offPeak === null) e.off = tr('ใส่เลข Off-Peak');
      } else e.value = tr('ใส่เลขมิเตอร์เป็นตัวเลข');
    }
    if (!Number.isFinite(at)) e.when = tr('วันที่ไม่ถูกต้อง');
    else if (at > Date.now() + 5 * 60_000) e.when = tr('วันที่จดต้องไม่อยู่ในอนาคต');
    setErrs(e);
    if (Object.values(e).some(Boolean) || !r.success) return;
    if (!force && used !== null && used < 0 && last && at > last.at) {
      setConfirmLower(true);
      return;
    }
    setBusy(true);
    try {
      await hv.db.upsert(hv.home.id, 'reading', r.data);
      toast(tr('บันทึกเลขมิเตอร์แล้ว'), 'ok');
      nav(-1);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <TopBar back="/" title={tr('จดเลขมิเตอร์')} end={<button type="button" className="text-btn" onClick={() => nav('/meter/history')}>{tr('ประวัติ')}</button>} />
      {!hv.canEdit ? <ReadOnlyNotice /> : null}
      {last ? (
        <section className="card compact">
          <span className="small muted">{tr('ครั้งก่อน ·')} {date(last.date, true)}</span>
          <span className="num" style={{ fontSize: 24, fontWeight: 600, letterSpacing: '0.06em' }}>{num(last.total)}</span>
          {last.peak !== null && <span className="tiny muted">On-Peak {num(last.peak)} · Off-Peak {num(last.offPeak)}</span>}
        </section>
      ) : (
        <Banner>{tr('นี่คือการจดเลขครั้งแรก ใช้เป็นจุดเริ่มต้นของการคำนวณ จดอีกครั้งในอีกไม่กี่วันเพื่อดูการใช้ไฟจริง')}</Banner>
      )}
      <fieldset disabled={!hv.canEdit} className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
        {isTou ? (
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div className="grow"><TextInput label="On-Peak" inputMode="numeric" placeholder="00000" value={peak} onChange={setPeak} error={errs.peak} /></div>
            <div className="grow"><TextInput label="Off-Peak" inputMode="numeric" placeholder="00000" value={off} onChange={setOff} error={errs.off} /></div>
          </div>
        ) : (
          <TextInput label={tr('เลขบนมิเตอร์ตอนนี้')} inputMode="numeric" placeholder="00000" value={value} onChange={setValue} error={errs.value} autoFocus hint={tr('ใส่เฉพาะตัวเลขหลัก ไม่ต้องใส่ตัวเลขหลังจุดหรือในช่องสีแดง')} />
        )}
        <TextInput label={tr('วันที่จด (เวลาประเทศไทย)')} type="datetime-local" value={when} onChange={setWhen} error={errs.when} />
      </fieldset>
      {used !== null && daysSince !== null && daysSince > 0 && (
        <section className="card compact" aria-live="polite">
          <span className="small muted">{tr('ใช้ไปตั้งแต่ครั้งก่อน')}</span>
          {used < 0 ? (
            <span className="danger-text small">{tr('เลขน้อยกว่าครั้งก่อน ตรวจสอบตัวเลขอีกครั้ง (หรือมีการเปลี่ยนมิเตอร์)')}</span>
          ) : (
            <>
              <span className="num" style={{ fontSize: 18, fontWeight: 600 }}>{kwh(used)} kWh <span className="sub small" style={{ fontWeight: 400 }}>{tr('ใน')} {num(daysSince, 1)}  {tr('วัน')}</span></span>
              <span className="small">{tr('เฉลี่ย')} {kwh(used / daysSince)}  {tr('kWh ต่อวัน')}</span>
            </>
          )}
        </section>
      )}
      <section className="card list">
        <SettingSwitch
          title={reminder ? tr('เตือนให้จดเลขมิเตอร์ ทุก {0} วัน', reminder) : tr('เตือนให้จดเลขมิเตอร์')}
          desc={tr('ยิ่งจดบ่อย การคาดการณ์ยิ่งแม่น')}
          checked={reminder !== null}
          disabled={!hv.canEdit}
          onChange={async (v) => {
            if (v && !(await ensureNotificationPermission())) toast(tr('ยังไม่ได้รับอนุญาตให้แจ้งเตือน เปิดได้ในการตั้งค่าของเครื่อง'), 'error');
            await hv.db.updateHome(hv.home.id, { ...hv.home.data, readingReminderDays: v ? 7 : null });
          }}
        />
        {reminder !== null && (
          <div className="setting-row">
            <span className="grow">{tr('ทุกกี่วัน')}</span>
            <Stepper value={reminder} min={1} max={31} onChange={(n) => void hv.db.updateHome(hv.home.id, { ...hv.home.data, readingReminderDays: n })} labelDec={tr('ลดจำนวนวัน')} labelInc={tr('เพิ่มจำนวนวัน')} />
          </div>
        )}
      </section>
      {hv.canEdit && <Button onClick={() => void save()} busy={busy}>{tr('บันทึกเลขมิเตอร์')}</Button>}
      {confirmLower && (
        <ConfirmDialog
          title={tr('เลขน้อยกว่าครั้งก่อน')}
          body={tr('ปกติเลขมิเตอร์จะเพิ่มขึ้นเสมอ ถ้าการไฟฟ้าเปลี่ยนมิเตอร์ใหม่ให้บันทึกได้ ช่วงนี้จะไม่ถูกใช้คำนวณ')}
          confirmLabel={tr('บันทึกต่อ')}
          danger={false}
          onCancel={() => setConfirmLower(false)}
          onConfirm={() => { setConfirmLower(false); void save(true); }}
        />
      )}
    </Screen>
  );
}

export function MeterHistory() {
  const hv = useCurrentHome();
  const nav = useNavigate();
  const toast = useToast();
  const [del, setDel] = useState<string | null>(null);
  const data = useMemo(() => {
    if (!hv) return null;
    const pts = readingPoints(hv.inputs.readings);
    const ivs = readingIntervals(pts);
    return { pts, ivs, peak: peakInterval(hv.inputs) };
  }, [hv]);
  if (!hv || !data) return <Navigate to="/" replace />;
  const { pts, ivs, peak } = data;
  const pred = hv.pred;
  const list = [...pts].reverse();
  return (
    <Screen>
      <TopBar back title={tr('ประวัติเลขมิเตอร์')} end={hv.canEdit && <button type="button" className="icon-btn round plain" aria-label={tr('จดเลขมิเตอร์ใหม่')} onClick={() => nav('/meter')}><Icon name="add" /></button>} />
      {pts.length === 0 ? (
        <Empty icon="gauge" title={tr('ยังไม่มีเลขมิเตอร์')} action={hv.canEdit ? <Button onClick={() => nav('/meter')}>{tr('จดเลขมิเตอร์')}</Button> : undefined}>
          
          {tr('จดเลขมิเตอร์เป็นระยะ แอปจะคำนวณการใช้ไฟจริงระหว่างแต่ละครั้ง')}
        </Empty>
      ) : (
        <>
          <section className="card compact">
            <div className="between"><span className="muted small">{tr('รอบบิลนี้')}</span><span className="num" style={{ fontWeight: 600 }}>{pred.source === 'meter' ? `${kwh(pred.usedKwh)} kWh` : '–'}</span></div>
            <div className="between"><span className="muted small">{tr('เฉลี่ยต่อวัน')}</span><span className="num" style={{ fontWeight: 600 }}>{pred.source === 'meter' ? `${kwh(pred.avgKwhPerDay)} kWh` : '–'}</span></div>
            {peak && <p className="small sub">{tr('ช่วงที่ใช้มากที่สุด')} {date(peak.from.date)}–{date(peak.to.date)}  {tr('เฉลี่ย')} {kwh(peak.perDay)}  {tr('kWh ต่อวัน')}</p>}
          </section>
          <h2 className="section-title">{tr('เลขที่จดไว้')}</h2>
          <div className="card list">
            {list.map((p, i) => {
              const iv = ivs.find((x) => x.to.id === p.id);
              const isLatest = i === 0;
              return (
                <div key={p.id} className="list-row">
                  <span className="grow stack tight" style={{ gap: 1 }}>
                    <span className="num" style={{ fontWeight: 500 }}>{num(p.total)}</span>
                    <span className="meta">
                      {date(p.date, true)} {timeOf(new Date(p.at).toISOString())}
                      {isLatest ? tr(' · ล่าสุด') : ''}
                      {p.source === 'bill' ? tr(' · จุดเริ่มรอบบิล จากบิลค่าไฟ') : ''}
                    </span>
                  </span>
                  <span className="value num">
                    {iv ? (iv.invalid ? <span className="danger-text">{tr('ตรวจสอบ')}</span> : <>+{kwh(iv.kwh)}<br /><span className="tiny">{kwh(iv.perDay)}{tr('/วัน')}</span></>) : <span className="tiny">{tr('เริ่มต้น')}</span>}
                  </span>
                  {hv.canEdit && (
                    <button type="button" className="icon-btn" aria-label={tr('ลบเลขมิเตอร์ {0} วันที่ {1}', num(p.total), date(p.date))} onClick={() => setDel(p.id)}>
                      <Icon name="delete" size={20} color="var(--danger)" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          <p className="hint">{tr('เลขมิเตอร์จากบิลค่าไฟใช้เป็นจุดเริ่มของแต่ละรอบบิล เวลาแสดงตามเวลาประเทศไทย')}</p>
        </>
      )}
      {del && (
        <ConfirmDialog
          title={tr('ลบเลขมิเตอร์นี้?')}
          body={tr('การคาดการณ์และกราฟจะคำนวณใหม่โดยไม่ใช้เลขนี้')}
          confirmLabel={tr('ลบ')}
          onCancel={() => setDel(null)}
          onConfirm={async () => {
            await hv.db.remove(hv.home.id, del);
            setDel(null);
            toast(tr('ลบเลขมิเตอร์แล้ว'), 'ok');
          }}
        />
      )}
    </Screen>
  );
}
