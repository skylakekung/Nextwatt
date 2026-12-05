import { describe, expect, it, vi } from 'vitest';
import { IMAGE_LIMITS, IMAGE_TOO_LARGE, assertImageFits, readImageSize } from '../src/lib/image-size.ts';
import { resizeImage } from '../src/lib/device.ts';

const u32be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16be = (n: number) => [(n >>> 8) & 255, n & 255];
const u16le = (n: number) => [n & 255, (n >>> 8) & 255];
const u24le = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];
const u32le = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const blob = (...parts: number[][]) => new Blob([new Uint8Array(parts.flat())]);

/** Just the PNG header: enough to declare any size, like a decompression bomb. */
const png = (w: number, h: number) => blob([0x89, ...ascii('PNG'), 0x0d, 0x0a, 0x1a, 0x0a], u32be(13), ascii('IHDR'), u32be(w), u32be(h), [1, 0, 0, 0, 0], u32be(0));

function jpeg(w: number, h: number, { app1Bytes = 0, sof = 0xc0 } = {}) {
  const app1 = app1Bytes ? [0xff, 0xe1, ...u16be(app1Bytes + 2), ...new Array(app1Bytes).fill(0)] : [];
  return blob([0xff, 0xd8], [0xff, 0xe0, ...u16be(16), ...ascii('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0], app1, [0xff, sof, ...u16be(17), 8, ...u16be(h), ...u16be(w), 3], new Array(15).fill(0), [0xff, 0xd9]);
}

describe('readImageSize', () => {
  it('reads PNG, GIF, BMP and WebP headers', async () => {
    expect(await readImageSize(png(235005, 123450))).toEqual({ width: 235005, height: 123450 });
    expect(await readImageSize(blob(ascii('GIF89a'), u16le(640), u16le(480), new Array(8).fill(0)))).toEqual({ width: 640, height: 480 });
    expect(await readImageSize(blob(ascii('BM'), new Array(16).fill(0), u32le(800), u32le(-600 >>> 0), new Array(8).fill(0)))).toEqual({ width: 800, height: 600 });
    const riff = (chunk: string, body: number[]) => blob(ascii('RIFF'), u32le(100), ascii('WEBP'), ascii(chunk), u32le(body.length), body, new Array(8).fill(0));
    expect(await readImageSize(riff('VP8X', [0x10, 0, 0, 0, ...u24le(19999), ...u24le(9999)]))).toEqual({ width: 20000, height: 10000 });
    const vp8l = (1023 & 0x3fff) | ((767 & 0x3fff) << 14);
    expect(await readImageSize(riff('VP8L', [0x2f, ...u32le(vp8l)]))).toEqual({ width: 1024, height: 768 });
    expect(await readImageSize(riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...u16le(320), ...u16le(240)]))).toEqual({ width: 320, height: 240 });
  });

  it('finds the JPEG frame even after a large metadata block, for baseline and progressive', async () => {
    expect(await readImageSize(jpeg(4032, 3024))).toEqual({ width: 4032, height: 3024 });
    expect(await readImageSize(jpeg(65535, 65535, { app1Bytes: 60_000, sof: 0xc2 }))).toEqual({ width: 65535, height: 65535 });
  });

  it('reads HEIC sizes and keeps the full image over its tiles', async () => {
    const ispe = (w: number, h: number) => [...u32be(20), ...ascii('ispe'), 0, 0, 0, 0, ...u32be(w), ...u32be(h)];
    const heic = blob(u32be(24), ascii('ftypheic'), u32be(0), ascii('mif1heic'), ispe(512, 512), ispe(4032, 3024), ispe(512, 512));
    expect(await readImageSize(heic)).toEqual({ width: 4032, height: 3024 });
  });

  it('returns null for unknown or truncated files', async () => {
    expect(await readImageSize(blob(ascii('hello world, not an image')))).toBeNull();
    expect(await readImageSize(blob([0xff, 0xd8, 0xff, 0xe0, 0, 16, 1, 2]))).toBeNull();
    expect(await readImageSize(blob([1, 2, 3]))).toBeNull();
  });
});

describe('assertImageFits', () => {
  it('accepts normal photos, including 48 MP phone photos', () => {
    expect(() => assertImageFits(5_000_000, { width: 4032, height: 3024 })).not.toThrow();
    expect(() => assertImageFits(20_000_000, { width: 8064, height: 6048 })).not.toThrow();
    expect(() => assertImageFits(1000, null)).not.toThrow();
  });

  it('rejects too many pixels, too long a side, or too many bytes', () => {
    expect(() => assertImageFits(3_500_000, { width: 235005, height: 123450 })).toThrow(IMAGE_TOO_LARGE);
    expect(() => assertImageFits(30_000, { width: 16000, height: 16000 })).toThrow(IMAGE_TOO_LARGE);
    expect(() => assertImageFits(1000, { width: 12001, height: 100 })).toThrow(IMAGE_TOO_LARGE);
    expect(() => assertImageFits(1000, { width: 8000, height: 7000 })).toThrow(IMAGE_TOO_LARGE);
    expect(() => assertImageFits(IMAGE_LIMITS.maxBytes + 1, null)).toThrow(IMAGE_TOO_LARGE);
  });
});

describe('resizeImage', () => {
  it('refuses a huge PNG before the browser ever decodes it', async () => {
    const createObjectURL = vi.fn(() => 'blob:never');
    Object.assign(URL, { createObjectURL });
    const bomb = new File([png(235005, 123450)], 'bomb.png', { type: 'image/png' });
    await expect(resizeImage(bomb)).rejects.toThrow(IMAGE_TOO_LARGE);
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
