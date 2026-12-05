/**
 * Email templates (Thai first, short English line for non-Thai readers).
 * Values are HTML-escaped; links are built only from PUBLIC_BASE_URL.
 */
import type { MailMessage } from './mailer.ts';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;background:#032A27;font-family:Poppins,Prompt,Tahoma,sans-serif;color:#E3ECEA">
<div style="max-width:520px;margin:0 auto;padding:32px 24px">
<div style="font-weight:800;font-size:20px;letter-spacing:.14em;color:#fff">NE<span style="color:#F3CD7A">XT</span>WATT</div>
<h1 style="font-size:22px;font-weight:600;color:#fff;margin:24px 0 12px">${esc(title)}</h1>
${bodyHtml}
<p style="margin-top:32px;font-size:12px;color:#C4D6D2">อีเมลนี้ส่งโดยอัตโนมัติจาก NEXTWATT กรุณาอย่าตอบกลับ</p>
</div></body></html>`;
}

const p = (s: string) => `<p style="font-size:15px;line-height:1.7;margin:0 0 12px">${s}</p>`;
const button = (href: string, label: string) =>
  `<p style="margin:20px 0"><a href="${esc(href)}" style="display:inline-block;padding:14px 28px;border-radius:26px;background:#F3CD7A;color:#032A27;font-weight:600;text-decoration:none">${esc(label)}</a></p>`;
const code = (c: string) =>
  `<p style="font-size:32px;font-weight:600;letter-spacing:.3em;color:#F3CD7A;margin:16px 0">${esc(c)}</p>`;

export function verifyEmailMail(to: string, name: string, otp: string, minutes: number): MailMessage {
  return {
    to,
    subject: `รหัสยืนยันอีเมล NEXTWATT: ${otp}`,
    text: `สวัสดี ${name}\n\nรหัสยืนยันอีเมลของคุณคือ ${otp}\nรหัสใช้ได้ ${minutes} นาที\n\nYour NEXTWATT verification code is ${otp} (valid ${minutes} minutes).\nถ้าคุณไม่ได้สมัคร NEXTWATT ไม่ต้องทำอะไร`,
    html: layout(
      'ยืนยันอีเมล',
      p(`สวัสดี ${esc(name)}`) + p('ใส่รหัสนี้ในแอป NEXTWATT เพื่อยืนยันอีเมล') + code(otp) +
        p(`รหัสใช้ได้ ${minutes} นาที · Your verification code, valid ${minutes} minutes.`) +
        p('ถ้าคุณไม่ได้สมัคร NEXTWATT ไม่ต้องทำอะไร'),
    ),
  };
}

export function changeEmailMail(to: string, name: string, otp: string, minutes: number): MailMessage {
  return {
    to,
    subject: `ยืนยันอีเมลใหม่ NEXTWATT: ${otp}`,
    text: `สวัสดี ${name}\n\nรหัสยืนยันอีเมลใหม่ของคุณคือ ${otp} ใช้ได้ ${minutes} นาที\nอีเมลเดิมยังใช้ได้จนกว่าจะยืนยัน`,
    html: layout(
      'ยืนยันอีเมลใหม่',
      p(`สวัสดี ${esc(name)}`) + p('ใส่รหัสนี้ในแอปเพื่อเปลี่ยนอีเมลของบัญชี NEXTWATT') + code(otp) +
        p(`รหัสใช้ได้ ${minutes} นาที อีเมลเดิมยังใช้ได้จนกว่าจะยืนยัน`),
    ),
  };
}

export function emailChangedNotice(to: string, name: string, newEmail: string): MailMessage {
  return {
    to,
    subject: 'อีเมลของบัญชี NEXTWATT ถูกเปลี่ยนแล้ว',
    text: `สวัสดี ${name}\n\nอีเมลของบัญชีถูกเปลี่ยนเป็น ${newEmail}\nถ้าคุณไม่ได้ทำ กรุณาติดต่อทีมงานทันที`,
    html: layout('อีเมลของบัญชีถูกเปลี่ยนแล้ว', p(`สวัสดี ${esc(name)}`) + p(`อีเมลของบัญชีถูกเปลี่ยนเป็น <strong>${esc(newEmail)}</strong>`) + p('ถ้าคุณไม่ได้ทำ กรุณาติดต่อทีมงานทันที')),
  };
}

export function resetPasswordMail(to: string, name: string, link: string, minutes: number): MailMessage {
  return {
    to,
    subject: 'ตั้งรหัสผ่านใหม่ NEXTWATT',
    text: `สวัสดี ${name}\n\nเปิดลิงก์นี้เพื่อตั้งรหัสผ่านใหม่ (ใช้ได้ครั้งเดียว หมดอายุใน ${minutes} นาที):\n${link}\n\nรหัสผ่านใหม่ใช้ได้ทั้งการเข้าสู่ระบบด้วยอีเมลและเบอร์โทร\nถ้าคุณไม่ได้ขอ ไม่ต้องทำอะไร รหัสผ่านเดิมยังใช้ได้`,
    html: layout(
      'ตั้งรหัสผ่านใหม่',
      p(`สวัสดี ${esc(name)}`) + p('กดปุ่มด้านล่างเพื่อตั้งรหัสผ่านใหม่') + button(link, 'ตั้งรหัสผ่านใหม่') +
        p(`ลิงก์ใช้ได้ครั้งเดียว และหมดอายุใน ${minutes} นาที`) +
        p('ถ้าคุณไม่ได้ขอ ไม่ต้องทำอะไร รหัสผ่านเดิมยังใช้ได้ · If you did not ask for this, ignore this email.'),
    ),
  };
}

export function passwordChangedNotice(to: string, name: string): MailMessage {
  return {
    to,
    subject: 'รหัสผ่าน NEXTWATT ถูกเปลี่ยนแล้ว',
    text: `สวัสดี ${name}\n\nรหัสผ่านของบัญชีถูกเปลี่ยนแล้ว และทุกอุปกรณ์ถูกออกจากระบบ\nถ้าคุณไม่ได้ทำ ให้ตั้งรหัสผ่านใหม่จากหน้าลืมรหัสผ่านทันที`,
    html: layout('รหัสผ่านถูกเปลี่ยนแล้ว', p(`สวัสดี ${esc(name)}`) + p('รหัสผ่านของบัญชีถูกเปลี่ยนแล้ว อุปกรณ์อื่นถูกออกจากระบบ') + p('ถ้าคุณไม่ได้ทำ ให้ตั้งรหัสผ่านใหม่จากหน้าลืมรหัสผ่านในแอปทันที')),
  };
}

export function accountExistsMail(to: string): MailMessage {
  return {
    to,
    subject: 'มีคนพยายามสมัคร NEXTWATT ด้วยอีเมลของคุณ',
    text: 'อีเมลนี้มีบัญชี NEXTWATT อยู่แล้ว ถ้าคุณลืมรหัสผ่าน ใช้ "ลืมรหัสผ่าน" ในแอป ถ้าไม่ใช่คุณ ไม่ต้องทำอะไร',
    html: layout('อีเมลนี้มีบัญชีอยู่แล้ว', p('มีการสมัคร NEXTWATT ด้วยอีเมลนี้ แต่อีเมลนี้มีบัญชีอยู่แล้ว') + p('ถ้าคุณลืมรหัสผ่าน ใช้ "ลืมรหัสผ่าน" ในแอป ถ้าไม่ใช่คุณ ไม่ต้องทำอะไร')),
  };
}

export function inviteMail(to: string, inviter: string, homeName: string, roleTh: string, link: string, days: number): MailMessage {
  return {
    to,
    subject: `${inviter} ชวนคุณเข้าร่วมบ้าน "${homeName}" ใน NEXTWATT`,
    text: `${inviter} ชวนคุณเข้าร่วมบ้าน "${homeName}" สิทธิ์: ${roleTh}\n\nเปิดลิงก์เพื่อเข้าร่วม (ใช้ได้ ${days} วัน):\n${link}\n\nต้องมีบัญชี NEXTWATT ด้วยอีเมลนี้ก่อน`,
    html: layout(
      `เข้าร่วมบ้าน ${homeName}`,
      p(`<strong>${esc(inviter)}</strong> ชวนคุณเข้าร่วมบ้าน <strong>${esc(homeName)}</strong>`) + p(`สิทธิ์: ${esc(roleTh)}`) +
        button(link, 'ดูคำเชิญ') + p(`คำเชิญใช้ได้ ${days} วัน ต้องเข้าสู่ระบบด้วยบัญชีของอีเมลนี้ก่อน`),
    ),
  };
}

export function accountDeletedMail(to: string, name: string): MailMessage {
  return {
    to,
    subject: 'ลบบัญชี NEXTWATT แล้ว',
    text: `สวัสดี ${name}\n\nบัญชี NEXTWATT และข้อมูลทั้งหมดของคุณถูกลบแล้ว ขอบคุณที่ใช้ NEXTWATT`,
    html: layout('ลบบัญชีแล้ว', p(`สวัสดี ${esc(name)}`) + p('บัญชีและข้อมูลทั้งหมดของคุณถูกลบออกจากระบบแล้ว') + p('ขอบคุณที่ใช้ NEXTWATT')),
  };
}

export function dataExportMail(to: string, name: string, json: string): MailMessage {
  return {
    to,
    subject: 'สำเนาข้อมูลของคุณจาก NEXTWATT',
    text: `สวัสดี ${name}\n\nไฟล์แนบคือสำเนาข้อมูลทั้งหมดในบัญชีของคุณ (JSON)`,
    html: layout('สำเนาข้อมูลของคุณ', p(`สวัสดี ${esc(name)}`) + p('ไฟล์แนบคือสำเนาข้อมูลทั้งหมดในบัญชีของคุณ ในรูปแบบ JSON')),
    attachments: [{ filename: 'nextwatt-data.json', content: json, contentType: 'application/json' }],
  };
}

export function supportMail(to: string, kind: 'contact' | 'report', from: string, userId: string | null, message: string): MailMessage {
  const title = kind === 'report' ? 'รายงานปัญหา' : 'ติดต่อทีมงาน';
  return {
    to,
    subject: `[NEXTWATT] ${title} จาก ${from}`,
    text: `${title}\nตอบกลับที่: ${from}\nผู้ใช้: ${userId ?? 'ผู้เยี่ยมชม'}\n\n${message}`,
    html: layout(title, p(`ตอบกลับที่: ${esc(from)}`) + p(`ผู้ใช้: ${esc(userId ?? 'ผู้เยี่ยมชม')}`) + `<pre style="white-space:pre-wrap;font-size:14px">${esc(message)}</pre>`),
  };
}
