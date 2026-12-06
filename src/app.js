import crypto from 'node:crypto';
import express from 'express';
import { ApiError, E } from './errors.js';
import { rateLimit } from './http/ratelimit.js';
import { buildRoutes } from './routes.js';
import { buildOpenApi } from './openapi.js';

export const VERSION = '0.2.0';

export function createApp({ config, service, log = () => {}, startedAt = Date.now() }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.set('json spaces', 0);

  app.use((req, res, next) => {                                              // request id + CORS + hardening headers + access log
    const inc = req.get('x-request-id');
    req.id = inc && /^[\w.-]{1,64}$/.test(inc) ? inc : crypto.randomUUID();
    res.setHeader('X-Request-Id', req.id);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id, X-Cache, Retry-After, X-RateLimit-Remaining');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Request-Id'); return res.status(204).end(); }
    const t = process.hrtime.bigint();
    res.on('finish', () => log({ msg: 'req', id: req.id, method: req.method, path: req.path, status: res.statusCode, ms: Number(process.hrtime.bigint() - t) / 1e6 }));
    next();
  });

  const routes = buildRoutes(service);
  const openapi = buildOpenApi(routes, { version: VERSION });

  app.get('/', (req, res) => res.json({ name: 'gfg-api', version: VERSION, unofficial: true, docs: '/openapi.json', docsUi: '/docs', health: '/health', endpoints: routes.map((r) => `GET ${r.path}`) }));
  app.get('/openapi.json', (req, res) => res.json(openapi));
  app.get('/docs', (req, res) => {
    res.type('html').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>gfg-api — API Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>SwaggerUIBundle({ url: '/openapi.json', dom_id: '#swagger-ui' });</script>
</body>
</html>`);
  });
  app.get('/health', async (req, res, next) => {
    try {
      const body = { status: 'ok', version: VERSION, uptimeSeconds: Math.round((Date.now() - startedAt) / 1000), upstream: service.up.stats, cacheEntries: service.cache.size, catalog: service.catalog.status().state };
      if (req.query.deep !== undefined) { try { body.upstreamProbe = await service.probeUpstream(); } catch (e) { return res.status(502).json({ ...body, status: 'degraded', upstreamProbe: { ok: false, code: e.code } }); } }
      res.json(body);
    } catch (e) { next(e); }
  });

  const limiter = rateLimit({ perMin: config.rateLimitPerMin });
  for (const r of routes) {
    if (r.custom) { app.get(r.path, limiter, (req, res) => r.handler(req, res)); continue; }   // handler owns the response (raw/gzip/304)
    app.get(r.path, limiter, async (req, res) => {
      const out = await r.handler(req);                                       // Express 5 forwards rejections to the error handler
      res.setHeader('X-Cache', out.cache ?? 'MISS');
      res.setHeader('Cache-Control', r.cc && out.cache !== 'STALE' && req.query.fresh === undefined ? `public, max-age=${r.cc}, stale-while-revalidate=${r.cc * 2}` : 'no-store');
      // request id / cache status travel in headers (X-Request-Id, X-Cache) so the body stays byte-identical for identical data → ETag / 304 work
      res.json(out.meta ? { data: out.data, meta: out.meta } : { data: out.data });
    });
  }

  app.use((req, res, next) => next(E.routeNotFound(req.path)));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    let e = err;
    if (!(e instanceof ApiError)) {
      if (e?.status >= 400 && e.status < 500 && e.expose) e = new ApiError('INVALID_REQUEST', e.status, e.message);
      else { log({ msg: 'unhandled', id: req.id, err: String(e?.stack || e) }); e = E.internal(); }
    }
    for (const [k, v] of Object.entries(e.headers)) res.setHeader(k, v);
    res.setHeader('Cache-Control', 'no-store');
    res.status(e.status).json({ error: { code: e.code, message: e.message, status: e.status, requestId: req.id, ...(e.details !== undefined ? { details: e.details } : {}) } });
  });
  app.routes = routes; app.openapi = openapi;
  return app;
}
