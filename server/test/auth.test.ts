import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, otpFrom, PASSWORD, tokenFrom, type Harness } from './harness.ts';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

const later = (seconds: number) => {
  h.clock.now = new Date(h.clock.now.getTime() + seconds * 1000);
};

describe('registration and email verification', () => {
  it('sends a 6-digit OTP over authenticated SMTP and verifies it', async () => {
    const r = await h.api('POST', '/v1/auth/register', { name: 'สมชาย', email: 'Somchai@Example.com', password: PASSWORD, acceptTerms: true });
    expect(r.status).toBe(202);
    expect(r.body.email).toBe('somchai@example.com');
    await h.waitForMail(1);
    const m = h.lastMailTo('somchai@example.com');
    expect(m.authUser).toBe('nextwatt');
    expect(m.subject).toContain('รหัสยืนยันอีเมล');
    const code = otpFrom(m);

    const login = await h.api('POST', '/v1/auth/login', { identifier: 'somchai@example.com', password: PASSWORD });
    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const v = await h.api('POST', '/v1/auth/verify-email', { email: 'somchai@example.com', code });
    expect(v.status).toBe(200);
    expect(v.body.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(v.body.user).toMatchObject({ name: 'สมชาย', email: 'somchai@example.com', emailVerified: true });
    const me = await h.api('GET', '/v1/me', undefined, v.body.token);
    expect(me.body.user.email).toBe('somchai@example.com');
  });

  it('rejects a wrong code and locks the code after 5 attempts', async () => {
    const r = await h.api('POST', '/v1/auth/register', { name: 'A', email: 'locked@example.com', password: PASSWORD, acceptTerms: true });
    expect(r.status).toBe(202);
    await h.waitForMail(h.mail.length);
    const code = otpFrom(h.lastMailTo('locked@example.com'));
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      const v = await h.api('POST', '/v1/auth/verify-email', { email: 'locked@example.com', code: wrong });
      expect(v.status).toBe(400);
      expect(v.body.error.code).toBe('INVALID_CODE');
    }
    const v = await h.api('POST', '/v1/auth/verify-email', { email: 'locked@example.com', code });
    expect(v.body.error.code).toBe('TOO_MANY_ATTEMPTS');
  });

  it('expires codes and enforces the resend cooldown', async () => {
    await h.api('POST', '/v1/auth/register', { name: 'B', email: 'slow@example.com', password: PASSWORD, acceptTerms: true });
    const code = otpFrom(h.lastMailTo('slow@example.com'));
    const again = await h.api('POST', '/v1/auth/resend-code', { email: 'slow@example.com' });
    expect(again.status).toBe(429);
    expect(again.body.error.code).toBe('OTP_COOLDOWN');
    later(11 * 60);
    const v = await h.api('POST', '/v1/auth/verify-email', { email: 'slow@example.com', code });
    expect(v.body.error.code).toBe('CODE_EXPIRED');
    const resend = await h.api('POST', '/v1/auth/resend-code', { email: 'slow@example.com' });
    expect(resend.status).toBe(202);
    const fresh = otpFrom(h.lastMailTo('slow@example.com'));
    expect((await h.api('POST', '/v1/auth/verify-email', { email: 'slow@example.com', code: fresh })).status).toBe(200);
  });

  it('does not reveal that an email is already registered', async () => {
    const before = h.mail.length;
    const r = await h.api('POST', '/v1/auth/register', { name: 'X', email: 'somchai@example.com', password: 'another-password', acceptTerms: true });
    expect(r.status).toBe(202);
    await h.waitForMail(before + 1);
    expect(h.lastMailTo('somchai@example.com').subject).toContain('มีคนพยายามสมัคร');
    // The original password still works; the attempt changed nothing.
    expect((await h.api('POST', '/v1/auth/login', { identifier: 'somchai@example.com', password: PASSWORD })).status).toBe(200);
  });

  it('validates input with field-level errors', async () => {
    const r = await h.api('POST', '/v1/auth/register', { name: '', email: 'nope', password: 'short', acceptTerms: false });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
    const paths = r.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['name', 'email', 'password', 'acceptTerms']));
  });

  it('reports SMTP failures clearly and lets the user retry at once', async () => {
    h.smtpFail.on = true;
    const r = await h.api('POST', '/v1/auth/register', { name: 'C', email: 'smtpfail@example.com', password: PASSWORD, acceptTerms: true });
    expect(r.status).toBe(502);
    expect(r.body.error.code).toBe('EMAIL_DELIVERY_FAILED');
    h.smtpFail.on = false;
    const retry = await h.api('POST', '/v1/auth/resend-code', { email: 'smtpfail@example.com' });
    expect(retry.status).toBe(202);
  });
});

describe('login', () => {
  let phoneUserToken: string;
  beforeAll(async () => {
    phoneUserToken = (await h.signUp('phone@example.com', { phone: '081-234-5678' })).token;
  });

  it('logs in with a phone number in any common format', async () => {
    for (const id of ['0812345678', '+66812345678', '081 234 5678']) {
      const r = await h.api('POST', '/v1/auth/login', { identifier: id, password: PASSWORD });
      expect(r.status, id).toBe(200);
      expect(r.body.user.phone).toBe('+66812345678');
    }
  });

  it('rejects a phone number already used by another account', async () => {
    const r = await h.api('POST', '/v1/auth/register', { name: 'D', email: 'dup@example.com', phone: '0812345678', password: PASSWORD, acceptTerms: true });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('PHONE_IN_USE');
  });

  it('gives the same error for a wrong password and an unknown account', async () => {
    const a = await h.api('POST', '/v1/auth/login', { identifier: 'phone@example.com', password: 'wrong-password' });
    const b = await h.api('POST', '/v1/auth/login', { identifier: 'nobody@example.com', password: 'wrong-password' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body).toEqual(b.body);
  });

  it('logout revokes the session token', async () => {
    const r = await h.api('POST', '/v1/auth/login', { identifier: 'phone@example.com', password: PASSWORD });
    expect((await h.api('GET', '/v1/me', undefined, r.body.token)).status).toBe(200);
    expect((await h.api('POST', '/v1/auth/logout', undefined, r.body.token)).status).toBe(204);
    expect((await h.api('GET', '/v1/me', undefined, r.body.token)).status).toBe(401);
    expect((await h.api('GET', '/v1/me', undefined, phoneUserToken)).status).toBe(200);
  });

  it('sessions expire after SESSION_TTL_DAYS without use', async () => {
    const r = await h.api('POST', '/v1/auth/login', { identifier: 'phone@example.com', password: PASSWORD });
    later(31 * 86400);
    expect((await h.api('GET', '/v1/me', undefined, r.body.token)).status).toBe(401);
  });
});

describe('password recovery', () => {
  it('emails a single-use reset link (by email or phone) that revokes all sessions', async () => {
    const { token: oldSession } = await h.signUp('reset@example.com', { phone: '0899999999' });
    const before = h.mail.length;
    const f = await h.api('POST', '/v1/auth/forgot-password', { identifier: '089-999-9999' });
    expect(f.status).toBe(202);
    await h.waitForMail(before + 1);
    const m = h.lastMailTo('reset@example.com');
    expect(m.text).toContain('https://api.nextwatt.test/reset-password#token=');
    const resetToken = tokenFrom(m);

    const r = await h.api('POST', '/v1/auth/reset-password', { token: resetToken, password: 'brand-new-password' });
    expect(r.status).toBe(200);
    await h.waitForMail(before + 2);
    expect(h.lastMailTo('reset@example.com').subject).toContain('ถูกเปลี่ยนแล้ว');
    expect((await h.api('GET', '/v1/me', undefined, oldSession)).status).toBe(401);
    expect((await h.api('POST', '/v1/auth/login', { identifier: 'reset@example.com', password: PASSWORD })).status).toBe(401);
    expect((await h.api('POST', '/v1/auth/login', { identifier: 'reset@example.com', password: 'brand-new-password' })).status).toBe(200);

    const reuse = await h.api('POST', '/v1/auth/reset-password', { token: resetToken, password: 'third-password-x' });
    expect(reuse.body.error.code).toBe('INVALID_RESET_TOKEN');
  });

  it('expired links are refused; unknown accounts get the same response', async () => {
    await h.signUp('expire@example.com');
    await h.api('POST', '/v1/auth/forgot-password', { identifier: 'expire@example.com' });
    const t = tokenFrom(h.lastMailTo('expire@example.com'));
    later(31 * 60);
    const r = await h.api('POST', '/v1/auth/reset-password', { token: t, password: 'whatever-password' });
    expect(r.body.error.code).toBe('RESET_TOKEN_EXPIRED');
    const before = h.mail.length;
    const unknown = await h.api('POST', '/v1/auth/forgot-password', { identifier: 'ghost@example.com' });
    expect(unknown.status).toBe(202);
    await new Promise((res) => setTimeout(res, 50));
    expect(h.mail.length).toBe(before);
  });
});

describe('profile management', () => {
  it('updates name, preferences and photo; changes password keeping this session', async () => {
    const { token } = await h.signUp('profile@example.com');
    const other = (await h.api('POST', '/v1/auth/login', { identifier: 'profile@example.com', password: PASSWORD })).body.token;
    const p = await h.api('PATCH', '/v1/me', { name: 'ชื่อใหม่', prefs: { notifyTips: false }, avatar: 'data:image/png;base64,iVBORw0KGgo=' }, token);
    expect(p.status).toBe(200);
    expect(p.body.user).toMatchObject({ name: 'ชื่อใหม่', avatar: 'data:image/png;base64,iVBORw0KGgo=' });
    expect(p.body.user.prefs.notifyTips).toBe(false);
    expect((await h.api('PATCH', '/v1/me', { avatar: 'javascript:alert(1)' }, token)).status).toBe(400);

    const wrong = await h.api('POST', '/v1/me/password', { currentPassword: 'nope-nope', newPassword: 'newer-password' }, token);
    expect(wrong.body.error.code).toBe('WRONG_PASSWORD');
    const ok = await h.api('POST', '/v1/me/password', { currentPassword: PASSWORD, newPassword: 'newer-password' }, token);
    expect(ok.status).toBe(200);
    expect((await h.api('GET', '/v1/me', undefined, token)).status).toBe(200);
    expect((await h.api('GET', '/v1/me', undefined, other)).status).toBe(401);
  });

  it('changes email only after the OTP sent to the new address is confirmed', async () => {
    const { token } = await h.signUp('old@example.com');
    const r = await h.api('POST', '/v1/me/email', { newEmail: 'new@example.com' }, token);
    expect(r.status).toBe(202);
    expect((await h.api('GET', '/v1/me', undefined, token)).body).toMatchObject({ user: { email: 'old@example.com' }, pendingEmail: 'new@example.com' });
    const code = otpFrom(h.lastMailTo('new@example.com'));
    const c = await h.api('POST', '/v1/me/email/confirm', { code }, token);
    expect(c.status).toBe(200);
    expect(c.body.user.email).toBe('new@example.com');
    await h.waitForMail(h.mail.length);
    expect(h.lastMailTo('old@example.com').subject).toContain('ถูกเปลี่ยนแล้ว');
    expect((await h.api('POST', '/v1/auth/login', { identifier: 'new@example.com', password: PASSWORD })).status).toBe(200);
    expect((await h.api('POST', '/v1/me/email', { newEmail: 'somchai@example.com' }, token)).body.error.code).toBe('EMAIL_IN_USE');
  });

  it('phone changes need the current password', async () => {
    const { token } = await h.signUp('tel@example.com');
    expect((await h.api('PUT', '/v1/me/phone', { phone: '0870000000', currentPassword: 'bad' }, token)).body.error.code).toBe('WRONG_PASSWORD');
    const r = await h.api('PUT', '/v1/me/phone', { phone: '0870000000', currentPassword: PASSWORD }, token);
    expect(r.body.user.phone).toBe('+66870000000');
    expect((await h.api('PUT', '/v1/me/phone', { phone: null, currentPassword: PASSWORD }, token)).body.user.phone).toBeNull();
  });

  it('emails a data export as a JSON attachment', async () => {
    const { token } = await h.signUp('export@example.com');
    const before = h.mail.length;
    expect((await h.api('POST', '/v1/me/export', undefined, token)).status).toBe(202);
    await h.waitForMail(before + 1);
    const m = h.lastMailTo('export@example.com');
    expect(m.attachments[0].filename).toBe('nextwatt-data.json');
    expect(JSON.parse(m.attachments[0].content.toString()).profile.email).toBe('export@example.com');
  });

  it('deletes the account and its owned homes after password confirmation', async () => {
    const { token, user } = await h.signUp('delete@example.com');
    expect((await h.api('DELETE', '/v1/me', { password: 'bad', confirm: true }, token)).body.error.code).toBe('WRONG_PASSWORD');
    expect((await h.api('DELETE', '/v1/me', { password: PASSWORD, confirm: true }, token)).status).toBe(204);
    expect((await h.api('GET', '/v1/me', undefined, token)).status).toBe(401);
    expect((await h.db.query('SELECT 1 FROM users WHERE id = $1', [user.id])).rowCount).toBe(0);
    await h.waitForMail(h.mail.length);
    expect(h.lastMailTo('delete@example.com').subject).toContain('ลบบัญชี');
  });

  it('requires authentication', async () => {
    expect((await h.api('GET', '/v1/me')).status).toBe(401);
    expect((await h.api('GET', '/v1/me', undefined, 'forged-token')).body.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('rate limiting', () => {
  it('limits login attempts per identifier', async () => {
    const strict = await createHarness({ RATE_LIMIT_ENABLED: 'true' });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 12; i++) {
        codes.push((await strict.api('POST', '/v1/auth/login', { identifier: 'target@example.com', password: 'guess' + i })).status);
      }
      expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
      expect(codes[10]).toBe(429);
      const r = await strict.api('POST', '/v1/auth/login', { identifier: 'target@example.com', password: 'x' });
      expect(r.body.error.code).toBe('RATE_LIMITED');
    } finally {
      await strict.close();
    }
  });
});
