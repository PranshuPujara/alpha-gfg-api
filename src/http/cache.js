/** TTL cache with stale-if-error and single-flight loading. Values are kept by reference (treat them as immutable). */
export class Cache {
  constructor({ max = 2000, now = () => Date.now() } = {}) { this.max = max; this.now = now; this.map = new Map(); this.inflight = new Map(); }

  _touch(key, entry) { this.map.delete(key); this.map.set(key, entry); if (this.map.size > this.max) this.map.delete(this.map.keys().next().value); }

  /** @returns {Promise<{value:any, cache:'HIT'|'MISS'|'STALE'}>} */
  async wrap(key, { ttl, stale = 0, force = false, minAge = 0 }, loader) {
    const t = this.now(), e = this.map.get(key);
    // `force` = caller wants a fresh copy now; still honoured only if the cached copy is older than `minAge` (abuse guard)
    if (e && t < e.freshUntil && (!force || t - e.storedAt < minAge)) { this._touch(key, e); return { value: e.value, cache: 'HIT' }; }
    if (this.inflight.has(key)) return this.inflight.get(key);
    const p = (async () => {
      try {
        const { value, ttl: own } = normalizeLoaded(await loader(), ttl);
        const at = this.now();
        this._touch(key, { value, storedAt: at, freshUntil: at + own, staleUntil: at + own + stale });
        return { value, cache: 'MISS' };
      } catch (err) {
        if (e && this.now() < e.staleUntil) return { value: e.value, cache: 'STALE' };     // serve yesterday's answer rather than an error
        throw err;
      } finally { this.inflight.delete(key); }
    })();
    this.inflight.set(key, p);
    return p;
  }

  peek(key) { const e = this.map.get(key); return e ? { value: e.value, fresh: this.now() < e.freshUntil } : null; }
  clear() { this.map.clear(); this.inflight.clear(); }
  get size() { return this.map.size; }
}

/** a loader may return `{ __ttl: ms, value }` to shorten/lengthen its own TTL (e.g. "daily" expires at midnight) */
function normalizeLoaded(r, ttl) {
  if (r && typeof r === 'object' && '__ttl' in r) return { value: r.value, ttl: Math.max(1000, Math.min(r.__ttl, ttl)) };
  return { value: r, ttl };
}
export const withTtl = (value, ms) => ({ __ttl: ms, value });
