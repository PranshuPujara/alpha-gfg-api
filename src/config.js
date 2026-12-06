const int = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? n : d; };
const bool = (v, d) => (v === undefined || v === '' ? d : ['1', 'true', 'yes'].includes(String(v).toLowerCase()));

export function loadConfig(env = process.env) {
  return {
    port: int(env.PORT, 3002),
    trustProxy: env.TRUST_PROXY === undefined || env.TRUST_PROXY === '' ? false : /^\d+$/.test(env.TRUST_PROXY) ? parseInt(env.TRUST_PROXY, 10) : env.TRUST_PROXY === 'true',
    rateLimitPerMin: int(env.RATE_LIMIT_PER_MIN, 120),
    bases: {
      practice: (env.GFG_PRACTICE_BASE || 'https://practiceapi.geeksforgeeks.org').replace(/\/$/, ''),
      auth: (env.GFG_AUTH_BASE || 'https://authapi.geeksforgeeks.org').replace(/\/$/, ''),
      site: 'https://www.geeksforgeeks.org',
    },
    upstream: { userAgent: env.UPSTREAM_USER_AGENT || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', maxRetryAfterMs: 5000, timeoutMs: int(env.UPSTREAM_TIMEOUT_MS, 12000), retries: int(env.UPSTREAM_RETRIES, 2), concurrency: Math.max(1, int(env.UPSTREAM_CONCURRENCY, 4)), baseDelayMs: 400 },
    ttl: {
      problems: int(env.TTL_PROBLEMS, 1800) * 1000, problem: int(env.TTL_PROBLEM, 21600) * 1000,
      profile: int(env.TTL_PROFILE, 300) * 1000, daily: int(env.TTL_DAILY, 300) * 1000, catalog: int(env.TTL_CATALOG, 21600) * 1000,
      stale: int(env.STALE_IF_ERROR, 86400) * 1000, freshMinAge: int(env.FRESH_MIN_AGE_SEC, 8) * 1000,
    },
    catalog: { warmOnStart: bool(env.CATALOG_WARM_ON_START, false), concurrency: Math.max(1, int(env.CATALOG_CONCURRENCY, 3)), waitMs: int(env.CATALOG_WAIT_MS, 20000), file: env.CATALOG_FILE || null },
  };
}
