/**
 * Test helper: runs the REAL API (server/test/harness.ts: Fastify + in-memory
 * PostgreSQL + a local SMTP sink) and gives the app a `fetch` that calls it
 * through Fastify's inject — no network ports, no production services.
 *
 * The adapter can simulate the failures that matter for offline-first sync:
 *  - offline: every request fails before reaching the server
 *  - loseNextResponses: the server processes the request, but the response
 *    is lost on the way back (the classic "did my write happen?" case)
 */
import { createHarness, HOME, PASSWORD, uuid, type Harness } from '../../server/test/harness.ts';
import { Api } from '../src/lib/api.ts';

export { createHarness, HOME, PASSWORD, uuid, type Harness };

export interface FetchControl {
  offline: boolean;
  loseNextResponses: number;
  /** Paths of requests that reached the server, in order. */
  log: string[];
}

export function injectFetch(h: Harness, ctl: FetchControl): typeof fetch {
  return (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (ctl.offline) throw new TypeError('Failed to fetch');
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((v, k) => (headers[k] = v));
    const res = await h.app.inject({
      method: (init.method ?? 'GET') as 'GET',
      url: url.pathname + url.search,
      headers,
      payload: typeof init.body === 'string' ? init.body : undefined,
    });
    ctl.log.push(`${init.method ?? 'GET'} ${url.pathname}`);
    if (ctl.loseNextResponses > 0) {
      ctl.loseNextResponses--;
      throw new TypeError('Network connection lost');
    }
    const out = new Headers();
    for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) out.set(k, String(v));
    const nullBody = res.statusCode === 204 || res.statusCode === 304;
    return new Response(nullBody ? null : res.body, { status: res.statusCode, headers: out });
  }) as typeof fetch;
}

export function control(): FetchControl {
  return { offline: false, loseNextResponses: 0, log: [] };
}

export function makeApi(h: Harness, ctl: FetchControl, token: () => string | null): Api {
  return new Api({ baseUrl: 'https://api.nextwatt.test', getToken: token, fetchImpl: injectFetch(h, ctl) });
}

export const appliance = (name = 'แอร์', extra: Record<string, unknown> = {}) => ({
  name, kind: 'ac' as const, sizeId: '12000', watts: 1000, quantity: 1, roomId: null, hoursPerDay: 8, weekendHours: null,
  standbyEnabled: false, standbyWatts: 0, usagePeriod: 'night' as const, ...extra,
});

export const reading = (readAt: string, value: number) => ({ readAt, value, peak: null, offPeak: null, source: 'manual' as const });
