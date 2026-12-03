import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { stack } from './helpers.js';

const withStack = (opts, fn) => async () => { const s = await stack(opts); try { await fn(s); } finally { await s.close(); } };
const isErr = (r, status, code) => { assert.equal(r.status, status, JSON.stringify(r.body)); assert.equal(r.body.error.code, code); assert.equal(r.body.error.status, status); assert.ok(r.body.error.requestId); assert.equal(r.headers.get('x-request-id'), r.body.error.requestId); };

test('GET /daily (real POTD fixture) + caching + remaining time', withStack({}, async (s) => {
  const a = await s.get('/daily'); assert.equal(a.status, 200);
  assert.equal(a.body.data.problem.title, 'Count Edges in Graph'); assert.equal(a.body.data.problem.slug, 'count-number-of-edges-in-an-undirected-graph');
  assert.equal(a.headers.get('x-cache'), 'MISS'); assert.ok(a.headers.get('x-request-id')); assert.equal(a.body.meta, undefined);
  const b = await s.get('/daily'); assert.equal(b.headers.get('x-cache'), 'HIT'); assert.equal(s.fake.log.length, 1);
  assert.ok(b.body.data.remainingSeconds <= 48211);
}));

test('GET /problems: translates filters into GFG array params; caches', withStack({}, async (s) => {
  const r = await s.get('/problems?difficulty=hard,easy&topics=Sorting&company=Amazon&page=1&sortBy=accuracy');
  assert.equal(r.status, 200);
  const q = s.fake.log[0].query;
  assert.deepEqual(q.getAll('difficulty[]'), ['0', '2']); assert.deepEqual(q.getAll('category[]'), ['Sorting']); assert.deepEqual(q.getAll('company[]'), ['Amazon']);
  assert.equal(q.get('sortBy'), 'accuracy'); assert.equal(q.get('pageMode'), 'explore');
  for (const p of r.body.data.results) { assert.ok([0, 2].includes(p.difficultyLevel)); assert.ok(p.topics.includes('Sorting')); }
  assert.equal(r.body.data.page, 1); assert.equal(typeof r.body.data.total, 'number');
  await s.get('/problems?difficulty=easy,hard&topics=Sorting&company=Amazon&page=1&sortBy=accuracy'); assert.equal(s.fake.log.length, 1);   // canonical cache key
}));

test('GET /problems: pagination + page beyond the end is an empty page, not an error', withStack({}, async (s) => {
  const p1 = await s.get('/problems'); assert.equal(p1.body.data.results.length, 30); assert.equal(p1.body.data.hasNext, true); assert.equal(p1.body.data.total, 65);
  const p3 = await s.get('/problems?page=3'); assert.equal(p3.body.data.results.length, 5); assert.equal(p3.body.data.hasNext, false);
  const p9 = await s.get('/problems?page=9'); assert.equal(p9.status, 200); assert.deepEqual(p9.body.data.results, []);
}));

test('validation: 400 INVALID_PARAMETER with details', withStack({}, async (s) => {
  for (const u of ['/problems?page=0', '/problems?page=abc', '/problems?difficulty=nope', '/problems?sortBy=x', '/search?q=%20', '/search?q=a&limit=999', '/users/a%20b', '/problems/a.b%2Fc']) isErr(await s.get(u), 400, 'INVALID_PARAMETER');
  assert.equal(s.fake.log.length, 0, 'invalid requests never reach GFG');
}));

test('GET /problems/:slug found / not found', withStack({}, async (s) => {
  const ok = await s.get('/problems/subarray-with-given-sum-1587115621'); assert.equal(ok.status, 200);
  assert.equal(ok.body.data.title, 'Indexes of Subarray Sum'); assert.ok(ok.body.data.starterCode.cpp); assert.match(ok.body.data.descriptionText, /subarray/);
  isErr(await s.get('/problems/does-not-exist'), 404, 'PROBLEM_NOT_FOUND');
}));

test('GET /random: honours filters, uses injected randomness, NO_MATCH when empty', withStack({}, async (s) => {
  s.service.rng = () => 0.99;
  const r = await s.get('/random?difficulty=hard&topics=Strings');
  assert.equal(r.status, 200); assert.equal(r.body.data.difficulty, 'Hard'); assert.ok(r.body.data.topics.includes('Strings')); assert.ok(r.body.data.matched > 0);
  isErr(await s.get('/random?topics=NoSuchTopic'), 404, 'NO_MATCH');
  s.service.rng = Math.random;
  const seen = new Set(); for (let i = 0; i < 25; i++) seen.add((await s.get('/random')).body.data.slug); assert.ok(seen.size > 3, 'actually random');
}));

test('users: profile, streak, not-found (empty data and 404), validation', withStack({}, async (s) => {
  const u = await s.get('/users/sara'); assert.equal(u.status, 200); assert.equal(u.body.data.totalSolved, 321); assert.equal(u.body.data.streak.current, 7);
  const st = await s.get('/users/sara/streak'); assert.equal(st.body.data.longest, 30); assert.equal(st.headers.get('x-cache'), 'HIT');
  isErr(await s.get('/users/missing_user'), 404, 'USER_NOT_FOUND'); isErr(await s.get('/users/gone_user'), 404, 'USER_NOT_FOUND');
}));

test('users solved/stats are flagged experimental and degrade gracefully', withStack({}, async (s) => {
  const so = await s.get('/users/sara/solved'); assert.equal(so.status, 200); assert.equal(so.body.meta.experimental, true); assert.equal(so.body.data.total, 2);
  const soLim = await s.get('/users/sara/solved?limit=1'); assert.equal(soLim.status, 200); assert.equal(soLim.body.data.total, 2); assert.equal(soLim.body.data.problems.length, 1);
  const soDiff = await s.get('/users/sara/solved?difficulty=easy'); assert.equal(soDiff.status, 200); assert.equal(soDiff.body.data.total, 1); assert.equal(soDiff.body.data.problems[0].difficulty, 'Easy');
  const st = await s.get('/users/sara/stats'); assert.equal(st.body.meta.experimental, true); assert.deepEqual(st.body.data.solvedByDifficulty, { Basic: 1, Easy: 1 }); assert.deepEqual(st.body.data.warnings, []);
  isErr(await s.get('/users/missing_user/solved'), 404, 'USER_NOT_FOUND');
  // the experimental half breaks (GFG rejects the POST) → stats still answers from the stable profile
  const s2 = await stack({}); try {
    s2.fake.h.override = (req, res, { json }) => (req.method === 'POST' ? (json(422, { detail: 'nope' }), true) : false);
    const d = await s2.get('/users/sara/stats'); assert.equal(d.status, 200); assert.equal(d.body.data.solvedByDifficulty, null); assert.match(d.body.data.warnings[0], /UPSTREAM_SCHEMA/); assert.equal(d.body.data.totalSolved, 321);
    isErr(await s2.get('/users/sara/solved'), 502, 'UPSTREAM_SCHEMA');
  } finally { await s2.close(); }
}));

test('catalog: search / topics / companies / status', withStack({}, async (s) => {
  const r = await s.get('/search?q=sorting'); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(s.service.catalog.status().items, 65); assert.equal(r.body.data.partial, false);
  assert.ok(r.body.data.total >= 16); for (const p of r.body.data.results) assert.match(p.title.toLowerCase() + p.topics.join(), /sorting/);
  const exact = await s.get('/search?q=Problem%207%20Strings'); assert.equal(exact.body.data.results[0].slug, 'problem-7');
  const f = await s.get('/search?difficulty=hard&topics=Strings&limit=3'); assert.equal(f.body.data.results.length, 3); assert.ok(f.body.data.total > 3); for (const p of f.body.data.results) assert.equal(p.difficulty, 'Hard');
  const none = await s.get('/search?q=zzzzqqqq'); assert.equal(none.body.data.total, 0);
  const t = await s.get('/topics'); assert.deepEqual(t.body.data.topics.map((x) => x.name).sort(), ['Arrays', 'Graph', 'Sorting', 'Strings']); assert.equal(t.body.data.topics.reduce((a, x) => a + x.count, 0), 65);
  const c = await s.get('/companies'); assert.deepEqual(c.body.data.companies.map((x) => x.name).sort(), ['Amazon', 'Google', 'Microsoft']);
  const st = await s.get('/catalog/status'); assert.equal(st.body.data.state, 'ready'); assert.deepEqual(st.body.data.progress, { loaded: 3, total: 3 }); assert.equal(st.body.data.difficulty.Hard > 0, true);
  const crawlReqs = s.fake.log.filter((l) => l.path === '/api/vr/problems/').length; assert.equal(crawlReqs, 3, 'crawled once, then served from memory');
}));

test('catalog cold start: 503 CATALOG_WARMING + Retry-After, then ready', withStack({ env: { CATALOG_WAIT_MS: '30' } }, async (s) => {
  s.fake.h.pageDelayMs = 150;
  const r = await s.get('/search?q=a'); isErr(r, 503, 'CATALOG_WARMING'); assert.equal(r.headers.get('retry-after'), '10'); assert.equal(r.body.error.details.state, 'warming');
  await s.service.catalog.running; const ok = await s.get('/search?q=problem'); assert.equal(ok.status, 200); assert.equal(s.service.catalog.status().state, 'ready');
}));

test('catalog partial: failed pages → still served, flagged partial', withStack({ env: { UPSTREAM_RETRIES: '0' } }, async (s) => {
  s.fake.h.override = (req, res, { u, json }) => (u.searchParams.get('page') === '2' ? (json(500, {}), true) : false);
  const r = await s.get('/search?q=problem'); assert.equal(r.status, 200); assert.equal(r.body.data.partial, true);
  assert.equal(s.service.catalog.status().state, 'partial'); assert.equal(s.service.catalog.status().failedPages, 1);
  assert.equal(s.service.catalog.status().items, 35);
}));

test('catalog stops hammering when blocked', withStack({ env: { UPSTREAM_RETRIES: '0' } }, async (s) => {
  s.fake.h.override = (req, res, { u }) => { if (u.searchParams.get('page') === '1') return false; res.writeHead(403, { 'content-type': 'text/html' }); res.end('<html>blocked</html>'); return true; };
  await s.get('/search?q=a'); const pages = s.fake.log.filter((l) => l.path === '/api/vr/problems/').length;
  assert.ok(pages <= 1 + 3, `crawl backed off (made ${pages} requests)`); assert.equal(s.service.catalog.status().lastError, 'UPSTREAM_BLOCKED');
}));

test('stale-if-error: GFG down after a good answer → X-Cache STALE, 200', withStack({ env: { TTL_PROFILE: '1', UPSTREAM_RETRIES: '0' } }, async (s) => {
  await s.get('/users/sara');
  s.fake.h.override = (req, res, { json }) => { json(500, {}); return true; };
  await new Promise((r) => setTimeout(r, 1100));
  const r = await s.get('/users/sara'); assert.equal(r.status, 200); assert.equal(r.headers.get('x-cache'), 'STALE'); assert.equal(r.body.data.name, 'Sara'); assert.equal(r.headers.get('cache-control'), 'no-store');
  isErr(await s.get('/users/someone_else'), 502, 'UPSTREAM_ERROR');                      // no stale copy → honest error
}));

test('upstream failure modes surface as the right envelope', withStack({ env: { UPSTREAM_RETRIES: '0', UPSTREAM_TIMEOUT_MS: '150' } }, async (s) => {
  s.fake.h.override = (req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<html>cf</html>'); return true; };
  isErr(await s.get('/daily'), 502, 'UPSTREAM_BLOCKED');
  s.fake.h.override = (req, res, { json }) => { json(200, { unexpected: 'shape' }); return true; };
  const d = await s.get('/daily'); isErr(d, 502, 'UPSTREAM_SCHEMA'); assert.deepEqual(d.body.error.details.keys, ['unexpected']);
  s.fake.h.override = () => true;                                                         // never answers
  isErr(await s.get('/users/slow'), 504, 'UPSTREAM_TIMEOUT');
  s.fake.h.override = (req, res, { json }) => { json(429, {}, { 'retry-after': '99' }); return true; };
  const r = await s.get('/users/busy'); isErr(r, 503, 'UPSTREAM_RATE_LIMITED'); assert.equal(r.headers.get('retry-after'), '99');
}));

test('inbound rate limit: 429 RATE_LIMITED with Retry-After; /health is exempt', withStack({ env: { RATE_LIMIT_PER_MIN: '3' } }, async (s) => {
  for (let i = 0; i < 3; i++) assert.equal((await s.get('/daily')).status, 200);
  const r = await s.get('/daily'); isErr(r, 429, 'RATE_LIMITED'); assert.ok(Number(r.headers.get('retry-after')) >= 1);
  assert.equal((await s.get('/health')).status, 200);
}));

test('ops: root, health, deep health, 404, CORS, request-id passthrough, ETag', withStack({}, async (s) => {
  const root = await s.get('/'); assert.equal(root.body.name, 'gfg-api'); assert.ok(root.body.endpoints.includes('GET /daily')); assert.equal(root.body.docsUi, '/docs');
  const docsRes = await fetch(s.base + '/docs'); const docsHtml = await docsRes.text();
  assert.equal(docsRes.status, 200); assert.match(docsRes.headers.get('content-type') || '', /text\/html/); assert.match(docsHtml, /\/openapi\.json/);
  const h = await s.get('/health'); assert.equal(h.body.status, 'ok'); assert.equal(s.fake.log.length, 0, 'plain /health never calls GFG');
  const deep = await s.get('/health?deep=1'); assert.equal(deep.body.upstreamProbe.ok, true);
  isErr(await s.get('/nope'), 404, 'ROUTE_NOT_FOUND');
  const o = await s.get('/daily', { method: 'OPTIONS' }); assert.equal(o.status, 204); assert.equal(o.headers.get('access-control-allow-origin'), '*');
  const rid = await s.get('/daily', { headers: { 'x-request-id': 'abc-123' } }); assert.equal(rid.headers.get('x-request-id'), 'abc-123'); assert.equal(rid.headers.get('access-control-allow-origin'), '*');
  const bad = await s.get('/daily', { headers: { 'x-request-id': 'x y\n' } }); assert.notEqual(bad.headers.get('x-request-id'), 'x y');
  const e1 = await s.get('/problems'); assert.ok(e1.headers.get('etag'));
  // raw http: fetch() itself adds Cache-Control: no-cache to conditional requests, which would defeat the check
  const code = await new Promise((res) => http.get(s.base + '/problems', { headers: { 'if-none-match': e1.headers.get('etag') } }, (r) => { r.resume(); res(r.statusCode); })); assert.equal(code, 304);
  s.fake.h.override = (req, res, { json }) => { json(500, {}); return true; };
  const d2 = await stackDeep(s); assert.equal(d2.status, 502); assert.equal(d2.body.status, 'degraded');
}));
const stackDeep = (s) => s.get('/health?deep=1');

test('OpenAPI documents exactly the routes Express serves', withStack({}, async (s) => {
  const doc = (await s.get('/openapi.json')).body;
  const documented = new Set(Object.keys(doc.paths).map((p) => p.replace(/\{(\w+)\}/g, ':$1')));
  for (const r of s.app.routes) assert.ok(documented.has(r.path), `undocumented: ${r.path}`);
  for (const p of documented) assert.ok(s.app.routes.some((r) => r.path === p) || ['/health', '/openapi.json'].includes(p), `phantom: ${p}`);
  assert.equal(doc.openapi, '3.0.3');
}));
