import test from 'node:test';
import assert from 'node:assert/strict';
import { Cache, withTtl } from '../src/http/cache.js';

const clock = () => { let t = 0; return { now: () => t, adv: (ms) => { t += ms; } }; };

test('MISS → HIT → expiry → MISS', async () => {
  const c = clock(), cache = new Cache({ now: c.now }); let n = 0;
  const load = async () => ++n;
  assert.deepEqual(await cache.wrap('k', { ttl: 1000 }, load), { value: 1, cache: 'MISS' });
  assert.deepEqual(await cache.wrap('k', { ttl: 1000 }, load), { value: 1, cache: 'HIT' });
  c.adv(1001);
  assert.deepEqual(await cache.wrap('k', { ttl: 1000 }, load), { value: 2, cache: 'MISS' });
});
test('single-flight: concurrent callers share one load', async () => {
  const cache = new Cache(); let n = 0;
  const load = async () => { n++; await new Promise((r) => setTimeout(r, 20)); return 'v'; };
  const rs = await Promise.all(Array.from({ length: 10 }, () => cache.wrap('k', { ttl: 1000 }, load)));
  assert.equal(n, 1); assert.ok(rs.every((r) => r.value === 'v'));
});
test('stale-if-error: serves old value only inside the stale window; errors are not cached', async () => {
  const c = clock(), cache = new Cache({ now: c.now });
  await cache.wrap('k', { ttl: 1000, stale: 5000 }, async () => 'old');
  c.adv(2000);
  const boom = async () => { throw new Error('upstream down'); };
  assert.deepEqual(await cache.wrap('k', { ttl: 1000, stale: 5000 }, boom), { value: 'old', cache: 'STALE' });
  c.adv(10_000);
  await assert.rejects(cache.wrap('k', { ttl: 1000, stale: 5000 }, boom), /upstream down/);
  await assert.rejects(cache.wrap('never', { ttl: 1000, stale: 5000 }, boom), /upstream down/);
  assert.equal(await cache.wrap('never', { ttl: 1000 }, async () => 'ok').then((r) => r.value), 'ok');   // failure did not poison the key
});
test('withTtl shortens (never lengthens) the TTL', async () => {
  const c = clock(), cache = new Cache({ now: c.now }); let n = 0;
  await cache.wrap('k', { ttl: 10_000 }, async () => withTtl(++n, 2000));
  c.adv(2500); assert.equal((await cache.wrap('k', { ttl: 10_000 }, async () => withTtl(++n, 2000))).value, 2);
  await cache.wrap('j', { ttl: 1000 }, async () => withTtl('x', 99_999)); c.adv(1500);
  assert.equal((await cache.wrap('j', { ttl: 1000 }, async () => withTtl('y', 99_999))).value, 'y');
});
test('LRU bound', async () => {
  const cache = new Cache({ max: 3 });
  for (const k of 'abcd') await cache.wrap(k, { ttl: 1000 }, async () => k);
  assert.equal(cache.size, 3); assert.equal(cache.peek('a'), null); assert.ok(cache.peek('d'));
});
