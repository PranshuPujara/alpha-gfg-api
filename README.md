# gfg-api

Unofficial, self-hostable REST API for **GeeksforGeeks practice**: problem of the day, filterable problem lists, full problem details with starter code, random picks, search, topics/companies, and public user profiles & streaks.

> Not affiliated with GeeksforGeeks. It reads the same public JSON endpoints the website uses. Those are undocumented and can change or block you at any time — this project is built to **fail loudly and specifically** when that happens (see [Errors](#errors)). Be polite: keep the default caching, and respect GeeksforGeeks' terms.

- Node ≥ 20, Express 5, **one runtime dependency**, native `fetch`, `node:test`.
- Per-IP rate limiting, TTL cache with **stale-if-error**, single-flight loading, bounded upstream concurrency, retries with jittered backoff, bot-protection detection, request IDs, ETag/304, CORS, OpenAPI.

## Live demo & one-click deploy
- **Base URL:** `https://gfg-api-ibcb.onrender.com` ([`/daily`](https://gfg-api-ibcb.onrender.com/daily) · [`/openapi.json`](https://gfg-api-ibcb.onrender.com/openapi.json) · [`/health`](https://gfg-api-ibcb.onrender.com/health))
- Free-tier Render instances sleep after inactivity (expect a 15–30 s cold start). For production traffic, self-host your own instance:

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/PranshuPujara/alpha-gfg-api)

```js
const res = await fetch('https://gfg-api-ibcb.onrender.com/problems?difficulty=easy&page=1');
const { data } = await res.json();
console.log(data.total, data.results[0].title);
```

## Quick start
```bash
npm install
npm start                  # http://localhost:3002
npm test                   # 50 tests, no network needed (local fake GFG)
npm run smoke              # LIVE check against real GeeksforGeeks (run this on your own machine first)
curl localhost:3002/daily
```
Docker: `docker build -t gfg-api . && docker run -p 3002:3002 gfg-api` · Render: `render.yaml` is included (set `TRUST_PROXY=1`).

## Endpoints (all `GET`, JSON)
| Endpoint | What | Status |
|---|---|---|
| `/daily` | Today's Problem of the Day (+ `remainingSeconds`, `expiresAt`) | stable |
| `/problems?page&difficulty&topics&companies&sortBy` | Filtered, paged list (~30/page). `difficulty`: basic\|easy\|medium\|hard (comma or repeated). `sortBy`: submissions\|accuracy | stable |
| `/problems/:slug` | Statement (HTML **and** plain text), constraints, starter code per language, hint/editorial flags | stable |
| `/random?difficulty&topics&companies` | One random problem matching the filters (+ `matched` count) | stable |
| `/search?q&difficulty&topics&companies&page&limit` | Title/topic/company search over an in-memory catalog | stable* |
| `/topics`, `/companies` | Every topic / company tag with problem counts | stable* |
| `/catalog/status` | Catalog state: `idle · warming · ready · partial · error` | stable |
| `/users/:handle` | Name, score, total solved, institute rank, POTD streaks, … | stable |
| `/users/:handle/streak` | POTD streaks only | stable |
| `/users/:handle/solved` | Problems the user solved | **experimental** |
| `/users/:handle/stats` | Profile + solved-by-difficulty (degrades gracefully) | **experimental** |
| `/health` (`?deep=1` probes GFG) · `/openapi.json` · `/` | ops | — |

\* GeeksforGeeks has no search/topic/company-list endpoint, so these are served from a catalog built by crawling the public list (~100 requests, once, then refreshed every 6 h). Until it is built they answer `503 CATALOG_WARMING` with `Retry-After`. Set `CATALOG_WARM_ON_START=true` to build it at boot, and `CATALOG_FILE=./catalog.json` to survive restarts.

Success body: `{ "data": … }` (+ `"meta"` only when relevant, e.g. `{ "experimental": true }`). Request id and cache status are headers: `X-Request-Id`, `X-Cache: HIT|MISS|STALE`.

```jsonc
// GET /daily
{ "data": { "date": "2026-11-27", "remainingSeconds": 48211, "expiresAt": "…",
    "problem": { "id": 913857, "title": "Count Edges in Graph", "slug": "count-number-of-edges-in-an-undirected-graph",
                 "difficulty": "Easy", "accuracy": 82.83, "submissions": 3709, "topics": ["Graph"], "companies": [], "url": "https://www.geeksforgeeks.org/problems/…/1" } } }
```

## Errors
Every failure is `{ "error": { "code", "message", "status", "requestId", "details?" } }`.

| code | HTTP | meaning |
|---|---|---|
| `INVALID_PARAMETER` | 400 | bad query/path value (never reaches GFG) |
| `USER_NOT_FOUND` · `PROBLEM_NOT_FOUND` · `NO_MATCH` · `ROUTE_NOT_FOUND` | 404 | |
| `RATE_LIMITED` | 429 | you exceeded `RATE_LIMIT_PER_MIN` (has `Retry-After`) |
| `UPSTREAM_BLOCKED` | 502 | GFG answered with a web page (Cloudflare/maintenance). Not retried — retrying makes blocks worse |
| `UPSTREAM_ERROR` | 502 | network error, 5xx after retries, invalid JSON |
| `UPSTREAM_SCHEMA` | 502 | GFG changed its response shape (`details.keys` shows what it sent) |
| `UPSTREAM_RATE_LIMITED` · `CATALOG_WARMING` | 503 | GFG throttled us / catalog still building (`Retry-After`) |
| `UPSTREAM_TIMEOUT` | 504 | |

When GFG is failing but a previous good answer exists (within `STALE_IF_ERROR`, default 24 h) you get that answer with `X-Cache: STALE` instead of an error.

## Configuration
See [`.env.example`](.env.example): port, trust proxy, rate limit, upstream timeout/retries/concurrency, per-resource TTLs, catalog options.

## What is verified, and what is not
**Verified by automated tests (no network):** all normalizers (against fixtures), cache semantics, validation, the HTTP client's behaviour under 5xx / 429 / timeouts / connection refused / bot-protection HTML / malformed JSON / concurrency limits, every route end-to-end against a local fake GFG, catalog crawl incl. partial and blocked cases, rate limiting, ETag/304, OpenAPI ↔ routes parity.

**Verified live via `npm run smoke` (2026-12-04, local & Render):** all 13 smoke checks pass — `/daily`, `/problems` (and filters), `/problems/:slug`, `/random`, `/users/:handle`, `/users/:handle/streak`, non-existent user `404 USER_NOT_FOUND`, `/users/:handle/solved`, `/users/:handle/stats`, `/search`, `/topics`, and `/companies`.

**NOT verified — treat as assumptions:**
- `/users/:handle/solved` and `/stats` call a `POST` endpoint whose full nesting across different accounts may vary; the parser is deliberately tolerant and the routes remain flagged experimental.
- Behaviour of multiple `topics`/`companies` values together is whatever GFG does (not documented).
- No POTD history, contests or ratings: no public endpoint was found.

## Project layout
`src/http/` (upstream client, cache, rate limit) · `src/gfg/` (endpoints, pure normalizers, service, catalog) · `src/routes.js` (single route table → Express **and** OpenAPI) · `test/` · `scripts/smoke.js`

## Contributing
Upstream drifted? Run `npm run smoke`, capture the new payload, update the fixture + normalizer, `npm test`. The `upstream-health` workflow runs the smoke test daily.

MIT
