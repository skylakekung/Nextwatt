/**
 * Understands the barcodes printed on Thai electricity bills.
 *
 * Worked out from real PEA bills (2560–2569 BE) and a local concession
 * utility's bill; see docs/BILL-BARCODES.md for the samples and reasoning.
 *
 * 1. Payment barcode (national bill-payment standard, every utility):
 *      "|" biller-ID(15) CR ref1 CR ref2 CR amount-in-satang
 *    Printed as "|099400016550100 020012345678 660429 505703".
 *    → the amount due. Ref2 differs by utility (a date), so it is not used.
 * 2. PEA's own barcode (PEA bills only), 34 digits:
 *      office(3+5) period(YYMM, BE) 07 invoice(12) kWh(6) check(2)
 *    Printed as "00414202 6604 07 000014246743 000920 45".
 *    → billing month and kWh. The office letter is its alphabet position (D → 004).
 * 3. Thai QR payment (EMVCo) codes → the amount (tag 54), when present.
 *
 * Everything here is pure string parsing: no images, no network.
 */
import { billingCycleFor } from '@nextwatt/shared';

export type PaymentBarcode = { billerId: string; ref1: string; ref2: string; amount: number };
export type PeaBillBarcode = { office: string; year: number; month: number; invoiceNo: string; kwh: number };

export type BillScan = {
  /** Amount due in baht. */
  amount: number | null;
  /** Billed units (PEA only). */
  kwh: number | null;
  /** Billing month, Gregorian year (PEA only). The meter is read in this month. */
  period: { year: number; month: number } | null;
  invoiceNo: string | null;
  utility: 'pea' | 'other' | null;
};

/** National bill-payment barcode. Fields are separated by CR when scanned, spaces when printed. */
export function parsePaymentBarcode(text: string): PaymentBarcode | null {
  const t = text.trim();
  if (!t.startsWith('|')) return null;
  const f = t.slice(1).split(/[\r\n\t ]+/).filter(Boolean);
  if (f.length !== 4) return null;
  const [billerId, ref1, ref2, amount] = f as [string, string, string, string];
  if (!/^\d{15}$/.test(billerId) || !/^\d{1,12}$/.test(amount)) return null;
  return { billerId, ref1, ref2, amount: Number(amount) / 100 };
}

/** PEA's internal 34-digit bill barcode. */
export function parsePeaBarcode(text: string): PeaBillBarcode | null {
  const d = text.replace(/\s+/g, '');
  const m = /^(\d{3})(\d{5})(\d{2})(\d{2})(\d{2})(\d{12})(\d{6})(\d{2})$/.exec(d);
  if (!m) return null;
  const [, letterNo, officeNo, yy, mm, , invoiceNo, kwh] = m as unknown as string[];
  const letter = Number(letterNo);
  const month = Number(mm);
  if (letter < 1 || letter > 26 || month < 1 || month > 12) return null;
  // Two-digit Buddhist-era year: 60 → 2560 BE → 2017.
  const year = 2500 + Number(yy) - 543;
  return { office: String.fromCharCode(64 + letter) + officeNo, year, month, invoiceNo: invoiceNo!, kwh: Number(kwh) };
}

/** Thai QR payment (EMVCo merchant-presented) — returns the amount if the code carries one. */
export function parseQrPaymentAmount(text: string): number | null {
  const t = text.trim();
  if (!t.startsWith('000201') || t.length < 20) return null;
  if (!crcOk(t)) return null;
  const tags = new Map<string, string>();
  for (let i = 0; i + 4 <= t.length; ) {
    const tag = t.slice(i, i + 2);
    const len = Number(t.slice(i + 2, i + 4));
    if (!Number.isInteger(len)) return null;
    tags.set(tag, t.slice(i + 4, i + 4 + len));
    i += 4 + len;
  }
  const amt = tags.get('54');
  if (!amt || !/^\d+(\.\d{1,2})?$/.test(amt)) return null;
  return Number(amt);
}

/** EMVCo CRC: CRC-16/CCITT-FALSE over everything up to and including "6304". */
function crcOk(t: string): boolean {
  const at = t.lastIndexOf('6304');
  if (at < 0 || at + 8 !== t.length) return false;
  let crc = 0xffff;
  for (const ch of t.slice(0, at + 4)) {
    crc ^= ch.charCodeAt(0) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0') === t.slice(at + 4).toUpperCase();
}

/** Combines everything decoded from one bill photo. */
export function interpretBillBarcodes(texts: string[]): BillScan {
  let amount: number | null = null;
  let pea: PeaBillBarcode | null = null;
  let qrAmount: number | null = null;
  for (const text of texts) {
    const pay = parsePaymentBarcode(text);
    if (pay && pay.amount > 0 && amount === null) amount = pay.amount;
    pea ??= parsePeaBarcode(text);
    qrAmount ??= parseQrPaymentAmount(text);
  }
  amount ??= qrAmount;
  return {
    amount,
    kwh: pea ? pea.kwh : null,
    period: pea ? { year: pea.year, month: pea.month } : null,
    invoiceNo: pea ? pea.invoiceNo : null,
    utility: pea ? 'pea' : amount !== null ? 'other' : null,
  };
}

/**
 * The billing cycle that ends in the bill's month, using the home's meter-read day.
 * (On every sampled PEA bill the meter was read in the bill's month.)
 */
export function periodForBillMonth(year: number, month: number, meterReadDay: number): { start: string; end: string } {
  // From the last day of the bill's month, the previous cycle is the one ending on that month's read day.
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const { start, end } = billingCycleFor(`${year}-${String(month).padStart(2, '0')}-${String(last).padStart(2, '0')}`, meterReadDay, -1);
  return { start, end };
}
