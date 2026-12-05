import { tr } from '../i18n.ts';
/**
 * HTTP client for the NEXTWATT API.
 *
 * - Every error is either an ApiError (the server answered with the standard
 *   `{ error: { code, message, details } }` shape) or a NetworkError (no
 *   answer: offline, DNS, TLS, timeout). Callers use this to decide between
 *   "show the message" and "keep the work queued and retry later".
 * - Requests time out (default 15 s) so a dead connection never hangs the UI.
 * - The connectivity monitor is told about every success / network failure.
 */
export interface ErrorDetail {
  path: string;
  message: string;
}

export class ApiError extends Error {
  status: number;
  code: string;
  details: ErrorDetail[];
  /** `details` as sent, when it is not a field list (e.g. { email }). */
  extra: Record<string, unknown> | null;
  constructor(status: number, code: string, message: string, details: unknown = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = Array.isArray(details) ? (details as ErrorDetail[]) : [];
    this.extra = !Array.isArray(details) && details && typeof details === 'object' ? (details as Record<string, unknown>) : null;
  }
  /** Message for a given field, for inline form errors. */
  field(path: string): string | undefined {
    return this.details.find((d) => d.path === path || d.path.startsWith(`${path}.`))?.message;
  }
}

export class NetworkError extends Error {
  constructor(message = tr('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้')) {
    super(message);
    this.name = 'NetworkError';
  }
}

export interface ApiResponse<T> {
  status: number;
  body: T;
  headers: Headers;
}

export interface ApiOptions {
  baseUrl: string;
  getToken: () => string | null;
  onUnauthorized?: () => void;
  onReachability?: (reachable: boolean) => void;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface RequestOptions {
  auth?: boolean;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export class Api {
  opts: ApiOptions;
  constructor(opts: ApiOptions) {
    this.opts = opts;
  }

  async raw<T>(method: string, path: string, body?: unknown, ro: RequestOptions = {}): Promise<ApiResponse<T>> {
    const f = this.opts.fetchImpl ?? fetch;
    const headers: Record<string, string> = { accept: 'application/json', ...(ro.headers ?? {}) };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const token = ro.auth === false ? null : this.opts.getToken();
    if (token) headers.authorization = `Bearer ${token}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ro.timeoutMs ?? this.opts.timeoutMs ?? 15_000);
    let res: Response;
    try {
      res = await f(`${this.opts.baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
      });
    } catch (e) {
      this.opts.onReachability?.(false);
      throw new NetworkError((e as Error)?.name === 'AbortError' ? tr('เซิร์ฟเวอร์ตอบช้าเกินไป ลองอีกครั้ง') : undefined);
    } finally {
      clearTimeout(timer);
    }
    this.opts.onReachability?.(true);
    const text = res.status === 204 || res.status === 304 ? '' : await res.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }
    if (!res.ok && res.status !== 304) {
      const e = (parsed as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
      if (res.status === 401 && token) this.opts.onUnauthorized?.();
      throw new ApiError(res.status, e?.code ?? `HTTP_${res.status}`, e?.message ?? tr('เกิดข้อผิดพลาด ลองอีกครั้ง'), e?.details ?? []);
    }
    return { status: res.status, body: parsed as T, headers: res.headers };
  }

  async req<T>(method: string, path: string, body?: unknown, ro?: RequestOptions): Promise<T> {
    return (await this.raw<T>(method, path, body, ro)).body;
  }
  get<T>(path: string, ro?: RequestOptions) {
    return this.req<T>('GET', path, undefined, ro);
  }
  post<T>(path: string, body?: unknown, ro?: RequestOptions) {
    return this.req<T>('POST', path, body ?? {}, ro);
  }
  patch<T>(path: string, body?: unknown, ro?: RequestOptions) {
    return this.req<T>('PATCH', path, body ?? {}, ro);
  }
  put<T>(path: string, body?: unknown, ro?: RequestOptions) {
    return this.req<T>('PUT', path, body ?? {}, ro);
  }
  del<T>(path: string, body?: unknown, ro?: RequestOptions) {
    return this.req<T>('DELETE', path, body, ro);
  }
}

/** Thai message for any error, for toasts and inline banners. */
export function errorMessage(e: unknown): string {
  // Server messages are Thai; tr() shows the English entry when there is one.
  if (e instanceof ApiError || e instanceof NetworkError) return tr(e.message);
  return tr('เกิดข้อผิดพลาดที่ไม่คาดคิด ลองอีกครั้ง');
}
