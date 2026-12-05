/** Read helpers that turn LocalDb contents into the shared analytics inputs. */
import type { HomeInputs, Rec } from '@nextwatt/shared';
import type { LocalDb, LocalRecord } from './local-db.ts';

const rec = <T>(r: LocalRecord): Rec<T> => ({ id: r.id, data: r.data as T });

export function homeInputs(db: LocalDb, homeId: string | null | undefined): HomeInputs | null {
  const h = db.home(homeId);
  if (!h) return null;
  return {
    home: h.data,
    appliances: db.records(h.id, 'appliance').map(rec),
    readings: db.records(h.id, 'reading').map(rec),
    bills: db.records(h.id, 'bill').map(rec),
  } as HomeInputs;
}
