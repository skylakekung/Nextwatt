/** Tips, what-if simulator, savings goal. */
import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { AVERAGE_MONTH_DAYS, billingCycleFor, computeBill, dailyEnergy, deriveTips, toLocalDate, totalTipSavings, type ApplianceData } from '@nextwatt/shared';
import { baht, hours, kwh, num, parseNum } from '../format.ts';
import { useApp, useCurrentHome, useToast } from '../state.tsx';
import { NoTariffData, ReadOnlyNotice } from '../ui/common.tsx';
import { Banner, Button, Empty, Screen, SettingSwitch, Stepper, TopBar } from '../ui/kit.tsx';
import { Icon } from '../ui/icons.tsx';

export function Tips() {
  const app = useApp();
  const hv = useCurrentHome();
  const nav = useNavigate();
  const toast = useToast();
  const tips = useMemo(() => (hv ? deriveTips(hv.inputs, hv.db.records(hv.home.id, 'tipstate'), app.ref.bundle) : []), [hv, app.ref.bundle]);
  if (!hv) return <Navigate to="/" replace />;
  const open = tips.filter((t) => !t.done);
  const done = tips.filter((t) => t.done);
  const total = totalTipSavings(open);
  const setState = async (tipId: string, status: 'done' | 'dismissed') => {
    const existing = hv.db.records(hv.home.id, 'tipstate').find((r) => r.data.tipId === tipId);
    await hv.db.upsert(hv.home.id, 'tipstate', { tipId, status }, existing?.id);
    toast(status === 'done' ? 'เยี่ยมเลย บันทึกว่าทำแล้ว' : 'ซ่อนคำแนะนำนี้แล้ว', 'ok');
  };
  return (
    <Screen>
      <TopBar back="/" title="คำแนะนำสำหรับบ้านคุณ" />
      {!app.ref.bundle && <NoTariffData compact />}
      {tips.length === 0 ? (
        <Empty icon="bulb" title="ยังไม่มีคำแนะนำ" action={hv.canEdit ? <Button onClick={() => nav('/appliances/add')}>เพิ่มเครื่องใช้ไฟฟ้า</Button> : undefined}>
          เพิ่มเครื่องใช้ไฟฟ้าและจดเลขมิเตอร์ แอปจะวิเคราะห์และแนะนำวิธีลดค่าไฟที่ตรงกับบ้านของคุณ
        </Empty>
      ) : (
        <>
          <section className="card gold" style={{ gap: 4 }}>
            <span className="small muted">ทำครบทุกข้อ ค่าไฟลดลงได้ประมาณ</span>
            <span className="big-money num" style={{ fontSize: 34 }}>{app.ref.bundle ? baht(total) : '–'} <span className="sub" style={{ fontSize: 15, fontWeight: 400 }}>ต่อเดือน</span></span>
            <span className="tiny muted">จากเครื่องใช้ไฟฟ้าและเลขมิเตอร์ของคุณ คิดที่อัตราต่อหน่วยสูงสุดที่บ้านคุณจ่าย</span>
          </section>
          {open.map((t) => (
            <article key={t.id} className="card" style={{ gap: 8 }}>
              <span className="small muted">{t.reasonTh}</span>
              <h2 style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.4 }}>{t.titleTh}</h2>
              <div className="between">
                <span className="small gold">
                  {t.gapKwh !== null ? `ส่วนต่าง ~ ${kwh(t.gapKwh)} kWh /เดือน` : t.savingBaht !== null ? `ประหยัด ~ ${baht(t.savingBaht)} /เดือน` : 'ประหยัดได้'}
                </span>
                <div className="row" style={{ gap: 4 }}>
                  {hv.canEdit && t.action === 'whatif' && t.applianceId && <Link to={`/whatif/${t.applianceId}${t.suggestedHours !== null ? `?h=${t.suggestedHours}` : ''}`} className="btn outline small">ลองปรับดู</Link>}
                  {hv.canEdit && t.action === 'add-appliance' && <Link to="/appliances/add" className="btn outline small">เพิ่มเครื่อง</Link>}
                  {hv.canEdit && t.action === 'mark-done' && <Button kind="outline" small onClick={() => void setState(t.id, 'done')}>ทำแล้ว</Button>}
                  {hv.canEdit && (
                    <button type="button" className="icon-btn" aria-label={`ซ่อนคำแนะนำ ${t.titleTh}`} onClick={() => void setState(t.id, 'dismissed')}>
                      <Icon name="close" size={18} color="#C4D6D2" />
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
          {done.map((t) => (
            <article key={t.id} className="card compact row" style={{ flexDirection: 'row', opacity: 0.8 }}>
              <Icon name="check" color="var(--accent)" />
              <span className="grow small">{t.titleTh} <span className="muted">ทำแล้ว{t.savingBaht ? ` · ประหยัด ~${baht(t.savingBaht)}/เดือน` : ''}</span></span>
            </article>
          ))}
        </>
      )}
    </Screen>
  );
}

export function WhatIf() {
  const { id } = useParams();
  const app = useApp();
  const hv = useCurrentHome();
  const nav = useNavigate();
  const toast = useToast();
  const rec = hv && id ? hv.db.record(hv.home.id, id) : undefined;
  const a = rec?.data as ApplianceData | undefined;
  const suggested = Number(new URLSearchParams(location.search).get('h'));
  const [h, setH] = useState<number>(() => (a ? (Number.isFinite(suggested) && suggested > 0 ? suggested : Math.max(0, a.hoursPerDay - 2)) : 0));
  if (!hv || !a || !rec) return <Navigate to="/tips" replace />;
  const tariff = hv.pred.tariff;
  const days = hv.pred.cycle.days;
  const baseKwh = hv.pred.source !== 'none' ? hv.pred.projectedKwh : 0;
  const share = baseKwh > 0 ? hv.pred.projectedPeakKwh / baseKwh : 0;
  const before = dailyEnergy(a);
  const after = dailyEnergy({ ...a, hoursPerDay: h, weekendHours: a.weekendHours === null ? null : Math.min(24, Math.max(0, a.weekendHours + (h - a.hoursPerDay))) });
  const deltaCycle = (before.kwh - after.kwh) * days;
  const deltaPeak = (before.peakKwh - after.peakKwh) * days;
  const bill = (k: number, p: number) => (tariff ? computeBill(tariff, { kwh: Math.max(0, k), peakKwh: Math.max(0, p), offPeakKwh: Math.max(0, k - p) }).total : null);
  const nowBill = bill(baseKwh, baseKwh * share);
  const newBill = bill(baseKwh - deltaCycle, baseKwh * share - deltaPeak);
  const saving = nowBill !== null && newBill !== null ? nowBill - newBill : null;
  const monthly = saving !== null ? (saving / days) * AVERAGE_MONTH_DAYS : null;
  return (
    <Screen>
      <TopBar back="/tips" title="ลองปรับการใช้งาน" />
      <p className="small sub">{a.name} · {num(a.watts)} วัตต์{a.quantity > 1 ? ` × ${a.quantity}` : ''}</p>
      {!tariff && <NoTariffData compact />}
      {!hv.canEdit && <ReadOnlyNotice />}
      <section className="card">
        <div className="between"><span>ชั่วโมงที่เปิดต่อวัน</span><span className="small muted">ตอนนี้ {hours(a.hoursPerDay)} ชม.</span></div>
        <span className="gold num" style={{ fontSize: 28, fontWeight: 600 }} aria-live="polite">{hours(h)} ชม./วัน</span>
        <input type="range" className="range" min={0} max={24} step={0.5} value={h} onChange={(e) => setH(Number(e.target.value))} aria-label="ชั่วโมงที่เปิดต่อวัน" aria-valuetext={`${hours(h)} ชั่วโมง`} />
        <div className="between tiny muted" aria-hidden><span>0</span><span>12</span><span>24 ชม.</span></div>
      </section>
      <section className="card compact">
        <div className="between small"><span className="muted">ค่าไฟตอนนี้</span><span className="num">{baht(nowBill)} · {kwh(baseKwh)} kWh</span></div>
        <div className="between small"><span className="muted">หลังปรับ</span><span className="num">{baht(newBill)} · {kwh(baseKwh - deltaCycle)} kWh</span></div>
      </section>
      <section className="card gold" style={{ gap: 4 }} aria-live="polite">
        <span className="small muted">{(saving ?? 0) >= 0 ? 'ประหยัดได้ประมาณ' : 'ค่าไฟเพิ่มขึ้นประมาณ'}</span>
        <span className="big-money num" style={{ fontSize: 34 }}>{monthly !== null ? baht(Math.abs(monthly)) : '–'} <span className="sub" style={{ fontSize: 15, fontWeight: 400 }}>ต่อเดือน</span></span>
        <span className="small">ประมาณ {monthly !== null ? baht(Math.abs(monthly) * 12) : '–'} ต่อปี</span>
        <span className="tiny muted">หน่วยรวมทั้งบ้านลดลง ราคาต่อหน่วยในขั้นสูงสุดจึงลดลงด้วย</span>
      </section>
      {hv.canEdit && (
        <Button
          onClick={async () => {
            await hv.db.upsert(hv.home.id, 'appliance', { ...a, hoursPerDay: h }, rec.id);
            toast(`ใช้ ${hours(h)} ชม./วัน กับ${a.name}แล้ว`, 'ok');
            nav('/appliances');
          }}
        >
          ใช้ชั่วโมงนี้กับ{a.name}
        </Button>
      )}
      <Link to="/tips" className="btn ghost">ยังไม่เปลี่ยน</Link>
    </Screen>
  );
}

export function Goal() {
  const app = useApp();
  const hv = useCurrentHome();
  const nav = useNavigate();
  const toast = useToast();
  const [target, setTarget] = useState(hv?.home.data.target ? String(hv.home.data.target) : '');
  const [pctV, setPct] = useState(hv?.home.data.alertPercent ?? 80);
  const [pEn, setPEn] = useState(hv?.home.data.alertPercentEnabled ?? true);
  const [fEn, setFEn] = useState(hv?.home.data.alertForecastEnabled ?? true);
  const [err, setErr] = useState<string>();
  if (!hv) return <Navigate to="/" replace />;
  const ro = !hv.isOwner;
  const t = parseNum(target);
  const tariff = hv.pred.tariff;
  // Invert the bill: largest kWh whose bill fits the target (binary search).
  let kwhForTarget: number | null = null;
  if (tariff && t && t > 0) {
    let lo = 0;
    let hi = 20000;
    const share = hv.pred.projectedKwh > 0 ? hv.pred.projectedPeakKwh / hv.pred.projectedKwh : 0;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const b = computeBill(tariff, { kwh: mid, peakKwh: mid * share, offPeakKwh: mid * (1 - share) }).total;
      if (b <= t) lo = mid;
      else hi = mid;
    }
    kwhForTarget = lo;
  }
  const cycleDays = billingCycleFor(toLocalDate(Date.now()), hv.home.data.meterReadDay).days;
  const recent = [...hv.inputs.bills].sort((a, b) => (a.data.periodEnd < b.data.periodEnd ? 1 : -1)).slice(0, 3);
  const avg = recent.length ? recent.reduce((s, b) => s + b.data.amount, 0) / recent.length : null;
  return (
    <Screen>
      <TopBar back title="เป้าหมายค่าไฟ" />
      <p className="small muted">{hv.home.data.name} · ต่อรอบบิล</p>
      {ro && <Banner icon="lock">เฉพาะเจ้าของบ้านตั้งเป้าหมายได้</Banner>}
      <fieldset disabled={ro} className="stack loose" style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="field">
          <label htmlFor="target">ไม่อยากให้ค่าไฟเกิน</label>
          <div className="input-wrap" data-invalid={!!err} style={{ height: 64 }}>
            <span className="affix pre" style={{ fontSize: 22, color: 'var(--accent)' }}>฿</span>
            <input id="target" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="เช่น 1,500" style={{ fontSize: 24, fontWeight: 600 }} aria-describedby="target-hint" />
          </div>
          {err ? <p className="field-error" role="alert">{err}</p> : (
            <p id="target-hint" className="hint">{kwhForTarget !== null ? `ประมาณ ${kwh(kwhForTarget)} kWh ต่อรอบ หรือ ${kwh(kwhForTarget / cycleDays)} kWh ต่อวัน` : 'เว้นว่างไว้ถ้าไม่ต้องการตั้งเป้าหมาย'}</p>
          )}
        </div>
        <section className="card" aria-labelledby="from-bills">
          <h2 id="from-bills" className="section-title">ตั้งจากบิลที่ผ่านมา</h2>
          {avg !== null ? (
            <>
              <span className="small muted">เฉลี่ย {recent.length} รอบล่าสุด {baht(avg)}</span>
              <div className="opt-grid">
                {[5, 10, 15].map((p) => (
                  <button key={p} type="button" className="opt" onClick={() => setTarget(String(Math.round(avg * (1 - p / 100))))}>ลด {p}%</button>
                ))}
              </div>
            </>
          ) : (
            <p className="small muted">บันทึกบิลค่าไฟเพื่อให้แอปช่วยแนะนำเป้าหมาย</p>
          )}
        </section>
        <section className="card list">
          <SettingSwitch title={`เตือนเมื่อใช้ถึง ${pctV}% ของเป้า`} desc="ระหว่างรอบบิล" checked={pEn} onChange={setPEn} />
          {pEn && (
            <div className="setting-row">
              <span className="grow">เปอร์เซ็นต์ที่เตือน</span>
              <Stepper value={pctV} min={10} max={100} step={5} onChange={setPct} labelDec="ลดเปอร์เซ็นต์" labelInc="เพิ่มเปอร์เซ็นต์" format={(v) => `${v}%`} />
            </div>
          )}
          <SettingSwitch title="เตือนเมื่อคาดว่าจะเกินเป้า" desc="จากการคาดการณ์ถึงสิ้นรอบ" checked={fEn} onChange={setFEn} />
        </section>
      </fieldset>
      {!app.prefs.notifyNearTarget && <Banner>การแจ้งเตือน “ค่าไฟใกล้เกินเป้า” ปิดอยู่ในหน้าตั้งค่า เปิดเพื่อรับการแจ้งเตือนจากเป้าหมายนี้</Banner>}
      {!ro && (
        <Button
          onClick={async () => {
            if (target.trim() && (t === null || t <= 0)) return setErr('ใส่เป้าหมายเป็นจำนวนเงินมากกว่า 0');
            await hv.db.updateHome(hv.home.id, { ...hv.home.data, target: target.trim() ? t : null, alertPercent: pctV, alertPercentEnabled: pEn, alertForecastEnabled: fEn });
            toast('บันทึกเป้าหมายแล้ว', 'ok');
            nav(-1);
          }}
        >
          บันทึกเป้าหมาย
        </Button>
      )}
    </Screen>
  );
}
