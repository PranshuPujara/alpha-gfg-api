/** Every failure the API reports is an ApiError → one uniform JSON envelope. */
export class ApiError extends Error {
  constructor(code, status, message, details) {
    super(message);
    this.name = 'ApiError';
    this.code = code; this.status = status; this.details = details;
    this.headers = {};
  }
}
export const E = {
  invalid: (message, details) => new ApiError('INVALID_PARAMETER', 400, message, details),
  userNotFound: (h) => new ApiError('USER_NOT_FOUND', 404, `No GeeksforGeeks user "${h}" was found (or the profile is private).`),
  problemNotFound: (s) => new ApiError('PROBLEM_NOT_FOUND', 404, `No problem with slug "${s}".`),
  noMatch: () => new ApiError('NO_MATCH', 404, 'No problem matches these filters.'),
  routeNotFound: (p) => new ApiError('ROUTE_NOT_FOUND', 404, `No route ${p}. See /openapi.json.`),
  rateLimited: (retryAfterS) => { const e = new ApiError('RATE_LIMITED', 429, 'Too many requests. Slow down.'); e.headers['Retry-After'] = String(retryAfterS); return e; },
  blocked: (details) => new ApiError('UPSTREAM_BLOCKED', 502, 'GeeksforGeeks returned a web page instead of JSON (bot protection or maintenance). Try again later.', details),
  upstream: (message, details) => new ApiError('UPSTREAM_ERROR', 502, message, details),
  schema: (message, details) => new ApiError('UPSTREAM_SCHEMA', 502, `GeeksforGeeks changed its response shape: ${message}`, details),
  timeout: () => new ApiError('UPSTREAM_TIMEOUT', 504, 'GeeksforGeeks did not answer in time.'),
  upstreamRate: (retryAfterS) => { const e = new ApiError('UPSTREAM_RATE_LIMITED', 503, 'GeeksforGeeks is rate-limiting this server. Try again shortly.'); if (retryAfterS) e.headers['Retry-After'] = String(retryAfterS); return e; },
  warming: (progress) => { const e = new ApiError('CATALOG_WARMING', 503, 'The problem catalog is still being built. Retry shortly.', progress); e.headers['Retry-After'] = '10'; return e; },
  internal: () => new ApiError('INTERNAL', 500, 'Unexpected server error.'),
};
