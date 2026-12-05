/**
 * End-to-end: draw a bill's barcodes into one PNG (like a photo of the bill),
 * then run the app's real decoder on it.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { prepareZXingModule as prepareWriter, writeBarcode } from 'zxing-wasm/full';
import { configureBarcodeReader, readBillBarcodes, scanBill } from '../src/lib/bill-scan.ts';

const dist = join(dirname(createRequire(import.meta.url).resolve('zxing-wasm/full')), '..', '..');
const wasm = (name: string) => {
  const b = readFileSync(join(dist, name));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

beforeAll(() => {
  prepareWriter({ overrides: { wasmBinary: wasm('full/zxing_full.wasm') }, fireImmediately: false });
  configureBarcodeReader({ wasmBinary: wasm('reader/zxing_reader.wasm') });
});

function crc32(buf: Uint8Array): number {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

/** Minimal 8-bit grayscale PNG encoder. */
function png(width: number, height: number, gray: Uint8Array): Uint8Array {
  const raw = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y++) raw.set(gray.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length);
    out.set([...type].map((c) => c.charCodeAt(0)), 4);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, width);
  new DataView(ihdr.buffer).setUint32(4, height);
  ihdr.set([8, 0, 0, 0, 0], 8);
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const file = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    file.set(p, o);
    o += p.length;
  }
  return file;
}

/** Draws barcodes one under another on a white "page", each scaled up like on paper. */
async function billImage(codes: { text: string; format: 'Code128' | 'QRCode' }[]): Promise<Uint8Array> {
  const scale = 3;
  const symbols = await Promise.all(codes.map(async (c) => (await writeBarcode(c.text, { format: c.format })).symbol));
  const width = Math.max(...symbols.map((s) => s.width * scale)) + 120;
  const height = symbols.reduce((h, s) => h + s.height * scale + 80, 80);
  const page = new Uint8Array(width * height).fill(255);
  let top = 80;
  for (const s of symbols) {
    for (let y = 0; y < s.height * scale; y++) {
      for (let x = 0; x < s.width * scale; x++) {
        page[(top + y) * width + 60 + x] = s.data[Math.floor(y / scale) * s.width + Math.floor(x / scale)]!;
      }
    }
    top += s.height * scale + 80;
  }
  return png(width, height, page);
}

const PAY = '|099400016550100\r020000000001\r630723\r239293';

describe('scanning a bill photo on the device', () => {
  it('reads all PEA barcodes and fills amount, kWh and billing month', async () => {
    const image = await billImage([
      { text: '02000000000161', format: 'Code128' },
      { text: '0060340163070700002697120900056390', format: 'Code128' },
      { text: PAY, format: 'Code128' },
    ]);
    const r = await scanBill(image);
    expect(r).toMatchObject({ amount: 2392.93, kwh: 563, period: { year: 2020, month: 7 }, utility: 'pea', codes: 3 });
  });

  it('gets the amount from another utility’s bill', async () => {
    const image = await billImage([
      { text: '3030101405001900', format: 'Code128' },
      { text: '|099400024977200\r405000001\r10082564\r31824918', format: 'Code128' },
    ]);
    expect(await scanBill(image)).toMatchObject({ amount: 318249.18, kwh: null, period: null, utility: 'other' });
  });

  it('reports nothing for a photo without bill barcodes', async () => {
    const blank = png(400, 300, new Uint8Array(400 * 300).fill(255));
    expect(await readBillBarcodes(blank)).toEqual([]);
    expect(await scanBill(blank)).toMatchObject({ amount: null, utility: null, codes: 0 });
  });
});
