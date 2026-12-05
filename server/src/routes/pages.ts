/**
 * Small server-rendered web pages:
 *  /reset-password  password reset form opened from the email link
 *  /invite          invitation landing page; opens the app with the token
 *  /legal/terms, /legal/privacy  hosted legal documents (in-app browser)
 *  /delete-account  web account deletion (Google Play requirement)
 * Tokens travel in the URL fragment (#token=…), which browsers never send to
 * the server, so they cannot leak into logs. Each page gets a strict CSP with
 * a per-request nonce for its one inline script.
 */
import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AppContext } from '../context.ts';
import { DRAFT_NOTICE, PRIVACY, TERMS, type LegalDoc } from '@nextwatt/shared/legal';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function page(reply: FastifyReply, title: string, body: string, script = ''): FastifyReply {
  const nonce = randomBytes(16).toString('base64');
  reply
    .header('Content-Type', 'text/html; charset=utf-8')
    .header(
      'Content-Security-Policy',
      `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
    )
    .header('Referrer-Policy', 'no-referrer')
    .header('Cache-Control', 'no-store');
  return reply.send(`<!doctype html><html lang="th"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · NEXTWATT</title>
<style>
body{margin:0;min-height:100vh;font-family:Poppins,Prompt,system-ui,sans-serif;color:#fff;background:linear-gradient(172deg,#2A615B 0%,#164540 42%,#07322E 78%,#032A27 100%)}
main{max-width:440px;margin:0 auto;padding:48px 24px}
.logo{font-weight:800;font-size:20px;letter-spacing:.14em}.logo span{color:#F3CD7A}
h1{font-size:26px;font-weight:600;margin:28px 0 8px}p,li{color:#D6E4E1;line-height:1.7;font-size:15px}
label{display:block;font-size:14px;color:#D6E4E1;margin:16px 0 6px}
input{box-sizing:border-box;width:100%;height:52px;border-radius:14px;border:1px solid rgba(255,255,255,.18);background:rgba(0,22,20,.42);color:#fff;padding:0 16px;font:inherit;font-size:16px}
button,.btn{display:flex;align-items:center;justify-content:center;width:100%;height:52px;margin-top:24px;border:0;border-radius:26px;background:#F3CD7A;color:#032A27;font:inherit;font-weight:600;font-size:16px;text-decoration:none;cursor:pointer}
.danger{background:#F4A894}.msg{margin-top:16px;padding:12px 16px;border-radius:14px;background:rgba(0,22,20,.42)}
.err{color:#F4A894}.ok{color:#F3CD7A}a{color:#F3CD7A}h2{font-size:17px;margin:24px 0 8px}
code{background:rgba(255,255,255,.08);padding:2px 6px;border-radius:6px;word-break:break-all}
</style></head><body><main><div class="logo">NE<span>XT</span>WATT</div>${body}</main>
${script ? `<script nonce="${nonce}">${script}</script>` : ''}</body></html>`);
}

const RESET_SCRIPT = `
const token = new URLSearchParams(location.hash.slice(1)).get('token');
history.replaceState(null, '', location.pathname);
const f = document.getElementById('f'), m = document.getElementById('m');
if (!token) { m.textContent = 'ลิงก์ไม่ครบ กรุณาเปิดจากอีเมลอีกครั้ง'; m.className = 'msg err'; f.hidden = true; }
f.addEventListener('submit', async (e) => {
  e.preventDefault();
  const p1 = f.p1.value, p2 = f.p2.value;
  if (p1.length < 8) { m.textContent = 'รหัสผ่านอย่างน้อย 8 ตัวอักษร'; m.className = 'msg err'; return; }
  if (p1 !== p2) { m.textContent = 'รหัสผ่านทั้งสองช่องไม่ตรงกัน'; m.className = 'msg err'; return; }
  f.querySelector('button').disabled = true;
  try {
    const r = await fetch('/v1/auth/reset-password', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, password: p1 }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { f.hidden = true; m.textContent = 'ตั้งรหัสผ่านใหม่แล้ว กลับไปเข้าสู่ระบบในแอป NEXTWATT ได้เลย'; m.className = 'msg ok'; }
    else { m.textContent = (j.error && j.error.message) || 'ตั้งรหัสผ่านไม่สำเร็จ'; m.className = 'msg err'; f.querySelector('button').disabled = false; }
  } catch { m.textContent = 'เชื่อมต่อไม่ได้ ลองอีกครั้ง'; m.className = 'msg err'; f.querySelector('button').disabled = false; }
});`;

const INVITE_SCRIPT = `
const token = new URLSearchParams(location.hash.slice(1)).get('token');
const a = document.getElementById('open'), c = document.getElementById('code');
if (token) { a.href = 'nextwatt://invite?token=' + encodeURIComponent(token); c.textContent = token; }
else { a.hidden = true; c.textContent = 'ลิงก์ไม่ครบ'; }`;

const DELETE_SCRIPT = `
const f = document.getElementById('f'), m = document.getElementById('m');
f.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!f.ok.checked) { m.textContent = 'กรุณาติ๊กยืนยันก่อน'; m.className = 'msg err'; return; }
  const show = (t, ok) => { m.textContent = t; m.className = 'msg ' + (ok ? 'ok' : 'err'); };
  try {
    const l = await fetch('/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: f.id.value, password: f.pw.value, device: 'web-delete' }) });
    const lj = await l.json().catch(() => ({}));
    if (!l.ok) return show((lj.error && lj.error.message) || 'เข้าสู่ระบบไม่สำเร็จ');
    const d = await fetch('/v1/me', { method: 'DELETE', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + lj.token }, body: JSON.stringify({ password: f.pw.value, confirm: true }) });
    if (d.status === 204) { f.hidden = true; show('ลบบัญชีและข้อมูลทั้งหมดแล้ว', true); }
    else { const dj = await d.json().catch(() => ({})); show((dj.error && dj.error.message) || 'ลบบัญชีไม่สำเร็จ'); }
  } catch { show('เชื่อมต่อไม่ได้ ลองอีกครั้ง'); }
});`;

function legal(doc: LegalDoc): string {
  return `<h1>${esc(doc.title)}</h1><p>ฉบับที่ ${esc(doc.version)} · มีผลตั้งแต่ ${esc(doc.effectiveDate)}</p>
<p class="msg">${esc(DRAFT_NOTICE)}</p>${doc.intro ? `<p>${esc(doc.intro)}</p>` : ''}
${doc.sections.map((s) => `<h2>${esc(s.heading)}</h2><ul>${s.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`).join('')}`;
}

export function registerPageRoutes(app: FastifyInstance, _ctx: AppContext): void {
  app.get('/reset-password', async (_req, reply) =>
    page(
      reply,
      'ตั้งรหัสผ่านใหม่',
      `<h1>ตั้งรหัสผ่านใหม่</h1><p>รหัสผ่านใหม่ใช้ได้ทั้งการเข้าสู่ระบบด้วยอีเมลและเบอร์โทร</p>
<form id="f"><label for="p1">รหัสผ่านใหม่</label><input id="p1" name="p1" type="password" autocomplete="new-password" minlength="8" required>
<label for="p2">ยืนยันรหัสผ่านใหม่</label><input id="p2" name="p2" type="password" autocomplete="new-password" minlength="8" required>
<button type="submit">ตั้งรหัสผ่านใหม่</button></form><div id="m" role="status" aria-live="polite"></div>`,
      RESET_SCRIPT,
    ),
  );

  app.get('/invite', async (_req, reply) =>
    page(
      reply,
      'คำเชิญเข้าร่วมบ้าน',
      `<h1>คุณได้รับคำเชิญเข้าร่วมบ้าน</h1><p>เปิดแอป NEXTWATT แล้วเข้าสู่ระบบ เพื่อดูรายละเอียดและตอบรับคำเชิญ</p>
<a id="open" class="btn" href="#">เปิดในแอป NEXTWATT</a>
<p>ถ้าแอปไม่เปิด ให้ไปที่ โปรไฟล์ › บ้านของฉัน › เข้าร่วมด้วยลิงก์เชิญ แล้ววางลิงก์นี้หรือรหัสด้านล่าง</p>
<p><code id="code"></code></p>`,
      INVITE_SCRIPT,
    ),
  );

  app.get('/legal/terms', async (_req, reply) => page(reply, TERMS.title, legal(TERMS)));
  app.get('/legal/privacy', async (_req, reply) => page(reply, PRIVACY.title, legal(PRIVACY)));

  app.get('/delete-account', async (_req, reply) =>
    page(
      reply,
      'ลบบัญชี',
      `<h1>ลบบัญชี NEXTWATT</h1><p>ลบแล้วกู้คืนไม่ได้ ชื่อ อีเมล เบอร์โทร บ้านที่คุณเป็นเจ้าของ เครื่องใช้ไฟฟ้า เลขมิเตอร์ และบิลทั้งหมดจะถูกลบถาวร</p>
<p>ลบได้ในแอปที่ ตั้งค่า › ลบบัญชี หรือยืนยันด้วยอีเมลและรหัสผ่านที่นี่</p>
<form id="f"><label for="id">อีเมลหรือเบอร์โทรศัพท์</label><input id="id" name="id" autocomplete="username" required>
<label for="pw">รหัสผ่าน</label><input id="pw" name="pw" type="password" autocomplete="current-password" required>
<label><input type="checkbox" name="ok" style="width:auto;height:auto"> ฉันเข้าใจว่าลบบัญชีแล้วกู้คืนไม่ได้</label>
<button class="danger" type="submit">ลบบัญชีถาวร</button></form><div id="m" role="status" aria-live="polite"></div>`,
      DELETE_SCRIPT,
    ),
  );
}
