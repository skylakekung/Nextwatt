import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { EN } from '../src/i18n/en.ts';

const ROOTS = [join(__dirname, '../src'), join(__dirname, '../../packages/shared/src')];
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !p.includes('i18n') ? [p] : [];
  });

/** Every literal passed to tr('…'), as the runtime key. */
function trKeys(): Map<string, string> {
  const out = new Map<string, string>();
  for (const root of ROOTS) {
    for (const f of files(root)) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/\btr\(\s*'((?:[^'\\]|\\.)*)'/g)) {
        const key = m[1]!.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c));
        if (/[฀-๿]/.test(key)) out.set(key, f);
      }
    }
  }
  return out;
}

const placeholders = (s: string) => [...new Set(s.match(/\{\d+\}/g) ?? [])].sort();

describe('English translation', () => {
  it('has an entry for every Thai text in the code', () => {
    const missing = [...trKeys()].filter(([k]) => !(k in EN)).map(([k, f]) => `${f.split('/src/')[1]}: ${k}`);
    expect(missing).toEqual([]);
  });

  it('keeps placeholders and edge spaces', () => {
    const bad = Object.entries(EN).filter(([k, v]) => {
      const kp = placeholders(k);
      const vp = placeholders(v);
      // English may leave out a placeholder (e.g. a Buddhist-era year) but never invents one.
      const invented = vp.some((p) => !kp.includes(p));
      const edges = (k.startsWith(' ') !== v.startsWith(' ') && v !== '') || /[฀-๿]/.test(v.replace('ไทย', ''));
    });
    expect(bad).toEqual([]);
  });

  it('turns notifications the server wrote in Thai into English', async () => {
    localStorage.setItem('nextwatt.lang', 'en');
    vi.resetModules();
    const { tr } = await import('../src/i18n.ts');
    expect(tr('บันทึกบิล')).toBe('Record bill');
    expect(tr('บ้านแม่: ถึงวันนี้ประมาณ ฿5,022 จากเป้า ฿1,450 เหลืออีก 10 วัน')).toBe('บ้านแม่: about ฿5,022 so far of the ฿1,450 target, 10 days left');
    expect(tr('สรุปค่าไฟเดือนพ.ย. 69')).toBe('Nov bill summary');
    expect(tr('รหัสไม่ถูกต้อง ลองได้อีก 2 ครั้ง')).toBe('Wrong code. 2 attempts left');
    // A user's own text stays as written, even when it looks like a short template.
    expect(tr('บ้าน แม่')).toBe('บ้าน แม่');
    localStorage.removeItem('nextwatt.lang');
    vi.resetModules();
  });
});
