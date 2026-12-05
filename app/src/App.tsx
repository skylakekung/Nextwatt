/**
 * App shell: routes with mode guards, the connectivity layer (one offline
 * popup per session, a persistent offline pill, a reconnect report) and
 * native integration (deep links, Android back button, resume, reminders).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { AppModel } from './data/app-model.ts';
import { syncReminders } from './lib/notify.ts';
import { AppProvider, useApp, useToast } from './state.tsx';
import { Brand, Button, Dialog, Loading } from './ui/kit.tsx';
import { Icon } from './ui/icons.tsx';
import { Alerts } from './screens/alerts.tsx';
import { AddAppliance, ApplianceForm, Appliances, Rooms } from './screens/appliances.tsx';
import { AccountDeleted, ForgotPassword, Login, ResetSent, SignUp, VerifyEmail, Welcome } from './screens/auth.tsx';
import { BillBreakdown, BillEntry, TariffSetup, TouDetails } from './screens/bill.tsx';
import { Calculator } from './screens/calculator.tsx';
import { HomeForm, Homes, JoinHome, Members, extractInviteToken } from './screens/homes.tsx';
import { Insights } from './screens/insights.tsx';
import { Legal } from './screens/legal.tsx';
import { Main } from './screens/main.tsx';
import { MeterHistory, MeterReading } from './screens/meter.tsx';
import { DeleteAccount, EditProfile, Help, PrivacySettings, Profile, Settings } from './screens/profile.tsx';
import { Setup } from './screens/setup.tsx';
import { Migrate, SyncStatus } from './screens/sync.tsx';
import { Goal, Tips, WhatIf } from './screens/tips.tsx';
import { tr } from './i18n.ts';

/** Routes reachable without an account or guest session. */
const PUBLIC = /^\/(welcome|login(\/phone)?|signup|verify|forgot|reset-sent|account-deleted|legal\/[a-z]+|join)$/;
/** Sign-in routes a signed-in user has no business on. */
const AUTH_ONLY = /^\/(welcome|login(\/phone)?|signup|verify|forgot|reset-sent)$/;
const PENDING_INVITE = 'nw.pendingInvite';

function Guard({ children }: { children: ReactNode }) {
  const app = useApp();
  const loc = useLocation();
  const p = loc.pathname;
  if (app.mode === 'loading')
    return (
      <main className="screen auth" style={{ justifyContent: 'center', alignItems: 'center' }}>
        <Brand size={28} />
        <Loading label={tr('กำลังเปิดแอป')} />
      </main>
    );
  if (app.mode === 'welcome' && !PUBLIC.test(p)) return <Navigate to="/welcome" replace />;
  if (app.mode === 'user' && AUTH_ONLY.test(p)) return <Navigate to="/" replace />;
  if (app.mode === 'guest' && p === '/welcome') return <Navigate to="/" replace />;
  return <>{children}</>;
}

/** Offline popup (once per app session), offline pill and reconnect report. */
function ConnectivityLayer() {
  const app = useApp();
  const toast = useToast();
  const online = app.conn.state.online;
  const [popup, setPopup] = useState(false);
  const shown = useRef(false);
  const lastReport = useRef<string | null>(null);
  const wasOffline = useRef(false);

  useEffect(() => {
    if (!online && app.mode !== 'loading') {
      wasOffline.current = true;
      if (!shown.current) {
        shown.current = true;
        setPopup(true);
      }
    }
    if (online) setPopup(false);
  }, [online, app.mode]);

  useEffect(() => {
    const r = app.reconnectReport;
    if (!r || r.at === lastReport.current || !wasOffline.current) return;
    lastReport.current = r.at;
    wasOffline.current = false;
    if (!r.ok) toast(tr('กลับมาออนไลน์แล้ว แต่ {0}', r.message), 'error');
    else if (app.mode === 'user') {
      const issues = app.userDb?.openIssues().length ?? 0;
      toast(issues ? tr('กลับมาออนไลน์แล้ว ซิงก์เรียบร้อย มี {0} รายการให้ตรวจสอบ', issues) : tr('กลับมาออนไลน์แล้ว ซิงก์ข้อมูลเรียบร้อย'), 'ok');
    } else toast(tr('กลับมาออนไลน์แล้ว อัปเดตข้อมูลอัตราค่าไฟแล้ว'), 'ok');
  }, [app.reconnectReport, app, toast]);

  const pending = app.userDb?.pendingCount() ?? 0;
  const cached = app.ref.state.cached;
  return (
    <>
      {!online && app.mode !== 'loading' && app.mode !== 'welcome' && (
        <div className="offline-pill" role="status" aria-live="polite">
          <Icon name="cloudOff" size={14} />
          {app.mode === 'user' ? (pending ? tr('ออฟไลน์ · รอซิงก์ {0}', pending) : tr('ออฟไลน์ · บันทึกในเครื่อง')) : tr('ออฟไลน์')}
        </div>
      )}
      {popup && (
        <Dialog
          title={tr('ไม่มีการเชื่อมต่ออินเทอร์เน็ต')}
          icon="cloudOff"
          onClose={() => setPopup(false)}
          actions={<Button onClick={() => setPopup(false)} autoFocus>{tr('เข้าใจแล้ว')}</Button>}
        >
          {app.mode === 'user' ? (
            <>{tr('ใช้แอปต่อได้ตามปกติ การแก้ไขจะบันทึกในเครื่องและซิงก์ขึ้นบัญชีให้อัตโนมัติเมื่อเชื่อมต่อได้ การเข้าสู่ระบบ เชิญสมาชิก และแก้ไขโปรไฟล์ต้องใช้อินเทอร์เน็ต')}</>
          ) : app.mode === 'guest' ? (
            cached ? (
              <>{tr('ใช้แอปต่อได้ด้วยอัตราค่าไฟที่ดาวน์โหลดไว้ ซึ่งอาจไม่ใช่อัตราล่าสุด ข้อมูลของคุณบันทึกในเครื่องตามปกติ')}</>
            ) : (
              <>{tr('ยังไม่มีข้อมูลอัตราค่าไฟในเครื่อง จึงคำนวณค่าไฟไม่ได้จนกว่าจะเชื่อมต่ออินเทอร์เน็ต บันทึกเครื่องใช้ไฟฟ้าและเลขมิเตอร์ได้ตามปกติ')}</>
            )
          ) : (
            <>{tr('ต้องเชื่อมต่ออินเทอร์เน็ตเพื่อเข้าสู่ระบบหรือสมัครสมาชิก ใช้งานแบบผู้เยี่ยมชมได้เมื่อดาวน์โหลดอัตราค่าไฟแล้ว')}</>
          )}
          <p className="tiny muted" style={{ marginTop: 8 }}>{tr('จะไม่แสดงข้อความนี้ซ้ำ ดูสถานะได้จากแถบด้านบน')}</p>
        </Dialog>
      )}
    </>
  );
}

/** Native hooks: deep links, back button, resume, notifications, status bar. */
function NativeBridge() {
  const app = useApp();
  const nav = useNavigate();
  const loc = useLocation();
  const toast = useToast();
  const locRef = useRef(loc.pathname);
  locRef.current = loc.pathname;

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    void StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
    if (Capacitor.getPlatform() === 'android') void StatusBar.setBackgroundColor({ color: '#03292A' }).catch(() => undefined);
    const subs = [
      CapApp.addListener('appUrlOpen', ({ url }) => {
        const token = extractInviteToken(url);
        if (/invite/.test(url) && token) nav(`/join?token=${encodeURIComponent(token)}`);
        else toast(tr('เปิดลิงก์นี้ในแอปไม่ได้'), 'error');
      }),
      CapApp.addListener('backButton', () => {
        // Close the top-most sheet/dialog first (they all handle Escape).
        const dlg = document.querySelector('[role="dialog"], [role="alertdialog"]');
        if (dlg) {
          dlg.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return;
        }
        if (['/', '/welcome'].includes(locRef.current)) void CapApp.minimizeApp();
        else nav(-1);
      }),
      CapApp.addListener('resume', () => app.onResume()),
      LocalNotifications.addListener('localNotificationActionPerformed', async (e) => {
        const extra = e.notification.extra as { route?: string; homeId?: string } | undefined;
        if (extra?.homeId && app.db.home(extra.homeId)) await app.db.setMeta({ currentHomeId: extra.homeId });
        if (extra?.route) nav(extra.route);
      }),
    ];
    return () => {
      for (const s of subs) void s.then((h) => h.remove());
    };
  }, [app, nav, toast]);

  // Keep scheduled meter-reading reminders in step with the data.
  const rev = app.db.rev;
  useEffect(() => {
    const t = setTimeout(() => void syncReminders(app.db), 1_000);
    return () => clearTimeout(t);
  }, [app.db, rev]);

  // Session expired → sign-in screen (local data is kept).
  useEffect(() => {
    if (app.sessionExpired && app.mode !== 'user' && !AUTH_ONLY.test(loc.pathname)) nav('/login', { replace: true });
  }, [app.sessionExpired, app.mode, loc.pathname, nav]);

  // An invite opened before signing in continues after sign-in.
  useEffect(() => {
    if (app.mode !== 'user') return;
    const token = sessionStorage.getItem(PENDING_INVITE);
    if (token && !['/migrate', '/join', '/setup'].includes(loc.pathname)) {
      sessionStorage.removeItem(PENDING_INVITE);
      nav(`/join?token=${encodeURIComponent(token)}`);
    }
  }, [app.mode, loc.pathname, nav]);

  return null;
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export function AppRoutes() {
  return (
    <Guard>
      <Routes>
        <Route path="/welcome" element={<Welcome />} />
        <Route path="/login" element={<Login by="email" />} />
        <Route path="/login/phone" element={<Login by="phone" />} />
        <Route path="/signup" element={<SignUp />} />
        <Route path="/verify" element={<VerifyEmail />} />
        <Route path="/forgot" element={<ForgotPassword />} />
        <Route path="/reset-sent" element={<ResetSent />} />
        <Route path="/account-deleted" element={<AccountDeleted />} />
        <Route path="/legal/:doc" element={<Legal />} />
        <Route path="/join" element={<JoinHome />} />

        <Route path="/" element={<Main />} />
        <Route path="/setup/:step?" element={<Setup />} />
        <Route path="/migrate" element={<Migrate />} />
        <Route path="/sync" element={<SyncStatus />} />
        <Route path="/bill" element={<BillBreakdown />} />
        <Route path="/bill/new" element={<BillEntry />} />
        <Route path="/tariff" element={<TariffSetup />} />
        <Route path="/tou" element={<TouDetails />} />
        <Route path="/appliances" element={<Appliances />} />
        <Route path="/appliances/add" element={<AddAppliance />} />
        <Route path="/appliances/new/:kind" element={<ApplianceForm />} />
        <Route path="/appliances/:id" element={<ApplianceForm />} />
        <Route path="/rooms" element={<Rooms />} />
        <Route path="/calc" element={<Calculator />} />
        <Route path="/meter" element={<MeterReading />} />
        <Route path="/meter/history" element={<MeterHistory />} />
        <Route path="/insights" element={<Insights />} />
        <Route path="/tips" element={<Tips />} />
        <Route path="/whatif/:id?" element={<WhatIf />} />
        <Route path="/goal" element={<Goal />} />
        <Route path="/alerts" element={<Alerts />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/profile/edit" element={<EditProfileGate />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/privacy-settings" element={<PrivacySettings />} />
        <Route path="/delete-account" element={<DeleteAccount />} />
        <Route path="/help" element={<Help />} />
        <Route path="/homes" element={<Homes />} />
        <Route path="/homes/new" element={<HomeForm />} />
        <Route path="/homes/:id" element={<HomeForm />} />
        <Route path="/homes/:id/members" element={<Members />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Guard>
  );
}

function EditProfileGate() {
  const app = useApp();
  return app.isGuest ? <Navigate to="/profile" replace /> : <EditProfile />;
}

export function App({ model }: { model: AppModel }) {
  useEffect(() => {
    let done = false;
    model
      .init()
      .catch((e) => console.error('init failed', e))
      .finally(() => {
        done = true;
        if (Capacitor.isNativePlatform()) void SplashScreen.hide().catch(() => undefined);
      });
    return () => {
      if (done) model.dispose();
    };
  }, [model]);
  return (
    <AppProvider model={model}>
      <BrowserRouter>
        <ScrollToTop />
        <NativeBridge />
        <ConnectivityLayer />
        <AppRoutes />
      </BrowserRouter>
    </AppProvider>
  );
}
