/** Calculator: per appliance (marginal cost) or from units (full bill). */
import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import { APPLIANCE_PRESETS, AVERAGE_MONTH_DAYS, calcData, computeBill, marginalCost, presetSize, type ApplianceKind } from '@nextwatt/shared';
import { baht, baht2, hours, kwh, num, parseNum } from '../format.ts';
import { useApp, useCurrentHome, useToast } from '../state.tsx';
import { NoTariffData, TabBar, TariffNotice, planLabel } from '../ui/common.tsx';
import { Button, ConfirmDialog, Screen, Segmented, Sheet, Stepper, TextInput } from '../ui/kit.tsx';
import { APPLIANCE_ICON, Icon } from '../ui/icons.tsx';
import { tr } from '../i18n.ts';

export function Calculator() {
  const app = useApp();
  const hv = useCurrentHome();
  const toast = useToast();
  const [mode, setMode] = useState<'appliance' | 'units'>('appliance');
  const [kind, setKind] = useState<ApplianceKind>('ac');
  const [name, setName] = useState(tr('เครื่องปรับอากาศ'));
  const [watts, setWatts] = useState('1000');
  const [hrs, setHrs] = useState(8);
  const [days, setDays] = useState(30);
  const [qty, setQty] = useState(1);
  const [pick, setPick] = useState(false);
  const [units, setUnits] = useState('');
  const [peak, setPeak] = useState('');
  const [del, setDel] = useState<string | null>(null);
  if (!hv) return <Navigate to="/" replace />;
  const tariff = hv.pred.tariff;
  const isTou = hv.home.data.tariffPlan === 'tou';
  const w = parseNum(watts) ?? 0;
  const monthKwh = (w * hrs * days * qty) / 1000;
  const base = hv.pred.source !== 'none' ? (hv.pred.projectedKwh / hv.pred.cycle.days) * AVERAGE_MONTH_DAYS : 0;
  const peakShare = isTou ? hv.pred.projectedKwh > 0 ? hv.pred.projectedPeakKwh / hv.pred.projectedKwh : 0.5 : 0;
  const extra = tariff && w > 0 ? marginalCost(tariff, base, monthKwh, peakShare) : null;
  const u = parseNum(units);
  const pk = isTou ? (parseNum(peak) ?? 0) : 0;
  const unitBill = tariff && u !== null && u >= 0 ? computeBill(tariff, { kwh: u, peakKwh: isTou ? Math.min(pk, u) : 0, offPeakKwh: isTou ? Math.max(0, u - pk) : u }) : null;
  const plus10 = tariff && u !== null && u >= 0 ? marginalCost(tariff, u, 10, isTou && u > 0 ? Math.min(pk, u) / u : 0) : null;
  const saved = hv.db.records(hv.home.id, 'calc');

  const tariffRow = (
    <Link to="/tariff" className="link-card">
      <Icon name="bolt" size={20} color="var(--accent)" />
      <span className="grow stack tight" style={{ gap: 0 }}>
        <span className="tiny muted">{tr('อัตราค่าไฟ')}</span>
        <span style={{ fontSize: 14 }}>{planLabel(hv.home.data.provider, hv.home.data.tariffPlan)}</span>
      </span>
      <Icon name="chevronRight" size={20} color="#C4D6D2" />
    </Link>
  );

  return (
    <Screen tabs>
      <header style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}>
        <h1 className="page-title">{tr('คำนวณค่าไฟ')}</h1>
      </header>
      <Segmented label={tr('วิธีคำนวณ')} value={mode} onChange={setMode} options={[{ value: 'appliance', label: tr('รายเครื่อง') }, { value: 'units', label: tr('จากหน่วยไฟ') }]} />
      {!app.ref.bundle ? <NoTariffData /> : <TariffNotice tariff={tariff} />}
      {mode === 'appliance' ? (
        <>
          <button type="button" className="radio-card" aria-label={tr('เลือกเครื่องใช้ไฟฟ้า: {0}', name)} aria-haspopup="dialog" onClick={() => setPick(true)}>
            <span aria-hidden style={{ flex: '0 0 44px', height: 44, borderRadius: 14, background: 'rgba(243,205,122,0.14)', color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={APPLIANCE_ICON[kind] ?? 'power'} />
            </span>
            <span className="grow" style={{ fontSize: 16, fontWeight: 500 }}>{name}</span>
            <Icon name="chevronDown" color="#C4D6D2" />
          </button>
          <TextInput label={tr('กำลังไฟ')} inputMode="decimal" value={watts} onChange={setWatts} suffix={tr('วัตต์')} hint={tr('ดูจากป้ายบนเครื่อง (W)')} />
          <section className="card list">
            <div className="setting-row"><span className="grow">{tr('ชั่วโมงที่ใช้ต่อวัน')}</span><Stepper value={hrs} min={0} max={24} step={0.5} onChange={setHrs} labelDec={tr('ลดชั่วโมง')} labelInc={tr('เพิ่มชั่วโมง')} format={hours} /></div>
            <div className="setting-row"><span className="grow">{tr('จำนวนวันที่ใช้')}</span><Stepper value={days} min={1} max={31} onChange={setDays} labelDec={tr('ลดจำนวนวัน')} labelInc={tr('เพิ่มจำนวนวัน')} /></div>
            <div className="setting-row"><span className="grow">{tr('จำนวนเครื่อง')}</span><Stepper value={qty} min={1} max={200} onChange={setQty} labelDec={tr('ลดจำนวน')} labelInc={tr('เพิ่มจำนวน')} /></div>
          </section>
          {tariffRow}
          <section className="card gold" aria-live="polite" style={{ gap: 6 }}>
            <span className="small muted">{tr('ทำให้ค่าไฟเพิ่มขึ้นประมาณ')}</span>
            <span className="big-money num" style={{ fontSize: 34 }}>{extra !== null ? baht(extra) : '–'} <span className="sub" style={{ fontSize: 15, fontWeight: 400 }}>{tr('ต่อเดือน')}</span></span>
            <span className="small">{tr('ใช้พลังงาน')} {kwh(monthKwh)}  {tr('kWh ต่อเดือน')}</span>
            <span className="tiny muted">{tr('คิดตามอัตราก้าวหน้า รวม Ft และภาษี เทียบกับการใช้ไฟทั้งบ้านของคุณ (')}{kwh(base)}  {tr('kWh/เดือน)')}</span>
          </section>
          {hv.canEdit && (
            <Button
              kind="outline"
              onClick={async () => {
                const r = calcData.safeParse({ name: name.trim() || tr('เครื่องใช้ไฟฟ้า'), watts: w, hoursPerDay: hrs, days, quantity: qty });
                if (!r.success) return toast(tr('ใส่กำลังไฟให้ถูกต้องก่อนบันทึก'), 'error');
                await hv.db.upsert(hv.home.id, 'calc', r.data);
                toast(tr('บันทึกผลการคำนวณแล้ว'), 'ok');
              }}
            >
              
              {tr('บันทึกผลการคำนวณ')}
            </Button>
          )}
          {saved.length > 0 && (
            <section className="stack" aria-labelledby="saved">
              <h2 id="saved" className="section-title">{tr('ผลที่บันทึกไว้')}</h2>
              <div className="card list">
                {saved.map((c) => {
                  const k = (c.data.watts * c.data.hoursPerDay * c.data.days * c.data.quantity) / 1000;
                  const cost = tariff ? marginalCost(tariff, base, k, peakShare) : null;
                  return (
                    <div key={c.id} className="list-row">
                      <button type="button" className="grow stack tight" style={{ gap: 1, border: 0, background: 'transparent', textAlign: 'left', padding: 0, minHeight: 44 }} onClick={() => { setName(c.data.name); setWatts(String(c.data.watts)); setHrs(c.data.hoursPerDay); setDays(c.data.days); setQty(c.data.quantity); setKind('custom'); }}>
                        <span>{c.data.name}</span>
                        <span className="meta">{num(c.data.watts)} W × {hours(c.data.hoursPerDay)}  {tr('ชม. ×')} {c.data.days}  {tr('วัน')}{c.data.quantity > 1 ? ` × ${c.data.quantity}` : ''} · {kwh(k)} kWh</span>
                      </button>
                      <span className="value num">{cost !== null ? baht(cost) : '–'}</span>
                      {hv.canEdit && (
                        <button type="button" className="icon-btn" aria-label={tr('ลบผลการคำนวณ {0}', c.data.name)} onClick={() => setDel(c.id)}>
                          <Icon name="delete" size={20} color="var(--danger)" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      ) : (
        <>
          <TextInput label={tr('หน่วยไฟที่ใช้ในรอบบิล')} inputMode="decimal" placeholder={tr('เช่น 300')} value={units} onChange={setUnits} suffix="kWh" hint={tr('ดูจากช่อง จำนวนหน่วย บนบิล หรือใส่ตัวเลขที่อยากลองคิด')} />
          {isTou && <TextInput label={tr('ในจำนวนนี้เป็น On-Peak')} inputMode="decimal" placeholder={tr('เช่น 120')} value={peak} onChange={setPeak} suffix="kWh" />}
          {tariffRow}
          <section className="card gold" aria-live="polite">
            <span className="small muted">{tr('ค่าไฟโดยประมาณ')}</span>
            <span className="big-money num" style={{ fontSize: 34 }}>{unitBill ? baht2(unitBill.total) : '–'}</span>
            {unitBill && (
              <>
                <div className="between small"><span className="muted">{tr('ค่าพลังงานไฟฟ้า (')}{isTou ? 'TOU' : tr('ตามขั้นอัตรา')})</span><span className="num">{baht2(unitBill.energyCharge)}</span></div>
                <div className="between small"><span className="muted">{tr('ค่าบริการรายเดือน')}</span><span className="num">{baht2(unitBill.serviceCharge)}</span></div>
                <div className="between small"><span className="muted">{tr('ค่า Ft (')}{num(unitBill.ftRateSatang, 2)}  {tr('สตางค์/หน่วย)')}</span><span className="num">{baht2(unitBill.ftCharge)}</span></div>
                <div className="between small"><span className="muted">{tr('ภาษีมูลค่าเพิ่ม')} {num(unitBill.vatRate * 100)}%</span><span className="num">{baht2(unitBill.vat)}</span></div>
                <div className="divider" />
                <span className="small">{tr('ใช้เพิ่มอีก 10 หน่วย ค่าไฟเพิ่มประมาณ')} <span className="gold num">{baht2(plus10)}</span></span>
              </>
            )}
          </section>
        </>
      )}
      {pick && (
        <Sheet title={tr('เลือกเครื่องใช้ไฟฟ้า')} onClose={() => setPick(false)}>
          <div role="radiogroup" aria-label={tr('เครื่องใช้ไฟฟ้า')}>
            {APPLIANCE_PRESETS.map((p) => (
              <button
                key={p.kind}
                type="button"
                role="radio"
                aria-checked={kind === p.kind}
                className="radio-row"
                onClick={() => {
                  setKind(p.kind);
                  setName(tr(p.nameTh));
                  setWatts(String(presetSize(p.kind, p.defaultSize)?.watts ?? ''));
                  setHrs(p.defaultHours);
                  setPick(false);
                }}
              >
                <Icon name={APPLIANCE_ICON[p.kind]} color="var(--accent)" />
                <span className="grow">{tr(p.nameTh)}</span>
                <span className="tiny muted">{num(presetSize(p.kind, p.defaultSize)?.watts)} W</span>
              </button>
            ))}
            <button type="button" role="radio" aria-checked={kind === 'custom'} className="radio-row" onClick={() => { setKind('custom'); setName(tr('เครื่องใช้ไฟฟ้าอื่น')); setPick(false); }}>
              <Icon name="power" color="var(--accent)" />
              <span className="grow">{tr('อื่น ๆ (กำหนดเอง)')}</span>
            </button>
          </div>
          {kind === 'custom' && <TextInput label={tr('ชื่อ')} value={name} onChange={setName} maxLength={60} />}
        </Sheet>
      )}
      {del && (
        <ConfirmDialog title={tr('ลบผลการคำนวณนี้?')} body={tr('ลบออกจากรายการที่บันทึกไว้ ไม่กระทบเครื่องใช้ไฟฟ้าในบ้าน')} confirmLabel={tr('ลบ')} onCancel={() => setDel(null)} onConfirm={async () => { await hv.db.remove(hv.home.id, del); setDel(null); }} />
      )}
      <TabBar />
    </Screen>
  );
}
