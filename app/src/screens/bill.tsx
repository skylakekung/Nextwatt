/** Bill breakdown, bill entry/history, tariff setup and TOU details. */
import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  PROVIDER_FULL_TH,
  billData,
  billingCycleFor,
  computeBill,
  resolveTariff,
  toLocalDate,
  type BillData,
  type HomeData,
} from '@nextwatt/shared';
import { baht, baht2, date, dateTimeOf, kwh, monthLong, num, parseNum, yearOf } from '../format.ts';
import { useApp, useCurrentHome, useToast } from '../state.tsx';
import { NoTariffData, ReadOnlyNotice, TariffNotice, planLabel } from '../ui/common.tsx';
import { Banner, Button, ConfirmDialog, Empty, ListRow, Screen, TextInput, TopBar } from '../ui/kit.tsx';
import { Icon } from '../ui/icons.tsx';
import { periodForBillMonth, type BillScan } from '../lib/bill-barcode.ts';
import { tr } from '../i18n.ts';

export function BillBreakdown() {
  const hv = useCurrentHome();
  const app = useApp();
  if (!hv) return null;
  const { pred, home, inputs } = hv;
  const b = pred.bill;
  const actual = inputs.bills.find((x) => x.data.periodEnd === pred.cycle.end);
  const sched = pred.tariff?.schedule;
  return (
    <Screen>
      <TopBar back="/" title={tr('ค่าไฟเดือน{0}', monthLong(pred.cycle.end))} />
      <div className="between">
        <span className="sub small">{planLabel(home.data.provider, home.data.tariffPlan)} · {tr(sched?.nameTh) ?? tr('บ้านอยู่อาศัย')}</span>
        <Link to="/tariff" style={{ fontSize: 14, padding: '8px 0' }}>{tr('เปลี่ยน')}</Link>
      </div>
      {!app.ref.bundle ? (
        <NoTariffData />
      ) : (
        <TariffNotice tariff={pred.tariff} />
      )}
      <section className="card gold">
        <span className="small muted">{tr('ค่าไฟโดยประมาณ รอบ')} {date(pred.cycle.start)} – {date(pred.cycle.end)}</span>
        <span className="big-money num">{b ? baht2(b.total) : '–'}</span>
        <span className="small sub">{tr('รวมค่าบริการ Ft และภาษีแล้ว')}</span>
        <div className="divider" />
        <div className="between"><span className="muted small">{tr('หน่วยที่ใช้ (ประมาณ)')}</span><span className="num" style={{ fontWeight: 600 }}>{kwh(pred.projectedKwh)} kWh</span></div>
        <div className="between">
          <span className="muted small">{tr('ค่าไฟจริงจากบิล')}</span>
          {actual ? <span style={{ fontWeight: 600 }}>{baht2(actual.data.amount)}</span> : (
            <span className="row small" style={{ gap: 8 }}>
              <span className="muted">{tr('ยังไม่ได้บันทึก')}</span>
              {hv.canEdit && <Link to="/bill/new" style={{ fontWeight: 500 }}>{tr('บันทึกบิล')}</Link>}
            </span>
          )}
        </div>
      </section>
      {b && b.plan === 'normal' && sched?.energy.type === 'progressive' && (
        <section className="card" aria-labelledby="tiers">
          <div className="stack tight">
            <h2 id="tiers" className="section-title">{tr('ค่าพลังงานไฟฟ้า อัตราก้าวหน้า')}</h2>
            <p className="small muted">
              
              {tr('หน่วยที่เกิน')} {sched.energy.tiers.filter((t) => t.upTo !== null).map((t) => num(t.upTo)).join(tr(' และ '))}  {tr('คิดราคาต่อหน่วยสูงขึ้น')}
            </p>
          </div>
          <TierBar tiers={sched.energy.tiers.map((t) => t.upTo)} kwhUsed={b.kwh} />
          {b.tiers.map((t, i) => (
            <div key={i} className="between small">
              <span className="muted">{tr('หน่วยที่')} {num(t.from)}{t.to !== null ? `–${num(t.to)}` : tr(' ขึ้นไป')}</span>
              <span className="num">{t.kwh > 0 ? tr('{0} × ฿{1}', kwh(t.kwh), t.rate.toFixed(4)) : tr('ยังไม่ถึงขั้นนี้')}</span>
              <span className="num" style={{ minWidth: 80, textAlign: 'right' }}>{baht2(t.amount)}</span>
            </div>
          ))}
        </section>
      )}
      {b && b.plan === 'tou' && sched?.energy.type === 'tou' && (
        <section className="card" aria-labelledby="tou">
          <h2 id="tou" className="section-title">{tr('ค่าพลังงานไฟฟ้า อัตรา TOU')}</h2>
          <div className="between small"><span className="muted">On-Peak {kwh(b.peakKwh)}  {tr('× ฿')}{sched.energy.peakRate.toFixed(4)}</span><span className="num">{baht2((b.peakKwh ?? 0) * sched.energy.peakRate)}</span></div>
          <div className="between small"><span className="muted">Off-Peak {kwh(b.offPeakKwh)}  {tr('× ฿')}{sched.energy.offPeakRate.toFixed(4)}</span><span className="num">{baht2((b.offPeakKwh ?? 0) * sched.energy.offPeakRate)}</span></div>
          {pred.source === 'appliances' && <p className="hint">{tr('สัดส่วน On-Peak ประมาณจากช่วงเวลาที่ใช้เครื่องใช้ไฟฟ้า จดมิเตอร์ TOU ทั้ง 2 ช่องเพื่อความแม่นยำ')}</p>}
          <Link to="/tou" style={{ fontSize: 14 }}>{tr('ดูช่วงเวลาและอัตรา TOU')}</Link>
        </section>
      )}
      {b && (
        <section className="card" aria-labelledby="parts">
          <h2 id="parts" className="section-title">{tr('ค่าไฟประกอบด้วย')}</h2>
          <Line label={tr('ค่าพลังงานไฟฟ้า')} value={baht2(b.energyCharge)} />
          <Line label={tr('ค่าบริการรายเดือน')} value={baht2(b.serviceCharge)} />
          <Line label={tr('ค่า Ft ({0} สตางค์ × {1} หน่วย)', num(b.ftRateSatang, 2), kwh(b.kwh))} value={baht2(b.ftCharge)} />
          <div className="divider" />
          <Line label={tr('รวมก่อนภาษี')} value={baht2(b.subtotal)} />
          <Line label={tr('ภาษีมูลค่าเพิ่ม {0}%', num(b.vatRate * 100))} value={baht2(b.vat)} />
          <div className="divider" />
          <div className="between"><strong>{tr('รวมทั้งสิ้น')}</strong><strong className="gold num">{baht2(b.total)}</strong></div>
        </section>
      )}
      {b && (
        <p className="hint">
          
          {tr('อัตรา')} {b.scheduleCode}  {tr('มีผลตั้งแต่')} {date(b.effectiveFrom, true)}  {tr('· Ft งวด')} {date(b.ftPeriod.from, true)}–{date(b.ftPeriod.until, true)}  {tr('· ข้อมูลดึงเมื่อ')} {dateTimeOf(app.ref.state.cached?.retrievedAt)}
          <br />{tr('ตัวเลขนี้เป็นการประมาณ ยอดที่ต้องชำระจริงดูจากใบแจ้งค่าไฟ')}
          {sched && (
            <>
              <br />{tr('แหล่งข้อมูล:')} <a href={sched.source.url} target="_blank" rel="noreferrer">{tr(sched.source.publisher)}</a>
            </>
          )}
        </p>
      )}
    </Screen>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="between small">
      <span className="muted">{label}</span>
      <span className="num">{value}</span>
    </div>
  );
}

function TierBar({ tiers, kwhUsed }: { tiers: (number | null)[]; kwhUsed: number }) {
  const top = Math.max(kwhUsed, (tiers.filter((t): t is number => t !== null).at(-1) ?? 400) * 1.15);
  const bounds = tiers.filter((t): t is number => t !== null);
  return (
    <div className="stack tight" aria-hidden>
      <div className="tier-bar">
        <div style={{ width: `${Math.min(100, (kwhUsed / top) * 100)}%`, background: 'var(--accent)' }} />
      </div>
      <div style={{ position: 'relative', height: 16 }} className="tiny muted">
        <span style={{ position: 'absolute', left: 0 }}>0</span>
        {bounds.map((b) => (
          <span key={b} style={{ position: 'absolute', left: `${(b / top) * 100}%`, transform: 'translateX(-50%)' }}>{num(b)}</span>
        ))}
      </div>
    </div>
  );
}

// ---- Bill entry ------------------------------------------------------------------

/** What the barcode scan filled in, and what the user still has to check or type. */
function ScanSummary({ r, meterReadDay, onClose }: { r: BillScan; meterReadDay: number; onClose: () => void }) {
  const got = [
    r.amount !== null && tr('ยอดเงิน {0}', baht2(r.amount)),
    r.kwh !== null && tr('{0} หน่วย', num(r.kwh)),
    r.period && tr('รอบบิลเดือน{0} {1}', monthLong(`${r.period.year}-${String(r.period.month).padStart(2, '0')}-01`), yearOf(r.period.year)),
  ].filter(Boolean);
  return (
    <Banner kind="ok" onClose={onClose}>
      <strong>{tr('อ่านจากบาร์โค้ดแล้ว:')} {got.join(' · ')}</strong>
      <br />
      <span className="small">
        
        {tr('ตรวจตัวเลขให้ตรงกับใบแจ้งก่อนบันทึก')}
        {r.period ? tr(' · วันที่รอบบิลคิดจากวันจดมิเตอร์ของบ้าน (วันที่ {0}) แก้ได้ถ้าไม่ตรง', meterReadDay) : ''}
        {r.utility === 'other' ? tr(' · ใบแจ้งแบบนี้อ่านได้เฉพาะยอดเงิน กรอกหน่วยและรอบบิลเอง') : ''}
        {tr(' · เลขมิเตอร์ ค่า Ft และภาษี ไม่มีในบาร์โค้ด กรอกเองได้ในรายละเอียดเพิ่มเติม')}
      </span>
    </Banner>
  );
}

export function BillEntry() {
  const hv = useCurrentHome();
  const nav = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const editId = params.get('id');
  const existing = hv?.inputs.bills.find((b) => b.id === editId);
  const prev = hv ? billingCycleFor(toLocalDate(Date.now()), hv.home.data.meterReadDay, -1) : null;
  const init = existing?.data;
  const [f, setF] = useState({
    start: init?.periodStart ?? prev?.start ?? '',
    end: init?.periodEnd ?? prev?.end ?? '',
    kwh: init ? String(init.kwh) : '',
    amount: init ? String(init.amount) : '',
    meter: init?.meterReading != null ? String(init.meterReading) : '',
    peak: init?.peakKwh != null ? String(init.peakKwh) : '',
    off: init?.offPeakKwh != null ? String(init.offPeakKwh) : '',
    ft: init?.ftSatang != null ? String(init.ftSatang) : '',
    vat: init?.vatAmount != null ? String(init.vatAmount) : '',
  });
  const [more, setMore] = useState(!!(init && (init.meterReading !== null || init.ftSatang !== null)));
  const [errs, setErrs] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [scan, setScan] = useState<{ busy: boolean; result: (BillScan & { codes: number }) | null; error: string | null }>({ busy: false, result: null, error: null });
  const fileRef = useRef<HTMLInputElement>(null);
  if (!hv) return null;
  const isTou = hv.home.data.tariffPlan === 'tou';
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const opt = (s: string) => (s.trim() === '' ? null : parseNum(s));

  const save = async () => {
    const data: BillData = {
      periodStart: f.start, periodEnd: f.end, kwh: parseNum(f.kwh) ?? NaN, amount: parseNum(f.amount) ?? NaN,
      meterReading: opt(f.meter), peakKwh: opt(f.peak), offPeakKwh: opt(f.off), ftSatang: opt(f.ft), vatAmount: opt(f.vat),
    };
    const r = billData.safeParse(data);
    const e: Record<string, string | undefined> = {};
    if (!r.success) {
      for (const i of r.error.issues) {
        const k = String(i.path[0]);
        const map: Record<string, string> = { periodStart: 'start', periodEnd: 'end', kwh: 'kwh', amount: 'amount', meterReading: 'meter', peakKwh: 'peak', offPeakKwh: 'off', ftSatang: 'ft', vatAmount: 'vat' };
        e[map[k] ?? k] = i.code === 'invalid_type' ? tr('ใส่เป็นตัวเลข') : i.message;
      }
    }
    if (Number.isNaN(data.kwh)) e.kwh = tr('ใส่จำนวนหน่วยเป็นตัวเลข');
    if (Number.isNaN(data.amount)) e.amount = tr('ใส่ยอดรวมเป็นตัวเลข');
    setErrs(e);
    if (Object.values(e).some(Boolean) || !r.success) return;
    setBusy(true);
    try {
      await hv.db.upsert(hv.home.id, 'bill', r.data, existing?.id);
      if (r.data.meterReading !== null) {
        const readAt = `${r.data.periodEnd}T00:00:00+07:00`;
        const dup = hv.inputs.readings.find((x) => x.data.readAt === readAt);
        await hv.db.upsert(hv.home.id, 'reading', { readAt, value: r.data.meterReading, peak: null, offPeak: null, source: 'bill' }, dup?.id);
      }
      toast(tr('บันทึกบิลแล้ว'), 'ok');
      nav(-1);
    } finally {
      setBusy(false);
    }
  };

  /** Reads the bill's barcodes on the device and fills what they contain. */
  const onScanFile = async (file: File) => {
    setScan({ busy: true, result: null, error: null });
    try {
      const { scanBill } = await import('../lib/bill-scan.ts');
      const r = await scanBill(file);
      if (r.amount === null && r.kwh === null) {
        setScan({ busy: false, result: null, error: r.codes ? tr('อ่านบาร์โค้ดได้ แต่ไม่ใช่บาร์โค้ดของใบแจ้งค่าไฟ') : tr('ไม่พบบาร์โค้ดในรูปนี้') });
        return;
      }
      const period = r.period ? periodForBillMonth(r.period.year, r.period.month, hv.home.data.meterReadDay) : null;
      setF((cur) => ({
        ...cur,
        ...(r.amount !== null ? { amount: String(r.amount) } : {}),
        ...(r.kwh !== null ? { kwh: String(r.kwh) } : {}),
        ...(period ? { start: period.start, end: period.end } : {}),
      }));
      setErrs({});
      setScan({ busy: false, result: r, error: null });
    } catch (e) {
      setScan({ busy: false, result: null, error: e instanceof Error && e.message ? e.message : tr('อ่านรูปนี้ไม่ได้ ลองถ่ายใหม่') });
    }
  };

  const bills = [...hv.inputs.bills].sort((a, b) => (a.data.periodEnd < b.data.periodEnd ? 1 : -1));
  return (
    <Screen>
      <TopBar back title={existing ? tr('แก้ไขบิลค่าไฟ') : tr('บันทึกบิลค่าไฟ')} />
      <p className="lead">{tr('ใช้เทียบกับค่าประมาณ ให้ตัวเลขเดือนถัดไปแม่นขึ้น')}</p>
      {!hv.canEdit ? (
        <ReadOnlyNotice />
      ) : (
        <>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void onScanFile(file);
            }}
          />
          <button type="button" className="link-card" disabled={scan.busy} aria-busy={scan.busy} onClick={() => fileRef.current?.click()}>
            <Icon name="scan" size={22} color="var(--accent)" />
            <span className="grow">{scan.busy ? tr('กำลังอ่านบาร์โค้ด…') : tr('สแกนบาร์โค้ดใบแจ้งค่าไฟ')}</span>
          </button>
          {scan.error && (
            <Banner kind="warn" onClose={() => setScan({ ...scan, error: null })}>
              <strong>{scan.error}</strong>
              <br />
              <span className="small">{tr('ถ่ายให้เห็นบาร์โค้ดด้านล่างของใบแจ้งทั้งแท่ง ชัด ไม่เอียงมาก แล้วลองอีกครั้ง หรือกรอกเองด้านล่าง')}</span>
            </Banner>
          )}
          {scan.result && <ScanSummary r={scan.result} meterReadDay={hv.home.data.meterReadDay} onClose={() => setScan({ ...scan, result: null })} />}
          <fieldset className="card" style={{ margin: 0 }}>
            <legend className="sr-only">{tr('รอบบิล')}</legend>
            <span className="section-title">{tr('รอบบิล')}</span>
            <div className="date-range">
              <div className="grow"><TextInput label={tr('ตั้งแต่')} type="date" value={f.start} onChange={set('start')} error={errs.start} /></div>
              <div className="grow"><TextInput label={tr('ถึง')} type="date" value={f.end} onChange={set('end')} error={errs.end} /></div>
            </div>
          </fieldset>
          <TextInput label={tr('หน่วยที่ใช้ (kWh)')} inputMode="decimal" placeholder={tr('ดูจากช่อง จำนวนหน่วย')} value={f.kwh} onChange={set('kwh')} error={errs.kwh} suffix="kWh" />
          <TextInput label={tr('ยอดรวมที่ต้องชำระ (บาท)')} inputMode="decimal" placeholder={tr('รวมภาษีแล้ว')} value={f.amount} onChange={set('amount')} error={errs.amount} prefix={tr('฿')} />
          <button type="button" className="link-card" aria-expanded={more} onClick={() => setMore(!more)}>
            <span className="grow small">{tr('รายละเอียดเพิ่มเติม (ไม่บังคับ)')}</span>
            <Icon name="chevronDown" size={20} color="#C4D6D2" />
          </button>
          {more && (
            <div className="stack">
              <TextInput label={tr('เลขอ่านครั้งหลัง (เลขมิเตอร์)')} inputMode="numeric" value={f.meter} onChange={set('meter')} error={errs.meter} hint={tr('บันทึกเป็นเลขมิเตอร์ ณ วันสิ้นรอบด้วย ใช้เป็นจุดเริ่มรอบถัดไป')} />
              {isTou && (
                <div className="row" style={{ alignItems: 'flex-start' }}>
                  <div className="grow"><TextInput label={tr('หน่วย On-Peak')} inputMode="decimal" value={f.peak} onChange={set('peak')} error={errs.peak} /></div>
                  <div className="grow"><TextInput label={tr('หน่วย Off-Peak')} inputMode="decimal" value={f.off} onChange={set('off')} error={errs.off} /></div>
                </div>
              )}
              <div className="row" style={{ alignItems: 'flex-start' }}>
                <div className="grow"><TextInput label={tr('ค่า Ft (สตางค์/หน่วย)')} inputMode="decimal" value={f.ft} onChange={set('ft')} error={errs.ft} /></div>
                <div className="grow"><TextInput label={tr('ภาษีมูลค่าเพิ่ม (บาท)')} inputMode="decimal" value={f.vat} onChange={set('vat')} error={errs.vat} /></div>
              </div>
            </div>
          )}
          <Button onClick={() => void save()} busy={busy}>{existing ? tr('บันทึกการแก้ไข') : tr('บันทึกบิล')}</Button>
          {existing && (
            <Button kind="danger-outline" icon="delete" onClick={() => setConfirmDel(existing.id)}>{tr('ลบบิลนี้')}</Button>
          )}
        </>
      )}
      {bills.length > 0 && (
        <section className="stack" aria-labelledby="bill-list" style={{ marginTop: 8 }}>
          <h2 id="bill-list" className="section-title">{tr('บิลที่บันทึกไว้')}</h2>
          <div className="card list">
            {bills.map((b) => (
              <ListRow
                key={b.id}
                icon="receipt"
                title={`${date(b.data.periodStart, true)} – ${date(b.data.periodEnd, true)}`}
                meta={`${kwh(b.data.kwh)} kWh`}
                value={baht2(b.data.amount)}
                onClick={hv.canEdit ? () => nav(`/bill/new?id=${b.id}`, { replace: !!existing }) : undefined}
              />
            ))}
          </div>
        </section>
      )}
      {confirmDel && (
        <ConfirmDialog
          title={tr('ลบบิลนี้?')}
          body={tr('บิลนี้จะถูกลบจากประวัติและไม่ใช้ปรับค่าประมาณอีก เลขมิเตอร์ที่บันทึกจากบิลยังอยู่')}
          confirmLabel={tr('ลบบิล')}
          onCancel={() => setConfirmDel(null)}
          onConfirm={async () => {
            await hv.db.remove(hv.home.id, confirmDel);
            setConfirmDel(null);
            toast(tr('ลบบิลแล้ว'), 'ok');
            nav('/bill/new', { replace: true });
          }}
        />
      )}
    </Screen>
  );
}

// ---- Tariff setup ------------------------------------------------------------------

export function TariffSetup() {
  const app = useApp();
  const hv = useCurrentHome();
  const nav = useNavigate();
  const toast = useToast();
  const [d, setD] = useState<HomeData | null>(hv?.home.data ?? null);
  const [busy, setBusy] = useState(false);
  const resolved = useMemo(() => {
    if (!d || !app.ref.bundle) return null;
    const cycle = billingCycleFor(toLocalDate(Date.now()), d.meterReadDay);
    return resolveTariff(app.ref.bundle, { provider: d.provider, plan: d.tariffPlan, meterClass: d.meterClass }, cycle.end);
  }, [d, app.ref.bundle]);
  if (!hv || !d) return null;
  const ro = !hv.isOwner;
  const radio = (checked: boolean, onClick: () => void, title: string, desc: string) => (
    <button type="button" role="radio" aria-checked={checked} className="radio-card" onClick={onClick} disabled={ro}>
      <span aria-hidden style={{ width: 22, height: 22, borderRadius: 11, border: `2px solid ${checked ? 'var(--accent)' : 'rgba(255,255,255,0.5)'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 22px' }}>
        {checked && <span style={{ width: 10, height: 10, borderRadius: 5, background: 'var(--accent)' }} />}
      </span>
      <span className="grow stack tight" style={{ gap: 2 }}>
        <span style={{ fontSize: 15, fontWeight: 500 }}>{title}</span>
        <span className="tiny muted">{desc}</span>
      </span>
    </button>
  );
  return (
    <Screen>
      <TopBar back title={tr('อัตราค่าไฟ')} />
      <p className="lead">{tr('เลือกให้ตรงกับใบแจ้งค่าไฟของ “')}{hv.home.data.name}{tr('” เพื่อให้ค่าประมาณใกล้กับบิลจริง')}</p>
      {ro && <Banner icon="lock">{tr('เฉพาะเจ้าของบ้านเปลี่ยนอัตราค่าไฟได้')}</Banner>}
      <div role="radiogroup" aria-label={tr('ผู้ให้บริการไฟฟ้า')} className="stack" style={{ gap: 8 }}>
        <span className="small sub">{tr('ผู้ให้บริการไฟฟ้า')}</span>
        {radio(d.provider === 'MEA', () => setD({ ...d, provider: 'MEA' }), tr(PROVIDER_FULL_TH.MEA), tr('กรุงเทพฯ นนทบุรี สมุทรปราการ'))}
        {radio(d.provider === 'PEA', () => setD({ ...d, provider: 'PEA' }), tr(PROVIDER_FULL_TH.PEA), tr('จังหวัดอื่นทั้งหมด'))}
      </div>
      <div role="radiogroup" aria-label={tr('ประเภทผู้ใช้ไฟ')} className="stack" style={{ gap: 8 }}>
        <span className="small sub">{tr('ประเภทผู้ใช้ไฟ')}</span>
        {radio(d.tariffPlan === 'normal', () => setD({ ...d, tariffPlan: 'normal' }), tr('บ้านอยู่อาศัย อัตราปกติ'), tr('อัตราก้าวหน้า ยิ่งใช้มาก หน่วยละแพงขึ้น'))}
        {radio(d.tariffPlan === 'tou', () => setD({ ...d, tariffPlan: 'tou' }), tr('บ้านอยู่อาศัย อัตรา TOU'), tr('ราคาต่างกันตามช่วงเวลา ใช้กับมิเตอร์ TOU'))}
        <Link to="/tou" style={{ fontSize: 14, padding: '6px 0' }}>{tr('ดูช่วงเวลาและอัตรา TOU')}</Link>
      </div>
      {d.tariffPlan === 'normal' && (
        <div role="radiogroup" aria-label={tr('ขนาดมิเตอร์')} className="stack" style={{ gap: 8 }}>
          <span className="small sub">{tr('ขนาดมิเตอร์ (ดูบนใบแจ้งค่าไฟ)')}</span>
          {radio(d.meterClass === 'standard', () => setD({ ...d, meterClass: 'standard' }), tr('เกิน 5 แอมป์ (ส่วนใหญ่)'), tr('{0} ใช้เกิน 150 หน่วยต่อเดือน', d.provider === 'MEA' ? tr('กฟน. ประเภท 1.2') : tr('กฟภ. ประเภท 1.1.2')))}
          {radio(d.meterClass === 'small', () => setD({ ...d, meterClass: 'small' }), tr('ไม่เกิน 5 แอมป์'), tr('{0} ใช้ไม่เกิน 150 หน่วยต่อเดือน', d.provider === 'MEA' ? tr('กฟน. ประเภท 1.1') : tr('กฟภ. ประเภท 1.1.1')))}
        </div>
      )}
      {!app.ref.bundle ? <NoTariffData /> : resolved ? (
        <section className="card compact" aria-label={tr('ข้อมูลอัตรา')}>
          <div className="between small"><span className="muted">{tr('ตารางอัตรา')} {resolved.schedule.code}  {tr('มีผลตั้งแต่')}</span><span>{date(resolved.schedule.effectiveFrom, true)}</span></div>
          <div className="between small"><span className="muted">{tr('ค่า Ft งวด')} {date(resolved.ft.from, true)}–{date(resolved.ft.until, true)}</span><span>{num(resolved.ft.satangPerKwh, 2)}  {tr('สตางค์/หน่วย')}</span></div>
          <div className="between small"><span className="muted">{tr('ภาษีมูลค่าเพิ่ม')}</span><span>{num(resolved.vat.rate * 100)}%</span></div>
          <p className="hint">{tr('อัปเดตให้อัตโนมัติเมื่อมีประกาศอัตราใหม่และเชื่อมต่ออินเทอร์เน็ต · แหล่งข้อมูล:')} <a href={resolved.schedule.source.url} target="_blank" rel="noreferrer">{tr(resolved.schedule.source.publisher)}</a></p>
        </section>
      ) : null}
      <TariffNotice tariff={resolved} showAlways />
      {!ro && (
        <Button
          busy={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await hv.db.updateHome(hv.home.id, d);
              toast(tr('บันทึกอัตราค่าไฟแล้ว'), 'ok');
              nav(-1);
            } finally {
              setBusy(false);
            }
          }}
        >
          
          {tr('บันทึก')}
        </Button>
      )}
    </Screen>
  );
}

export function TouDetails() {
  const app = useApp();
  const hv = useCurrentHome();
  const nav = useNavigate();
  const toast = useToast();
  if (!hv) return null;
  const bundle = app.ref.bundle;
  const end = hv.pred.cycle.end;
  const tou = bundle ? resolveTariff(bundle, { provider: hv.home.data.provider, plan: 'tou', meterClass: hv.home.data.meterClass }, end) : null;
  const normal = bundle ? resolveTariff(bundle, { provider: hv.home.data.provider, plan: 'normal', meterClass: hv.home.data.meterClass }, end) : null;
  const p = hv.pred;
  const share = p.projectedKwh > 0 ? p.projectedPeakKwh / p.projectedKwh : 0;
  const usage = { kwh: p.projectedKwh, peakKwh: p.projectedKwh * share, offPeakKwh: p.projectedKwh * (1 - share) };
  const billTou = tou && p.projectedKwh > 0 ? computeBill(tou, usage).total : null;
  const billNormal = normal && p.projectedKwh > 0 ? computeBill(normal, usage).total : null;
  const isTou = hv.home.data.tariffPlan === 'tou';
  const diff = billTou !== null && billNormal !== null ? (isTou ? billNormal - billTou : billTou - billNormal) : null;
  const e = tou?.schedule.energy;
  const w = bundle?.touWindow;
  return (
    <Screen>
      <TopBar back title={tr('อัตรา TOU')} />
      <p className="lead">{tr('ราคาต่อหน่วยขึ้นกับช่วงเวลาที่ใช้ ใช้ได้เฉพาะบ้านที่ติดมิเตอร์ TOU ของการไฟฟ้า')}</p>
      {!bundle && <NoTariffData />}
      <section className="card" aria-labelledby="week">
        <h2 id="week" className="section-title">{tr('ช่วงเวลาในหนึ่งสัปดาห์')}</h2>
        {[
          { label: tr('จ.–ศ.'), peak: true },
          { label: tr('ส.–อา.'), peak: false },
          { label: tr('วันหยุด'), peak: false },
        ].map((r) => (
          <div key={r.label} className="row" style={{ gap: 10 }}>
            <span className="tiny muted" style={{ width: 48 }}>{r.label}</span>
            <div className="tier-bar grow" aria-hidden style={{ height: 14 }}>
              {r.peak ? (
                <>
                  <div style={{ width: `${(9 / 24) * 100}%`, background: 'rgba(214,228,225,0.45)', height: 14 }} />
                  <div style={{ width: `${(13 / 24) * 100}%`, background: 'var(--accent)', height: 14 }} />
                  <div style={{ width: `${(2 / 24) * 100}%`, background: 'rgba(214,228,225,0.45)', height: 14 }} />
                </>
              ) : (
                <div style={{ width: '100%', background: 'rgba(214,228,225,0.45)', height: 14 }} />
              )}
            </div>
          </div>
        ))}
        <div className="row tiny muted" style={{ paddingLeft: 58, justifyContent: 'space-between' }} aria-hidden><span>00:00</span><span>09:00</span><span>22:00</span></div>
        <div className="legend"><span><i style={{ background: 'var(--accent)' }} />On-Peak</span><span><i style={{ background: 'rgba(214,228,225,0.45)' }} />Off-Peak</span></div>
        <div className="between small"><span>{tr('On-Peak จันทร์ถึงศุกร์')} {w ? `${String(w.peakStartHour).padStart(2, '0')}:00–${w.peakEndHour}:00` : '09:00–22:00'}</span><strong className="num">{e?.type === 'tou' ? tr('฿{0}', e.peakRate.toFixed(4)) : '–'}</strong></div>
        <div className="between small"><span>{tr('Off-Peak ช่วงเวลาอื่น เสาร์ อาทิตย์ และวันหยุดราชการทั้งวัน')}</span><strong className="num">{e?.type === 'tou' ? tr('฿{0}', e.offPeakRate.toFixed(4)) : '–'}</strong></div>
        <p className="hint">{tr('ต่อหน่วย ก่อน Ft และภาษี · ค่าบริการ')} {tou ? baht2(tou.schedule.serviceCharge) : '–'}{tr('/เดือน · แอปไม่นับวันหยุดราชการในค่าประมาณ (นับเป็นวันธรรมดา)')}</p>
      </section>
      <section className="card" aria-labelledby="app-does">
        <h2 id="app-does" className="section-title">{tr('เมื่อใช้อัตรา TOU แอปจะ')}</h2>
        <ul className="stack tight small sub" style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6 }}>
          <li>{tr('ถามเลขมิเตอร์ 2 ช่อง On-Peak และ Off-Peak')}</li>
          <li>{tr('ถามช่วงเวลาที่ใช้เครื่องใช้ไฟฟ้า กลางวันหรือกลางคืน')}</li>
          <li>{tr('แยกค่าไฟในบิลเป็น On-Peak และ Off-Peak แทนขั้นอัตราก้าวหน้า')}</li>
          <li>{tr('แนะนำให้ย้ายการใช้เครื่องที่กินไฟมากไปช่วง Off-Peak')}</li>
        </ul>
      </section>
      <section className="card compact" aria-labelledby="compare">
        <h2 id="compare" className="section-title">{isTou ? tr('ถ้าบ้านนี้ใช้อัตราปกติ') : tr('ถ้าบ้านนี้ใช้อัตรา TOU')}</h2>
        <p className="small sub">
          {diff === null
            ? tr('ยังเทียบไม่ได้ ต้องมีข้อมูลการใช้ไฟและอัตราค่าไฟก่อน')
            : tr('จากการใช้ไฟที่คาดการณ์รอบนี้ ({0} kWh) ค่าไฟจะ{1} {2}', kwh(p.projectedKwh), diff > 0 ? tr('แพงกว่า') : tr('ถูกกว่า'), baht(Math.abs(diff)))}
        </p>
        <p className="hint">{tr('การเปลี่ยนประเภทมิเตอร์ต้องติดต่อการไฟฟ้า')}</p>
      </section>
      {hv.isOwner && !isTou && (
        <Button
          onClick={async () => {
            await hv.db.updateHome(hv.home.id, { ...hv.home.data, tariffPlan: 'tou' });
            toast(tr('ใช้อัตรา TOU กับบ้านนี้แล้ว'), 'ok');
            nav(-1);
          }}
        >
          
          {tr('ใช้อัตรา TOU กับบ้านนี้')}
        </Button>
      )}
    </Screen>
  );
}
