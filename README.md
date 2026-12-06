# alpha-gfg-api

[![Node](https://img.shields.io/badge/node-%E2%89%A520-339933?logo=node.js&logoColor=white)](package.json)
[![Express](https://img.shields.io/badge/express-5.x-000000?logo=express&logoColor=white)](package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Swagger Docs](https://img.shields.io/badge/docs-Swagger%20UI-85EA2D?logo=swagger&logoColor=black)](https://gfg-api-ibcb.onrender.com/docs)
[![GitHub stars](https://img.shields.io/github/stars/PranshuPujara/alpha-gfg-api?style=social)](https://github.com/PranshuPujara/alpha-gfg-api)

**The missing `alfa-leetcode-api` for GeeksforGeeks.** A fast, self-hostable REST API for GFG Problem of the Day, filterable problem lists, starter code, search, topics/companies, and user profiles & streaks.

> ⭐ **If this repo helps your project, please [give it a star on GitHub](https://github.com/PranshuPujara/alpha-gfg-api)!** It helps others discover it.

---

## About ✨

GeeksforGeeks has no official public API. `alpha-gfg-api` wraps GFG's internal JSON endpoints into a clean, reliable REST API so you can build:

- **Developer portfolios & coding trackers** (pull solved counts, scores, and POTD streaks — with `?fresh=1` when polling for new solves)
- **DSA prep apps & random problem pickers** (filter by `basic | easy | medium | hard`, topic, or company, or fetch the whole catalog via `/catalog/problems`)
- **Discord / Slack / Telegram bots** (post today's Problem of the Day with `/daily`)

Built for production reliability: **1 runtime dependency** (`express`), TTL cache with **stale-if-error** fallback, single-flight deduplication, bounded upstream concurrency, bot-protection detection, CORS, ETag/304, and interactive **Swagger UI**. See [CHANGELOG.md](CHANGELOG.md) for v0.2.0 updates.

> Not affiliated with GeeksforGeeks. Upstream endpoints are undocumented and can change or rate-limit — this API fails loudly with structured error codes (see [Errors](#errors)) and serves cached stale data when GFG is down.

---

## Live API URL

```text
https://gfg-api-ibcb.onrender.com
```

- **Interactive Swagger UI:** https://gfg-api-ibcb.onrender.com/docs
- **OpenAPI 3.0 Spec:** https://gfg-api-ibcb.onrender.com/openapi.json
- **Health Check:** https://gfg-api-ibcb.onrender.com/health

> *Note (Cold starts on free hosting):* Free tiers sleep after ~15 min idle; the in-memory catalog is rebuilt on wake (≈100 requests, ≈15 s on Render). Set `CATALOG_WARM_ON_START=true`, and ping `/health` every ~10 min from an uptime monitor if you want it always warm. For your own app, [deploy your own instance in 1 click](#self-host-in-1-click).

---

## Endpoints (all `GET`, JSON)

Click any **Demo** link to see the live JSON response immediately.

### 👤 User Profile & Stats
All user endpoints support `?fresh=1` to bypass the cache (rate-guarded by `FRESH_MIN_AGE_SEC`, default `8` s, returns `Cache-Control: no-store`).

| Endpoint | Description | Status | Demo |
|---|---|---|---|
| `/users/:handle` | Name, score, total solved, institute rank, POTD streaks | stable | [`/users/gfg`](https://gfg-api-ibcb.onrender.com/users/gfg) |
| `/users/:handle/streak` | POTD current, longest, and global streaks | stable | [`/users/gfg/streak`](https://gfg-api-ibcb.onrender.com/users/gfg/streak) |
| `/users/:handle/solved` | Solved problems (supports `?limit=20&difficulty=easy,medium`) | **experimental** | [`/users/gfg/solved?limit=5`](https://gfg-api-ibcb.onrender.com/users/gfg/solved?limit=5) |
| `/users/:handle/stats` | Profile + solved-by-difficulty (degrades gracefully) | **experimental** | [`/users/gfg/stats`](https://gfg-api-ibcb.onrender.com/users/gfg/stats) |

### 🧩 Problems & Daily Challenge
| Endpoint | Description | Status | Demo |
|---|---|---|---|
| `/daily` | Today's Problem of the Day (`remainingSeconds`, `expiresAt`, tags) | stable | [`/daily`](https://gfg-api-ibcb.onrender.com/daily) |
| `/problems` | Filtered, paged list (`?page&difficulty&topics&companies&sortBy`) | stable | [`/problems?difficulty=easy&page=1`](https://gfg-api-ibcb.onrender.com/problems?difficulty=easy&page=1) |
| `/problems/:slug` | Statement (HTML + plain text with decoded entities & `10^5`/`a_i` formatting), constraints, starter code | stable | [`/problems/missing-number-in-array1416`](https://gfg-api-ibcb.onrender.com/problems/missing-number-in-array1416) |
| `/random` | Random problem matching filters (`?difficulty&topics&companies`) | stable | [`/random?difficulty=medium`](https://gfg-api-ibcb.onrender.com/random?difficulty=medium) |

### 🔍 Search, Topics & Companies
| Endpoint | Description | Status | Demo |
|---|---|---|---|
| `/search` | Search in-memory catalog (`?q&difficulty&topics&companies&page&limit`) | stable* | [`/search?q=graph&limit=5`](https://gfg-api-ibcb.onrender.com/search?q=graph&limit=5) |
| `/topics` | All topic tags with problem counts | stable* | [`/topics`](https://gfg-api-ibcb.onrender.com/topics) |
| `/companies` | All company tags with problem counts | stable* | [`/companies`](https://gfg-api-ibcb.onrender.com/companies) |
| `/catalog/problems` | The **whole** catalog (~2.9k problems) in one gzip + ETag/304 payload for local filtering | stable* | [`/catalog/problems`](https://gfg-api-ibcb.onrender.com/catalog/problems) |
| `/catalog/status` | Catalog build state (`idle \| warming \| ready \| partial \| error`) | stable | [`/catalog/status`](https://gfg-api-ibcb.onrender.com/catalog/status) |

\* GFG has no search/topic/company-list endpoint, so these are served from an in-memory index crawled from the public list (~100 requests, refreshed every 6 h). While warming, they return `503 CATALOG_WARMING` with `Retry-After`. Set `CATALOG_WARM_ON_START=true` to warm on boot and `CATALOG_FILE=./catalog.json` to persist across restarts.

### 🛠️ Docs & Ops
| Endpoint | Description | Demo |
|---|---|---|
| `/docs` | Interactive Swagger UI | [`/docs`](https://gfg-api-ibcb.onrender.com/docs) |
| `/openapi.json` | OpenAPI 3.0.3 specification | [`/openapi.json`](https://gfg-api-ibcb.onrender.com/openapi.json) |
| `/health` | Liveness + cache/upstream counters (`?deep=1` probes GFG) | [`/health`](https://gfg-api-ibcb.onrender.com/health) |

---

## Copy-paste examples

**JavaScript / TypeScript (`fetch`):**
```js
const BASE = 'https://gfg-api-ibcb.onrender.com';

const { data: daily } = await fetch(`${BASE}/daily`).then((r) => r.json());
console.log(daily.problem.title, daily.problem.difficulty);

const { data: easy } = await fetch(`${BASE}/problems?difficulty=easy&page=1`).then((r) => r.json());
console.log(easy.total, easy.results[0].slug);
```

**Python (`requests`):**
```python
import requests

BASE = "https://gfg-api-ibcb.onrender.com"
user = requests.get(f"{BASE}/users/gfg").json()["data"]
print(user["totalSolved"], user["streak"])
```

**cURL:**
```bash
curl https://gfg-api-ibcb.onrender.com/daily
```

---

## Self-host in 1 click

### Render (free tier, auto-configured via `render.yaml`)
[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/PranshuPujara/alpha-gfg-api)

### Run with Docker
```bash
docker build -t alpha-gfg-api .
docker run -d -p 3002:3002 -e TRUST_PROXY=1 -e CATALOG_WARM_ON_START=true alpha-gfg-api
```

### Run locally
```bash
git clone https://github.com/PranshuPujara/alpha-gfg-api.git
cd alpha-gfg-api
npm install
npm start                  # http://localhost:3002 (Swagger UI at /docs)
npm test                   # 57 tests, no network needed (local fake GFG)
npm run smoke              # LIVE check against real GeeksforGeeks
```

---

## Errors & Caching

Every failure returns `{ "error": { "code", "message", "status", "requestId", "details?" } }`.
Response headers include `X-Request-Id` and `X-Cache: HIT | MISS | STALE`.

| Code | HTTP | Meaning |
|---|---|---|
| `INVALID_PARAMETER` | `400` | Bad query/path value (never hits GFG) |
| `USER_NOT_FOUND` · `PROBLEM_NOT_FOUND` · `NO_MATCH` · `ROUTE_NOT_FOUND` | `404` | Resource or route not found |
| `RATE_LIMITED` | `429` | Client exceeded `RATE_LIMIT_PER_MIN` (`Retry-After` set) |
| `UPSTREAM_BLOCKED` | `502` | GFG returned an HTML challenge page (not retried) |
| `UPSTREAM_ERROR` | `502` | Network error, 5xx after retries, or invalid JSON |
| `UPSTREAM_SCHEMA` | `502` | GFG changed its response shape (`details.keys` included) |
| `UPSTREAM_RATE_LIMITED` · `CATALOG_WARMING` | `503` | GFG throttled us / catalog still building (`Retry-After` set) |
| `UPSTREAM_TIMEOUT` | `504` | Upstream request timed out |

When GFG fails but a cached answer exists within `STALE_IF_ERROR` (default 24 h), the API returns that answer with `X-Cache: STALE` instead of an error.

---

## Configuration
See [`.env.example`](.env.example) for all options: `PORT`, `TRUST_PROXY`, `RATE_LIMIT_PER_MIN`, `FRESH_MIN_AGE_SEC`, upstream timeouts/retries/concurrency, per-resource TTLs, and catalog settings.

## What is verified
- **57 automated unit & integration tests (`npm test`):** normalizers (incl. HTML entities & `<sup>`/`<sub>`), cache semantics, validation, retries/timeouts/HTML-block handling, rate limiting, ETag/304, gzip `/catalog/problems`, `?fresh=1` rate-guarding, and OpenAPI ↔ route parity against a local fake GFG.
- **13 live smoke checks (`npm run smoke`, verified 2026-12-04 locally & on Render):** all routes including `/daily`, `/problems`, `/problems/:slug`, `/random`, `/users/:handle`, `/users/:handle/streak`, `/users/:handle/solved`, `/users/:handle/stats`, `/search`, `/topics`, and `/companies`.
- **Note:** `/users/:handle/solved` and `/stats` remain flagged `experimental: true` because the underlying GFG `POST` response nesting can vary across accounts. No POTD history or contest rating endpoints exist publicly on GFG.

## Project layout
`src/http/` (upstream client, cache, rate limit) · `src/gfg/` (endpoints, pure normalizers, service, catalog) · `src/routes.js` (single route table → Express **and** OpenAPI) · `test/` · `scripts/smoke.js`

---

⭐ **Found this useful? [Star `alpha-gfg-api`](https://github.com/PranshuPujara/alpha-gfg-api) on GitHub!**

[MIT License](LICENSE)
