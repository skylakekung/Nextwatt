import { tr } from '../i18n.ts';
/**
 * Reads an image's pixel dimensions from its file header, without decoding it.
 *
 * Decoding is where huge images hurt: a few-MB PNG can declare 235,005 ×
 * 123,450 pixels (~116 GB once decoded). Checking the header first lets the
 * app refuse such files before the browser engine tries to allocate them,
 * which on iOS can get the web view killed.
 *
 * Supports PNG, GIF, JPEG, WebP, BMP and HEIC/HEIF/AVIF. Returns null when the
 * format is unknown or the header is malformed.
 */

export type ImageSize = { width: number; height: number };

/** Biggest image accepted for a profile picture. A 48 MP phone photo (8064 × 6048) fits. */
export const IMAGE_LIMITS = {
  maxBytes: 30 * 1024 * 1024,
  maxPixels: 50_000_000,
  maxSide: 12_000,
};

export const IMAGE_TOO_LARGE = tr('รูปนี้ใหญ่เกินไป เลือกรูปที่เล็กกว่า 50 ล้านพิกเซล หรือ 30 MB');

/** Throws IMAGE_TOO_LARGE when the image is over any limit. */
export function assertImageFits(bytes: number, size: ImageSize | null): void {
  if (bytes > IMAGE_LIMITS.maxBytes) throw new Error(IMAGE_TOO_LARGE);
  if (!size) return;
  const { width, height } = size;
  if (width > IMAGE_LIMITS.maxSide || height > IMAGE_LIMITS.maxSide || width * height > IMAGE_LIMITS.maxPixels) throw new Error(IMAGE_TOO_LARGE);
}

type Reader = (offset: number, length: number) => Promise<Uint8Array>;

async function blobBytes(blob: Blob): Promise<ArrayBuffer> {
  return typeof blob.arrayBuffer === 'function' ? blob.arrayBuffer() : new Response(blob).arrayBuffer();
}

export async function readImageSize(file: Blob): Promise<ImageSize | null> {
  const read: Reader = async (offset, length) => new Uint8Array(await blobBytes(file.slice(offset, offset + length)));
  const head = await read(0, 64);
  if (head.length < 12) return null;
  const dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const ascii = (o: number, n: number) => String.fromCharCode(...head.subarray(o, o + n));

  // PNG: signature, then IHDR width/height (big-endian).
  if (head[0] === 0x89 && ascii(1, 3) === 'PNG' && head.length >= 24) return { width: dv.getUint32(16), height: dv.getUint32(20) };
  // GIF: logical screen size (little-endian).
  if (ascii(0, 3) === 'GIF') return { width: dv.getUint16(6, true), height: dv.getUint16(8, true) };
  // BMP: BITMAPINFOHEADER (height may be negative for top-down images).
  if (ascii(0, 2) === 'BM' && head.length >= 26) return { width: Math.abs(dv.getInt32(18, true)), height: Math.abs(dv.getInt32(22, true)) };
  // WebP: RIFF container with VP8 / VP8L / VP8X chunk.
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP' && head.length >= 30) {
    const kind = ascii(12, 4);
    if (kind === 'VP8X') return { width: 1 + (head[24] | (head[25] << 8) | (head[26] << 16)), height: 1 + (head[27] | (head[28] << 8) | (head[29] << 16)) };
    if (kind === 'VP8L') {
      const b = dv.getUint32(21, true);
      return { width: 1 + (b & 0x3fff), height: 1 + ((b >>> 14) & 0x3fff) };
    }
    if (kind === 'VP8 ') return { width: dv.getUint16(26, true) & 0x3fff, height: dv.getUint16(28, true) & 0x3fff };
    return null;
  }
  // JPEG: walk the segments to the first start-of-frame marker.
  if (head[0] === 0xff && head[1] === 0xd8) return jpegSize(read);
  // HEIC / HEIF / AVIF: ISO-BMFF; the 'ispe' box holds the image size.
  if (ascii(4, 4) === 'ftyp') return heifSize(read);
  return null;
}

async function jpegSize(read: Reader): Promise<ImageSize | null> {
  let pos = 2;
  for (let guard = 0; guard < 500; guard++) {
    const m = await read(pos, 9);
    if (m.length < 4 || m[0] !== 0xff) return null;
    const marker = m[1];
    if (marker === 0xff) {
      pos += 1; // fill byte
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      pos += 2; // markers without a length
      continue;
    }
    const len = (m[2] << 8) | m[3];
    // SOF0–SOF15 except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (m.length < 9) return null;
      return { height: (m[5] << 8) | m[6], width: (m[7] << 8) | m[8] };
    }
    if (marker === 0xd9 || marker === 0xda || len < 2) return null; // end of image / scan data before any frame
    pos += 2 + len;
  }
  return null;
}

async function heifSize(read: Reader): Promise<ImageSize | null> {
  // The metadata ('meta' box, containing 'ispe') is near the start; scan the first 256 KB.
  const buf = await read(0, 256 * 1024);
  let best: ImageSize | null = null;
  for (let i = 4; i + 16 <= buf.length; i++) {
    if (buf[i] === 0x69 && buf[i + 1] === 0x73 && buf[i + 2] === 0x70 && buf[i + 3] === 0x65) {
      // 'ispe' FullBox: version/flags (4), width (4), height (4)
      const dv = new DataView(buf.buffer, buf.byteOffset + i + 8, 8);
      const size = { width: dv.getUint32(0), height: dv.getUint32(4) };
      // HEIC photos are stored as tiles plus the full image; keep the largest.
      if (!best || size.width * size.height > best.width * best.height) best = size;
    }
  }
  return best;
}
