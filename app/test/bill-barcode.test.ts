import { describe, expect, it } from 'vitest';
import { interpretBillBarcodes, parsePaymentBarcode, parsePeaBarcode, parseQrPaymentAmount, periodForBillMonth } from '../src/lib/bill-barcode.ts';

// Digit layouts copied from real bills; account numbers (ref1) replaced with fake ones.
const CR = '\r';
const pay = (biller: string, ref1: string, ref2: string, amount: string) => `|${biller}${CR}${ref1}${CR}${ref2}${CR}${amount}`;

function crc16(s: string): string {
  let crc = 0xffff;
  for (const ch of s) {
    crc ^= ch.charCodeAt(0) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
const tlv = (tag: string, v: string) => `${tag}${String(v.length).padStart(2, '0')}${v}`;
function thaiQr(amount: string | null): string {
  const body = tlv('00', '01') + tlv('01', '12') + tlv('30', tlv('00', 'A000000677010112') + tlv('01', '099400016550100') + tlv('02', '020000000001')) + tlv('53', '764') + (amount ? tlv('54', amount) : '') + tlv('58', 'TH') + '6304';
  return body + crc16(body);
}

describe('payment barcode (every utility)', () => {
  it('reads the amount in satang, scanned (CR) or printed (spaces)', () => {
    expect(parsePaymentBarcode(pay('099400016550100', '020000000001', '600205', '21320'))).toEqual({ billerId: '099400016550100', ref1: '020000000001', ref2: '600205', amount: 213.2 });
    expect(parsePaymentBarcode('|099400016550200 020000000002 660429 505703')?.amount).toBe(5057.03);
    expect(parsePaymentBarcode(pay('099400016550100', '020000000003', '621024', '133443'))?.amount).toBe(1334.43);
    expect(parsePaymentBarcode(pay('099400016550100', '020000000004', '691124', '200983'))?.amount).toBe(2009.83);
    // A non-PEA utility: ref2 is a date in another format, the amount is still last.
    expect(parsePaymentBarcode(pay('099400024977200', '405000001', '10082564', '31824918'))?.amount).toBe(318249.18);
  });

  it('rejects other codes', () => {
    expect(parsePaymentBarcode('020000000001 15')).toBeNull();
    expect(parsePaymentBarcode('|12345 1 2 3')).toBeNull();
    expect(parsePaymentBarcode('|099400016550100 020000000001 600205')).toBeNull();
  });
});

describe('PEA bill barcode', () => {
  it('reads office, billing month, invoice and kWh', () => {
    expect(parsePeaBarcode('00811101 6001 07 000056745535 000056 17')).toEqual({ office: 'H11101', year: 2017, month: 1, invoiceNo: '000056745535', kwh: 56 });
    expect(parsePeaBarcode('0060340163070700002697120900056390')).toEqual({ office: 'F03401', year: 2020, month: 7, invoiceNo: '000026971209', kwh: 563 });
    expect(parsePeaBarcode('00414202 6604 07 000014246743 000920 45')).toMatchObject({ office: 'D14202', year: 2023, month: 4, kwh: 920 });
    expect(parsePeaBarcode('00709104 6210 07 000064706546 000330 30')).toMatchObject({ year: 2019, month: 10, kwh: 330 });
  });

  it('rejects impossible months, offices or lengths', () => {
    expect(parsePeaBarcode('00811101 6013 07 000056745535 000056 17')).toBeNull();
    expect(parsePeaBarcode('02711101 6001 07 000056745535 000056 17')).toBeNull();
    expect(parsePeaBarcode('3030101405 001900')).toBeNull();
    expect(parsePeaBarcode('6407 99521 31824918 0 31 10082564')).toBeNull();
  });
});

describe('Thai QR payment', () => {
  it('reads tag 54 when the checksum is valid', () => {
    expect(parseQrPaymentAmount(thaiQr('2392.93'))).toBe(2392.93);
    expect(parseQrPaymentAmount(thaiQr(null))).toBeNull();
    expect(parseQrPaymentAmount(thaiQr('2392.93').replace('2392.93', '9392.93'))).toBeNull();
    expect(parseQrPaymentAmount('https://www.pea.co.th')).toBeNull();
  });
});

describe('interpretBillBarcodes', () => {
  it('combines a PEA bill: amount, kWh and billing month', () => {
    const r = interpretBillBarcodes(['020000000001 61', '00603401 6307 07 000026971209 000563 90', pay('099400016550100', '020000000001', '630723', '239293')]);
    expect(r).toEqual({ amount: 2392.93, kwh: 563, period: { year: 2020, month: 7 }, invoiceNo: '000026971209', utility: 'pea' });
  });

  it('gets only the amount from other utilities, or from a payment QR', () => {
    expect(interpretBillBarcodes(['3030101405 001900', '6407 99521 31824918 0 31 10082564', pay('099400024977200', '405000001', '10082564', '31824918')])).toEqual({ amount: 318249.18, kwh: null, period: null, invoiceNo: null, utility: 'other' });
    expect(interpretBillBarcodes([thaiQr('1334.43')])).toMatchObject({ amount: 1334.43, utility: 'other' });
  });

  it('finds nothing in unrelated codes', () => {
    expect(interpretBillBarcodes(['https://www.pea.co.th', '8851234567890'])).toEqual({ amount: null, kwh: null, period: null, invoiceNo: null, utility: null });
  });
});

describe('periodForBillMonth', () => {
  it('ends on the meter-read day in the bill month', () => {
    expect(periodForBillMonth(2023, 4, 22)).toEqual({ start: '2023-03-22', end: '2023-04-22' });
    expect(periodForBillMonth(2017, 1, 29)).toEqual({ start: '2016-12-29', end: '2017-01-29' });
    expect(periodForBillMonth(2023, 3, 31)).toEqual({ start: '2023-02-28', end: '2023-03-31' });
  });
});
