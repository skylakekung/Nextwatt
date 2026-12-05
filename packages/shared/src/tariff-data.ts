/**
 * Reference tariff data shipped as the server's seed bundle.
 *
 * The mobile app never bundles this file: it downloads the bundle from
 * GET /v1/reference/tariffs and caches it with its retrieval time. Updating Ft,
 * VAT or a schedule means publishing a new bundle revision on the server
 * (see docs/TARIFFS.md and `npm run tariffs:import -w @nextwatt/server`).
 *
 * Every figure below was checked against the primary source listed on it on
 * the `verifiedAt` date. Residential low-voltage categories only.
 */
import type { SourceRef, TariffBundle, TariffSchedule } from './tariffs.ts';

const MEA_RES: SourceRef = {
  title: 'อัตราค่าไฟฟ้า ประเภทที่ 1 บ้านอยู่อาศัย (เริ่มใช้ค่าไฟฟ้าประจำเดือนกันยายน 2569)',
  url: 'https://www.mea.or.th/our-services/service-rates/other/D5xEaEwgU',
  publisher: 'การไฟฟ้านครหลวง (MEA)',
  verifiedAt: '2026-12-05',
};

const PEA_RES: SourceRef = {
  title: 'โครงสร้างอัตราค่าไฟฟ้าปี 2569 (มีผลบังคับใช้ตั้งแต่ค่าไฟฟ้าประจำเดือนกันยายน 2569)',
  url: 'https://www.pea.co.th/sites/default/files/users/user34/attachments/Electricity_Tariff_SEP_2026_3.pdf',
  publisher: 'การไฟฟ้าส่วนภูมิภาค (PEA)',
  verifiedAt: '2026-12-05',
};

const EFFECTIVE = '2026-09-01';

/** 1.1.1 / MEA 1.1: small meters (≤5 A) using ≤150 kWh per month. */
const SMALL_TIERS = [
  { upTo: 15, rate: 2.3488 },
  { upTo: 25, rate: 2.9882 },
  { upTo: 200, rate: 3.0 },
  { upTo: 400, rate: 4.1584 },
  { upTo: null, rate: 4.3583 },
];

/** 1.1.2 / MEA 1.2: usage above 150 kWh per month or meters above 5 A. */
const STANDARD_TIERS = [
  { upTo: 200, rate: 3.0 },
  { upTo: 400, rate: 4.1584 },
  { upTo: null, rate: 4.3583 },
];

function residential(provider: 'MEA' | 'PEA'): TariffSchedule[] {
  const src = provider === 'MEA' ? MEA_RES : PEA_RES;
  const p = provider.toLowerCase();
  return [
    {
      id: `${p}-res-small-2026-09`,
      provider,
      code: provider === 'MEA' ? '1.1' : '1.1.1',
      plan: 'normal',
      meterClass: 'small',
      nameTh: 'บ้านอยู่อาศัย ใช้ไม่เกิน 150 หน่วยต่อเดือน',
      effectiveFrom: EFFECTIVE,
      effectiveUntil: null,
      serviceCharge: 8.19,
      energy: { type: 'progressive', tiers: SMALL_TIERS },
      source: src,
      notes:
        provider === 'PEA'
          ? 'ใช้กับมิเตอร์ไม่เกิน 5 แอมป์ ถ้าใช้เกิน 150 หน่วยติดต่อกัน 3 เดือน เดือนถัดไปจะคิดอัตรา 1.1.2'
          : 'ใช้กับบ้านที่ใช้ไฟไม่เกิน 150 หน่วยต่อเดือน',
    },
    {
      id: `${p}-res-standard-2026-09`,
      provider,
      code: provider === 'MEA' ? '1.2' : '1.1.2',
      plan: 'normal',
      meterClass: 'standard',
      nameTh: 'บ้านอยู่อาศัย ใช้เกิน 150 หน่วยต่อเดือน',
      effectiveFrom: EFFECTIVE,
      effectiveUntil: null,
      serviceCharge: 24.62,
      energy: { type: 'progressive', tiers: STANDARD_TIERS },
      source: src,
    },
    {
      id: `${p}-res-tou-lv-2026-09`,
      provider,
      code: provider === 'MEA' ? '1.3.2' : '1.2.2',
      plan: 'tou',
      meterClass: null,
      nameTh: provider === 'MEA' ? 'บ้านอยู่อาศัย อัตรา TOU แรงดันต่ำกว่า 12 kV' : 'บ้านอยู่อาศัย อัตรา TOU แรงดันต่ำกว่า 22 kV',
      effectiveFrom: EFFECTIVE,
      effectiveUntil: null,
      serviceCharge: 24.62,
      energy: { type: 'tou', peakRate: 5.7982, offPeakRate: 2.6369 },
      source: src,
    },
  ];
}

export const SEED_TARIFF_BUNDLE: TariffBundle = {
  schemaVersion: 1,
  revision: 1,
  publishedAt: '2026-12-05T00:00:00.000Z',
  schedules: [...residential('MEA'), ...residential('PEA')],
  ft: [
    {
      from: '2026-05-01',
      until: '2026-09-01',
      satangPerKwh: 16.23,
      source: {
        title: 'อัตราค่าไฟฟ้าโดยอัตโนมัติ (Ft) — ตารางค่า Ft ขายปลีก',
        url: 'https://www.erc.or.th/th/automatic/',
        publisher: 'สำนักงานคณะกรรมการกำกับกิจการพลังงาน (กกพ.)',
        verifiedAt: '2026-12-05',
      },
    },
    {
      from: '2026-09-01',
      until: '2027-01-01',
      satangPerKwh: 16.23,
      source: {
        title: 'ค่า Ft ประจำเดือนกันยายน – ธันวาคม 2569 (มติ กกพ. 22 ก.ค. 2569)',
        url: 'https://www.pea.co.th/sites/default/files/ft/2026/Ft%20surcharge%20SEP-DEC%202026_Final.pdf',
        publisher: 'สำนักงานคณะกรรมการกำกับกิจการพลังงาน (กกพ.) ผ่าน กฟภ.',
        verifiedAt: '2026-12-05',
      },
    },
  ],
  vat: [
    {
      from: '2025-10-01',
      until: '2027-10-01',
      rate: 0.07,
      source: {
        title: 'Royal Decree extending the reduced 7% VAT rate to 30 September 2027',
        url: 'https://kpmg.com/us/en/taxnewsflash/news/2026/09/thailand-reduced-7-percent-vat-rate-extended-through-september-2027.html',
        publisher: 'กรมสรรพากร (via KPMG Tax News Flash)',
        verifiedAt: '2026-12-05',
      },
    },
  ],
  touWindow: {
    peakDays: [1, 2, 3, 4, 5],
    peakStartHour: 9,
    peakEndHour: 22,
    description:
      'On-Peak จันทร์–ศุกร์ 09:00–22:00 · Off-Peak 22:00–09:00 วันจันทร์–ศุกร์ และทั้งวันในวันเสาร์ อาทิตย์ วันแรงงาน และวันหยุดราชการตามปกติ (ไม่รวมวันหยุดชดเชย)',
  },
};
