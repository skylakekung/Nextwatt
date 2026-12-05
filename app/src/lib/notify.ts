/**
 * Local notifications: meter-reading reminders (per home, every N days after
 * the last reading). Scheduled on the device; nothing is sent to a server.
 */
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { LocalDb } from '../data/local-db.ts';
import { tr } from '../i18n.ts';

export async function ensureNotificationPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return true;
  try {
    let p = await LocalNotifications.checkPermissions();
    if (p.display === 'prompt' || p.display === 'prompt-with-rationale') p = await LocalNotifications.requestPermissions();
    return p.display === 'granted';
  } catch {
    return false;
  }
}

/** Stable positive 31-bit id from a home id. */
function idFor(homeId: string): number {
  let h = 0;
  for (const c of homeId) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h) % 2_000_000_000 || 1;
}

export interface ReminderPlan {
  id: number;
  homeId: string;
  at: Date;
  title: string;
  body: string;
}

/** Pure: which reminders should exist for this db right now. */
export function planReminders(db: LocalDb, now = Date.now()): ReminderPlan[] {
  const out: ReminderPlan[] = [];
  for (const h of db.homes()) {
    const n = h.data.readingReminderDays;
    if (!n) continue;
    const last = db.records(h.id, 'reading').reduce((m, r) => Math.max(m, Date.parse(r.data.readAt)), 0);
    let at = (last || now) + n * 86400_000;
    // 09:00 Bangkok on that day; if already past, tomorrow 09:00.
    const day = Math.floor((at + 7 * 3600_000) / 86400_000);
    at = day * 86400_000 + 2 * 3600_000;
    if (at <= now) at = (Math.floor((now + 7 * 3600_000) / 86400_000) + 1) * 86400_000 + 2 * 3600_000;
    out.push({ id: idFor(h.id), homeId: h.id, at: new Date(at), title: tr('ถึงเวลาจดเลขมิเตอร์'), body: tr('{0}: จดเลขมิเตอร์ให้การคาดการณ์ค่าไฟแม่นขึ้น', h.data.name) });
  }
  return out;
}

let lastKey = '';
export async function syncReminders(db: LocalDb): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const plan = planReminders(db);
  const key = JSON.stringify(plan.map((p) => [p.id, p.at.getTime()]));
  if (key === lastKey) return;
  lastKey = key;
  try {
    const pending = await LocalNotifications.getPending();
    if (pending.notifications.length) await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    if (!plan.length) return;
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') return;
    await LocalNotifications.schedule({
      notifications: plan.map((p) => ({ id: p.id, title: p.title, body: p.body, schedule: { at: p.at, allowWhileIdle: true }, extra: { route: '/meter', homeId: p.homeId } })),
    });
  } catch (e) {
    console.warn('reminder scheduling failed', e);
  }
}
