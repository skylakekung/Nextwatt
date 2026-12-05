/**
 * Central connectivity monitor — the single source of truth for "are we
 * online?". Combines the OS network status (@capacitor/network) with what the
 * API client actually experiences (a request that cannot reach the server
 * marks it unreachable even when the OS says "connected", e.g. captive Wi-Fi).
 *
 * Emits:
 *  - 'offline'   once per transition to offline
 *  - 'reconnect' once per transition back to online (sync + refresh run here)
 */
import { Network } from '@capacitor/network';

export type ConnState = { online: boolean; since: number; osConnected: boolean; serverReachable: boolean };
type Ev = 'change' | 'offline' | 'reconnect';

export class Connectivity {
  state: ConnState = { online: true, since: Date.now(), osConnected: true, serverReachable: true };
  private listeners = new Map<Ev, Set<() => void>>();
  private probe?: () => Promise<boolean>;
  private probeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(probe?: () => Promise<boolean>) {
    this.probe = probe;
  }

  async start(): Promise<void> {
    try {
      const s = await Network.getStatus();
      this.update({ osConnected: s.connected });
      await Network.addListener('networkStatusChange', (st) => {
        this.update({ osConnected: st.connected });
        if (st.connected && !this.state.serverReachable) this.scheduleProbe(500);
      });
    } catch {
      // Plugin unavailable (tests / old browsers): fall back to navigator.onLine.
      if (typeof window !== 'undefined') {
        this.update({ osConnected: navigator.onLine });
        window.addEventListener('online', () => {
          this.update({ osConnected: true });
          this.scheduleProbe(500);
        });
        window.addEventListener('offline', () => this.update({ osConnected: false }));
      }
    }
  }

  subscribeAll(fn: () => void): () => void {
    return this.on('change', fn);
  }

  on(ev: Ev, fn: () => void): () => void {
    let set = this.listeners.get(ev);
    if (!set) this.listeners.set(ev, (set = new Set()));
    set.add(fn);
    return () => set!.delete(fn);
  }

  /** Called by the API client after every request. */
  reportReachability(reachable: boolean): void {
    if (reachable !== this.state.serverReachable) this.update({ serverReachable: reachable });
    if (!reachable) this.scheduleProbe(15_000);
  }

  /** Re-check the server now (e.g. the user pressed "retry"). */
  async check(): Promise<boolean> {
    if (!this.probe) return this.state.online;
    const ok = await this.probe().catch(() => false);
    this.update({ serverReachable: ok });
    if (!ok) this.scheduleProbe(30_000);
    return ok;
  }

  private scheduleProbe(ms: number) {
    if (!this.probe || this.probeTimer) return;
    this.probeTimer = setTimeout(async () => {
      this.probeTimer = null;
      if (this.state.osConnected) await this.check();
      else this.scheduleProbe(30_000);
    }, ms);
  }

  private update(p: Partial<ConnState>) {
    const prev = this.state.online;
    const next = { ...this.state, ...p };
    next.online = next.osConnected && next.serverReachable;
    if (next.online !== prev) next.since = Date.now();
    this.state = next;
    this.emit('change');
    if (prev && !next.online) this.emit('offline');
    if (!prev && next.online) this.emit('reconnect');
  }

  private emit(ev: Ev) {
    for (const fn of this.listeners.get(ev) ?? []) {
      try {
        fn();
      } catch (e) {
        console.error(e);
      }
    }
  }
}
