import type { AppContext } from '../context.ts';
import type { TariffBundle } from '@nextwatt/shared';

/** The published tariff bundle with the highest revision. */
export async function latestBundle(ctx: AppContext): Promise<TariffBundle | null> {
  const r = await ctx.db.query<{ bundle: TariffBundle | string }>('SELECT bundle FROM tariff_bundles ORDER BY revision DESC LIMIT 1');
  const b = r.rows[0]?.bundle;
  if (!b) return null;
  return typeof b === 'string' ? (JSON.parse(b) as TariffBundle) : b;
}
