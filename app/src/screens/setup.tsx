/** First-run home setup (3 steps) — creates the home locally (guest or account). */
import { useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { APPLIANCE_PRESETS, HOME_TYPES, HOME_TYPE_TH, PROVIDER_FULL_TH, PROVINCES, providerForProvince, provinceByCode, type ApplianceKind, type HomeData } from '@nextwatt/shared';
import { createHomeWithDefaults, defaultHome } from '../data/actions.ts';
import { errorMessage } from '../lib/api.ts';
import { parseNum } from '../format.ts';
import { useApp } from '../state.tsx';
import { Banner, Brand, Button, OptionGroup, Screen, Sheet, Stepper, TextInput, TopBar } from '../ui/kit.tsx';
import { Icon } from '../ui/icons.tsx';
import { tr } from '../i18n.ts';

type Kind = Exclude<ApplianceKind, 'custom'>;
interface Draft {
  name: string;
  type: HomeData['type'];
  province: string;
  readDay: string;
  billKwh: string;
  billAmount: string;
  billMeter: string;
  appliances: Partial<Record<Kind, number>>;
}
const KEY = 'nw.setup.draft';
const blank: Draft = { name: tr('บ้านของฉัน'), type: 'house', province: '', readDay: '', billKwh: '', billAmount: '', billMeter: '', appliances: { ac: 1, fridge: 1, light: 6 } };

function loadDraft(): Draft {
  try {
    return { ...blank, ...JSON.parse(sessionStorage.getItem(KEY) ?? '{}') };
  } catch {
    return blank;
  }
}

function useDraft() {
  const [d, setD] = useState<Draft>(loadDraft);
  const update = (p: Partial<Draft>) => {
    const n = { ...d, ...p };
    setD(n);
    sessionStorage.setItem(KEY, JSON.stringify(n));
  };
  return [d, update] as const;
}

export function ProvinceSheet({ value, onPick, onClose }: { value: string; onPick: (code: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const list = useMemo(() => PROVINCES.filter((p) => `${p.nameTh} ${p.nameEn}`.toLowerCase().includes(q.trim().toLowerCase())), [q]);
  return (
    <Sheet title={tr('เลือกจังหวัด')} onClose={onClose}>
      <div className="input-wrap">
        <span className="affix pre" aria-hidden><Icon name="search" size={18} /></span>
        <input type="search" aria-label={tr('ค้นหาจังหวัด')} placeholder={tr('ค้นหาจังหวัด')} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      </div>
      <div role="radiogroup" aria-label={tr('จังหวัด')} style={{ maxHeight: '50dvh', overflowY: 'auto' }}>
        {list.map((p) => (
          <button key={p.code} type="button" role="radio" aria-checked={p.code === value} className="radio-row" onClick={() => onPick(p.code)}>
            <span className="grow">{tr(p.nameTh)}</span>
            <span className="tiny muted">{providerForProvince(p.code) === 'MEA' ? tr('กฟน.') : tr('กฟภ.')}</span>
            {p.code === value && <Icon name="check" color="var(--accent)" />}
          </button>
        ))}
        {!list.length && <p className="hint" style={{ padding: 16 }}>{tr('ไม่พบจังหวัดที่ค้นหา')}</p>}
      </div>
    </Sheet>
  );
}

export function Setup() {
  const { step = '1' } = useParams();
  const nav = useNavigate();
  const app = useApp();
  const [d, update] = useDraft();
  const [errs, setErrs] = useState<Record<string, string | undefined>>({});
  const [provOpen, setProvOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstHome = app.db.homes().length === 0;

  const finish = async (withAppliances: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const day = Math.round(parseNum(d.readDay) ?? 1);
      const kwh = parseNum(d.billKwh);
      const amount = parseNum(d.billAmount);
      const meter = parseNum(d.billMeter);
      const home: HomeData = { ...defaultHome({ name: d.name.trim(), type: d.type, province: d.province, provider: providerForProvince(d.province) }), meterReadDay: day };
      await createHomeWithDefaults(app.db, home, {
        lastBill: kwh !== null && amount !== null ? { kwh, amount, meterReading: meter } : null,
        appliances: withAppliances ? (Object.entries(d.appliances) as [Kind, number][]).filter(([, q]) => q > 0).map(([kind, quantity]) => ({ kind, quantity })) : [],
      });
      sessionStorage.removeItem(KEY);
      nav('/', { replace: true });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const header = (n: number) => (
    <>
      {n === 1 ? (firstHome ? <Brand /> : <TopBar back="/" />) : <TopBar back={`/setup/${n - 1}`} />}
      <p className="small gold" style={{ marginTop: 8 }} aria-live="polite">{tr('ขั้นที่')} {n}  {tr('จาก 3')}</p>
      <div className="progress" aria-hidden style={{ marginTop: -8 }}><div style={{ width: `${(n / 3) * 100}%` }} /></div>
    </>
  );

  if (step === '1') {
    const next = () => {
      const e: typeof errs = {};
      if (!d.province) e.province = tr('กรุณาเลือกจังหวัด');
      if (!d.name.trim()) e.name = tr('กรุณาตั้งชื่อบ้าน');
      setErrs(e);
      if (!e.province && !e.name) nav('/setup/2');
    };
    const prov = provinceByCode(d.province);
    return (
      <Screen>
        {header(1)}
        <div className="stack tight">
          <h1 className="page-title">{tr('บ้านของคุณ')}</h1>
          <p className="lead">{tr('ใช้เลือกอัตราค่าไฟให้ตรงกับการไฟฟ้าในพื้นที่')}</p>
        </div>
        <div className="field">
          <span className="label" id="prov-label">{tr('จังหวัด')}</span>
          <button type="button" className="input" aria-labelledby="prov-label" aria-describedby="prov-hint" aria-haspopup="dialog" aria-invalid={!!errs.province || undefined} style={{ textAlign: 'left', display: 'flex', alignItems: 'center' }} onClick={() => setProvOpen(true)}>
            <span className="grow" style={{ color: prov ? '#fff' : 'rgba(214,228,225,0.55)' }}>{tr(prov?.nameTh) ?? tr('เลือกจังหวัด')}</span>
            <Icon name="chevronDown" color="#C4D6D2" />
          </button>
          {errs.province ? <p className="field-error" role="alert">{errs.province}</p> : (
            <p className="hint" id="prov-hint">{prov ? tr('ใช้อัตราของ{0}', tr(PROVIDER_FULL_TH[providerForProvince(prov.code)])) : tr('เราจะเลือก กฟน. หรือ กฟภ. ให้อัตโนมัติ')}</p>
          )}
        </div>
        <TextInput label={tr('ชื่อบ้าน')} value={d.name} onChange={(v) => update({ name: v })} error={errs.name} maxLength={60} />
        <OptionGroup label={tr('ประเภท')} value={d.type} onChange={(v) => update({ type: v })} options={HOME_TYPES.map((t) => ({ value: t, label: tr(HOME_TYPE_TH[t]) }))} />
        <div style={{ marginTop: 'auto', paddingTop: 16 }}>
          <Button onClick={next}>{tr('ถัดไป')}</Button>
        </div>
        {provOpen && <ProvinceSheet value={d.province} onClose={() => setProvOpen(false)} onPick={(c) => { update({ province: c }); setProvOpen(false); }} />}
      </Screen>
    );
  }

  if (!d.province) return <Navigate to="/setup/1" replace />;

  if (step === '2') {
    const next = (skipBill: boolean) => {
      const e: typeof errs = {};
      const day = parseNum(d.readDay);
      if (day === null || !Number.isInteger(day) || day < 1 || day > 31) e.readDay = tr('ใส่วันที่ 1–31');
      if (!skipBill) {
        const k = parseNum(d.billKwh);
        const a = parseNum(d.billAmount);
        const m = parseNum(d.billMeter);
        const any = d.billKwh || d.billAmount || d.billMeter;
        if (any) {
          if (k === null || k < 0) e.billKwh = tr('ใส่จำนวนหน่วยเป็นตัวเลข');
          if (a === null || a < 0) e.billAmount = tr('ใส่ยอดรวมเป็นตัวเลข');
          if (d.billMeter && (m === null || m < 0)) e.billMeter = tr('ใส่เลขมิเตอร์เป็นตัวเลข');
        }
      }
      setErrs(e);
      if (Object.values(e).some(Boolean)) return;
      if (skipBill) update({ billKwh: '', billAmount: '', billMeter: '' });
      nav('/setup/3');
    };
    return (
      <Screen>
        {header(2)}
        <div className="stack tight">
          <h1 className="page-title">{tr('รอบบิล')}</h1>
          <p className="lead">{tr('ให้คาดการณ์ค่าไฟตรงกับรอบของการไฟฟ้า')}</p>
        </div>
        <div className="field">
          <label htmlFor="readday">{tr('การไฟฟ้ามาจดมิเตอร์ประมาณวันที่')}</label>
          <div className="row">
            <input id="readday" className="input" style={{ width: 96, textAlign: 'center' }} inputMode="numeric" placeholder={tr('เช่น 15')} value={d.readDay} onChange={(e) => update({ readDay: e.target.value.replace(/\D/g, '').slice(0, 2) })} aria-invalid={!!errs.readDay || undefined} aria-describedby="readday-hint" />
            <span className="sub">{tr('ของทุกเดือน')}</span>
          </div>
          {errs.readDay ? <p className="field-error" role="alert">{errs.readDay}</p> : <p className="hint" id="readday-hint">{tr('ดูจากวันที่อ่านหน่วยบนใบแจ้งค่าไฟ')}</p>}
        </div>
        <section className="card" aria-labelledby="lastbill">
          <h2 id="lastbill" className="section-title">{tr('บิลล่าสุด')} <span className="muted small">{tr('(ไม่บังคับ)')}</span></h2>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div className="grow"><TextInput label={tr('หน่วยที่ใช้ (kWh)')} inputMode="decimal" placeholder={tr('เช่น 320')} value={d.billKwh} onChange={(v) => update({ billKwh: v })} error={errs.billKwh} /></div>
            <div className="grow"><TextInput label={tr('ยอดรวม (บาท)')} inputMode="decimal" placeholder={tr('เช่น 1,250')} value={d.billAmount} onChange={(v) => update({ billAmount: v })} error={errs.billAmount} /></div>
          </div>
          <TextInput label={tr('เลขมิเตอร์ครั้งนี้ บนใบแจ้งค่าไฟ')} inputMode="numeric" placeholder={tr('เช่น 12345')} value={d.billMeter} onChange={(v) => update({ billMeter: v })} error={errs.billMeter} hint={tr('ใช้เป็นจุดเริ่มต้นของรอบบิล และเทียบความแม่นของค่าประมาณ')} />
        </section>
        <div className="stack" style={{ marginTop: 'auto', paddingTop: 8 }}>
          <Button onClick={() => next(false)}>{tr('ถัดไป')}</Button>
          <button type="button" className="text-btn underline" style={{ alignSelf: 'center' }} onClick={() => next(true)}>{tr('ข้ามไปก่อน')}</button>
        </div>
      </Screen>
    );
  }

  const setQty = (k: Kind, q: number) => update({ appliances: { ...d.appliances, [k]: q } });
  return (
    <Screen>
      {header(3)}
      <div className="stack tight">
        <h1 className="page-title">{tr('บ้านนี้มีเครื่องใช้ไฟฟ้าอะไรบ้าง')}</h1>
        <p className="lead">{tr('เลือกคร่าว ๆ ก่อน ขนาดและชั่วโมงใช้งานแก้ทีหลังได้')}</p>
      </div>
      <fieldset className="card list" style={{ border: '1px solid var(--card-border)', margin: 0 }}>
        <legend className="sr-only">{tr('เครื่องใช้ไฟฟ้าในบ้าน')}</legend>
        {APPLIANCE_PRESETS.map((p) => {
          const q = d.appliances[p.kind] ?? 0;
          const short = p.kind === 'ac' ? tr('แอร์') : p.kind === 'light' ? tr('หลอดไฟ') : tr(p.nameTh);
          return (
            <div key={p.kind} className="setting-row">
              <label className="check grow" style={{ alignItems: 'center', color: '#fff', fontSize: 15 }}>
                <input type="checkbox" checked={q > 0} onChange={(e) => setQty(p.kind, e.target.checked ? Math.max(1, q) : 0)} />
                {short}
              </label>
              {q > 0 && <Stepper value={q} min={1} max={p.kind === 'light' ? 100 : 20} onChange={(v) => setQty(p.kind, v)} labelDec={tr('ลดจำนวน{0}', short)} labelInc={tr('เพิ่มจำนวน{0}', short)} />}
            </div>
          );
        })}
      </fieldset>
      <p className="hint">{tr('เริ่มจากกำลังไฟทั่วไปของแต่ละชนิด ปรับขนาด เช่น BTU ของแอร์ ได้ในหน้าเครื่องใช้ไฟฟ้า')}</p>
      {error && <Banner kind="error">{error}</Banner>}
      <div className="stack" style={{ marginTop: 'auto' }}>
        <Button onClick={() => void finish(true)} busy={busy}>{tr('เสร็จสิ้น')}</Button>
        <button type="button" className="text-btn underline" style={{ alignSelf: 'center' }} onClick={() => void finish(false)} disabled={busy}>{tr('ข้ามไปก่อน')}</button>
      </div>
    </Screen>
  );
}
