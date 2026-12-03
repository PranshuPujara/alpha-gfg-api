#!/usr/bin/env node
/**
 * Live smoke test against the REAL GeeksforGeeks.   npm run smoke
 *   node scripts/smoke.js                       boots the API in-process and tests it
 *   node scripts/smoke.js --base https://my-gfg-api.onrender.com     tests a deployed instance
 *   SMOKE_HANDLE=someuser   a real GFG handle to use for the user checks (default: gfg)
 * Exit code 1 if a stable endpoint fails. Experimental endpoints and the not-found check only ever WARN.
 */
import { build } from '../src/server.js';

const handle = process.env.SMOKE_HANDLE || 'gfg';
const argBase = process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : null;
let server, base = argBase;
if (!base) {
  const { app } = build(process.env, { log() {} });
  server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  base = `http://127.0.0.1:${server.address().port}`;
}

const isArr = Array.isArray;
const checks = [
  ['GET /daily', '/daily', (d) => d.problem?.slug && d.problem?.title && d.date, 'stable'],
  ['GET /problems', '/problems', (d) => isArr(d.results) && d.results.length > 0 && d.total > 1000 && d.results[0].slug, 'stable'],
  ['GET /problems (filters)', '/problems?difficulty=hard&topics=Sorting', (d) => isArr(d.results) && d.results.length > 0 && d.results.every((p) => p.difficulty === 'Hard'), 'stable'],
  ['GET /problems/:slug', '/problems/subarray-with-given-sum-1587115621', (d) => d.title && d.descriptionHtml && Object.keys(d.starterCode).length > 0, 'stable'],
  ['GET /random', '/random?difficulty=medium', (d) => d.slug && d.difficulty === 'Medium', 'stable'],
  [`GET /users/${handle}`, `/users/${handle}`, (d) => d.handle === handle && typeof d.totalSolved === 'number', 'stable'],
  [`GET /users/${handle}/streak`, `/users/${handle}/streak`, (d) => 'current' in d && 'longest' in d, 'stable'],
  ['GET /users/<nonexistent> -> 404', '/users/zz_no_such_user_' + Date.now().toString(36), null, 'expect404'],
  [`GET /users/${handle}/solved`, `/users/${handle}/solved`, (d) => typeof d.total === 'number', 'experimental'],
  [`GET /users/${handle}/stats`, `/users/${handle}/stats`, (d) => d.solvedByDifficulty !== undefined && d.warnings?.length === 0, 'experimental'],
  ['GET /search (builds catalog, ~100 requests)', '/search?q=sort&limit=5', (d) => isArr(d.results) && d.results.length > 0, 'stable', 120_000],
  ['GET /topics', '/topics', (d) => isArr(d.topics) && d.topics.length > 5, 'stable'],
  ['GET /companies', '/companies', (d) => isArr(d.companies) && d.companies.length > 5, 'stable'],
];

const icon = { PASS: 'PASS', FAIL: 'FAIL', WARN: 'WARN' };
let failed = 0, warned = 0;
for (const [name, path, ok, kind, timeout = 40_000] of checks) {
  const t = Date.now();
  let verdict = 'PASS', note = '';
  try {
    let res, body;
    for (let attempt = 0; attempt < 12; attempt++) {              // /search may answer 503 CATALOG_WARMING while it crawls
      res = await fetch(base + path, { signal: AbortSignal.timeout(timeout) });
      body = await res.json().catch(() => null);
      if (body?.error?.code === 'CATALOG_WARMING') { await new Promise((r) => setTimeout(r, 5000)); continue; }
      break;
    }
    const soft = kind === 'experimental' ? 'WARN' : 'FAIL';
    if (kind === 'expect404') {
      if (res.status === 404 && body?.error?.code === 'USER_NOT_FOUND') note = 'USER_NOT_FOUND';
      else { verdict = 'WARN'; note = `expected 404 USER_NOT_FOUND, got ${res.status} ${body?.error?.code ?? ''} - GFG's not-found behaviour differs from the assumption in normalizeProfile()`; }
    } else if (res.status !== 200) { verdict = soft; note = `HTTP ${res.status} ${body?.error?.code ?? ''} ${body?.error?.message ?? ''}`.trim(); }
    else if (!ok(body.data)) { verdict = soft; note = 'unexpected data shape: ' + JSON.stringify(body.data).slice(0, 160); }
    else note = `X-Cache ${res.headers.get('x-cache')}`;
  } catch (e) {
    verdict = kind === 'experimental' || kind === 'expect404' ? 'WARN' : 'FAIL';
    note = e.name === 'TimeoutError' ? 'timed out' : String(e.message);
  }
  if (verdict === 'FAIL') failed++;
  if (verdict === 'WARN') warned++;
  console.log(`${icon[verdict]}  ${name.padEnd(46)} ${String(Date.now() - t).padStart(6)} ms  ${note}`);
}
if (server) server.close();
console.log(`\n${checks.length - failed - warned} passed, ${failed} failed, ${warned} warnings`);
if (failed) console.log('If everything failed with UPSTREAM_BLOCKED, GeeksforGeeks is challenging this IP (common from cloud hosts). Try from your own machine.');
process.exit(failed ? 1 : 0);
