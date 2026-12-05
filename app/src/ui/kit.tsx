/** Shared UI building blocks that reproduce the NEXTWATT design system. */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { Icon, type IconName } from './icons.tsx';
import { tr } from '../i18n.ts';

export function Brand({ size = 20 }: { size?: number }) {
  return (
    <div className="brand" style={{ fontSize: size }} aria-label="NEXTWATT">
      NE<span>XT</span>WATT
    </div>
  );
}

export function BackButton({ to, label = tr('กลับ'), onClick }: { to?: string; label?: string; onClick?: () => void }) {
  const nav = useNavigate();
  return (
    <button type="button" className="icon-btn" aria-label={label} onClick={onClick ?? (() => (to ? nav(to) : history.length > 1 ? nav(-1) : nav('/')))}>
      <Icon name="back" size={24} />
    </button>
  );
}

export function TopBar({ title, back, onBack, end }: { title?: ReactNode; back?: string | true; onBack?: () => void; end?: ReactNode }) {
  return (
    <header className="topbar">
      {(back || onBack) && <BackButton to={typeof back === 'string' ? back : undefined} onClick={onBack} />}
      {title && <h1>{title}</h1>}
      {end && <div className="end">{end}</div>}
    </header>
  );
}

export function Screen({ children, tabs, auth, label }: { children: ReactNode; tabs?: boolean; auth?: boolean; label?: string }) {
  return (
    <main className={`screen${tabs ? ' with-tabs' : ''}${auth ? ' auth' : ''}`} aria-label={label}>
      {children}
    </main>
  );
}

type BtnKind = 'primary' | 'outline' | 'ghost' | 'danger' | 'danger-outline' | 'dashed';

export function Button({
  kind = 'primary', children, onClick, disabled, busy, type = 'button', icon, small, ariaLabel, autoFocus,
}: {
  kind?: BtnKind; children: ReactNode; onClick?: () => void; disabled?: boolean; busy?: boolean; type?: 'button' | 'submit'; icon?: IconName; small?: boolean; ariaLabel?: string; autoFocus?: boolean;
}) {
  return (
    <button type={type} className={`btn ${kind}${small ? ' small' : ''}`} onClick={onClick} disabled={disabled || busy} aria-busy={busy || undefined} aria-label={ariaLabel} autoFocus={autoFocus}>
      {busy ? <span className="spinner small" aria-hidden /> : icon ? <Icon name={icon} size={20} /> : null}
      {children}
    </button>
  );
}

export function LinkButton({ to, kind = 'primary', children, icon }: { to: string; kind?: BtnKind; children: ReactNode; icon?: IconName }) {
  return (
    <Link to={to} className={`btn ${kind}`}>
      {icon && <Icon name={icon} size={20} />}
      {children}
    </Link>
  );
}

export function Field({ label, error, hint, children, id }: { label: ReactNode; error?: string; hint?: ReactNode; children: (p: { id: string; describedBy?: string; invalid: boolean }) => ReactNode; id?: string }) {
  const gen = useId();
  const fid = id ?? gen;
  const hintId = hint ? `${fid}-hint` : undefined;
  const errId = error ? `${fid}-err` : undefined;
  return (
    <div className="field">
      <label htmlFor={fid}>{label}</label>
      {children({ id: fid, describedBy: [hintId, errId].filter(Boolean).join(' ') || undefined, invalid: !!error })}
      {hint && !error && (
        <p id={hintId} className="hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errId} className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function TextInput(p: {
  label: ReactNode; value: string; onChange: (v: string) => void; error?: string; hint?: ReactNode; placeholder?: string; type?: string; inputMode?: 'numeric' | 'decimal' | 'email' | 'tel' | 'text' | 'search';
  autoComplete?: string; prefix?: string; suffix?: string; maxLength?: number; autoFocus?: boolean; disabled?: boolean; onEnter?: () => void;
}) {
  return (
    <Field label={p.label} error={p.error} hint={p.hint}>
      {({ id, describedBy, invalid }) =>
        p.prefix || p.suffix ? (
          <div className="input-wrap" data-invalid={invalid}>
            {p.prefix && <span className="affix pre">{p.prefix}</span>}
            <input
              id={id} value={p.value} onChange={(e) => p.onChange(e.target.value)} placeholder={p.placeholder} type={p.type ?? 'text'} inputMode={p.inputMode}
              autoComplete={p.autoComplete} aria-describedby={describedBy} aria-invalid={invalid || undefined} maxLength={p.maxLength} autoFocus={p.autoFocus} disabled={p.disabled}
              onKeyDown={(e) => e.key === 'Enter' && p.onEnter?.()}
            />
            {p.suffix && <span className="affix">{p.suffix}</span>}
          </div>
        ) : (
          <input
            id={id} className="input" value={p.value} onChange={(e) => p.onChange(e.target.value)} placeholder={p.placeholder} type={p.type ?? 'text'} inputMode={p.inputMode}
            autoComplete={p.autoComplete} aria-describedby={describedBy} aria-invalid={invalid || undefined} maxLength={p.maxLength} autoFocus={p.autoFocus} disabled={p.disabled}
            onKeyDown={(e) => e.key === 'Enter' && p.onEnter?.()}
          />
        )
      }
    </Field>
  );
}

export function PasswordInput(p: { label: ReactNode; value: string; onChange: (v: string) => void; error?: string; hint?: ReactNode; placeholder?: string; autoComplete?: string; onEnter?: () => void; autoFocus?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <Field label={p.label} error={p.error} hint={p.hint}>
      {({ id, describedBy, invalid }) => (
        <div style={{ position: 'relative' }}>
          <input
            id={id} className="input" style={{ paddingRight: 52 }} type={show ? 'text' : 'password'} value={p.value} onChange={(e) => p.onChange(e.target.value)} placeholder={p.placeholder}
            autoComplete={p.autoComplete} aria-describedby={describedBy} aria-invalid={invalid || undefined} onKeyDown={(e) => e.key === 'Enter' && p.onEnter?.()} autoFocus={p.autoFocus}
          />
          <button type="button" className="icon-btn" style={{ position: 'absolute', top: 4, right: 4, color: 'var(--text-3)' }} aria-label={show ? tr('ซ่อนรหัสผ่าน') : tr('แสดงรหัสผ่าน')} aria-pressed={show} onClick={() => setShow(!show)}>
            <Icon name={show ? 'eyeOff' : 'eye'} />
          </button>
        </div>
      )}
    </Field>
  );
}

export function Switch({ checked, onChange, labelledBy, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; labelledBy?: string; label?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" className="switch" aria-checked={checked} aria-labelledby={labelledBy} aria-label={label} onClick={() => onChange(!checked)} disabled={disabled}>
      <span className="track">
        <span className="knob" />
      </span>
    </button>
  );
}

export function SettingSwitch({ title, desc, checked, onChange, disabled }: { title: ReactNode; desc?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="setting-row">
      <span className="text" id={id}>
        <span className="t">{title}</span>
        {desc && <span className="d">{desc}</span>}
      </span>
      <Switch checked={checked} onChange={onChange} labelledBy={id} disabled={disabled} />
    </div>
  );
}

export function Stepper({ value, onChange, min = 0, max = 999, step = 1, labelDec, labelInc, format }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; labelDec: string; labelInc: string; format?: (v: number) => string }) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v * 100) / 100));
  return (
    <div className="stepper">
      <button type="button" aria-label={labelDec} onClick={() => onChange(clamp(value - step))} disabled={value <= min}>
        <Icon name="minus" size={20} />
      </button>
      <output aria-live="polite">{format ? format(value) : value}</output>
      <button type="button" aria-label={labelInc} onClick={() => onChange(clamp(value + step))} disabled={value >= max}>
        <Icon name="add" size={20} />
      </button>
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function OptionGroup<T extends string>({ value, options, onChange, label }: { value: T | null; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="stack tight">
      <span id={id} className="small sub">
        {label}
      </span>
      <div className="opt-grid">
        {options.map((o) => (
          <button key={o.value} type="button" className="opt" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ListRow({ icon, iconGold, title, meta, value, to, onClick, danger, chevron = true, ariaLabel }: { icon?: IconName; iconGold?: boolean; title: ReactNode; meta?: ReactNode; value?: ReactNode; to?: string; onClick?: () => void; danger?: boolean; chevron?: boolean; ariaLabel?: string }) {
  const inner = (
    <>
      {icon && (
        <span className={`ico${iconGold ? ' gold' : ''}`} aria-hidden>
          <Icon name={icon} />
        </span>
      )}
      <span className="grow stack tight" style={{ gap: 1 }}>
        <span>{title}</span>
        {meta && <span className="meta">{meta}</span>}
      </span>
      {value !== undefined && <span className="value">{value}</span>}
      {chevron && (to || onClick) && <Icon name="chevronRight" size={20} color="#C4D6D2" />}
    </>
  );
  const cls = `list-row${danger ? ' danger' : ''}`;
  if (to) return <Link to={to} className={cls} aria-label={ariaLabel}>{inner}</Link>;
  if (onClick) return <button type="button" className={cls} onClick={onClick} aria-label={ariaLabel}>{inner}</button>;
  return <div className={cls}>{inner}</div>;
}

function useEscape(onClose: () => void, ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const first = el?.querySelector<HTMLElement>('[autofocus], button:not([disabled]), input, textarea, a[href]');
    (first ?? el)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
      if (e.key === 'Tab' && el) {
        const f = [...el.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea, a[href], [tabindex="0"]')];
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) {
          e.preventDefault();
          f[f.length - 1].focus();
        } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) {
          e.preventDefault();
          f[0].focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    const body = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = body;
      prev?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/** Bottom sheet with dimmed overlay. Escape / tapping the scrim closes it. */
export function Sheet({ title, onClose, children, headerEnd, closeLabel = tr('ปิด') }: { title: ReactNode; onClose: () => void; children: ReactNode; headerEnd?: ReactNode; closeLabel?: string }) {
  const ref = useRef<HTMLElement>(null);
  const id = useId();
  useEscape(onClose, ref);
  return (
    <div className="overlay">
      <button type="button" tabIndex={-1} className="scrim" aria-label={closeLabel} onClick={onClose} />
      <section ref={ref} className="sheet" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}>
        <div className="grab" aria-hidden />
        <div className="between">
          <h2 id={id} className="h2">
            {title}
          </h2>
          {headerEnd ?? (
            <button type="button" className="icon-btn" aria-label={closeLabel} onClick={onClose} style={{ marginRight: -10 }}>
              <Icon name="close" />
            </button>
          )}
        </div>
        {children}
      </section>
    </div>
  );
}

/** Centered alert dialog for confirmations (destructive actions etc.). */
export function Dialog({ title, children, onClose, icon, danger, actions }: { title: ReactNode; children?: ReactNode; onClose: () => void; icon?: IconName; danger?: boolean; actions: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const id = useId();
  useEscape(onClose, ref);
  return (
    <div className="overlay">
      <button type="button" tabIndex={-1} className="scrim" aria-label={tr('ยกเลิก')} onClick={onClose} />
      <section ref={ref} className="dialog" role="alertdialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}>
        {icon && (
          <div className={`badge${danger ? ' danger' : ''}`} aria-hidden>
            <Icon name={icon} size={26} />
          </div>
        )}
        <h2 id={id} className="h2" style={{ fontSize: 22 }}>
          {title}
        </h2>
        {children && <div className="stack" style={{ fontSize: 14, color: 'var(--text-2)' }}>{children}</div>}
        <div className="stack tight" style={{ gap: 8, paddingTop: 4 }}>
          {actions}
        </div>
      </section>
    </div>
  );
}

export function ConfirmDialog({ title, body, confirmLabel, onConfirm, onCancel, danger = true, busy, error }: { title: ReactNode; body: ReactNode; confirmLabel: string; onConfirm: () => void; onCancel: () => void; danger?: boolean; busy?: boolean; error?: string | null }) {
  return (
    <Dialog
      title={title}
      icon={danger ? 'warning' : 'info'}
      danger={danger}
      onClose={onCancel}
      actions={
        <>
          <Button kind={danger ? 'danger' : 'primary'} onClick={onConfirm} busy={busy}>
            {confirmLabel}
          </Button>
          <Button kind="ghost" onClick={onCancel} autoFocus>
            
            {tr('ยกเลิก')}
          </Button>
        </>
      }
    >
      {body}
      {error && <p className="field-error" role="alert">{error}</p>}
    </Dialog>
  );
}

export function Banner({ kind = 'info', icon, children, onClose, action }: { kind?: 'info' | 'warn' | 'error' | 'ok'; icon?: IconName; children: ReactNode; onClose?: () => void; action?: ReactNode }) {
  return (
    <div className={`banner ${kind === 'info' ? '' : kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <Icon name={icon ?? (kind === 'error' || kind === 'warn' ? 'warning' : kind === 'ok' ? 'check' : 'info')} size={18} color={kind === 'error' ? 'var(--danger)' : 'var(--accent)'} />
      <div className="grow">
        {children}
        {action && <div style={{ marginTop: 4 }}>{action}</div>}
      </div>
      {onClose && (
        <button type="button" className="icon-btn x" aria-label={tr('ปิดข้อความนี้')} onClick={onClose}>
          <Icon name="close" size={18} />
        </button>
      )}
    </div>
  );
}

export function Empty({ icon, title, children, action }: { icon: IconName; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <section className="empty">
      <div className="badge" aria-hidden>
        <Icon name={icon} size={34} />
      </div>
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action && <div className="stack" style={{ width: '100%', marginTop: 8 }}>{action}</div>}
    </section>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="loading-block" role="status" aria-live="polite">
      <span className="spinner" aria-hidden />
      {label}
    </div>
  );
}

export function ErrorState({ title, body, onRetry, busy }: { title: string; body: string; onRetry?: () => void; busy?: boolean }) {
  return (
    <Empty icon="cloudOff" title={title} action={onRetry && <Button kind="outline" onClick={onRetry} busy={busy}>{tr('ลองอีกครั้ง')}</Button>}>
      {body}
    </Empty>
  );
}

export function StatRow({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <div className="stat-row">
      {items.map((it, i) => (
        <div key={i} style={{ display: 'contents' }}>
          {i > 0 && <div className="vsep" aria-hidden />}
          <div className="stat">
            <span className="label">{it.label}</span>
            <span className="value num">{it.value}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
