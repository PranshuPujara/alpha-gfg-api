import test from 'node:test';
import assert from 'node:assert/strict';
import { startFake } from './fake-upstream.js';
import { createUpstream } from '../src/http/upstream.js';

const mk = (o = {}) => createUpstream({ userAgent: 'test-ua', timeoutMs: 400, retries: 2, baseDelayMs: 5, maxRetryAfterMs: 300, ...o });
const withFake = (fn) => async () => { const f = await startFake(); try { await fn(f); } finally { await f.close(); } };
const hits = (f) => f.log.length;

test('sends browser-like headers and parses JSON', withFake(async (f) => {
  const r = await mk().json(f.origin + '/api/vr/problems-of-day/problem/today/');
  assert.equal(r.status, 200); assert.equal(r.data.problem_name, 'Count Edges in Graph');
  const h = f.log[0].headers; assert.equal(h['user-agent'], 'test-ua'); assert.equal(h.origin, 'https://www.geeksforgeeks.org'); assert.match(h.accept, /application\/json/);
}));

test('5xx then success: retried and recovers', withFake(async (f) => {
  let n = 0; f.h.override = (req, res, { json }) => (++n < 3 ? (json(503 === 503 ? 500 : 500, { e: 1 }), true) : false);
  const up = mk(); const r = await up.json(f.origin + '/api/vr/problems-of-day/problem/today/');
  assert.equal(r.status, 200); assert.equal(hits(f), 3); assert.equal(up.stats.retries, 2);
}));

test('5xx forever: UPSTREAM_ERROR after exactly retries+1 attempts', withFake(async (f) => {
  f.h.override = (req, res, { json }) => { json(502, {}); return true; };
  await assert.rejects(mk().json(f.origin + '/x'), (e) => e.code === 'UPSTREAM_ERROR' && e.status === 502 && e.details.status === 502);
  assert.equal(hits(f), 3);
}));

test('429 with short Retry-After is honoured and retried', withFake(async (f) => {
  let n = 0; f.h.override = (req, res, { json }) => (++n === 1 ? (json(429, {}, { 'retry-after': '0.1' }), true) : false);
  const r = await mk().json(f.origin + '/api/vr/problems-of-day/problem/today/'); assert.equal(r.status, 200); assert.equal(hits(f), 2);
}));
test('429 with long Retry-After is not waited out: UPSTREAM_RATE_LIMITED + Retry-After passthrough', withFake(async (f) => {
  f.h.override = (req, res, { json }) => { json(429, {}, { 'retry-after': '120' }); return true; };
  await assert.rejects(mk().json(f.origin + '/x'), (e) => e.code === 'UPSTREAM_RATE_LIMITED' && e.status === 503 && e.headers['Retry-After'] === '120');
  assert.equal(hits(f), 1);
}));

test('timeout: UPSTREAM_TIMEOUT 504 (and the body read is covered too)', withFake(async (f) => {
  f.h.override = (req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{"a":'); return true; };   // headers, then stall
  await assert.rejects(mk({ timeoutMs: 120, retries: 1 }).json(f.origin + '/x'), (e) => e.code === 'UPSTREAM_TIMEOUT' && e.status === 504);
  assert.equal(hits(f), 2);
}));

test('connection refused: UPSTREAM_ERROR', async () => {
  await assert.rejects(mk({ retries: 1 }).json('http://127.0.0.1:1/x'), (e) => e.code === 'UPSTREAM_ERROR' && e.status === 502);
});

test('bot-protection HTML (200 / 403 / 503) → UPSTREAM_BLOCKED, never retried', withFake(async (f) => {
  for (const code of [200, 403, 503]) {
    f.log.length = 0;
    f.h.override = (req, res) => { res.writeHead(code, { 'content-type': 'text/html', server: 'cloudflare', 'cf-ray': 'abc' }); res.end('<!DOCTYPE html><html><title>Just a moment...</title>'); return true; };
    const up = mk();
    await assert.rejects(up.json(f.origin + '/x'), (e) => e.code === 'UPSTREAM_BLOCKED' && e.status === 502 && e.details.cfRay === 'abc');
    assert.equal(hits(f), 1, `status ${code}`); assert.equal(up.stats.blocked, 1);
  }
}));

test('invalid JSON → UPSTREAM_ERROR (no retry); plain 4xx → UPSTREAM_ERROR; passStatus lets caller interpret', withFake(async (f) => {
  f.h.override = (req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{not json'); return true; };
  await assert.rejects(mk().json(f.origin + '/x'), (e) => e.code === 'UPSTREAM_ERROR' && /invalid JSON/.test(e.message)); assert.equal(hits(f), 1);
  f.log.length = 0; f.h.override = (req, res, { json }) => { json(404, { detail: 'nope' }); return true; };
  await assert.rejects(mk().json(f.origin + '/x'), (e) => e.code === 'UPSTREAM_ERROR' && e.details.status === 404); assert.equal(hits(f), 1);
  const r = await mk().json(f.origin + '/x', { passStatus: [404] }); assert.deepEqual([r.status, r.data], [404, { detail: 'nope' }]);
}));

test('concurrency cap is respected', withFake(async (f) => {
  let cur = 0, max = 0;
  f.h.override = async (req, res, { json }) => { cur++; max = Math.max(max, cur); await new Promise((r) => setTimeout(r, 30)); cur--; json(200, { ok: 1 }); return true; };
  const up = mk({ concurrency: 2, timeoutMs: 2000 });
  await Promise.all(Array.from({ length: 8 }, () => up.json(f.origin + '/x')));
  assert.equal(max, 2); assert.equal(hits(f), 8);
}));

test('POST sends a JSON body', withFake(async (f) => {
  await mk().json(f.origin + '/api/v1/user/problems/submissions/', { method: 'POST', body: { handle: 'h' } });
  assert.equal(f.log[0].method, 'POST'); assert.deepEqual(JSON.parse(f.log[0].body), { handle: 'h' }); assert.equal(f.log[0].headers['content-type'], 'application/json');
}));
