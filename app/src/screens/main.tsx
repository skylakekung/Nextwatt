/** Home (Main / HomeGuest / HomeEmpty / HomeLoading / HomeError designs). */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { lastBillComparison } from '@nextwatt/shared';
import { errorMessage } from '../lib/api.ts';
import { baht, date, kwh, monthLong, pct } from '../format.ts';
import { useApp, useCurrentHome, useToast } from '../state.tsx';
import { HomeSwitcher, NoTariffData, SyncChip, TabBar, TariffNotice } from '../ui/common.tsx';
import { Banner, Brand, Button, Empty, Loading, Screen, StatRow } from '../ui/kit.tsx';
import { Icon } from '../ui/icons.tsx';
import { tr } from '../i18n.ts';

function Header() {
  const app = useApp();
  const unread = app.alertList.some((a) => !a.read);
  return (
    <header className="between" style={{ minHeight: 44 }}>
      <Brand />
      <div className="row" style={{ gap: 8 }}>
        <SyncChip />
        <Link to="/alerts" className="icon-btn round" aria-label={unread ? tr('การแจ้งเตือน มีรายการใหม่') : tr('การแจ้งเตือน')}>
          <Icon name="bell" />
          {unread && <span className="dot" aria-hidden />}
        </Link>
      </div>
    </header>
  );
}

function GuestBanner() {
  const app = useApp();
  const hiddenUntil = app.device.guestBannerHiddenUntil;
  if (!app.isGuest || (hiddenUntil && Date.parse(hiddenUntil) > Date.now())) return null;
  return (
    <Banner
      kind="warn"
      onClose={() => void app.saveDevice({ guestBannerHiddenUntil: new Date(Date.now() + 7 * 86400_000).toISOString() })}
      action={<Link to="/signup" style={{ fontWeight: 500, display: 'inline-block', padding: '6px 0' }}>{tr('สมัครสมาชิก')}</Link>}
    >
      
      {tr('ยังไม่ได้เข้าสู่ระบบ ข้อมูลอาจหายถ้าลบแอปหรือเปลี่ยนเครื่อง')}
    </Banner>
  );
}

export function Main() {
  const app = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const hv = useCurrentHome();
  const [switcher, setSwitcher] = useState(false);
  const [retrying, setRetrying] = useState(false);

  // Signed in but nothing on this device yet: loading / error states.
  if (!hv) {
    const db = app.db;
    const neverPulled = !app.isGuest && !db.meta.lastPullAt;
    const failed = app.sync?.status.state === 'offline' || app.sync?.status.state === 'error' || !app.conn.state.online;
    return (
      <Screen tabs>
        <Header />
        {neverPulled && !failed ? (
          <Loading label={tr('กำลังโหลดข้อมูลค่าไฟ…')} />
        ) : neverPulled && failed ? (
          <Empty
            icon="cloudOff"
            title={tr('โหลดข้อมูลไม่สำเร็จ')}
            action={
              <Button
                busy={retrying}
                onClick={async () => {
                  setRetrying(true);
                  try {
                    await app.conn.check();
                    await app.syncNow();
                  } catch (e) {
                    toast(errorMessage(e), 'error');
                  } finally {
                    setRetrying(false);
                  }
                }}
              >
                
                {tr('ลองอีกครั้ง')}
              </Button>
            }
          >
            
            {tr('ตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองอีกครั้ง ข้อมูลที่บันทึกไว้ในเครื่องยังอยู่ครบ')}
          </Empty>
        ) : (
          <Empty icon="home" title={tr('ยังไม่มีบ้าน')} action={<Button onClick={() => nav('/setup')}>{tr('ตั้งค่าบ้านแรก')}</Button>}>
            
            {tr('เพิ่มบ้านเพื่อเริ่มประมาณค่าไฟ แต่ละบ้านมีเครื่องใช้ไฟฟ้า เลขมิเตอร์ และอัตราค่าไฟแยกกัน')}
          </Empty>
        )}
        <TabBar />
      </Screen>
    );
  }

  const { home, inputs, pred } = hv;
  const hasData = inputs.appliances.length > 0 || inputs.readings.length > 0;
  const cmp = lastBillComparison(inputs, app.ref.bundle);
  const lastReading = pred.lastReading;
  const target = home.data.target;
  const used = pred.targetUsed;

  return (
    <Screen tabs>
      <Header />
      <GuestBanner />
      <section className="stack tight" style={{ gap: 4 }}>
        <button type="button" aria-haspopup="dialog" onClick={() => setSwitcher(true)} aria-label={tr('เปลี่ยนบ้าน ตอนนี้: {0}', home.data.name)} className="row" style={{ alignSelf: 'flex-start', gap: 6, minHeight: 44, margin: '-8px 0 0', padding: 0, border: 0, background: 'transparent', fontSize: 15, fontWeight: 500 }}>
          <Icon name="home" size={18} color="var(--accent)" />
          {home.data.name}
          <Icon name="chevronDown" size={20} color="#C4D6D2" />
        </button>
        {!hasData ? null : (
          <>
            <h1 style={{ fontSize: 15, fontWeight: 400, color: 'var(--text-2)' }}>{tr('คาดการณ์ค่าไฟรอบบิลนี้')}</h1>
            {pred.bill ? (
              <p className="big-money num">{baht(pred.bill.total)}</p>
            ) : (
              <p className="big-money num" style={{ fontSize: 36 }}>{kwh(pred.projectedKwh)} <span style={{ fontSize: 18 }}>kWh</span></p>
            )}
            <p className="sub" style={{ fontSize: 14 }}>
              {pred.vsTarget !== null ? tr('{0} จากเป้าหมาย · ', pct(pred.vsTarget)) : ''}{tr('สิ้นรอบ')} {date(pred.cycle.end)}
            </p>
            <p className="row tiny muted" style={{ gap: 6, marginTop: 2 }}>
              <Icon name="gauge" size={16} />
              {pred.source === 'meter' ? tr('คาดการณ์จากเลขมิเตอร์ที่คุณจด') : pred.calibration !== 1 ? tr('คาดการณ์จากเครื่องใช้ไฟฟ้า ปรับตามบิลล่าสุดแล้ว') : tr('คาดการณ์จากเครื่องใช้ไฟฟ้าที่บันทึกไว้')}
            </p>
            <Link to="/bill" style={{ alignSelf: 'flex-start', paddingTop: 6, fontSize: 14, fontWeight: 500 }}>{tr('ดูรายละเอียดค่าไฟ')}</Link>
          </>
        )}
      </section>

      {!hasData ? (
        <Empty
          icon="bolt"
          title={tr('ยังไม่มีข้อมูลค่าไฟ')}
          action={
            <>
              <Button onClick={() => nav('/appliances/add')} disabled={!hv.canEdit}>{tr('เพิ่มเครื่องใช้ไฟฟ้าเครื่องแรก')}</Button>
              <Link to="/meter" className="btn ghost">{tr('หรือจดเลขมิเตอร์')}</Link>
              <Link to="/calc" style={{ fontSize: 14, padding: '8px 0' }}>{tr('หรือลองคำนวณค่าไฟทีละเครื่อง')}</Link>
            </>
          }
        >
          
          {tr('เพิ่มเครื่องใช้ไฟฟ้าในบ้าน แล้ว NEXTWATT จะประมาณค่าไฟให้คุณทุกเดือน')}
        </Empty>
      ) : (
        <>
          {!app.ref.bundle ? <NoTariffData /> : <TariffNotice tariff={pred.tariff} />}
          <section className="card" aria-label={tr('สรุปการใช้ไฟ')} style={{ gap: 18 }}>
            <StatRow
              items={[
                { label: tr('ถึงวันนี้'), value: pred.costToDate !== null ? baht(pred.costToDate) : `${kwh(pred.usedKwh)} kWh` },
                { label: tr('เฉลี่ยต่อวัน'), value: pred.avgCostPerDay !== null ? baht(pred.avgCostPerDay) : `${kwh(pred.avgKwhPerDay)} kWh` },
                { label: tr('เหลืออีก'), value: <>{pred.daysLeft} <span className="tiny muted" style={{ fontWeight: 400 }}>{tr('วัน')}</span></> },
              ]}
            />
            <div className="divider" />
            {target ? (
              <div className="stack tight" style={{ gap: 10 }}>
                <div className="between small">
                  <span className="muted">{tr('เป้าหมายรอบนี้')} {baht(target)}</span>
                  <span style={{ fontWeight: 500 }}>{used !== null ? `${Math.round(used * 100)}%` : '–'}</span>
                </div>
                <div className={`progress${(used ?? 0) > 1 ? ' over' : ''}`} role="img" aria-label={tr('ความคืบหน้าเทียบกับเป้าหมาย {0}%', used !== null ? Math.round(used * 100) : 0)}>
                  <div style={{ width: `${Math.min(100, Math.round((used ?? 0) * 100))}%` }} />
                </div>
              </div>
            ) : (
              <div className="between small">
                <span className="muted">{tr('ยังไม่ได้ตั้งเป้าหมายค่าไฟ')}</span>
                <Link to="/goal" style={{ padding: '4px 0', fontWeight: 500 }}>{tr('ตั้งเป้าหมาย')}</Link>
              </div>
            )}
            <div className="between small" style={{ paddingTop: 12, marginTop: -6, borderTop: '1px solid var(--card-border)' }}>
              <span className="muted">{lastReading ? tr('จดมิเตอร์ล่าสุด {0}', date(lastReading.date)) : tr('ยังไม่ได้จดเลขมิเตอร์')}</span>
              <Link to="/meter" style={{ padding: '4px 0', fontWeight: 500 }}>{tr('จดเลขใหม่')}</Link>
            </div>
          </section>
          <Link to="/tips" className="link-card">
            <Icon name="bulb" size={20} color="var(--accent)" />
            <span className="grow" style={{ fontSize: 14 }}>{tr('ลดค่าไฟได้อีก ดูคำแนะนำสำหรับบ้านคุณ')}</span>
            <Icon name="chevronRight" size={20} color="#C4D6D2" />
          </Link>
          <section className="stack" style={{ gap: 10 }} aria-labelledby="last-bill">
            <div className="between" style={{ alignItems: 'baseline' }}>
              <h2 id="last-bill" className="section-title">{cmp ? tr('บิลเดือน{0}', monthLong(cmp.bill.data.periodEnd)) : tr('บิลค่าไฟ')}</h2>
              {hv.canEdit && <Link to="/bill/new" style={{ fontSize: 14, padding: '6px 0' }}>{tr('บันทึกบิลใหม่')}</Link>}
            </div>
            {cmp ? (
              <>
                <div className="card compact" style={{ flexDirection: 'row', alignItems: 'stretch' }}>
                  <StatRow
                    items={[
                      { label: tr('ประมาณการ'), value: cmp.estimateAmount !== null ? baht(cmp.estimateAmount) : cmp.estimateKwh !== null ? `${kwh(cmp.estimateKwh)} kWh` : '–' },
                      { label: tr('บิลจริง'), value: baht(cmp.bill.data.amount) },
                    ]}
                  />
                </div>
                <span className="small muted">
                  {cmp.diff !== null ? tr('ค่าประมาณต่างจากบิลจริง {0}', pct(cmp.diff)) : tr('ยังเทียบกับค่าประมาณไม่ได้')}
                  {pred.source === 'appliances' && pred.calibration !== 1 ? tr(' · ใช้ปรับค่าประมาณเดือนนี้แล้ว') : ''}
                </span>
              </>
            ) : (
              <p className="tiny muted">{tr('บันทึกบิลจริงทุกรอบ แอปจะใช้ปรับค่าประมาณรอบถัดไปให้แม่นขึ้น')}</p>
            )}
          </section>
        </>
      )}
      {switcher && <HomeSwitcher onClose={() => setSwitcher(false)} />}
      <TabBar />
    </Screen>
  );
}
