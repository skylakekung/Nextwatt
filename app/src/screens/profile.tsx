/** Profile (account + guest), edit profile, settings, privacy, delete account, help. */
import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { HOME_TYPE_TH, PASSWORD_MIN, email as emailSchema, normalizeThaiPhone, password as passwordSchema } from '@nextwatt/shared';
import { UnsyncedChangesError } from '../data/app-model.ts';
import { ApiError, errorMessage } from '../lib/api.ts';
import { APP_VERSION, exportJsonFile, platformName, resizeImage } from '../lib/device.ts';
import { baht, monthLong, relative } from '../format.ts';
import { useAction, useApp, useCurrentHome, useToast } from '../state.tsx';
import { OnlineOnlyHint, SyncChip, TabBar, planLabel } from '../ui/common.tsx';
import { Banner, Button, ConfirmDialog, Dialog, ListRow, PasswordInput, Screen, SettingSwitch, Sheet, TextInput, TopBar } from '../ui/kit.tsx';
import { Icon } from '../ui/icons.tsx';
import { OtpInput } from './auth.tsx';

export function Avatar({ src, size = 72 }: { src: string | null; size?: number }) {
  return (
    <div className="avatar" aria-hidden style={{ width: size, height: size, flex: `0 0 ${size}px` }}>
      {src ? <img src={src} alt="" /> : <Icon name="person" size={size * 0.5} />}
    </div>
  );
}

export function Profile() {
  const app = useApp();
  const hv = useCurrentHome();
  const nav = useNavigate();
  const toast = useToast();
  const [confirm, setConfirm] = useState<null | 'logout' | 'unsynced'>(null);
  const [busy, setBusy] = useState(false);
  if (app.isGuest) return <ProfileGuest />;
  const u = app.user!;
  const doLogout = async (discard: boolean) => {
    setBusy(true);
    try {
      await app.logout({ discardUnsynced: discard });
      nav('/welcome', { replace: true });
    } catch (e) {
      if (e instanceof UnsyncedChangesError) setConfirm('unsynced');
      else toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen tabs>
      <header className="between" style={{ minHeight: 44 }}>
        <h1 className="page-title">โปรไฟล์</h1>
        <SyncChip />
      </header>
      <section aria-label="ข้อมูลผู้ใช้" className="row" style={{ gap: 16 }}>
        <Avatar src={u.avatar} />
        <div className="grow stack tight" style={{ gap: 2, minWidth: 0 }}>
          <span className="truncate" style={{ fontSize: 20, fontWeight: 600 }}>{u.name}</span>
          <span className="truncate tiny muted" title={u.email}>{u.email}</span>
        </div>
        <Link to="/profile/edit" className="icon-btn round plain" aria-label="แก้ไขโปรไฟล์"><Icon name="edit" size={20} /></Link>
      </section>
      {hv && (
        <section aria-label="สรุปบ้าน" className="card compact" style={{ flexDirection: 'row' }}>
          <div className="stat"><span className="label">ที่อยู่อาศัย</span><span style={{ fontSize: 15, fontWeight: 500 }}>{HOME_TYPE_TH[hv.home.data.type]}</span></div>
          <div className="vsep" style={{ margin: '0 20px' }} aria-hidden />
          <div className="stat"><span className="label">เป้าหมายค่าไฟ</span><span style={{ fontSize: 15, fontWeight: 500 }}>{hv.home.data.target ? `${baht(hv.home.data.target)}/รอบ` : 'ยังไม่ตั้ง'}</span></div>
        </section>
      )}
      <nav className="card list" aria-label="เมนูโปรไฟล์">
        <ListRow icon="home" title="บ้านของฉัน" to="/homes" />
        <ListRow icon="flag" title="เป้าหมายค่าไฟ" to="/goal" />
        <ListRow icon="bell" title="การแจ้งเตือน" to="/alerts" />
        <ListRow icon="shield" title="ความเป็นส่วนตัว" to="/privacy-settings" />
        <ListRow icon="help" title="ช่วยเหลือ" to="/help" />
        <ListRow icon="settings" title="ตั้งค่า" to="/settings" />
      </nav>
      <Button kind="ghost" icon="logout" busy={busy} onClick={() => setConfirm('logout')}>ออกจากระบบ</Button>
      {confirm === 'logout' && (
        <ConfirmDialog title="ออกจากระบบ?" body="ข้อมูลในบัญชีปลอดภัยบนเซิร์ฟเวอร์ และจะถูกลบออกจากเครื่องนี้ เข้าสู่ระบบอีกครั้งเพื่อโหลดกลับมา" confirmLabel="ออกจากระบบ" danger={false} busy={busy} onCancel={() => setConfirm(null)} onConfirm={() => void doLogout(false)} />
      )}
      {confirm === 'unsynced' && (
        <ConfirmDialog
          title="ยังมีข้อมูลที่ไม่ได้ซิงก์"
          body={`มีการแก้ไข ${app.userDb?.pendingCount() ?? 0} รายการที่ยังไม่ถึงเซิร์ฟเวอร์ ถ้าออกจากระบบตอนนี้การแก้ไขเหล่านี้จะหายถาวร ลองเชื่อมต่ออินเทอร์เน็ตแล้วรอให้ซิงก์เสร็จก่อน`}
          confirmLabel="ออกจากระบบและทิ้งการแก้ไข"
          busy={busy}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void doLogout(true)}
        />
      )}
      <TabBar />
    </Screen>
  );
}

export function ProfileGuest() {
  const app = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  return (
    <Screen tabs>
      <header style={{ minHeight: 44, display: 'flex', alignItems: 'center' }}><h1 className="page-title">โปรไฟล์</h1></header>
      <section className="row" style={{ gap: 16 }} aria-label="ผู้เยี่ยมชม">
        <Avatar src={null} />
        <div className="grow stack tight" style={{ gap: 2 }}>
          <span style={{ fontSize: 20, fontWeight: 600 }}>ผู้เยี่ยมชม</span>
          <span className="small muted">ยังไม่มีบัญชี ข้อมูลอยู่ในเครื่องนี้เท่านั้น</span>
        </div>
      </section>
      <section className="card gold" aria-labelledby="why">
        <h2 id="why" className="section-title">สมัครสมาชิกเพื่อเก็บข้อมูลให้ปลอดภัย</h2>
        <ul className="stack tight small" style={{ listStyle: 'none', padding: 0, margin: 0, gap: 10 }}>
          <li className="row"><Icon name="cloudDone" size={20} color="var(--accent)" />สำรองข้อมูล ไม่หายเมื่อเปลี่ยนเครื่อง</li>
          <li className="row"><Icon name="sync" size={20} color="var(--accent)" />ใช้ได้หลายเครื่อง ข้อมูลตรงกันทุกเครื่อง</li>
          <li className="row"><Icon name="people" size={20} color="var(--accent)" />แชร์บ้านกับคนในครอบครัว</li>
        </ul>
        <Button onClick={() => nav('/signup')}>สมัครสมาชิก</Button>
        <p className="center small sub">มีบัญชีแล้ว? <Link to="/login">เข้าสู่ระบบ</Link></p>
        <p className="hint center">ข้อมูลในเครื่องจะย้ายเข้าบัญชีหลังเข้าสู่ระบบ</p>
      </section>
      <nav className="card list" aria-label="เมนูโปรไฟล์">
        <ListRow icon="home" title="บ้านของฉัน" to="/homes" />
        <ListRow icon="flag" title="เป้าหมายค่าไฟ" to="/goal" />
        <ListRow icon="bell" title="การแจ้งเตือน" to="/alerts" />
        <ListRow icon="help" title="ช่วยเหลือ" to="/help" />
        <ListRow icon="settings" title="ตั้งค่า" to="/settings" />
      </nav>
      <Button kind="danger-outline" icon="delete" onClick={() => setConfirm(true)}>ลบข้อมูลทั้งหมดในเครื่องนี้</Button>
      {confirm && (
        <ConfirmDialog
          title="ลบข้อมูลทั้งหมดในเครื่องนี้?"
          body="บ้าน เครื่องใช้ไฟฟ้า เลขมิเตอร์ และบิลทั้งหมดในโหมดผู้เยี่ยมชมจะถูกลบถาวร กู้คืนไม่ได้ ถ้าต้องการเก็บไว้ สำรองข้อมูลเป็นไฟล์ได้ที่ ตั้งค่า › สำรองข้อมูล"
          confirmLabel="ลบข้อมูลถาวร"
          onCancel={() => setConfirm(false)}
          onConfirm={async () => {
            await app.wipeGuest();
            toast('ลบข้อมูลในเครื่องแล้ว', 'ok');
            nav('/welcome', { replace: true });
          }}
        />
      )}
      <TabBar />
    </Screen>
  );
}

export function EditProfile() {
  const app = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const u = app.user!;
  const [name, setName] = useState(u.name);
  const [avatar, setAvatar] = useState<string | null>(u.avatar);
  const [email, setEmail] = useState(u.email);
  const [phone, setPhone] = useState(u.phone ? `0${u.phone.slice(3)}` : '');
  const [errs, setErrs] = useState<Record<string, string | undefined>>({});
  const [modal, setModal] = useState<null | 'password' | 'discard' | 'phone' | 'email'>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const phoneNorm = phone.trim() ? normalizeThaiPhone(phone) : null;
  const dirty = name.trim() !== u.name || avatar !== u.avatar || email.trim().toLowerCase() !== u.email || phoneNorm !== u.phone;
  const online = app.conn.state.online;

  const save = async () => {
    const e: Record<string, string | undefined> = {};
    if (!name.trim()) e.name = 'กรุณาใส่ชื่อ';
    const em = emailSchema.safeParse(email);
    if (!em.success) e.email = 'อีเมลไม่ถูกต้อง';
    if (phone.trim() && !phoneNorm) e.phone = 'เบอร์โทรศัพท์ไม่ถูกต้อง';
    setErrs(e);
    if (Object.values(e).some(Boolean)) return;
    setBusy(true);
    try {
      if (name.trim() !== u.name || avatar !== u.avatar) await app.updateProfile({ name: name.trim(), ...(avatar !== u.avatar ? { avatar } : {}) });
      if (phoneNorm !== u.phone) {
        setModal('phone');
        return;
      }
      if (em.data !== u.email) {
        await app.requestEmailChange(em.data!);
        setModal('email');
        return;
      }
      toast('บันทึกโปรไฟล์แล้ว', 'ok');
      nav('/profile', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_IN_USE') setErrs({ email: err.message });
      else toast(errorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <TopBar title="แก้ไขโปรไฟล์" onBack={() => (dirty ? setModal('discard') : nav('/profile'))} />
      {!online && <Banner kind="warn" icon="cloudOff">ต้องเชื่อมต่ออินเทอร์เน็ตเพื่อแก้ไขโปรไฟล์</Banner>}
      <div className="stack" style={{ alignItems: 'center', gap: 8 }}>
        <button type="button" aria-label="เปลี่ยนรูปโปรไฟล์" onClick={() => fileRef.current?.click()} style={{ border: 0, background: 'transparent', padding: 0, borderRadius: 48 }}>
          <Avatar src={avatar} size={96} />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              setAvatar(await resizeImage(f));
            } catch (err) {
              toast(errorMessage(err) === 'เกิดข้อผิดพลาดที่ไม่คาดคิด ลองอีกครั้ง' ? (err as Error).message : errorMessage(err), 'error');
            }
          }}
        />
        <span className="small muted">แตะเพื่อเปลี่ยนรูป</span>
        {avatar && <button type="button" className="text-btn" onClick={() => setAvatar(null)}>ลบรูป</button>}
      </div>
      <TextInput label="ชื่อ" value={name} onChange={setName} error={errs.name} maxLength={60} autoComplete="name" />
      <TextInput label="อีเมล" type="email" inputMode="email" value={email} onChange={setEmail} error={errs.email} hint="ถ้าเปลี่ยน เราจะส่งรหัสยืนยันไปที่อีเมลใหม่ อีเมลเดิมใช้ได้จนกว่าจะยืนยัน" />
      {app.pendingEmail && <Banner kind="warn" action={<button type="button" className="text-btn" onClick={() => setModal('email')}>ใส่รหัสยืนยัน</button>}>รอยืนยันอีเมลใหม่ {app.pendingEmail}</Banner>}
      <TextInput label="เบอร์โทรศัพท์ (ไม่บังคับ)" type="tel" inputMode="tel" prefix="+66" placeholder="08X XXX XXXX" value={phone} onChange={setPhone} error={errs.phone} hint="ใช้เข้าสู่ระบบแทนอีเมลได้ ต้องใส่รหัสผ่านปัจจุบันก่อนบันทึกเบอร์ใหม่" />
      <button type="button" className="link-card" onClick={() => setModal('password')}>
        <Icon name="lock" size={20} color="var(--accent)" />
        <span className="grow">เปลี่ยนรหัสผ่าน</span>
        <Icon name="chevronRight" size={20} color="#C4D6D2" />
      </button>
      <Button onClick={() => void save()} busy={busy} disabled={!dirty || !online}>บันทึก</Button>
      {modal === 'password' && <ChangePasswordSheet onClose={() => setModal(null)} />}
      {modal === 'phone' && (
        <ConfirmPasswordSheet
          title="ยืนยันการเปลี่ยนเบอร์โทร"
          onClose={() => setModal(null)}
          onConfirm={async (pw) => {
            await app.changePhone(phoneNorm, pw);
            const em = emailSchema.parse(email);
            if (em !== u.email) {
              await app.requestEmailChange(em);
              setModal('email');
            } else {
              toast('บันทึกโปรไฟล์แล้ว', 'ok');
              nav('/profile', { replace: true });
            }
          }}
        />
      )}
      {modal === 'email' && (
        <ConfirmEmailSheet
          email={app.pendingEmail ?? email}
          onClose={() => setModal(null)}
          onDone={() => {
            toast('เปลี่ยนอีเมลแล้ว', 'ok');
            nav('/profile', { replace: true });
          }}
        />
      )}
      {modal === 'discard' && (
        <Dialog
          title="ทิ้งการแก้ไข?"
          icon="warning"
          onClose={() => setModal(null)}
          actions={
            <>
              <Button onClick={() => setModal(null)} autoFocus>แก้ไขต่อ</Button>
              <Button kind="danger-outline" onClick={() => nav('/profile')}>ทิ้งการแก้ไข</Button>
            </>
          }
        >
          สิ่งที่แก้ไว้ยังไม่ได้บันทึก ถ้าออกตอนนี้จะหายไป
        </Dialog>
      )}
    </Screen>
  );
}

function ChangePasswordSheet({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const toast = useToast();
  const [cur, setCur] = useState('');
  const [nw, setNw] = useState('');
  const [cf, setCf] = useState('');
  const [errs, setErrs] = useState<Record<string, string | undefined>>({});
  const act = useAction(async () => {
    const e: Record<string, string | undefined> = {};
    if (!cur) e.cur = 'กรุณาใส่รหัสผ่านปัจจุบัน';
    const p = passwordSchema.safeParse(nw);
    if (!p.success) e.nw = p.error.issues[0].message;
    if (nw !== cf) e.cf = 'รหัสผ่านไม่ตรงกัน';
    setErrs(e);
    if (Object.values(e).some(Boolean)) return;
    try {
      await app.changePassword(cur, nw);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'WRONG_PASSWORD') {
        setErrs({ cur: err.message });
        return;
      }
      throw err;
    }
    toast('เปลี่ยนรหัสผ่านแล้ว อุปกรณ์อื่นจะต้องเข้าสู่ระบบใหม่', 'ok');
    onClose();
  });
  return (
    <Sheet title="เปลี่ยนรหัสผ่าน" onClose={onClose} closeLabel="ยกเลิก">
      <PasswordInput label="รหัสผ่านปัจจุบัน" value={cur} onChange={setCur} error={errs.cur} autoComplete="current-password" autoFocus />
      <PasswordInput label="รหัสผ่านใหม่" value={nw} onChange={setNw} error={errs.nw} hint={`อย่างน้อย ${PASSWORD_MIN} ตัวอักษร`} autoComplete="new-password" />
      <PasswordInput label="ยืนยันรหัสผ่านใหม่" value={cf} onChange={setCf} error={errs.cf} autoComplete="new-password" />
      {act.error ? <Banner kind="error">{errorMessage(act.error)}</Banner> : null}
      <OnlineOnlyHint />
      <div className="row">
        <Button kind="ghost" onClick={onClose}>ยกเลิก</Button>
        <Button onClick={() => void act.run()} busy={act.busy} disabled={!app.conn.state.online}>เปลี่ยนรหัสผ่าน</Button>
      </div>
    </Sheet>
  );
}

function ConfirmPasswordSheet({ title, onClose, onConfirm }: { title: string; onClose: () => void; onConfirm: (pw: string) => Promise<void> }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string>();
  const act = useAction(async () => {
    if (!pw) return setErr('กรุณาใส่รหัสผ่าน');
    try {
      await onConfirm(pw);
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'WRONG_PASSWORD' || e.code === 'PHONE_IN_USE' || e.status === 409)) return setErr(e.message);
      throw e;
    }
  });
  return (
    <Sheet title={title} onClose={onClose} closeLabel="ยกเลิก">
      <PasswordInput label="รหัสผ่านปัจจุบัน" value={pw} onChange={setPw} error={err} autoComplete="current-password" autoFocus onEnter={() => void act.run()} />
      {act.error ? <Banner kind="error">{errorMessage(act.error)}</Banner> : null}
      <Button onClick={() => void act.run()} busy={act.busy}>ยืนยัน</Button>
    </Sheet>
  );
}

function ConfirmEmailSheet({ email, onClose, onDone }: { email: string; onClose: () => void; onDone: () => void }) {
  const app = useApp();
  const [code, setCode] = useState('');
  const act = useAction(async (c: string) => {
    await app.confirmEmailChange(c);
    onDone();
  });
  return (
    <Sheet title="ยืนยันอีเมลใหม่" onClose={onClose}>
      <p className="small sub">ใส่รหัส 6 หลักที่เราส่งไปที่ <strong style={{ color: '#fff' }}>{email}</strong> อีเมลเดิมยังใช้ได้จนกว่าจะยืนยัน</p>
      <OtpInput value={code} onChange={setCode} onComplete={(c) => void act.run(c)} />
      {act.error ? <Banner kind="error">{errorMessage(act.error)}</Banner> : null}
      <Button onClick={() => void act.run(code)} busy={act.busy} disabled={code.length !== 6}>ยืนยันอีเมล</Button>
    </Sheet>
  );
}

export function Settings() {
  const app = useApp();
  const hv = useCurrentHome();
  const nav = useNavigate();
  const toast = useToast();
  const [lang, setLang] = useState(false);
  const prefs = app.prefs;
  const setPref = async (k: keyof typeof prefs, v: boolean) => {
    try {
      await app.updateProfile({ prefs: { [k]: v } });
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  const lastBill = hv ? [...hv.inputs.bills].sort((a, b) => (a.data.periodEnd < b.data.periodEnd ? 1 : -1))[0] : undefined;
  const userOffline = !app.isGuest && !app.conn.state.online;
  return (
    <Screen>
      <TopBar back="/profile" title="ตั้งค่า" />
      <section className="stack" aria-labelledby="s-elec">
        <h2 id="s-elec" className="small muted" style={{ fontWeight: 500 }}>ค่าไฟฟ้า</h2>
        <div className="card list">
          <ListRow icon="bolt" title="อัตราค่าไฟ" meta={hv ? planLabel(hv.home.data.provider, hv.home.data.tariffPlan) : undefined} to="/tariff" />
          <ListRow icon="receipt" title="บันทึกบิลค่าไฟ" meta={lastBill ? `ล่าสุด ${monthLong(lastBill.data.periodEnd)}` : 'ยังไม่มีบิล'} to="/bill/new" />
          <ListRow icon="cloudDone" title="ข้อมูลอัตราค่าไฟในเครื่อง" meta={app.ref.state.cached ? `ดึงเมื่อ ${relative(app.ref.state.cached.retrievedAt)}` : 'ยังไม่มี'} to="/tariff" />
        </div>
      </section>
      <section className="stack" aria-labelledby="s-noti">
        <h2 id="s-noti" className="small muted" style={{ fontWeight: 500 }}>การแจ้งเตือน</h2>
        <div className="card list">
          <SettingSwitch title="เตือนเมื่อค่าไฟใกล้เกินเป้า" checked={prefs.notifyNearTarget} onChange={(v) => void setPref('notifyNearTarget', v)} disabled={userOffline} />
          <SettingSwitch title="สรุปค่าไฟรายเดือน" checked={prefs.notifyMonthlySummary} onChange={(v) => void setPref('notifyMonthlySummary', v)} disabled={userOffline} />
          <SettingSwitch title="คำแนะนำประหยัดไฟ" checked={prefs.notifyTips} onChange={(v) => void setPref('notifyTips', v)} disabled={userOffline} />
        </div>
        {userOffline && <OnlineOnlyHint>ต้องเชื่อมต่ออินเทอร์เน็ตเพื่อเปลี่ยนการตั้งค่าบัญชี</OnlineOnlyHint>}
        <p className="hint">การเตือนให้จดเลขมิเตอร์ตั้งได้ที่หน้าจดเลขมิเตอร์ของแต่ละบ้าน</p>
      </section>
      <section className="stack" aria-labelledby="s-app">
        <h2 id="s-app" className="small muted" style={{ fontWeight: 500 }}>แอป</h2>
        <div className="card list">
          <ListRow icon="globe" title="ภาษา" value="ไทย" onClick={() => setLang(true)} />
          {app.isGuest ? (
            <ListRow
              icon="download"
              title="สำรองข้อมูลเป็นไฟล์"
              meta="บันทึกข้อมูลในเครื่องเป็นไฟล์ JSON"
              onClick={async () => {
                try {
                  await exportJsonFile(`nextwatt-backup-${new Date().toISOString().slice(0, 10)}.json`, {
                    app: 'NEXTWATT', version: APP_VERSION, exportedAt: new Date().toISOString(),
                    homes: app.guest.homes().map((h) => ({ id: h.id, data: h.data, records: (app.guest.recs.get(h.id) ?? []).map((r) => ({ id: r.id, entity: r.entity, data: r.data })) })),
                  });
                  toast('สร้างไฟล์สำรองแล้ว', 'ok');
                } catch (e) {
                  toast(`สำรองไม่สำเร็จ: ${(e as Error).message}`, 'error');
                }
              }}
            />
          ) : (
            <ListRow icon="cloudUp" title="สำรองข้อมูล" meta={`ซิงก์กับบัญชีอัตโนมัติ · ล่าสุด ${relative(app.sync?.status.lastSyncAt)}`} to="/sync" />
          )}
          {!app.isGuest && <ListRow icon="delete" title="ลบบัญชี" to="/delete-account" danger />}
          <ListRow icon="doc" title="ข้อกำหนดการใช้งาน" to="/legal/terms" />
          <ListRow icon="shield" title="ความเป็นส่วนตัวและคุกกี้" to="/legal/privacy" />
        </div>
      </section>
      <p className="hint center">NEXTWATT เวอร์ชัน {APP_VERSION} ({platformName()})</p>
      {lang && (
        <Sheet title="ภาษา" onClose={() => setLang(false)}>
          <div role="radiogroup" aria-label="ภาษา">
            <button type="button" role="radio" aria-checked className="radio-row" onClick={() => setLang(false)}>
              <span className="grow">ไทย</span>
              <Icon name="check" color="var(--accent)" />
            </button>
            <button type="button" role="radio" aria-checked={false} className="radio-row" disabled style={{ opacity: 0.5 }}>
              <span className="grow">English</span>
              <span className="tiny muted">เร็ว ๆ นี้</span>
            </button>
          </div>
          <p className="hint">เวอร์ชันนี้รองรับภาษาไทยเท่านั้น</p>
        </Sheet>
      )}
    </Screen>
  );
}

export function PrivacySettings() {
  const app = useApp();
  const toast = useToast();
  const hv = useCurrentHome();
  const [confirmExport, setConfirmExport] = useState(false);
  const exp = useAction(async () => {
    const r = await app.exportData();
    toast(`ส่งสำเนาข้อมูลไปที่ ${r.email} แล้ว`, 'ok');
    setConfirmExport(false);
  });
  if (app.isGuest) return <Settings />;
  const prefs = app.prefs;
  const online = app.conn.state.online;
  const setPref = async (k: 'consentAnalytics' | 'consentMarketing', v: boolean) => {
    try {
      await app.updateProfile({ prefs: { [k]: v } });
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  return (
    <Screen>
      <TopBar back="/profile" title="ความเป็นส่วนตัว" />
      <section className="stack" aria-labelledby="p-consent">
        <h2 id="p-consent" className="small muted" style={{ fontWeight: 500 }}>ความยินยอม เปลี่ยนได้ทุกเมื่อ</h2>
        <div className="card list">
          <SettingSwitch title="ข้อมูลการใช้งานแอป" desc="ช่วยเราปรับปรุงแอป ไม่รวมข้อมูลค่าไฟ" checked={prefs.consentAnalytics} onChange={(v) => void setPref('consentAnalytics', v)} disabled={!online} />
          <SettingSwitch title="ข่าวสารและโปรโมชัน" desc="ทางอีเมลหรือการแจ้งเตือน" checked={prefs.consentMarketing} onChange={(v) => void setPref('consentMarketing', v)} disabled={!online} />
        </div>
        <p className="hint">เวอร์ชันนี้ยังไม่เก็บข้อมูลการใช้งานและไม่ส่งข่าวสาร ค่าที่เลือกจะถูกบันทึกไว้ใช้เมื่อเปิดบริการเหล่านั้น</p>
      </section>
      <section className="stack" aria-labelledby="p-data">
        <h2 id="p-data" className="small muted" style={{ fontWeight: 500 }}>ข้อมูลของคุณ</h2>
        <div className="card list">
          <ListRow icon="download" title="ขอสำเนาข้อมูลของฉัน" meta={`ส่งไฟล์ไปที่ ${app.user?.email} ทันที`} onClick={() => setConfirmExport(true)} />
          <ListRow icon="people" title="ใครเห็นข้อมูลบ้านของฉัน" meta="สมาชิกในแต่ละบ้าน" to={hv ? `/homes/${hv.home.id}/members` : '/homes'} />
        </div>
        <OnlineOnlyHint />
      </section>
      <section className="stack" aria-labelledby="p-docs">
        <h2 id="p-docs" className="small muted" style={{ fontWeight: 500 }}>เอกสาร</h2>
        <div className="card list">
          <ListRow icon="shield" title="นโยบายความเป็นส่วนตัวและคุกกี้" to="/legal/privacy" />
          <ListRow icon="doc" title="ข้อกำหนดการใช้งาน" to="/legal/terms" />
          <ListRow icon="delete" title="ลบบัญชีและข้อมูลทั้งหมด" to="/delete-account" danger />
        </div>
      </section>
      {confirmExport && (
        <ConfirmDialog title="ส่งสำเนาข้อมูล?" body={`เราจะส่งไฟล์ข้อมูลบัญชีและบ้านทั้งหมดของคุณ (JSON) ไปที่ ${app.user?.email}`} confirmLabel="ส่งสำเนาข้อมูล" danger={false} busy={exp.busy} error={exp.error ? errorMessage(exp.error) : null} onCancel={() => setConfirmExport(false)} onConfirm={() => void exp.run()} />
      )}
    </Screen>
  );
}

export function DeleteAccount() {
  const app = useApp();
  const nav = useNavigate();
  const [pw, setPw] = useState('');
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState<string>();
  const owned = app.db.homes().filter((h) => h.role === 'owner');
  const act = useAction(async () => {
    if (!pw) return setErr('กรุณาใส่รหัสผ่าน');
    try {
      await app.deleteAccount(pw);
      nav('/account-deleted', { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'WRONG_PASSWORD') return setErr(e.message);
      throw e;
    }
  });
  if (app.isGuest) return <Banner>ยังไม่มีบัญชี</Banner>;
  return (
    <Screen>
      <TopBar back title="ลบบัญชี" />
      <Banner kind="error">ลบแล้วกู้คืนไม่ได้ ข้อมูลทั้งหมดในบัญชีจะหายไปถาวร</Banner>
      <section className="card" aria-labelledby="what">
        <h2 id="what" className="section-title">สิ่งที่จะถูกลบ</h2>
        <ul className="stack tight small sub" style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6 }}>
          <li>ชื่อ อีเมล และเบอร์โทรศัพท์ (ถ้าให้ไว้)</li>
          <li>บ้านที่คุณเป็นเจ้าของ{owned.length ? ` (${owned.map((h) => h.data.name).join(', ')})` : ''} พร้อมเครื่องใช้ไฟฟ้า เลขมิเตอร์ และบิลทั้งหมด — สมาชิกคนอื่นจะเข้าบ้านเหล่านี้ไม่ได้อีก</li>
          <li>เป้าหมายค่าไฟและการตั้งค่าการแจ้งเตือน</li>
          <li>ข้อมูลในบ้านของคนอื่นที่คุณบันทึกไว้จะยังอยู่ในบ้านนั้น</li>
        </ul>
        <p className="hint">ข้อมูลบางส่วนอาจต้องเก็บไว้ตามกฎหมาย ดูรายละเอียดใน <Link to="/legal/privacy">นโยบายความเป็นส่วนตัว</Link></p>
      </section>
      <PasswordInput label="ใส่รหัสผ่านเพื่อยืนยัน" placeholder="รหัสผ่าน" value={pw} onChange={setPw} error={err} autoComplete="current-password" />
      <label className="check">
        <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
        ฉันเข้าใจว่าลบบัญชีแล้วกู้คืนไม่ได้
      </label>
      {act.error ? <Banner kind="error">{errorMessage(act.error)}</Banner> : null}
      <Button kind="danger" onClick={() => void act.run()} busy={act.busy} disabled={!ok || !pw || !app.conn.state.online}>ลบบัญชีถาวร</Button>
      <OnlineOnlyHint />
      <Link to="/settings" className="btn ghost">ยกเลิก</Link>
    </Screen>
  );
}

const FAQ = [
  { q: 'ทำไมค่าไฟที่คาดการณ์ไม่ตรงกับบิล', a: 'ค่าคาดการณ์มาจากเครื่องใช้ไฟฟ้าและเลขมิเตอร์ที่บันทึกไว้ ถ้ายังไม่ได้เพิ่มบางเครื่องหรือชั่วโมงใช้งานคลาดเคลื่อน ตัวเลขจะต่างกัน บันทึกบิลจริงทุกรอบ แอปจะใช้ปรับค่าประมาณรอบถัดไป' },
  { q: 'อ่านเลขมิเตอร์อย่างไร', a: 'อ่านตัวเลขสีดำจากซ้ายไปขวา ไม่ต้องใส่ตัวเลขหลังจุดทศนิยมหรือในช่องสีแดง มิเตอร์ดิจิทัลให้ใช้ค่าหน่วยรวม (kWh) ถ้าเป็นมิเตอร์ TOU ให้จดทั้งช่อง On-Peak และ Off-Peak' },
  { q: 'ดูกำลังไฟของเครื่องใช้ไฟฟ้าได้ที่ไหน', a: 'ดูจากป้ายข้างหรือหลังเครื่อง มักเขียนว่า W หรือ วัตต์ (บางเครื่องเขียนเป็น kW ให้คูณ 1,000) สำหรับแอร์ให้ดูค่า “กำลังไฟฟ้า” ไม่ใช่ BTU ซึ่งเป็นความสามารถในการทำความเย็น' },
  { q: 'อัตรา TOU ต่างจากอัตราปกติอย่างไร', a: 'อัตราปกติคิดแบบก้าวหน้า ยิ่งใช้มากหน่วยยิ่งแพง ส่วน TOU คิดตามช่วงเวลา ช่วง On-Peak (จันทร์–ศุกร์ 09:00–22:00) แพงกว่า ช่วงอื่นถูกกว่ามาก เหมาะกับบ้านที่ใช้ไฟกลางคืนหรือวันหยุดเป็นหลัก และต้องติดมิเตอร์ TOU' },
  { q: 'ย้ายข้อมูลจากโหมดผู้เยี่ยมชมเข้าบัญชี', a: 'สมัครสมาชิกหรือเข้าสู่ระบบในเครื่องเดิม แอปจะถามว่าจะย้ายข้อมูลในเครื่องเข้าบัญชีหรือไม่ ข้อมูลในเครื่องจะถูกลบหลังเซิร์ฟเวอร์ยืนยันว่าได้รับครบแล้วเท่านั้น ถ้าการย้ายสะดุด ลองใหม่ได้โดยข้อมูลไม่ซ้ำ' },
  { q: 'ใช้แอปตอนไม่มีอินเทอร์เน็ตได้ไหม', a: 'ได้ ข้อมูลบ้าน เครื่องใช้ไฟฟ้า เลขมิเตอร์ และอัตราค่าไฟที่ดาวน์โหลดไว้ใช้ได้ทั้งหมด สมาชิกแก้ไขได้และจะซิงก์ให้อัตโนมัติเมื่อเชื่อมต่อ ส่วนการเข้าสู่ระบบ เชิญสมาชิก และอัปเดตอัตราค่าไฟต้องใช้อินเทอร์เน็ต' },
];

export function Help() {
  const app = useApp();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [form, setForm] = useState<null | 'contact' | 'report'>(null);
  const [msg, setMsg] = useState('');
  const [reply, setReply] = useState('');
  const [errs, setErrs] = useState<Record<string, string | undefined>>({});
  const list = useMemo(() => FAQ.filter((f) => !q.trim() || f.q.includes(q.trim()) || f.a.includes(q.trim())), [q]);
  const send = useAction(async () => {
    const e: Record<string, string | undefined> = {};
    if (msg.trim().length < 5) e.msg = 'เขียนรายละเอียดอย่างน้อย 5 ตัวอักษร';
    if (app.isGuest && !emailSchema.safeParse(reply).success) e.reply = 'ใส่อีเมลสำหรับตอบกลับ';
    setErrs(e);
    if (Object.values(e).some(Boolean)) return;
    await app.api.post('/v1/support', { kind: form, message: msg.trim(), replyEmail: app.isGuest ? reply.trim() : undefined, appVersion: APP_VERSION, platform: platformName() });
    toast('ส่งข้อความแล้ว ทีมงานจะตอบกลับทางอีเมล', 'ok');
    setForm(null);
    setMsg('');
  });
  return (
    <Screen>
      <TopBar back title="ช่วยเหลือ" />
      <div className="input-wrap">
        <span className="affix pre" aria-hidden><Icon name="search" size={18} /></span>
        <input type="search" aria-label="ค้นหาคำถาม" placeholder="ค้นหาคำถาม" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <h2 className="section-title">คำถามที่พบบ่อย</h2>
      <div className="card list faq">
        {list.map((f) => (
          <details key={f.q}>
            <summary><span className="grow">{f.q}</span><Icon name="chevronDown" size={20} color="#C4D6D2" /></summary>
            <p>{f.a}</p>
          </details>
        ))}
        {!list.length && <p className="hint" style={{ padding: '16px 0' }}>ไม่พบคำถามที่ค้นหา ลองติดต่อทีมงาน</p>}
      </div>
      <h2 className="section-title">ยังไม่ได้คำตอบ</h2>
      <div className="card list">
        <ListRow icon="mail" title="ติดต่อทีมงาน" onClick={() => setForm('contact')} />
        <ListRow icon="warning" title="รายงานปัญหา" onClick={() => setForm('report')} />
      </div>
      <p className="hint center">NEXTWATT เวอร์ชัน {APP_VERSION}</p>
      {form && (
        <Sheet title={form === 'report' ? 'รายงานปัญหา' : 'ติดต่อทีมงาน'} onClose={() => setForm(null)}>
          <div className="field">
            <label htmlFor="msg">ข้อความ</label>
            <textarea id="msg" className="input" placeholder={form === 'report' ? 'เกิดอะไรขึ้น อยู่ที่หน้าไหน' : 'สอบถามหรือเสนอแนะได้เลย'} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={4000} aria-invalid={!!errs.msg || undefined} />
            {errs.msg && <p className="field-error" role="alert">{errs.msg}</p>}
          </div>
          {app.isGuest ? (
            <TextInput label="อีเมลสำหรับตอบกลับ" type="email" inputMode="email" value={reply} onChange={setReply} error={errs.reply} />
          ) : (
            <p className="small muted">เราจะตอบกลับทาง {app.user?.email}</p>
          )}
          {send.error ? <Banner kind="error">{errorMessage(send.error)}</Banner> : null}
          <OnlineOnlyHint />
          <Button onClick={() => void send.run()} busy={send.busy} disabled={!app.conn.state.online}>ส่ง</Button>
        </Sheet>
      )}
    </Screen>
  );
}


