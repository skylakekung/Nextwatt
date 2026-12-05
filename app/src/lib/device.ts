/** Device helpers: image resize, file export/share, external links, app info. */
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { assertImageFits, readImageSize } from './image-size.ts';
import { tr } from '../i18n.ts';

declare const __APP_VERSION__: string;
/** From app/package.json, injected at build time by Vite. */
export const APP_VERSION = __APP_VERSION__;

export function platformName(): string {
  return Capacitor.getPlatform();
}

/** Resize an image file to a square JPEG data URL (≤ 256 px, for avatars). */
export async function resizeImage(file: File, size = 256, quality = 0.82): Promise<string> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) && !file.type.startsWith('image/')) throw new Error(tr('ไฟล์ต้องเป็นรูปภาพ'));
  // Refuse oversized images from their header, before the browser decodes them
  // (decoding allocates width × height × 4 bytes and can get the web view killed).
  assertImageFits(file.size, await readImageSize(file));
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error(tr('เปิดรูปนี้ไม่ได้ ลองรูปอื่น')));
      i.src = url;
    });
    // Formats the header reader does not know are checked once decoded.
    assertImageFits(0, { width: img.naturalWidth, height: img.naturalHeight });
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(tr('ย่อรูปไม่สำเร็จ'));
    ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
    let out = canvas.toDataURL('image/jpeg', quality);
    if (out.length > 190_000) out = canvas.toDataURL('image/jpeg', 0.6);
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Save a JSON file and open the share sheet (native) or download it (web). */
export async function exportJsonFile(filename: string, data: unknown): Promise<'shared' | 'downloaded'> {
  const json = JSON.stringify(data, null, 2);
  if (Capacitor.isNativePlatform()) {
    const r = await Filesystem.writeFile({ path: filename, data: json, directory: Directory.Cache, encoding: Encoding.UTF8 });
    await Share.share({ title: filename, url: r.uri, dialogTitle: tr('บันทึกหรือส่งไฟล์สำรองข้อมูล') });
    return 'shared';
  }
  const blob = new Blob([json], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'downloaded';
}

export async function shareText(title: string, text: string, url?: string): Promise<boolean> {
  try {
    if (Capacitor.isNativePlatform() || (typeof navigator !== 'undefined' && 'share' in navigator)) {
      await Share.share({ title, text, url, dialogTitle: title });
      return true;
    }
  } catch {
    /* cancelled */
  }
  return false;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export async function openExternal(url: string): Promise<void> {
  if (Capacitor.isNativePlatform()) await Browser.open({ url });
  else window.open(url, '_blank', 'noopener');
}
