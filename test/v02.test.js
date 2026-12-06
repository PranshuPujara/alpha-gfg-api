import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import http from 'node:http';
import { stack } from './helpers.js';
import { htmlToText } from '../src/gfg/normalize.js';
import { Cache } from '../src/http/cache.js';
import { boolParam } from '../src/validate.js';

const withStack = (opts, fn) => async () => { const s = await stack(opts); try { await fn(s); } finally { await s.close(); } };

test('htmlToText: entities decoded once, superscripts/subscripts kept readable', () => {
  assert.equal(htmlToText('<p>1 &le; adj.size() &le; 10<sup>5</sup></p>'), '1 ≤ adj.size() ≤ 10^5');
  assert.equal(htmlToText('<p>0 &le; adj[i][j] &lt; adj.size()</p>'), '0 ≤ adj[i][j] < adj.size()');
  assert.equal(htmlToText('a<sub>i</sub> + 2<sup>n+1</sup>'), 'a_i + 2^(n+1)');
  assert.equal(htmlToText('&lt;b&gt; is not bold &amp;lt; stays'), '<b> is not bold &lt; stays');   // no double-decoding
  assert.equal(htmlToText('x &times; y &#8804; z &#x2265; w'), 'x × y ≤ z ≥ w');
  assert.equal(htmlToText('&unknownentity; &#99999999999; &#0;'), '&unknownentity; &#99999999999; &#0;');   // unknown stays literal, never throws
  assert.equal(htmlToText('<script>alert(1)</script>ok'), 'ok');
});

test('cache: force refreshes only when the copy is older than minAge', async () => {
  let t = 0; const cache = new Cache({ now: () => t }); let n = 0; const load = async () => ++n;
  await cache.wrap('k', { ttl: 60_000 }, load);
  t = 3000; assert.equal((await cache.wrap('k', { ttl: 60_000, force: true, minAge: 8000 }, load)).cache, 'HIT');
  t = 9000; const r = await cache.wrap('k', { ttl: 60_000, force: true, minAge: 8000 }, load); assert.deepEqual([r.cache, r.value], ['MISS', 2]);
  t = 20_000; const boom = async () => { throw new Error('down'); };
  assert.equal((await cache.wrap('k', { ttl: 60_000, stale: 1000, force: true, minAge: 8000 }, boom)).cache, 'STALE');   // forced refresh that fails still degrades gracefully
});

test('boolParam', () => {
  assert.equal(boolParam(undefined), false); assert.equal(boolParam('1'), true); assert.equal(boolParam('TRUE'), true); assert.equal(boolParam('0'), false);
  assert.throws(() => boolParam('maybe'), (e) => e.code === 'INVALID_PARAMETER'); assert.throws(() => boolParam(['1', '1']), (e) => e.code === 'INVALID_PARAMETER');
});

test('?fresh=1 on users: bypasses cache (after minAge), no-store header, validated', withStack({ env: { FRESH_MIN_AGE_SEC: '0' } }, async (s) => {
  const hits = () => s.fake.log.filter((l) => l.path === '/api-get/user-profile-info/').length;
  await s.get('/users/sara'); await s.get('/users/sara'); assert.equal(hits(), 1);
  const f = await s.get('/users/sara?fresh=1'); assert.equal(hits(), 2); assert.equal(f.headers.get('cache-control'), 'no-store'); assert.equal(f.headers.get('x-cache'), 'MISS');
  const bad = await s.get('/users/sara?fresh=banana'); assert.equal(bad.status, 400);
  const sol = await s.get('/users/sara/solved?fresh=true'); assert.equal(sol.status, 200); assert.equal(sol.body.meta.experimental, true);
}));
test('?fresh=1 is rate-guarded by FRESH_MIN_AGE_SEC (default 8 s)', withStack({}, async (s) => {
  const hits = () => s.fake.log.filter((l) => l.path === '/api-get/user-profile-info/').length;
  await s.get('/users/sara'); for (let i = 0; i < 5; i++) await s.get('/users/sara?fresh=1');
  assert.equal(hits(), 1, 'five forced reads inside 8 s must not reach GFG');
}));

test('GET /catalog/problems: whole catalog, gzip, ETag/304, plain fallback', withStack({}, async (s) => {
  const raw = (headers) => new Promise((res, rej) => http.get(s.base + '/catalog/problems', { headers }, (r) => { const ch = []; r.on('data', (c) => ch.push(c)); r.on('end', () => res({ status: r.statusCode, headers: r.headers, body: Buffer.concat(ch) })); }).on('error', rej));
  const gz = await raw({ 'accept-encoding': 'gzip' });
  assert.equal(gz.status, 200); assert.equal(gz.headers['content-encoding'], 'gzip'); assert.match(gz.headers['content-type'], /json/);
  const j = JSON.parse(zlib.gunzipSync(gz.body)); assert.equal(j.data.count, 65); assert.equal(j.data.problems.length, 65); assert.equal(j.data.partial, false);
  assert.ok(j.data.problems[0].slug && Array.isArray(j.data.problems[0].topics));
  const plain = await raw({ 'accept-encoding': 'identity' }); assert.equal(plain.headers['content-encoding'], undefined); assert.equal(JSON.parse(plain.body).data.count, 65);
  const nm = await raw({ 'if-none-match': gz.headers.etag }); assert.equal(nm.status, 304);
  const crawl = s.fake.log.filter((l) => l.path === '/api/vr/problems/').length; assert.equal(crawl, 3, 'catalog crawled once for all of the above');
}));

test('GET /catalog/problems on a cold catalog: 503 CATALOG_WARMING (not a crash)', withStack({ env: { CATALOG_WAIT_MS: '20' } }, async (s) => {
  s.fake.h.pageDelayMs = 200; const r = await s.get('/catalog/problems'); assert.equal(r.status, 503); assert.equal(r.body.error.code, 'CATALOG_WARMING'); assert.equal(r.headers.get('retry-after'), '10');
}));
