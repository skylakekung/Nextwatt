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

function Header() {
  const app = useApp();
  const unread = app.alertList.some((a) => !a.read);
  return (
    <header className="between" style={{ minHeight: 44 }}>
      <Brand />
      <div className="row" style={{ gap: 8 }}>
        <SyncChip />
        <Link to="/alerts" className="icon-btn round" aria-label={unread ? 'การแจ้งเตือน มีรายการใหม่' : 'การแจ้งเตือน'}>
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
      action={<Link to="/signup" style={{ fontWeight: 500, display: 'inline-block', padding: '6px 0' }}>สมัครสมาชิก</Link>}
    >
      ยังไม่ได้เข้าสู่ระบบ ข้อมูลอาจหายถ้าลบแอปหรือเปลี่ยนเครื่อง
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
          <Loading label="กำลังโหลดข้อมูลค่าไฟ…" />
        ) : neverPulled && failed ? (
          <Empty
            icon="cloudOff"
            title="โหลดข้อมูลไม่สำเร็จ"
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
                ลองอีกครั้ง
              </Button>
            }
          >
            ตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองอีกครั้ง ข้อมูลที่บันทึกไว้ในเครื่องยังอยู่ครบ
          </Empty>
        ) : (
          <Empty icon="home" title="ยังไม่มีบ้าน" action={<Button onClick={() => nav('/setup')}>ตั้งค่าบ้านแรก</Button>}>
            เพิ่มบ้านเพื่อเริ่มประมาณค่าไฟ แต่ละบ้านมีเครื่องใช้ไฟฟ้า เลขมิเตอร์ และอัตราค่าไฟแยกกัน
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
        <button type="button" aria-haspopup="dialog" onClick={() => setSwitcher(true)} aria-label={`เปลี่ยนบ้าน ตอนนี้: ${home.data.name}`} className="row" style={{ alignSelf: 'flex-start', gap: 6, minHeight: 44, margin: '-8px 0 0', padding: 0, border: 0, background: 'transparent', fontSize: 15, fontWeight: 500 }}>
          <Icon name="home" size={18} color="var(--accent)" />
          {home.data.name}
          <Icon name="chevronDown" size={20} color="#C4D6D2" />
        </button>
        {!hasData ? null : (
          <>
            <h1 style={{ fontSize: 15, fontWeight: 400, color: 'var(--text-2)' }}>คาดการณ์ค่าไฟรอบบิลนี้</h1>
            {pred.bill ? (
              <p className="big-money num">{baht(pred.bill.total)}</p>
            ) : (
              <p className="big-money num" style={{ fontSize: 36 }}>{kwh(pred.projectedKwh)} <span style={{ fontSize: 18 }}>kWh</span></p>
            )}
            <p className="sub" style={{ fontSize: 14 }}>
              {pred.vsTarget !== null ? `${pct(pred.vsTarget)} จากเป้าหมาย · ` : ''}สิ้นรอบ {date(pred.cycle.end)}
            </p>
            <p className="row tiny muted" style={{ gap: 6, marginTop: 2 }}>
              <Icon name="gauge" size={16} />
              {pred.source === 'meter' ? 'คาดการณ์จากเลขมิเตอร์ที่คุณจด' : pred.calibration !== 1 ? 'คาดการณ์จากเครื่องใช้ไฟฟ้า ปรับตามบิลล่าสุดแล้ว' : 'คาดการณ์จากเครื่องใช้ไฟฟ้าที่บันทึกไว้'}
            </p>
            <Link to="/bill" style={{ alignSelf: 'flex-start', paddingTop: 6, fontSize: 14, fontWeight: 500 }}>ดูรายละเอียดค่าไฟ</Link>
          </>
        )}
      </section>

      {!hasData ? (
        <Empty
          icon="bolt"
          title="ยังไม่มีข้อมูลค่าไฟ"
          action={
            <>
              <Button onClick={() => nav('/appliances/add')} disabled={!hv.canEdit}>เพิ่มเครื่องใช้ไฟฟ้าเครื่องแรก</Button>
              <Link to="/meter" className="btn ghost">หรือจดเลขมิเตอร์</Link>
              <Link to="/calc" style={{ fontSize: 14, padding: '8px 0' }}>หรือลองคำนวณค่าไฟทีละเครื่อง</Link>
            </>
          }
        >
          เพิ่มเครื่องใช้ไฟฟ้าในบ้าน แล้ว NEXTWATT จะประมาณค่าไฟให้คุณทุกเดือน
        </Empty>
      ) : (
        <>
          {!app.ref.bundle ? <NoTariffData /> : <TariffNotice tariff={pred.tariff} />}
          <section className="card" aria-label="สรุปการใช้ไฟ" style={{ gap: 18 }}>
            <StatRow
              items={[
                { label: 'ถึงวันนี้', value: pred.costToDate !== null ? baht(pred.costToDate) : `${kwh(pred.usedKwh)} kWh` },
                { label: 'เฉลี่ยต่อวัน', value: pred.avgCostPerDay !== null ? baht(pred.avgCostPerDay) : `${kwh(pred.avgKwhPerDay)} kWh` },
                { label: 'เหลืออีก', value: <>{pred.daysLeft} <span className="tiny muted" style={{ fontWeight: 400 }}>วัน</span></> },
              ]}
            />
            <div className="divider" />
            {target ? (
              <div className="stack tight" style={{ gap: 10 }}>
                <div className="between small">
                  <span className="muted">เป้าหมายรอบนี้ {baht(target)}</span>
                  <span style={{ fontWeight: 500 }}>{used !== null ? `${Math.round(used * 100)}%` : '–'}</span>
                </div>
                <div className={`progress${(used ?? 0) > 1 ? ' over' : ''}`} role="img" aria-label={`ความคืบหน้าเทียบกับเป้าหมาย ${used !== null ? Math.round(used * 100) : 0}%`}>
                  <div style={{ width: `${Math.min(100, Math.round((used ?? 0) * 100))}%` }} />
                </div>
              </div>
            ) : (
              <div className="between small">
                <span className="muted">ยังไม่ได้ตั้งเป้าหมายค่าไฟ</span>
                <Link to="/goal" style={{ padding: '4px 0', fontWeight: 500 }}>ตั้งเป้าหมาย</Link>
              </div>
            )}
            <div className="between small" style={{ paddingTop: 12, marginTop: -6, borderTop: '1px solid var(--card-border)' }}>
              <span className="muted">{lastReading ? `จดมิเตอร์ล่าสุด ${date(lastReading.date)}` : 'ยังไม่ได้จดเลขมิเตอร์'}</span>
              <Link to="/meter" style={{ padding: '4px 0', fontWeight: 500 }}>จดเลขใหม่</Link>
            </div>
          </section>
          <Link to="/tips" className="link-card">
            <Icon name="bulb" size={20} color="var(--accent)" />
            <span className="grow" style={{ fontSize: 14 }}>ลดค่าไฟได้อีก ดูคำแนะนำสำหรับบ้านคุณ</span>
            <Icon name="chevronRight" size={20} color="#C4D6D2" />
          </Link>
          <section className="stack" style={{ gap: 10 }} aria-labelledby="last-bill">
            <div className="between" style={{ alignItems: 'baseline' }}>
              <h2 id="last-bill" className="section-title">{cmp ? `บิลเดือน${monthLong(cmp.bill.data.periodEnd)}` : 'บิลค่าไฟ'}</h2>
              {hv.canEdit && <Link to="/bill/new" style={{ fontSize: 14, padding: '6px 0' }}>บันทึกบิลใหม่</Link>}
            </div>
            {cmp ? (
              <>
                <div className="card compact" style={{ flexDirection: 'row', alignItems: 'stretch' }}>
                  <StatRow
                    items={[
                      { label: 'ประมาณการ', value: cmp.estimateAmount !== null ? baht(cmp.estimateAmount) : cmp.estimateKwh !== null ? `${kwh(cmp.estimateKwh)} kWh` : '–' },
                      { label: 'บิลจริง', value: baht(cmp.bill.data.amount) },
                    ]}
                  />
                </div>
                <span className="small muted">
                  {cmp.diff !== null ? `ค่าประมาณต่างจากบิลจริง ${pct(cmp.diff)}` : 'ยังเทียบกับค่าประมาณไม่ได้'}
                  {pred.source === 'appliances' && pred.calibration !== 1 ? ' · ใช้ปรับค่าประมาณเดือนนี้แล้ว' : ''}
                </span>
              </>
            ) : (
              <p className="small muted">บันทึกบิลจริงทุกรอบ แอปจะใช้ปรับค่าประมาณรอบถัดไปให้แม่นขึ้น</p>
            )}
          </section>
        </>
      )}
      {switcher && <HomeSwitcher onClose={() => setSwitcher(false)} />}
      <TabBar />
    </Screen>
  );
}
