import { E } from '../errors.js';

class Semaphore {
  constructor(n) { this.n = n; this.q = []; }
  async acquire() { if (this.n > 0) { this.n--; return; } await new Promise((r) => this.q.push(r)); }
  release() { const r = this.q.shift(); if (r) r(); else this.n++; }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isAbort = (e) => e?.name === 'AbortError' || e?.name === 'TimeoutError' || e?.cause?.name === 'AbortError';
const looksHtml = (ct, text) => /text\/html/i.test(ct) || /^\s*<(!doctype|html)/i.test(text);

/**
 * The only module that talks to GeeksforGeeks. Guarantees:
 *   • bounded concurrency · per-attempt timeout (covers body read) · ≤ `retries` retries with jittered backoff
 *   • retries only what is worth retrying: network errors, timeouts, 5xx, 429 (honouring a short Retry-After)
 *   • never retries a bot-protection HTML page (retrying makes blocks worse) or a plain 4xx
 *   • every failure is an ApiError with a stable code
 * @returns {{ json(url, opts?): Promise<{status:number, data:any}>, stats: object }}
 */
export function createUpstream({ userAgent, timeoutMs = 12000, retries = 2, concurrency = 4, baseDelayMs = 400, maxRetryAfterMs = 5000, origin = 'https://www.geeksforgeeks.org', fetchImpl = globalThis.fetch, random = Math.random } = {}) {
  const sem = new Semaphore(concurrency);
  const stats = { requests: 0, retries: 0, failures: 0, blocked: 0, lastOkAt: null, lastErrorAt: null, lastError: null };
  const headers = (extra) => ({ 'User-Agent': userAgent, Accept: 'application/json, text/plain, */*', 'Accept-Language': 'en-US,en;q=0.9', Origin: origin, Referer: `${origin}/`, ...extra });
  const backoff = (i) => Math.round(baseDelayMs * 2 ** i * (0.5 + random()));

  async function once(url, init) {
    const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), timeoutMs);
    try { const res = await fetchImpl(url, { ...init, signal: ac.signal, redirect: 'follow' }); const text = await res.text(); return { res, text }; }
    finally { clearTimeout(timer); }
  }

  /** @param {{method?:string, body?:any, passStatus?:number[]}} opts  passStatus: statuses the caller wants to interpret itself (e.g. 404) */
  async function json(url, { method = 'GET', body, passStatus = [] } = {}) {
    await sem.acquire();
    try {
      const init = { method, headers: headers(body !== undefined ? { 'Content-Type': 'application/json' } : {}), body: body !== undefined ? JSON.stringify(body) : undefined };
      let lastErr;
      for (let i = 0; i <= retries; i++) {
        stats.requests++;
        const retryable = (err, waitMs) => { lastErr = err; if (i < retries) { stats.retries++; return sleep(waitMs ?? backoff(i)).then(() => true); } return false; };
        let r;
        try { r = await once(url, init); }
        catch (err) {
          if (await retryable(isAbort(err) ? E.timeout() : E.upstream('Could not reach GeeksforGeeks.', { reason: err?.cause?.code || err?.code || err?.message }))) continue;
          throw fail(lastErr);
        }
        const { res, text } = r, ct = res.headers.get('content-type') || '', st = res.status;

        if (st === 429) {
          const ra = Number(res.headers.get('retry-after')); const raMs = Number.isFinite(ra) && ra > 0 ? ra * 1000 : null;
          if (raMs !== null && raMs > maxRetryAfterMs) throw fail(E.upstreamRate(Math.ceil(ra)));
          if (await retryable(E.upstreamRate(raMs ? Math.ceil(raMs / 1000) : undefined), raMs ?? backoff(i))) continue;
          throw fail(lastErr);
        }
        if (looksHtml(ct, text) && (st === 403 || st === 503 || (st >= 200 && st < 300))) {
          stats.blocked++;
          throw fail(E.blocked({ status: st, server: res.headers.get('server') || undefined, cfRay: res.headers.get('cf-ray') || undefined }));
        }
        if (st >= 500) {
          if (await retryable(E.upstream(`GeeksforGeeks answered HTTP ${st}.`, { status: st, attempts: i + 1 }))) continue;
          throw fail(lastErr);
        }
        if (passStatus.includes(st)) { let data = null; try { data = text ? JSON.parse(text) : null; } catch { /* body is irrelevant for passed statuses */ } return ok({ status: st, data }); }
        if (st < 200 || st >= 300) throw fail(E.upstream(`GeeksforGeeks answered HTTP ${st}.`, { status: st }));
        try { return ok({ status: st, data: JSON.parse(text) }); }
        catch { throw fail(E.upstream('GeeksforGeeks returned invalid JSON.', { status: st, snippet: text.slice(0, 120) })); }
      }
      throw fail(lastErr ?? E.upstream('Unknown upstream failure.'));
    } finally { sem.release(); }
  }
  const ok = (v) => { stats.lastOkAt = new Date().toISOString(); return v; };
  const fail = (e) => { stats.failures++; stats.lastErrorAt = new Date().toISOString(); stats.lastError = e.code; return e; };
  return { json, stats };
}
