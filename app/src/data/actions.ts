/** Domain operations used by several screens (all go through LocalDb). */
import {
  APPLIANCE_PRESETS,
  billingCycleFor,
  presetFor,
  presetSize,
  toLocalDate,
  type ApplianceData,
  type ApplianceKind,
  type HomeData,
} from '@nextwatt/shared';
import type { LocalDb } from './local-db.ts';
import { tr } from '../i18n.ts';

export const DEFAULT_ROOMS = [tr('ห้องนอน'), tr('ห้องนั่งเล่น'), tr('ครัว'), tr('ห้องน้ำ')];

export function defaultHome(p: Pick<HomeData, 'name' | 'type' | 'province' | 'provider'>): HomeData {
  return {
    ...p,
    tariffPlan: 'normal',
    meterClass: 'standard',
    meterReadDay: 1,
    target: null,
    alertPercent: 80,
    alertPercentEnabled: true,
    alertForecastEnabled: true,
    readingReminderDays: null,
  };
}

/** Appliance record from a preset, with the preset's default size/hours/room. */
export function presetAppliance(kind: Exclude<ApplianceKind, 'custom'>, quantity: number, roomId: string | null): ApplianceData {
  const p = presetFor(kind)!;
  const size = presetSize(kind, p.defaultSize)!;
  return {
    name: tr(p.nameTh),
    kind,
    sizeId: size.id,
    watts: size.watts,
    quantity,
    roomId,
    hoursPerDay: p.defaultHours,
    weekendHours: null,
    standbyEnabled: size.standbyWatts > 0,
    standbyWatts: size.standbyWatts,
    usagePeriod: p.defaultPeriod,
  };
}

export interface LastBillInput {
  kwh: number;
  amount: number;
  meterReading: number | null;
}

/**
 * Create a home with the default rooms, an optional last bill (with its meter
 * reading as the start point of the current cycle) and starter appliances.
 */
export async function createHomeWithDefaults(
  db: LocalDb,
  home: HomeData,
  opts: { lastBill?: LastBillInput | null; appliances?: { kind: Exclude<ApplianceKind, 'custom'>; quantity: number }[]; now?: Date } = {},
): Promise<string> {
  const h = await db.createHome(home);
  const roomIds = new Map<string, string>();
  for (const name of DEFAULT_ROOMS) roomIds.set(name, (await db.upsert(h.id, 'room', { name })).id);
  const today = toLocalDate(opts.now ?? new Date());
  if (opts.lastBill) {
    const prev = billingCycleFor(today, home.meterReadDay, -1);
    const b = opts.lastBill;
    await db.upsert(h.id, 'bill', {
      periodStart: prev.start, periodEnd: prev.end, kwh: b.kwh, amount: b.amount, meterReading: b.meterReading, peakKwh: null, offPeakKwh: null, ftSatang: null, vatAmount: null,
    });
    if (b.meterReading !== null) {
      await db.upsert(h.id, 'reading', { readAt: `${prev.end}T00:00:00+07:00`, value: b.meterReading, peak: null, offPeak: null, source: 'bill' });
    }
  }
  for (const a of opts.appliances ?? []) {
    const p = APPLIANCE_PRESETS.find((x) => x.kind === a.kind)!;
    await db.upsert(h.id, 'appliance', presetAppliance(a.kind, a.quantity, p.defaultRoom ? (roomIds.get(tr(p.defaultRoom)) ?? null) : null));
  }
  await db.setMeta({ currentHomeId: h.id });
  return h.id;
}

/** Delete a room; its appliances move to "no room" (not deleted). */
export async function deleteRoom(db: LocalDb, homeId: string, roomId: string): Promise<void> {
  for (const a of db.records(homeId, 'appliance')) {
    if (a.data.roomId === roomId) await db.upsert(homeId, 'appliance', { ...a.data, roomId: null }, a.id);
  }
  await db.remove(homeId, roomId);
}
