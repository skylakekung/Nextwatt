/** App-specific shared pieces: tab bar, tariff status, offline hints, home switcher. */
import { useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router';
import { PROVIDER_NAME_TH, STALE_MESSAGES_TH, predictCycle, type ResolvedTariff } from '@nextwatt/shared';
import { useApp, useToast } from '../state.tsx';
import { homeInputs } from '../data/selectors.ts';
import { baht, dateTimeOf, relative } from '../format.ts';
import { Banner, Button, Sheet } from './kit.tsx';
import { Icon } from './icons.tsx';
import { tr } from '../i18n.ts';

export function TabBar() {
  const tabs = [
    { to: '/', label: tr('หน้าหลัก'), icon: 'home' as const, end: true },
    { to: '/calc', label: tr('คำนวณ'), icon: 'calc' as const },
    { to: '/appliances', label: tr('เครื่องใช้'), icon: 'plug' as const },
    { to: '/insights', label: tr('วิเคราะห์'), icon: 'chart' as const },
    { to: '/profile', label: tr('โปรไฟล์'), icon: 'person' as const },
  ];
  return (
    <nav className="tabbar" aria-label={tr('เมนูหลัก')}>
      <div className="inner">
        {tabs.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end}>
            <Icon name={t.icon} size={24} />
            <span>{t.label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

export function planLabel(provider: 'MEA' | 'PEA', plan: 'normal' | 'tou'): string {
  return `${tr(PROVIDER_NAME_TH[provider])} · ${plan === 'tou' ? tr('อัตรา TOU') : tr('อัตราปกติ')}`;
}

/** Shown wherever a calculation needs tariff data that was never downloaded. */
export function NoTariffData({ compact }: { compact?: boolean }) {
  const app = useApp();
  const toast = useToast();
  const online = app.conn.state.online;
  return (
    <Banner
      kind="warn"
      icon="cloudOff"
      action={
        <button
          type="button"
          className="text-btn"
          disabled={!online || app.ref.state.refreshing}
          onClick={async () => {
            const r = await app.ref.refresh();
            toast(r === 'failed' ? tr('โหลดอัตราค่าไฟไม่สำเร็จ: {0}', app.ref.state.lastError) : tr('โหลดอัตราค่าไฟแล้ว'), r === 'failed' ? 'error' : 'ok');
          }}
        >
          {app.ref.state.refreshing ? tr('กำลังโหลด…') : online ? tr('โหลดอัตราค่าไฟ') : tr('ต้องเชื่อมต่ออินเทอร์เน็ต')}
        </button>
      }
    >
      <strong>{tr('ยังคำนวณค่าไฟเป็นเงินบาทไม่ได้')}</strong>
      {!compact && <>  {tr('— ต้องดาวน์โหลดอัตราค่าไฟ ค่า Ft และภาษีจากเซิร์ฟเวอร์อย่างน้อยหนึ่งครั้ง ส่วนหน่วยไฟ (kWh) ยังคำนวณได้ตามปกติ')}</>}
    </Banner>
  );
}

/**
 * Tariff provenance + staleness. Never claims cached data is current: it
 * always says when the data was retrieved, and warns when it is old or does
 * not cover the billing date.
 */
export function TariffNotice({ tariff, showAlways }: { tariff: ResolvedTariff | null; showAlways?: boolean }) {
  const app = useApp();
  const toast = useToast();
  const cached = app.ref.state.cached;
  if (!cached) return <NoTariffData />;
  const old = app.ref.isOld();
  const stale = tariff?.stale ?? [];
  if (!showAlways && !old && stale.length === 0) return null;
  const refresh = async () => {
    const r = await app.ref.refresh();
    toast(r === 'failed' ? tr('อัปเดตไม่สำเร็จ: {0}', app.ref.state.lastError) : r === 'updated' ? tr('อัปเดตอัตราค่าไฟแล้ว') : tr('อัตราค่าไฟเป็นฉบับล่าสุดบนเซิร์ฟเวอร์แล้ว'), r === 'failed' ? 'error' : 'ok');
  };
  return (
    <Banner
      kind={old || stale.length ? 'warn' : 'info'}
      action={
        <button type="button" className="text-btn" onClick={refresh} disabled={!app.conn.state.online || app.ref.state.refreshing}>
          {app.ref.state.refreshing ? tr('กำลังตรวจสอบ…') : app.conn.state.online ? tr('ตรวจสอบอัตราล่าสุด') : tr('ออฟไลน์ — ตรวจสอบไม่ได้')}
        </button>
      }
    >
      {stale.map((s) => (
        <div key={s}>{tr(STALE_MESSAGES_TH[s])}</div>
      ))}
      {old && <div>{tr('ข้อมูลอัตราค่าไฟในเครื่องอาจไม่เป็นปัจจุบัน')}</div>}
      <div className="tiny muted">{tr('ดึงข้อมูลล่าสุดเมื่อ')} {dateTimeOf(cached.retrievedAt)}  {tr('· ฉบับที่')} {cached.bundle.revision}</div>
    </Banner>
  );
}

/** Small hint under buttons that need the server. */
export function OnlineOnlyHint({ children = tr('ต้องเชื่อมต่ออินเทอร์เน็ตเพื่อใช้ส่วนนี้') }: { children?: ReactNode }) {
  const app = useApp();
  if (app.conn.state.online) return null;
  return (
    <p className="hint" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <Icon name="cloudOff" size={16} /> {children}
    </p>
  );
}

export function ReadOnlyNotice() {
  return <Banner icon="lock">{tr('คุณมีสิทธิ์ดูอย่างเดียวในบ้านนี้ เจ้าของบ้านเปลี่ยนสิทธิ์ให้แก้ไขได้')}</Banner>;
}

/** "Choose home" bottom sheet (Main / HomeGuest designs). */
export function HomeSwitcher({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const nav = useNavigate();
  const db = app.db;
  const current = db.meta.currentHomeId ?? db.homes()[0]?.id;
  return (
    <Sheet title={tr('เลือกบ้าน')} onClose={onClose} headerEnd={<Link to="/homes" onClick={onClose} style={{ padding: '10px 0', fontSize: 14 }}>{tr('จัดการบ้าน')}</Link>}>
      <div role="radiogroup" aria-label={tr('เลือกบ้าน')} className="stack" style={{ gap: 8 }}>
        {db.homes().map((h) => {
          const pred = predictCycle(homeInputs(db, h.id)!, app.ref.bundle);
          const checked = h.id === current;
          return (
            <button
              key={h.id}
              type="button"
              role="radio"
              aria-checked={checked}
              className="radio-card"
              autoFocus={checked}
              onClick={async () => {
                await db.setMeta({ currentHomeId: h.id });
                onClose();
              }}
            >
              <span aria-hidden style={{ flex: '0 0 40px', height: 40, borderRadius: 12, background: checked ? 'rgba(243,205,122,0.16)' : 'rgba(255,255,255,0.08)', color: checked ? 'var(--accent)' : undefined, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={h.data.type === 'condo' ? 'apartment' : 'home'} />
              </span>
              <span className="grow stack tight" style={{ gap: 1 }}>
                <span style={{ fontSize: 16, fontWeight: 500 }}>{h.data.name}</span>
                <span className="tiny muted">
                  {tr(PROVIDER_NAME_TH[h.data.provider])}  {tr('· รอบนี้')} {pred.bill ? baht(pred.bill.total) : '–'}
                  {!app.isGuest && h.role !== 'owner' ? tr(' · แชร์กับคุณ') : ''}
                </span>
              </span>
              {checked && <Icon name="check" color="var(--accent)" />}
            </button>
          );
        })}
      </div>
      <Button kind="dashed" icon="add" onClick={() => { onClose(); nav('/homes/new'); }}>
        
        {tr('เพิ่มบ้าน')}
      </Button>
    </Sheet>
  );
}

/** Sync / connectivity status chip used in headers and settings. */
export function SyncChip() {
  const app = useApp();
  const nav = useNavigate();
  if (app.isGuest) return null;
  const s = app.sync?.status;
  const online = app.conn.state.online;
  const pending = app.userDb?.pendingCount() ?? 0;
  const issues = app.userDb?.openIssues().length ?? 0;
  let cls = '';
  let text: string;
  let icon: 'cloudDone' | 'cloudOff' | 'sync' | 'warning' | 'cloudUp' = 'cloudDone';
  if (!online) {
    cls = 'warn';
    icon = 'cloudOff';
    text = pending ? tr('ออฟไลน์ · รอซิงก์ {0}', pending) : tr('ออฟไลน์');
  } else if (issues) {
    cls = 'error';
    icon = 'warning';
    text = tr('ต้องตรวจสอบ {0}', issues);
  } else if (s?.state === 'syncing') {
    icon = 'sync';
    text = tr('กำลังซิงก์…');
  } else if (pending) {
    cls = 'warn';
    icon = 'cloudUp';
    text = tr('รอซิงก์ {0}', pending);
  } else if (s?.state === 'error') {
    cls = 'error';
    icon = 'warning';
    text = tr('ซิงก์ไม่สำเร็จ');
  } else {
    text = tr('ซิงก์แล้ว');
  }
  return (
    <button type="button" className={`status-pill ${cls}`} onClick={() => nav('/sync')} aria-label={tr('สถานะการซิงก์: {0} แตะเพื่อดูรายละเอียด', text)} title={tr('ซิงก์ล่าสุด {0}', relative(s?.lastSyncAt))}>
      <Icon name={icon} size={14} />
      {text}
    </button>
  );
}
