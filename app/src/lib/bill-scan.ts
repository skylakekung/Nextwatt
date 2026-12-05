/**
 * Reads the barcodes on a photo of an electricity bill, on the device.
 *
 * Uses zxing-wasm (ZXing-C++ compiled to WebAssembly): the same code runs on
 * iOS, Android and the web, works offline, and the photo never leaves the
 * phone. The .wasm file is bundled with the app; the library's default of
 * fetching it from a public CDN is replaced below.
 *
 * Loaded with a dynamic import from the bill form, so the ~1 MB decoder is
 * only downloaded/parsed when someone actually scans.
 */
import { prepareZXingModule, readBarcodes, type ReaderOptions } from 'zxing-wasm/reader';
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { interpretBillBarcodes, type BillScan } from './bill-barcode.ts';
import { assertImageFits, readImageSize } from './image-size.ts';

let configured = false;

/** Tests pass the .wasm bytes directly; the app serves the bundled file. */
export function configureBarcodeReader(overrides?: { wasmBinary: ArrayBuffer }): void {
  prepareZXingModule({
    overrides: overrides ?? { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    fireImmediately: false,
  });
  configured = true;
}

const OPTIONS: ReaderOptions = {
  formats: ['Code128', 'QRCode'],
  tryHarder: true,
  tryRotate: true,
  tryDownscale: true,
  maxNumberOfSymbols: 8,
  textMode: 'Plain',
};

/** Decodes every bill barcode in the image (JPEG/PNG bytes or a File). */
export async function readBillBarcodes(image: Blob | Uint8Array): Promise<string[]> {
  if (image instanceof Blob) assertImageFits(image.size, await readImageSize(image));
  if (!configured) configureBarcodeReader();
  const results = await readBarcodes(image, OPTIONS);
  return [...new Set(results.filter((r) => r.isValid && r.text).map((r) => r.text))];
}

export async function scanBill(image: Blob | Uint8Array): Promise<BillScan & { codes: number }> {
  const texts = await readBillBarcodes(image);
  return { ...interpretBillBarcodes(texts), codes: texts.length };
}
