/**
 * Consistent error responses: every failure is
 *   { "error": { "code": "SOME_CODE", "message": "...", "details"?: ... } }
 * Messages are user-facing Thai text; codes are stable for the app to branch on.
 */
import type { FastifyError, FastifyInstance } from 'fastify';
import { ZodError, type ZodType } from 'zod';
import { EmailDeliveryError } from '../mail/mailer.ts';
import { DecryptionError } from '../crypto/field-crypto.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const err = {
  badRequest: (code: string, msg: string, details?: unknown) => new ApiError(400, code, msg, details),
  unauthorized: (msg = 'กรุณาเข้าสู่ระบบ') => new ApiError(401, 'UNAUTHENTICATED', msg),
  forbidden: (msg = 'คุณไม่มีสิทธิ์ทำรายการนี้') => new ApiError(403, 'FORBIDDEN', msg),
  notFound: (msg = 'ไม่พบข้อมูล') => new ApiError(404, 'NOT_FOUND', msg),
  conflict: (code: string, msg: string, details?: unknown) => new ApiError(409, code, msg, details),
  gone: (code: string, msg: string) => new ApiError(410, code, msg),
  tooMany: (code: string, msg: string, details?: unknown) => new ApiError(429, code, msg, details),
};

export function zodDetails(e: ZodError): { path: string; message: string }[] {
  return e.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
}

/** Validate untrusted input; throws a 400 with field-level details. */
export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (!r.success) throw new ApiError(400, 'VALIDATION_ERROR', 'ข้อมูลไม่ถูกต้อง', zodDetails(r.error));
  return r.data;
}

export function installErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError | Error, request, reply) => {
    if (error instanceof ApiError) {
      return reply.status(error.status).send({ error: { code: error.code, message: error.message, details: error.details } });
    }
    if (error instanceof ZodError) {
      return reply.status(400).send({ error: { code: 'VALIDATION_ERROR', message: 'ข้อมูลไม่ถูกต้อง', details: zodDetails(error) } });
    }
    if (error instanceof EmailDeliveryError) {
      request.log.error({ err: error.cause }, 'email delivery failed');
      return reply.status(502).send({ error: { code: 'EMAIL_DELIVERY_FAILED', message: 'ส่งอีเมลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' } });
    }
    if (error instanceof DecryptionError) {
      request.log.error({ err: error }, 'decryption failure');
      return reply.status(500).send({ error: { code: 'DATA_INTEGRITY_ERROR', message: 'อ่านข้อมูลไม่ได้ กรุณาติดต่อทีมงาน' } });
    }
    const fe = error as FastifyError;
    if (fe.statusCode === 429) {
      return reply.status(429).send({ error: { code: 'RATE_LIMITED', message: 'ทำรายการบ่อยเกินไป กรุณารอสักครู่' } });
    }
    if (fe.validation || fe.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE' || fe.code === 'FST_ERR_CTP_EMPTY_JSON_BODY' || (fe.statusCode && fe.statusCode >= 400 && fe.statusCode < 500)) {
      return reply.status(fe.statusCode ?? 400).send({ error: { code: 'BAD_REQUEST', message: 'คำขอไม่ถูกต้อง' } });
    }
    request.log.error({ err: error }, 'unhandled error');
    return reply.status(500).send({ error: { code: 'INTERNAL', message: 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง' } });
  });
  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'ไม่พบ' } }));
}
