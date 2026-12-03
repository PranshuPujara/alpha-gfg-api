# gfg-api — plan

Goal: an open-source, self-hostable REST API for GeeksforGeeks (the missing "alfa-leetcode-api for GFG"), usable by ForgeSolve and anyone else.
Built after probing GFG's real endpoints on 2026-11-27, so every route below is grounded in an observed response, not a guess.

## 1. Research findings (what GFG actually exposes)

| Upstream | Verified | What it gives |
|---|---|---|
| `GET practiceapi…/api/vr/problems-of-day/problem/today/` | **live ✔** | today's POTD: id, name, url, difficulty, tags, accuracy, total_submissions, `remaining_time`, `end_date` |
| `GET practiceapi…/api/vr/problems/?pageMode=explore&page=N&sortBy=…` | **live ✔** | 30 problems / page, `total` (2982), `next`, `applied_filters`; filters are **array params**: `difficulty[]` (−1 Basic · 0 Easy · 1 Medium · 2 Hard; −2 School exists but is empty), `category[]` (topic), `company[]`; `sortBy` = `submissions` \| `accuracy`. A `search=` param is **ignored** (not echoed in `applied_filters`). |
| `GET practiceapi…/api/v1/problems/{slug}/` | **live ✔** | full problem: HTML statement, constraints, languages, starter code per language, contributor, publish date, hints/editorial flags, article + interview links |
| `GET authapi…/api-get/user-profile-info/?handle=H&article_count=false&redirect=true` | **live ✔** | name, avatar, institute/org, score, monthly score, problems solved (total), articles, institute rank, POTD streaks |
| `POST practiceapi…/api/v1/user/problems/submissions/` body `{handle,requestType:"",year:"",month:""}` | **not verifiable here** (documented by a third-party project; my fetch tool is GET-only) | the user's accepted problems (`pname`, `slug`, `user_subtime`) — this is what ForgeSolve needs for "I solved it" detection |
| POTD history / calendar, contests, ratings | **not found** | I tried `problems-of-day/problems/?month&year` and `problem/<date>/` → 4xx. GFG has no contests/ratings in the Codeforces sense. **Not implemented** (no invented endpoints). |

Not possible from the build sandbox: calling GFG with `curl` (outbound proxy blocks it). Verification of upstream shapes was done through a GET-only page-fetch tool; the repo therefore ships a **live smoke test** (`npm run smoke`) the maintainer runs from a normal machine/CI.

## 2. Public API (v1)

Tier A — grounded in verified upstreams
`GET /daily` · `GET /problems` (page, difficulty, topic, company, sort) · `GET /problems/:slug` · `GET /random` (same filters) · `GET /users/:handle` (profile) · `GET /users/:handle/streak`
Tier B — derived from Tier A (catalog crawl, cached)
`GET /search?q=` · `GET /topics` · `GET /companies` · `GET /catalog/status`
Tier C — experimental (upstream POST unverified here; defensive parser; flagged `experimental: true`)
`GET /users/:handle/solved` · `GET /users/:handle/stats`
Ops: `GET /health` · `GET /openapi.json` · `GET /`

## 3. Architecture
* Node ≥ 20, Express 5, ES modules, **one runtime dependency** (express). Native `fetch`, `node:test`.
* `http/upstream.js` — single door to GFG: Chrome-like headers, timeout, ≤2 retries with jittered backoff on network/5xx/429 (honours `Retry-After`), outbound concurrency cap, detects HTML/Cloudflare challenge pages, never retries 4xx.
* `http/cache.js` — TTL cache + **stale-if-error** + single-flight (identical in-flight requests share one upstream call). Optional persisted catalog.
* `gfg/normalize.js` — pure mapping upstream → stable camelCase contract (the only place that knows GFG's field names → drift is a one-file fix).
* `gfg/catalog.js` — polite crawl of the list endpoint (concurrency 3) → search/topics/companies; background build, progress reported.
* Inbound: per-IP rate limit, CORS `*`, request ids, uniform error envelope.

## 4. Error model
`{ "error": { "code", "message", "status", "requestId", "details?" } }`
`INVALID_PARAMETER 400` · `USER_NOT_FOUND 404` · `PROBLEM_NOT_FOUND 404` · `RATE_LIMITED 429` · `UPSTREAM_BLOCKED 502` (HTML/challenge) · `UPSTREAM_ERROR 502` · `UPSTREAM_SCHEMA 502` (shape drift) · `UPSTREAM_TIMEOUT 504` · `CATALOG_WARMING 503` · `NOT_IMPLEMENTED 501` · `INTERNAL 500`. Stale cache is served instead of an upstream failure whenever one exists (`X-Cache: STALE`).

## 5. Testing
* Unit: normalizers (fixtures built from real captured responses), cache, validators, catalog index.
* Integration: the whole Express app against a **fake GFG server** (local http) incl. 429/5xx/timeout/HTML-challenge/malformed JSON/schema drift.
* Contract: `npm run smoke` against real GFG (maintainer/CI), plus a scheduled GitHub Action that opens a failing run when GFG changes shape.

## 6. Risks (honest)
* GFG may rate-limit or block datacenter IPs (Render/Vercel) — caching + concurrency cap + stale-if-error mitigate; not provable from here.
* `solved` depends on an unverified POST; ships flagged experimental until `npm run smoke` confirms it.
* Unofficial: GFG can change or close these endpoints at any time. README says so.

## 7. Roadmap
v0.1 (this) Tier A+B+C · v0.2 Redis cache, API-key/limits · v0.3 POTD history if an endpoint is found · v0.4 TypeScript types package.
