import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../../app.js';
import { authHeader, createTestUser, deleteTestUsers, type TestUser } from '../../test/integration.js';
import { paramsSchemaFor } from './errors.js';

// Brief 1.9 acceptance: hit every route with malformed params, query strings and
// bodies; the API must answer 4xx, never 500. 501/503 are allowed only as the
// deliberate "not configured here" answers (e.g. no Supabase/RevenueCat in tests).

type Route = { method: string; url: string };

let app: FastifyInstance;
const routes: Route[] = [];

beforeAll(async () => {
  app = buildApp();
  app.addHook('onRoute', (r) => {
    for (const method of [r.method].flat()) {
      if (method !== 'HEAD' && method !== 'OPTIONS') routes.push({ method, url: r.url });
    }
  });
  await app.ready();
  routes.push({ method: 'GET', url: '/health' }); // registered before the hook above
});

afterAll(async () => {
  await deleteTestUsers();
  await app.close();
});

const BAD_PARAMS = ['not-a-uuid', encodeURIComponent("1' OR '1'='1"), 'x'.repeat(300)];
const BAD_QUERY = '?limit=abc&before=garbage&beforeId=x&status=&email=&ref=&cursor=%00';
const BAD_BODIES: { payload?: string; contentType?: string }[] = [
  {},
  { payload: '{}', contentType: 'application/json' },
  { payload: '{"limit":"abc","toUserId":123,"content":[]}', contentType: 'application/json' },
  { payload: '{not json', contentType: 'application/json' },
];

function urlsFor(url: string): string[] {
  if (!url.includes(':')) return [url, `${url}${BAD_QUERY}`];
  return BAD_PARAMS.map((bad) => url.replace(/:[A-Za-z0-9_]+/g, bad) + BAD_QUERY);
}

describe('malformed input never causes a 500', () => {
  it('covers a realistic number of routes', () => {
    expect(routes.length).toBeGreaterThan(50);
  });

  it('every route answers 4xx (or a deliberate 501/503) to malformed input', async () => {
    const failures: string[] = [];
    // Account deletion last: it deletes the caller.
    const ordered = [...routes].sort((a, b) => Number(a.method === 'DELETE' && a.url === '/auth/me') - Number(b.method === 'DELETE' && b.url === '/auth/me'));

    for (const [i, route] of ordered.entries()) {
      // A fresh user and client IP per route, so rate limits never mask a result.
      const user: TestUser = await createTestUser();
      const headers = { ...authHeader(user), 'fly-client-ip': `198.51.100.${i % 250}` };
      const bodies = route.method === 'GET' ? [{}] : BAD_BODIES;
      for (const url of urlsFor(route.url)) {
        for (const body of bodies) {
          const res = await app.inject({
            method: route.method as 'GET',
            url,
            headers: body.contentType ? { ...headers, 'content-type': body.contentType } : headers,
            payload: body.payload,
          });
          const deliberate = res.statusCode === 501 || res.statusCode === 503;
          if (res.statusCode >= 500 && !deliberate) {
            failures.push(`${route.method} ${url} ${body.payload ?? '(no body)'} -> ${res.statusCode} ${res.body.slice(0, 200)}`);
          }
          if (res.statusCode >= 400 && res.headers['content-type']?.toString().includes('json')) {
            const json = res.json() as { ok?: boolean; stack?: unknown };
            if (json.ok !== false || json.stack !== undefined) failures.push(`${route.method} ${url} bad error shape: ${res.body.slice(0, 200)}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
  }, 120_000);
});

describe('error shape', () => {
  it('a malformed id is a 400 with { ok:false, code, message }', async () => {
    const user = await createTestUser();
    const res = await app.inject({ method: 'GET', url: '/profiles/not-a-uuid', headers: authHeader(user) });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ ok: false, code: 'invalid_request', message: expect.any(String) });
  });

  it('an unknown route is a JSON 404', async () => {
    const res = await app.inject({ method: 'GET', url: '/no-such-route' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ ok: false, code: 'not_found', message: 'Not found' });
  });

  it('rate-limited requests keep their 429 and message', async () => {
    let res;
    for (let i = 0; i < 31; i++) {
      res = await app.inject({
        method: 'POST',
        url: '/auth/review',
        headers: { 'fly-client-ip': '203.0.113.99' },
        payload: { email: 'x@int.mixit.test', password: 'wrong' },
      });
    }
    expect(res!.statusCode).toBe(429);
    expect(res!.json()).toMatchObject({ ok: false, message: expect.stringMatching(/Too many requests/) });
  });
});

describe('paramsSchemaFor', () => {
  it('makes …Id params UUIDs and other params short safe tokens', () => {
    expect(paramsSchemaFor('/rooms/:roomId/messages')).toMatchObject({
      required: ['roomId'],
      properties: { roomId: { format: 'uuid' } },
    });
    expect(paramsSchemaFor('/i/:code')).toMatchObject({ properties: { code: { maxLength: 128 } } });
    expect(paramsSchemaFor('/health')).toBeNull();
  });
});
