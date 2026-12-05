/** Insights: daily / billing-cycle / yearly charts and appliance breakdown. */
import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { applianceShares, billsByMonth, cycleSeries, dailySeries, hasEnoughForInsights, peakInterval, yearOverYear } from '@nextwatt/shared';
import { baht, date, kwh, monthShort, monthShortOf, pct, yearOf } from '../format.ts';
import { useApp, useCurrentHome } from '../state.tsx';
import { TabBar } from '../ui/common.tsx';
import { Button, Screen, Segmented } from '../ui/kit.tsx';
import { Icon } from '../ui/icons.tsx';
import { tr } from '../i18n.ts';

export function Insights() {
  const app = useApp();
  const hv = useCurrentHome();
  const nav = useNavigate();
  const [tab, setTab] = useState<'day' | 'cycle' | 'year'>('cycle');
  const data = useMemo(() => {
    if (!hv) return null;
    const { inputs, pred } = hv;
    return {
      cycles: cycleSeries(inputs, pred, 6),
      days: dailySeries(inputs, 14),
      yoy: yearOverYear(inputs, pred),
      months: billsByMonth(inputs),
      peak: peakInterval(inputs),
      shares: applianceShares(inputs, app.ref.bundle),
    };
  }, [hv, app.ref.bundle]);
  if (!hv || !data) return <Navigate to="/" replace />;
  const { inputs, pred, home } = hv;
  const enough = hasEnoughForInsights(inputs);

  if (!enough) {
    const step1 = inputs.readings.length >= 1;
    return (
      <Screen tabs>
        <header style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}><h1 className="page-title">{tr('วิเคราะห์การใช้ไฟ')}</h1></header>
        <section className="empty">
          <div className="badge" aria-hidden><Icon name="chart" size={34} /></div>
          <h2>{tr('ยังมีข้อมูลไม่พอ')}</h2>
          <p>{tr('กราฟจะขึ้นเมื่อมีเลขมิเตอร์อย่างน้อย 2 ครั้ง หรือบิลค่าไฟ 1 ใบ')}</p>
        </section>
        <ol className="card" style={{ listStyle: 'none', margin: 0 }}>
          <li className="row small"><Icon name={step1 ? 'check' : 'clock'} size={20} color={step1 ? 'var(--accent)' : '#C4D6D2'} />{step1 ? tr('จดเลขมิเตอร์ครั้งแรกแล้ว') : tr('จดเลขมิเตอร์ครั้งแรก')}</li>
          <li className="row small"><Icon name="clock" size={20} color="#C4D6D2" />{tr('จดเลขมิเตอร์ครั้งที่ 2 หรือบันทึกบิล')}</li>
        </ol>
        {hv.canEdit && (
          <div className="stack">
            <Button onClick={() => nav('/meter')}>{tr('จดเลขมิเตอร์')}</Button>
            <Button kind="ghost" onClick={() => nav('/bill/new')}>{tr('บันทึกบิล')}</Button>
          </div>
        )}
        <p className="hint center">{tr('ระหว่างนี้ ค่าไฟประมาณจากเครื่องใช้ไฟฟ้าดูได้ที่หน้าหลัก')}</p>
        <TabBar />
      </Screen>
    );
  }

  const maxCycle = Math.max(1, ...data.cycles.map((c) => Math.max(c.kwh, c.projectedKwh ?? 0)));
  const dayVals = data.days.map((d) => d.kwh ?? 0);
  const maxDay = Math.max(1, ...dayVals);
  const covered = data.days.filter((d) => d.kwh !== null);
  const avgDay = covered.length ? covered.reduce((s, d) => s + (d.kwh ?? 0), 0) / covered.length : null;
  const months = data.months.slice(-12);
  const maxMonth = Math.max(1, ...months.map((m) => m.kwh));
  const top = [...data.shares.items].sort((a, b) => b.monthlyKwh - a.monthlyKwh);
  const named = top.slice(0, 3);
  const rest = top.slice(3);
  const nameOf = (id: string) => inputs.appliances.find((a) => a.id === id)?.data.name ?? '';

  return (
    <Screen tabs>
      <header className="stack tight" style={{ minHeight: 44 }}>
        <h1 className="page-title">{tr('วิเคราะห์การใช้ไฟ')}</h1>
        <p className="small muted">{home.data.name}  {tr('· จากเลขมิเตอร์และบิลที่บันทึก')}</p>
      </header>
      <Segmented label={tr('มุมมอง')} value={tab} onChange={setTab} options={[{ value: 'day', label: tr('รายวัน') }, { value: 'cycle', label: tr('รอบบิล') }, { value: 'year', label: tr('รายปี') }]} />

      {tab === 'cycle' && (
        <>
          <section className="card" aria-labelledby="cyc">
            <div className="between" style={{ alignItems: 'baseline' }}>
              <div className="stack tight" style={{ gap: 2 }}>
                <h2 id="cyc" className="section-title">{tr('ค่าไฟ')} {data.cycles.length}  {tr('รอบบิลล่าสุด')}</h2>
                <span className="tiny muted">{tr('แท่งคือหน่วยที่ใช้ ตัวเลขคือยอดบิล')}</span>
              </div>
              {hv.canEdit && <Link to="/bill/new" style={{ fontSize: 14 }}>{tr('บันทึกบิล')}</Link>}
            </div>
            <div className="bars" role="img" aria-label={data.cycles.map((c) => `${monthShort(c.periodEnd)} ${kwh(c.kwh)} kWh ${c.amount !== null ? baht(c.amount) : ''}`).join(', ')}>
              {data.cycles.map((c) => (
                <div key={c.periodEnd} className="bar-col">
                  <span className="cap num">{c.kind === 'current' ? baht(c.projectedAmount ?? null) : baht(c.amount)}</span>
                  {c.kind === 'current' ? (
                    <div style={{ width: '100%', maxWidth: 34, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: `${((c.projectedKwh ?? c.kwh) / maxCycle) * 100}%` }}>
                      <div className="bar forecast" style={{ flex: 1, borderBottom: 0, borderRadius: '8px 8px 0 0' }} />
                      <div className="bar current" style={{ height: `${(c.kwh / Math.max(c.projectedKwh ?? c.kwh, 0.001)) * 100}%`, borderRadius: c.kwh >= (c.projectedKwh ?? 0) ? '8px 8px 4px 4px' : '0 0 4px 4px', maxWidth: 'none' }} />
                    </div>
                  ) : (
                    <div className="bar actual" style={{ height: `${(c.kwh / maxCycle) * 100}%` }} />
                  )}
                  <span className="lbl">{monthShort(c.periodEnd)}</span>
                </div>
              ))}
            </div>
            <div className="legend">
              <span><i style={{ background: 'rgba(214,228,225,0.55)' }} />{tr('บิลจริง')}</span>
              <span><i style={{ background: 'var(--accent)' }} />{tr('รอบนี้ถึงวันนี้')}</span>
              <span><i style={{ border: '1.5px dashed var(--accent)' }} />{tr('คาดการณ์ถึงสิ้นรอบ')}</span>
            </div>
          </section>
          <section className="card compact" aria-labelledby="yoy">
            <h2 id="yoy" className="section-title">{tr('เทียบกับรอบเดียวกันปีที่แล้ว')}</h2>
            {data.yoy ? (
              <>
                <div className="between small"><span className="muted">{monthShort(pred.cycle.end)}  {tr('ปีนี้ (คาดการณ์)')}</span><span className="num">{kwh(data.yoy.thisKwh)} kWh</span></div>
                <div className="between small"><span className="muted">{monthShort(data.yoy.lastYearBill.data.periodEnd)}  {tr('ปีที่แล้ว')}</span><span className="num">{kwh(data.yoy.lastYearKwh)} kWh</span></div>
                <p className={data.yoy.change > 0 ? 'danger-text small' : 'small gold'}>{tr('ใช้ไฟ')} {pct(data.yoy.change)}  {tr('จากปีที่แล้ว')}</p>
              </>
            ) : (
              <p className="small muted">{tr('ยังไม่มีบิลของรอบเดียวกันเมื่อปีที่แล้ว บันทึกบิลทุกเดือนเพื่อเทียบในปีหน้า')}</p>
            )}
          </section>
        </>
      )}

      {tab === 'day' && (
        <section className="card" aria-labelledby="daily">
          <div className="stack tight" style={{ gap: 2 }}>
            <h2 id="daily" className="section-title">{tr('การใช้ไฟรายวัน 14 วันล่าสุด')}</h2>
            <span className="tiny muted">{tr('เฉลี่ยระหว่างการจดมิเตอร์แต่ละครั้ง ยิ่งจดบ่อย กราฟยิ่งละเอียด')}</span>
          </div>
          <div className="bars" style={{ gap: 4, height: 130 }} role="img" aria-label={data.days.map((d) => `${date(d.date)} ${d.kwh === null ? tr('ไม่มีข้อมูล') : `${kwh(d.kwh)} kWh`}`).join(', ')}>
            {data.days.map((d, i) => (
              <div key={d.date} className="bar-col">
                <div className={`bar ${i === data.days.length - 1 ? 'current' : 'actual'}`} style={{ height: d.kwh === null ? 2 : `${(d.kwh / maxDay) * 100}%`, opacity: d.kwh === null ? 0.3 : 1 }} />
              </div>
            ))}
          </div>
          <div className="between tiny muted" aria-hidden><span>{date(data.days[0].date)}</span><span>{tr('วันนี้')}</span></div>
          <div className="between small"><span className="muted">{tr('เฉลี่ยต่อวัน')}</span><span className="num">{avgDay !== null ? `${kwh(avgDay)} kWh` : tr('ยังไม่มีข้อมูลช่วงนี้')}</span></div>
          {data.peak && <div className="between small"><span className="muted">{tr('ช่วงที่ใช้มากที่สุด')}</span><span>{date(data.peak.from.date)}–{date(data.peak.to.date)}</span></div>}
          {covered.length === 0 && hv.canEdit && <Link to="/meter" style={{ fontSize: 14 }}>{tr('จดเลขมิเตอร์เพื่อดูกราฟรายวัน')}</Link>}
        </section>
      )}

      {tab === 'year' && (
        <section className="card" aria-labelledby="yearly">
          <h2 id="yearly" className="section-title">{tr('หน่วยไฟจากบิล 12 เดือนล่าสุด')}</h2>
          {months.length === 0 ? (
            <p className="small muted">{tr('บันทึกบิลค่าไฟเพื่อดูภาพรวมรายปี')}</p>
          ) : (
            <>
              <div className="bars" style={{ gap: 4 }} role="img" aria-label={months.map((m) => `${monthShortOf(m.month)} ${yearOf(m.year)} ${kwh(m.kwh)} kWh`).join(', ')}>
                {months.map((m) => (
                  <div key={`${m.year}-${m.month}`} className="bar-col">
                    <div className="bar actual" style={{ height: `${(m.kwh / maxMonth) * 100}%` }} />
                    <span className="lbl" style={{ fontSize: 10 }}>{monthShortOf(m.month)}</span>
                  </div>
                ))}
              </div>
              <div className="between small"><span className="muted">{tr('รวม')} {months.length}  {tr('บิล')}</span><span className="num">{kwh(months.reduce((s, m) => s + m.kwh, 0))} kWh · {baht(months.reduce((s, m) => s + m.amount, 0))}</span></div>
              <div className="between small"><span className="muted">{tr('เฉลี่ยต่อบิล')}</span><span className="num">{baht(months.reduce((s, m) => s + m.amount, 0) / months.length)}</span></div>
            </>
          )}
        </section>
      )}

      <section className="card" aria-labelledby="by-app">
        <div className="between"><h2 id="by-app" className="section-title">{tr('แยกตามเครื่องใช้ไฟฟ้า')}</h2><span className="tiny muted">{tr('ประมาณต่อเดือน')}</span></div>
        {top.length === 0 ? (
          <p className="small muted">{tr('ยังไม่มีเครื่องใช้ไฟฟ้า')}</p>
        ) : (
          <>
            {named.map((s) => (
              <div key={s.id} className="stack tight" style={{ gap: 4 }}>
                <div className="between small"><span>{nameOf(s.id)}</span><span className="num">{kwh(s.monthlyKwh)} kWh · {Math.round(s.share * 100)}%</span></div>
                <div className="progress" aria-hidden><div style={{ width: `${s.share * 100}%` }} /></div>
              </div>
            ))}
            {rest.length > 0 && (
              <div className="stack tight" style={{ gap: 4 }}>
                <div className="between small"><span>{tr('อื่น ๆ (')}{rest.length})</span><span className="num">{kwh(rest.reduce((a, s) => a + s.monthlyKwh, 0))} kWh · {Math.round(rest.reduce((a, s) => a + s.share, 0) * 100)}%</span></div>
                <div className="progress" aria-hidden><div style={{ width: `${rest.reduce((a, s) => a + s.share, 0) * 100}%`, background: 'rgba(214,228,225,0.55)' }} /></div>
              </div>
            )}
          </>
        )}
        <Link to="/appliances" style={{ fontSize: 14 }}>{tr('ดูเครื่องใช้ไฟฟ้าทั้งหมด')}</Link>
      </section>
      <TabBar />
    </Screen>
  );
}
