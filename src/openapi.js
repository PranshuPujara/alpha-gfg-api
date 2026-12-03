const ERR = { type: 'object', properties: { error: { type: 'object', required: ['code', 'message', 'status', 'requestId'], properties: { code: { type: 'string', example: 'USER_NOT_FOUND' }, message: { type: 'string' }, status: { type: 'integer' }, requestId: { type: 'string' }, details: {} } } } };
const CODES = ['INVALID_PARAMETER 400', 'USER_NOT_FOUND / PROBLEM_NOT_FOUND / NO_MATCH 404', 'RATE_LIMITED 429', 'UPSTREAM_ERROR / UPSTREAM_BLOCKED / UPSTREAM_SCHEMA 502', 'UPSTREAM_RATE_LIMITED / CATALOG_WARMING 503', 'UPSTREAM_TIMEOUT 504'];

export function buildOpenApi(routes, { version = '0.1.0', serverUrl } = {}) {
  const paths = {};
  for (const r of routes) {
    const oa = r.path.replace(/:(\w+)/g, '{$1}');
    paths[oa] = { get: {
      tags: [r.tag], summary: r.summary, ...(r.experimental ? { description: 'Experimental: depends on an upstream shape that is not publicly documented. Responses carry meta.experimental = true.' } : {}),
      parameters: r.params ?? [],
      responses: {
        200: { description: 'OK', headers: { 'X-Request-Id': { schema: { type: 'string' } }, 'X-Cache': { schema: { type: 'string', enum: ['HIT', 'MISS', 'STALE'] }, description: 'STALE = GeeksforGeeks was failing, last good answer served.' } }, content: { 'application/json': { schema: { type: 'object', properties: { data: {}, meta: { type: 'object', description: 'Only present when relevant, e.g. { experimental: true }.' } } } } } },
        default: { description: 'Error envelope', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
      },
    } };
  }
  paths['/health'] = { get: { tags: ['Ops'], summary: 'Liveness + upstream counters (no upstream call). ?deep=1 probes GeeksforGeeks.', parameters: [{ name: 'deep', in: 'query', schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 502: { description: 'deep probe failed' } } } };
  paths['/openapi.json'] = { get: { tags: ['Ops'], summary: 'This document', responses: { 200: { description: 'OK' } } } };
  return {
    openapi: '3.0.3',
    info: { title: 'gfg-api', version, description: `Unofficial REST API for GeeksforGeeks. Not affiliated with GeeksforGeeks. Error codes: ${CODES.join('; ')}.`, license: { name: 'MIT' } },
    servers: serverUrl ? [{ url: serverUrl }] : [],
    paths, components: { schemas: { Error: ERR } },
  };
}
