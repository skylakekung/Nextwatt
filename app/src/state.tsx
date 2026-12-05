/** React bindings for AppModel: context, re-render on change, toasts, home data. */
import { createContext, useCallback, useContext, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { predictCycle, ROLE_RANK, type CyclePrediction, type HomeInputs, type Role } from '@nextwatt/shared';
import type { AppModel } from './data/app-model.ts';
import type { LocalDb, LocalHome } from './data/local-db.ts';
import { homeInputs } from './data/selectors.ts';
import { Icon } from './ui/icons.tsx';
import { tr } from './i18n.ts';

const Ctx = createContext<AppModel | null>(null);

export function AppProvider({ model, children }: { model: AppModel; children: ReactNode }) {
  return (
    <Ctx.Provider value={model}>
      <ToastProvider>{children}</ToastProvider>
    </Ctx.Provider>
  );
}

/** The app model; the calling component re-renders whenever it changes. */
export function useApp(): AppModel {
  const m = useContext(Ctx);
  if (!m) throw new Error('AppProvider missing');
  useSyncExternalStore(
    useCallback((fn) => m.subscribe(fn), [m]),
    () => m.rev,
  );
  return m;
}

export interface HomeView {
  db: LocalDb;
  home: LocalHome;
  inputs: HomeInputs;
  pred: CyclePrediction;
  canEdit: boolean;
  isOwner: boolean;
  role: Role;
}

/** The currently selected home with its analytics inputs and prediction. */
export function useCurrentHome(): HomeView | null {
  const app = useApp();
  const db = app.db;
  const home = db.home(db.meta.currentHomeId) ?? db.homes()[0];
  const bundle = app.ref.bundle;
  const today = new Date().toISOString().slice(0, 13); // recompute at most hourly
  return useMemo(() => {
    if (!home) return null;
    const inputs = homeInputs(db, home.id)!;
    const pred = predictCycle(inputs, bundle, Date.now());
    const role = app.isGuest ? 'owner' : home.role;
    return { db, home, inputs, pred, role, canEdit: ROLE_RANK[role] >= ROLE_RANK.editor, isOwner: role === 'owner' };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, db.rev, home?.id, bundle, today, app.isGuest]);
}

export function homeView(app: AppModel, homeId: string): HomeView | null {
  const db = app.db;
  const home = db.home(homeId);
  if (!home) return null;
  const inputs = homeInputs(db, home.id)!;
  const role = app.isGuest ? 'owner' : home.role;
  return { db, home, inputs, pred: predictCycle(inputs, app.ref.bundle, Date.now()), role, canEdit: ROLE_RANK[role] >= ROLE_RANK.editor, isOwner: role === 'owner' };
}

// ---- toasts -----------------------------------------------------------------

type ToastKind = 'info' | 'ok' | 'error';
interface ToastItem {
  id: number;
  kind: ToastKind;
  text: string;
}
const ToastCtx = createContext<(text: string, kind?: ToastKind) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const push = useCallback((text: string, kind: ToastKind = 'info') => {
    const id = ++seq.current;
    setItems((xs) => [...xs.slice(-2), { id, kind, text }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-host" aria-live="polite" role="status">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <Icon name={t.kind === 'error' ? 'warning' : t.kind === 'ok' ? 'check' : 'info'} size={18} color={t.kind === 'error' ? 'var(--danger)' : 'var(--accent)'} />
            <span className="grow">{t.text}</span>
            <button type="button" className="icon-btn" style={{ margin: -10 }} aria-label={tr('ปิด')} onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))}>
              <Icon name="close" size={16} />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

/** Run an async action with busy/error state. */
export function useAction<A extends unknown[]>(fn: (...a: A) => Promise<unknown>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const run = useCallback(
    async (...a: A) => {
      setBusy(true);
      setError(null);
      try {
        await fn(...a);
        return true;
      } catch (e) {
        setError(e);
        return false;
      } finally {
        setBusy(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fn],
  );
  return { busy, error, run, setError };
}
