import { E } from '../errors.js';

/** Fixed-window per-IP limiter (in-memory; put a real limiter / Redis in front when you scale out). */
export function rateLimit({ perMin, now = () => Date.now() }) {
  const hits = new Map();
  const sweep = setInterval(() => { const t = now(); for (const [k, v] of hits) if (v.reset <= t) hits.delete(k); }, 60_000); sweep.unref?.();
  return (req, res, next) => {
    if (!perMin) return next();
    const t = now(), k = req.ip || 'unknown'; let h = hits.get(k);
    if (!h || h.reset <= t) { h = { count: 0, reset: t + 60_000 }; hits.set(k, h); }
    h.count++;
    res.setHeader('X-RateLimit-Limit', String(perMin));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, perMin - h.count)));
    if (h.count > perMin) return next(E.rateLimited(Math.max(1, Math.ceil((h.reset - t) / 1000))));
    next();
  };
}
