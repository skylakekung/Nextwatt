/**
 * Publish a new tariff bundle: `npm run tariffs:import -w @nextwatt/server -- path/to/bundle.json`
 * The file must follow the TariffBundle type (packages/shared/src/tariffs.ts)
 * and carry a revision higher than the one currently published. Every
 * schedule, Ft period and VAT period must name its source.
 */
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { loadConfig } from '../config.ts';
import { connect } from '../db/index.ts';
import { localDate } from '@nextwatt/shared';

const source = z.object({ title: z.string().min(3), url: z.url(), publisher: z.string().min(2), verifiedAt: localDate });
const bundleSchema = z.object({
  schemaVersion: z.literal(1),
  revision: z.number().int().positive(),
  publishedAt: z.iso.datetime(),
  schedules: z.array(
    z.object({
      id: z.string().min(3),
      provider: z.enum(['MEA', 'PEA']),
      code: z.string(),
      plan: z.enum(['normal', 'tou']),
      meterClass: z.enum(['small', 'standard']).nullable(),
      nameTh: z.string(),
      effectiveFrom: localDate,
      effectiveUntil: localDate.nullable(),
      serviceCharge: z.number().min(0),
      energy: z.union([
        z.object({ type: z.literal('progressive'), tiers: z.array(z.object({ upTo: z.number().positive().nullable(), rate: z.number().positive() })).min(1) }),
        z.object({ type: z.literal('tou'), peakRate: z.number().positive(), offPeakRate: z.number().positive() }),
      ]),
      source,
      notes: z.string().optional(),
    }),
  ).min(1),
  ft: z.array(z.object({ from: localDate, until: localDate, satangPerKwh: z.number(), source })).min(1),
  vat: z.array(z.object({ from: localDate, until: localDate.nullable(), rate: z.number().min(0).max(0.5), source })).min(1),
  touWindow: z.object({ peakDays: z.array(z.number().int().min(0).max(6)), peakStartHour: z.number(), peakEndHour: z.number(), description: z.string() }),
});

const file = process.argv[2];
if (!file) {
  console.error('usage: tariffs:import <bundle.json>');
  process.exit(2);
}
const bundle = bundleSchema.parse(JSON.parse(await readFile(file, 'utf8')));
const config = loadConfig();
const db = await connect(config.DATABASE_URL, config.DATABASE_SSL);
const cur = await db.query<{ r: number | null }>('SELECT max(revision) AS r FROM tariff_bundles');
if (cur.rows[0].r !== null && bundle.revision <= Number(cur.rows[0].r)) {
  console.error(`revision ${bundle.revision} must be greater than the published revision ${cur.rows[0].r}`);
  process.exit(1);
}
await db.query('INSERT INTO tariff_bundles(revision, bundle) VALUES ($1, $2)', [bundle.revision, JSON.stringify(bundle)]);
console.log(`published tariff bundle revision ${bundle.revision}`);
await db.close();
