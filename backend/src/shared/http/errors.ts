/**
 * Consistent errors and input validation for every route (brief 1.9).
 *
 * - `paramsSchemaFor` (an onRoute hook): every route param gets a JSON schema unless
 *   the route declares its own. `…Id` params must be UUIDs (all ids are
 *   `@default(uuid())`); other params (`:code`, `:reference`) are short safe strings.
 *   Malformed ids are a 400 instead of reaching Prisma, and new routes are covered
 *   automatically.
 * - `errorHandler`: one response shape, `{ ok: false, code, message }`. Validation
 *   errors → 400; Prisma P2025 (record not found) → 404, P2002 (unique) → 409;
 *   other 4xx keep their status (429 from the rate limiter, 413, 415…); anything
 *   else → 500 with a generic message. Stack traces and Prisma internals are only
 *   logged, never sent.
 */
import type { FastifyError, FastifyReply, FastifyRequest, RouteOptions } from 'fastify';

const UUID_PARAM = { type: 'string', format: 'uuid' } as const;
const SAFE_TOKEN_PARAM = { type: 'string', minLength: 1, maxLength: 128, pattern: '^[A-Za-z0-9_.:-]+$' } as const;

export function paramsSchemaFor(url: string): Record<string, unknown> | null {
  const names = [...url.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1]);
  if (names.length === 0) return null;
  return {
    type: 'object',
    required: names,
    properties: Object.fromEntries(names.map((name) => [name, /Id$/.test(name) ? UUID_PARAM : SAFE_TOKEN_PARAM])),
  };
}

/** onRoute hook: add a params schema to routes that don't declare one. */
export function addParamsSchema(routeOptions: RouteOptions) {
  if (routeOptions.schema?.params) return;
  const params = paramsSchemaFor(routeOptions.url);
  if (!params) return;
  routeOptions.schema = { ...routeOptions.schema, params };
}

const CODE_BY_STATUS: Record<number, string> = {
  400: 'invalid_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  413: 'payload_too_large',
  415: 'unsupported_media_type',
  429: 'rate_limited',
};

type AppError = FastifyError & { code?: string; ok?: boolean };

export function errorHandler(error: AppError, req: FastifyRequest, reply: FastifyReply) {
  if (error.validation) {
    return reply.code(400).send({ ok: false, code: 'invalid_request', message: error.message });
  }

  // Prisma known-request errors carry a `P…` code.
  if (typeof error.code === 'string' && /^P\d{4}$/.test(error.code)) {
    if (error.code === 'P2025') return reply.code(404).send({ ok: false, code: 'not_found', message: 'Not found' });
    if (error.code === 'P2002') return reply.code(409).send({ ok: false, code: 'conflict', message: 'Already exists' });
  }

  const status = typeof error.statusCode === 'number' ? error.statusCode : 500;
  if (status >= 400 && status < 500) {
    return reply.code(status).send({
      ok: false,
      code: CODE_BY_STATUS[status] ?? 'request_error',
      message: error.message || 'Request failed',
    });
  }

  req.log.error({ err: error }, 'Unhandled error');
  return reply.code(500).send({ ok: false, code: 'internal_error', message: 'Something went wrong. Please try again.' });
}

export function notFoundHandler(_req: FastifyRequest, reply: FastifyReply) {
  return reply.code(404).send({ ok: false, code: 'not_found', message: 'Not found' });
}
