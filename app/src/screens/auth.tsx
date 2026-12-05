/** Welcome, sign-in, sign-up, email OTP, password recovery, account deleted. */
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { PASSWORD_MIN, email as emailSchema, normalizeThaiPhone, password as passwordSchema } from '@nextwatt/shared';
import { ApiError, errorMessage } from '../lib/api.ts';
import { useAction, useApp, useToast } from '../state.tsx';
import { Banner, Brand, Button, Dialog, PasswordInput, Screen, TextInput, TopBar } from '../ui/kit.tsx';
import { Icon } from '../ui/icons.tsx';
import { OnlineOnlyHint } from '../ui/common.tsx';
import { tr } from '../i18n.ts';

function AuthFooter({ children }: { children: React.ReactNode }) {
  return (
    <footer className="stack" style={{ marginTop: 'auto', alignItems: 'center', gap: 10, paddingTop: 24 }}>
      <div className="hairline" style={{ width: '100%' }} aria-hidden />
      <p className="sub" style={{ fontSize: 14 }}>{children}</p>
    </footer>
  );
}

export function Welcome() {
  const app = useApp();
  const nav = useNavigate();
  const [guestOpen, setGuestOpen] = useState(false);
  const startGuest = async () => {
    await app.startGuest();
    nav(app.guest.homes().length ? '/' : '/setup', { replace: true });
  };
  return (
    <main
      className="screen"
      style={{
        alignItems: 'center',
        background:
          'radial-gradient(70% 40% at 78% 30%, rgba(122,166,156,0.42) 0%, rgba(122,166,156,0) 70%), radial-gradient(60% 30% at 20% 8%, rgba(112,156,146,0.35) 0%, rgba(112,156,146,0) 70%), linear-gradient(168deg, #3A736B 0%, #2C635C 28%, #134540 50%, #04302C 70%, #032B28 82%, #0A3833 100%)',
        backgroundAttachment: 'fixed',
        padding: '0 32px calc(var(--safe-bottom) + 12px)',
      }}
    >
      <header className="stack" style={{ marginTop: 'max(18vh, 120px)', alignItems: 'center', gap: 10 }}>
        <h1 aria-label="NEXTWATT" className="brand" style={{ fontSize: 34, letterSpacing: '0.12em', marginRight: '-0.12em' }}>
          NE<span style={{ color: '#F2C766' }}>XT</span>WATT
        </h1>
        <p style={{ fontSize: 17 }}>{tr('เรื่องค่าไฟ ทำให้ง่าย')}</p>
      </header>
      <nav className="stack" style={{ width: '100%', marginTop: 56, gap: 14 }} aria-label={tr('เข้าสู่ระบบ')}>
        <Link to="/login" className="btn primary">
          <Icon name="mail" size={20} />
          
          {tr('เข้าสู่ระบบด้วยอีเมล')}
        </Link>
        <Link to="/login/phone" className="btn outline">
          <Icon name="phone" size={20} />
          
          {tr('เข้าสู่ระบบด้วยเบอร์โทร')}
        </Link>
      </nav>
      <p style={{ marginTop: 26, fontSize: 15 }}>
        <Link to="/signup" style={{ display: 'inline-block', padding: '10px 0' }}>
          
          {tr('ยังไม่มีบัญชี? สมัครสมาชิก')}
        </Link>
      </p>
      <div className="stack" style={{ marginTop: 'auto', width: '100%', alignItems: 'center', gap: 0, paddingTop: 32 }}>
        <span style={{ fontSize: 14, color: '#A9BDB9' }}>{tr('หรือ')}</span>
        <button type="button" className="text-btn underline" style={{ color: '#fff' }} aria-haspopup="dialog" onClick={() => setGuestOpen(true)}>
          
          {tr('ใช้งานแบบผู้เยี่ยมชม')}
        </button>
        <div aria-hidden style={{ marginTop: 22, width: 'calc(100% + 4px)', height: 2, background: 'rgba(160,150,98,0.8)' }} />
        <footer className="row" style={{ margin: '14px 0 14px', gap: 14, fontSize: 12 }}>
          <Link to="/legal/terms" style={{ color: '#C0D0CC', padding: '8px 0' }}>{tr('ข้อกำหนดการใช้งาน')}</Link>
          <Link to="/legal/privacy" style={{ color: '#C0D0CC', padding: '8px 0' }}>{tr('ความเป็นส่วนตัวและคุกกี้')}</Link>
        </footer>
      </div>
      {guestOpen && (
        <Dialog
          title={tr('ใช้งานแบบผู้เยี่ยมชม?')}
          icon="person"
          onClose={() => setGuestOpen(false)}
          actions={
            <>
              <Button onClick={startGuest}>{tr('เข้าใจแล้ว ใช้แบบผู้เยี่ยมชม')}</Button>
              <Button kind="ghost" onClick={() => nav('/signup')}>{tr('สมัครสมาชิกแทน')}</Button>
              <button type="button" className="text-btn underline" style={{ alignSelf: 'center' }} autoFocus onClick={() => setGuestOpen(false)}>
                
                {tr('ยกเลิก')}
              </button>
            </>
          }
        >
          <ul className="stack" style={{ listStyle: 'none', margin: 0, padding: 0, gap: 12, lineHeight: 1.55, color: '#fff' }}>
            <li className="row" style={{ alignItems: 'flex-start' }}><Icon name="lock" size={20} color="var(--accent)" /><span>{tr('ไม่ต้องสมัคร ข้อมูลเก็บไว้ในเครื่องนี้เท่านั้น ไม่สำรองหรือซิงก์ไปเครื่องอื่น')}</span></li>
            <li className="row" style={{ alignItems: 'flex-start' }}><Icon name="warning" size={20} color="var(--danger)" /><span>{tr('ถ้าลบแอป ล้างข้อมูลแอป หรือเปลี่ยนเครื่อง')} <strong style={{ fontWeight: 600, color: 'var(--danger)' }}>{tr('ข้อมูลจะหายและกู้คืนไม่ได้')}</strong></span></li>
            <li className="row" style={{ alignItems: 'flex-start' }}><Icon name="globe" size={20} color="var(--accent)" /><span>{tr('ยังใช้อินเทอร์เน็ตเพื่ออัปเดตอัตราค่าไฟและค่า Ft')}</span></li>
            <li className="row" style={{ alignItems: 'flex-start' }}><Icon name="cloudUp" size={20} color="var(--accent)" /><span>{tr('สมัครสมาชิกภายหลังได้ ข้อมูลในเครื่องจะย้ายเข้าบัญชีและเริ่มซิงก์')}</span></li>
          </ul>
        </Dialog>
      )}
    </main>
  );
}

function useAfterAuth() {
  const app = useApp();
  const nav = useNavigate();
  return () => {
    if (app.hasGuestData()) nav('/migrate', { replace: true });
    else nav('/', { replace: true });
  };
}

export function Login({ by }: { by: 'email' | 'phone' }) {
  const app = useApp();
  const nav = useNavigate();
  const loc = useLocation();
  const after = useAfterAuth();
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [errs, setErrs] = useState<{ id?: string; pw?: string }>({});
  const act = useAction(async () => {
    const e: typeof errs = {};
    let identifier = id.trim();
    if (by === 'email') {
      const r = emailSchema.safeParse(identifier);
      if (!r.success) e.id = tr('กรุณาใส่อีเมลให้ถูกต้อง');
      else identifier = r.data;
    } else {
      const p = normalizeThaiPhone(identifier);
      if (!p) e.id = tr('กรุณาใส่เบอร์โทรศัพท์ให้ถูกต้อง');
      else identifier = p;
    }
    if (!pw) e.pw = tr('กรุณาใส่รหัสผ่าน');
    setErrs(e);
    if (e.id || e.pw) return;
    try {
      await app.login(identifier, pw);
      after();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_NOT_VERIFIED') {
        // The server already sent a fresh code to the account's email.
        const em = String(err.extra?.email ?? (by === 'email' ? identifier : ''));
        nav('/verify', { state: { email: em, from: loc.pathname } });
        return;
      }
      throw err;
    }
  });
  const isEmail = by === 'email';
  return (
    <Screen auth>
      <TopBar back="/welcome" />
      <div style={{ marginTop: 8 }}>
        <Brand size={22} />
      </div>
      <div className="stack tight" style={{ marginTop: 16 }}>
        <h1 className="page-title">{isEmail ? tr('เข้าสู่ระบบด้วยอีเมล') : tr('เข้าสู่ระบบด้วยเบอร์โทร')}</h1>
        <p className="lead">{isEmail ? tr('ใช้อีเมลและรหัสผ่านที่สมัครไว้') : tr('ใช้เบอร์โทรศัพท์และรหัสผ่านเดียวกับบัญชีของคุณ')}</p>
      </div>
      {app.sessionExpired && <Banner kind="warn">{tr('เซสชันหมดอายุหรือถูกยกเลิก (เช่น เปลี่ยนรหัสผ่านจากอุปกรณ์อื่น) กรุณาเข้าสู่ระบบอีกครั้ง ข้อมูลที่ยังไม่ซิงก์ยังอยู่ในเครื่อง')}</Banner>}
      <form className="stack" style={{ gap: 16 }} onSubmit={(e) => { e.preventDefault(); void act.run(); }} noValidate>
        {isEmail ? (
          <TextInput label={tr('อีเมล')} type="email" inputMode="email" autoComplete="email" placeholder="name@example.com" value={id} onChange={setId} error={errs.id} />
        ) : (
          <TextInput label={tr('เบอร์โทรศัพท์')} type="tel" inputMode="tel" autoComplete="tel-national" prefix="+66" placeholder="08X XXX XXXX" value={id} onChange={setId} error={errs.id} />
        )}
        <PasswordInput label={tr('รหัสผ่าน')} placeholder={tr('รหัสผ่าน')} autoComplete="current-password" value={pw} onChange={setPw} error={errs.pw} />
        <Link to="/forgot" style={{ alignSelf: 'flex-end', fontSize: 14, padding: '8px 0' }}>{tr('ลืมรหัสผ่าน?')}</Link>
        {act.error ? <Banner kind="error">{errorMessage(act.error)}</Banner> : null}
        <Button type="submit" busy={act.busy} disabled={!app.conn.state.online}>{tr('เข้าสู่ระบบ')}</Button>
        <OnlineOnlyHint>{tr('ต้องเชื่อมต่ออินเทอร์เน็ตเพื่อเข้าสู่ระบบ')}</OnlineOnlyHint>
      </form>
      <div aria-hidden className="row muted small" style={{ margin: '4px 0' }}>
        <span className="grow" style={{ height: 1, background: 'rgba(255,255,255,0.14)' }} />
        
        {tr('หรือ')}
        <span className="grow" style={{ height: 1, background: 'rgba(255,255,255,0.14)' }} />
      </div>
      <Link to={isEmail ? '/login/phone' : '/login'} className="btn outline" replace>
        <Icon name={isEmail ? 'phone' : 'mail'} size={20} />
        {isEmail ? tr('เข้าสู่ระบบด้วยเบอร์โทร') : tr('เข้าสู่ระบบด้วยอีเมล')}
      </Link>
      <AuthFooter>
        
        {tr('ยังไม่มีบัญชี?')} <Link to="/signup" style={{ display: 'inline-block', padding: '10px 0', fontWeight: 500 }}>{tr('สมัครสมาชิก')}</Link>
      </AuthFooter>
    </Screen>
  );
}

export function SignUp() {
  const app = useApp();
  const nav = useNavigate();
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '' });
  const [accept, setAccept] = useState(false);
  const [errs, setErrs] = useState<Record<string, string | undefined>>({});
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const act = useAction(async () => {
    const e: Record<string, string | undefined> = {};
    if (!f.name.trim()) e.name = tr('กรุณาใส่ชื่อ');
    const em = emailSchema.safeParse(f.email);
    if (!em.success) e.email = tr('อีเมลไม่ถูกต้อง');
    const ph = f.phone.trim() ? normalizeThaiPhone(f.phone) : null;
    if (f.phone.trim() && !ph) e.phone = tr('เบอร์โทรศัพท์ไม่ถูกต้อง');
    const pw = passwordSchema.safeParse(f.password);
    if (!pw.success) e.password = pw.error.issues[0].message;
    if (!accept) e.accept = tr('ต้องยอมรับข้อกำหนดการใช้งานก่อนสมัคร');
    setErrs(e);
    if (Object.values(e).some(Boolean)) return;
    try {
      const r = await app.register({ name: f.name.trim(), email: em.data!, phone: ph, password: f.password });
      nav('/verify', { state: { email: r.email, resendAfter: r.resendAfterSeconds } });
    } catch (err) {
      if (err instanceof ApiError && err.details.length) {
        setErrs({ name: err.field('name'), email: err.field('email'), phone: err.field('phone'), password: err.field('password') });
      }
      throw err;
    }
  });
  return (
    <Screen auth>
      <TopBar back />
      <Brand size={22} />
      <div className="stack tight" style={{ marginTop: 8 }}>
        <h1 className="page-title">{tr('สร้างบัญชี')}</h1>
        <p className="lead">{tr('บันทึกข้อมูลค่าไฟและเข้าใช้ได้ทุกเครื่อง')}</p>
      </div>
      <form className="stack" style={{ gap: 16 }} onSubmit={(e) => { e.preventDefault(); void act.run(); }} noValidate>
        <TextInput label={tr('ชื่อ')} placeholder={tr('ชื่อที่ใช้แสดงในแอป')} autoComplete="name" value={f.name} onChange={set('name')} error={errs.name} maxLength={60} />
        <TextInput label={tr('อีเมล')} type="email" inputMode="email" autoComplete="email" placeholder="name@example.com" value={f.email} onChange={set('email')} error={errs.email} />
        <TextInput label={tr('เบอร์โทรศัพท์ (ไม่บังคับ)')} type="tel" inputMode="tel" autoComplete="tel-national" prefix="+66" placeholder="08X XXX XXXX" value={f.phone} onChange={set('phone')} error={errs.phone} hint={tr('ใช้เข้าสู่ระบบแทนอีเมลได้ ไม่มีการส่ง SMS')} />
        <PasswordInput label={tr('รหัสผ่าน')} placeholder={tr('ตั้งรหัสผ่าน')} autoComplete="new-password" value={f.password} onChange={set('password')} error={errs.password} hint={tr('อย่างน้อย {0} ตัวอักษร', PASSWORD_MIN)} />
        <label className="check">
          <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} aria-invalid={!!errs.accept || undefined} />
          <span>
            
            {tr('ฉันยอมรับ')} <Link to="/legal/terms">{tr('ข้อกำหนดการใช้งาน')}</Link>  {tr('ดูว่าเราใช้ข้อมูลของคุณอย่างไรใน')} <Link to="/legal/privacy">{tr('นโยบายความเป็นส่วนตัว')}</Link>
          </span>
        </label>
        {errs.accept && <p className="field-error" role="alert">{errs.accept}</p>}
        {act.error ? <Banner kind="error">{errorMessage(act.error)}</Banner> : null}
        <Button type="submit" busy={act.busy} disabled={!app.conn.state.online}>{tr('สร้างบัญชี')}</Button>
        <OnlineOnlyHint>{tr('ต้องเชื่อมต่ออินเทอร์เน็ตเพื่อสมัครสมาชิก')}</OnlineOnlyHint>
      </form>
      <AuthFooter>
        
        {tr('มีบัญชีอยู่แล้ว?')} <Link to="/login" style={{ display: 'inline-block', padding: '10px 0', fontWeight: 500 }}>{tr('เข้าสู่ระบบ')}</Link>
      </AuthFooter>
    </Screen>
  );
}

function useCountdown(initial: number) {
  const [left, setLeft] = useState(initial);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return [left, setLeft] as const;
}

export function OtpInput({ value, onChange, onComplete }: { value: string; onChange: (v: string) => void; onComplete?: (v: string) => void }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = value.padEnd(6, ' ').slice(0, 6).split('');
  const setAt = (i: number, d: string) => {
    const arr = value.padEnd(6, ' ').slice(0, 6).split('');
    arr[i] = d || ' ';
    const next = arr.join('').trimEnd();
    onChange(next.replace(/ /g, ''));
    return next;
  };
  return (
    <div className="otp" role="group" aria-label={tr('รหัส OTP 6 หลัก')}>
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          aria-label={tr('หลักที่ {0}', i + 1)}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={i === 0 ? 6 : 1}
          value={d.trim()}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '');
            if (v.length > 1) {
              // Pasted / auto-filled whole code.
              const code = v.slice(0, 6);
              onChange(code);
              refs.current[Math.min(code.length, 5)]?.focus();
              if (code.length === 6) onComplete?.(code);
              return;
            }
            const next = setAt(i, v);
            if (v && i < 5) refs.current[i + 1]?.focus();
            const clean = next.replace(/ /g, '');
            if (clean.length === 6) onComplete?.(clean);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !d.trim() && i > 0) refs.current[i - 1]?.focus();
          }}
        />
      ))}
    </div>
  );
}

export function VerifyEmail() {
  const app = useApp();
  const nav = useNavigate();
  const toast = useToast();
  const st = (useLocation().state ?? {}) as { email?: string; resendAfter?: number };
  const [email] = useState(st.email ?? '');
  const [code, setCode] = useState('');
  const [left, setLeft] = useCountdown(st.resendAfter ?? 60);
  const act = useAction(async (c: string) => {
    await app.verifyEmail(email, c);
    toast(tr('ยืนยันอีเมลแล้ว ยินดีต้อนรับ'), 'ok');
    if (app.hasGuestData()) nav('/migrate', { replace: true });
    else nav(app.db.homes().length ? '/' : '/setup', { replace: true });
  });
  const resend = useAction(async () => {
    const r = await app.resendCode(email);
    setLeft(r.resendAfterSeconds);
    toast(tr('ส่งรหัสใหม่แล้ว ตรวจสอบอีเมลของคุณ'), 'ok');
  });
  if (!email) {
    return (
      <Screen auth>
        <TopBar back="/signup" />
        <Banner kind="warn">{tr('ไม่พบอีเมลที่ต้องยืนยัน กรุณาสมัครหรือเข้าสู่ระบบอีกครั้ง')}</Banner>
        <Button onClick={() => nav('/login')}>{tr('ไปหน้าเข้าสู่ระบบ')}</Button>
      </Screen>
    );
  }
  return (
    <Screen auth>
      <TopBar back="/signup" />
      <Brand size={22} />
      <div className="stack tight" style={{ marginTop: 8 }}>
        <h1 className="page-title">{tr('ยืนยันอีเมล')}</h1>
        <p className="lead">
          
          {tr('ใส่รหัส 6 หลักที่เราส่งไปที่')} <strong style={{ color: '#fff' }}>{email}</strong>
        </p>
        <Link to="/signup" style={{ alignSelf: 'flex-start', padding: '8px 0', fontSize: 14 }}>{tr('แก้ไขอีเมล')}</Link>
      </div>
      <OtpInput value={code} onChange={setCode} onComplete={(c) => void act.run(c)} />
      {act.error ? <Banner kind="error">{errorMessage(act.error)}</Banner> : null}
      <Button busy={act.busy} disabled={code.length !== 6 || !app.conn.state.online} onClick={() => void act.run(code)}>
        
        {tr('ยืนยันและเริ่มใช้งาน')}
      </Button>
      <OnlineOnlyHint />
      <div className="center sub" style={{ fontSize: 14 }}>
        
        {tr('ไม่ได้รับรหัส?')}{' '}
        <button type="button" className="text-btn" disabled={left > 0 || resend.busy || !app.conn.state.online} onClick={() => void resend.run()}>
          {left > 0 ? tr('ขอรหัสใหม่ได้ใน {0} วินาที', left) : resend.busy ? tr('กำลังส่ง…') : tr('ขอรหัสใหม่')}
        </button>
        <p className="hint">{tr('ลองดูในโฟลเดอร์จดหมายขยะ รหัสหมดอายุใน 10 นาที')}</p>
      </div>
      {resend.error ? <Banner kind="error">{errorMessage(resend.error)}</Banner> : null}
    </Screen>
  );
}

export function ForgotPassword() {
  const app = useApp();
  const nav = useNavigate();
  const [id, setId] = useState('');
  const [err, setErr] = useState<string>();
  const act = useAction(async () => {
    const t = id.trim();
    const ok = t.includes('@') ? emailSchema.safeParse(t).success : !!normalizeThaiPhone(t);
    if (!ok) {
      setErr(tr('กรุณาใส่อีเมลหรือเบอร์โทรศัพท์ให้ถูกต้อง'));
      return;
    }
    setErr(undefined);
    const identifier = t.includes('@') ? emailSchema.parse(t) : normalizeThaiPhone(t)!;
    const r = await app.forgotPassword(identifier);
    nav('/reset-sent', { state: { identifier, minutes: r.expiresInMinutes } });
  });
  return (
    <Screen auth>
      <TopBar back="/login" />
      <Brand size={22} />
      <div className="stack tight" style={{ marginTop: 8 }}>
        <h1 className="page-title">{tr('ลืมรหัสผ่าน')}</h1>
        <p className="lead">{tr('ใส่อีเมลหรือเบอร์โทรของบัญชี เราจะส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่อีเมลของบัญชีนั้น')}</p>
      </div>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void act.run(); }} noValidate>
        <TextInput label={tr('อีเมลหรือเบอร์โทรศัพท์')} placeholder={tr('name@example.com หรือ 08X XXX XXXX')} autoComplete="username" value={id} onChange={setId} error={err} />
        {act.error ? <Banner kind="error">{errorMessage(act.error)}</Banner> : null}
        <Button type="submit" busy={act.busy} disabled={!app.conn.state.online}>{tr('ส่งลิงก์ตั้งรหัสผ่านใหม่')}</Button>
        <OnlineOnlyHint />
      </form>
      <p className="hint">{tr('รหัสผ่านใหม่ใช้ได้ทั้งการเข้าสู่ระบบด้วยอีเมลและเบอร์โทร ลิงก์ใช้ได้ครั้งเดียว และหมดอายุใน 30 นาที')}</p>
    </Screen>
  );
}

export function ResetSent() {
  const app = useApp();
  const toast = useToast();
  const st = (useLocation().state ?? {}) as { identifier?: string; minutes?: number };
  const [left, setLeft] = useCountdown(60);
  const act = useAction(async () => {
    if (!st.identifier) return;
    await app.forgotPassword(st.identifier);
    setLeft(60);
    toast(tr('ส่งลิงก์อีกครั้งแล้ว'), 'ok');
  });
  return (
    <Screen auth>
      <TopBar back="/forgot" />
      <div className="empty" style={{ paddingTop: 40 }}>
        <div className="badge" aria-hidden><Icon name="mail" size={34} /></div>
        <h1 className="page-title">{tr('ตรวจสอบอีเมลของคุณ')}</h1>
        <p>{tr('ถ้า')} {st.identifier ?? tr('ข้อมูลนี้')}  {tr('ตรงกับบัญชีใน NEXTWATT เราส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่อีเมลของบัญชีนั้นแล้ว ลิงก์หมดอายุใน')} {st.minutes ?? 30}  {tr('นาที')}</p>
        <p>{tr('ถ้าไม่เจอ ลองดูในโฟลเดอร์จดหมายขยะ')}</p>
      </div>
      <Link to="/login" className="btn primary" replace>{tr('กลับไปหน้าเข้าสู่ระบบ')}</Link>
      <Button kind="ghost" onClick={() => void act.run()} busy={act.busy} disabled={left > 0 || !st.identifier || !app.conn.state.online}>
        {left > 0 ? tr('ส่งลิงก์อีกครั้ง ({0})', left) : tr('ส่งลิงก์อีกครั้ง')}
      </Button>
      {act.error ? <Banner kind="error">{errorMessage(act.error)}</Banner> : null}
    </Screen>
  );
}

export function AccountDeleted() {
  return (
    <Screen auth>
      <div className="empty" style={{ marginTop: '15vh' }}>
        <div className="badge" aria-hidden><Icon name="check" size={34} /></div>
        <h1 className="page-title">{tr('ลบบัญชีแล้ว')}</h1>
        <p>{tr('บัญชีและข้อมูลบ้านที่คุณเป็นเจ้าของถูกลบออกจากระบบแล้วทันที เราส่งอีเมลยืนยันไปที่อีเมลของบัญชี ขอบคุณที่ใช้ NEXTWATT')}</p>
      </div>
      <Link to="/welcome" className="btn primary" replace style={{ marginTop: 'auto' }}>{tr('กลับไปหน้าแรก')}</Link>
    </Screen>
  );
}
