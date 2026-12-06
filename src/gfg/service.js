import zlib from 'node:zlib';
import { Cache, withTtl } from '../http/cache.js';
import { E } from '../errors.js';
import { endpoints } from './endpoints.js';
import { Catalog } from './catalog.js';
import { normalizeProblemsPage, normalizeDaily, normalizeProblemDetail, normalizeProfile, extractSolved, difficultyOf, problemUrl } from './normalize.js';

/** Business logic: one method per endpoint. Every method returns { data, cache, meta? }. */
export class GfgService {
  constructor({ config, upstream, cache = new Cache(), random = Math.random, now = () => Date.now(), log = () => {} }) {
    this.cfg = config; this.up = upstream; this.cache = cache; this.rng = random; this.now = now; this.log = log;
    this.url = endpoints(config.bases);
    this.catalog = new Catalog({
      fetchPage: (page) => this.fetchProblemsPage({ page, sortBy: 'submissions' }), concurrency: config.catalog.concurrency,
      ttl: config.ttl.catalog, file: config.catalog.file, now, log,
    });
  }

  _wrap(key, ttl, loader, { fresh = false } = {}) { return this.cache.wrap(key, { ttl, stale: this.cfg.ttl.stale, force: fresh, minAge: this.cfg.ttl.freshMinAge }, loader); }

  async fetchProblemsPage({ page = 1, sortBy = 'submissions', difficulty = [], topics = [], companies = [] }) {
    const { data } = await this.up.json(this.url.problems({ page, sortBy, difficulty, topics, companies }), { passStatus: [404] });
    if (data === null || (data && data.detail === 'Invalid page.')) return { page, pageSize: 0, total: 0, hasNext: false, hasPrev: page > 1, skipped: 0, results: [] };   // page beyond the end
    return normalizeProblemsPage(data, { page });
  }

  async daily() {
    const r = await this._wrap('daily', this.cfg.ttl.daily, async () => {
      const { data } = await this.up.json(this.url.daily());
      const v = normalizeDaily(data, this.now());
      return withTtl(v, (v.remainingSeconds ?? Infinity) * 1000);                       // never cache past the day's end
    });
    const v = r.value, remaining = v.expiresAt ? Math.max(0, Math.round((Date.parse(v.expiresAt) - this.now()) / 1000)) : null;
    return { data: { ...v, remainingSeconds: remaining }, cache: r.cache };
  }

  async problems({ page = 1, sortBy = 'submissions', difficulty = [], topics = [], companies = [] }) {
    const key = `p|${page}|${sortBy}|${difficulty.join(',')}|${[...topics].sort().join(',')}|${[...companies].sort().join(',')}`;
    const r = await this._wrap(key, this.cfg.ttl.problems, () => this.fetchProblemsPage({ page, sortBy, difficulty, topics, companies }));
    return { data: r.value, cache: r.cache };
  }

  async problem(slug) {
    const r = await this._wrap(`prob|${slug}`, this.cfg.ttl.problem, async () => {
      const { status, data } = await this.up.json(this.url.problem(slug), { passStatus: [404] });
      if (status === 404 || (data && data.status === false)) throw E.problemNotFound(slug);
      return normalizeProblemDetail(data);
    });
    return { data: r.value, cache: r.cache };
  }

  async random(filters) {
    const first = await this.problems({ ...filters, page: 1, sortBy: 'submissions' });
    const f = first.data;
    if (!f.total || !f.results.length) throw E.noMatch();
    const pages = Math.max(1, Math.ceil(f.total / Math.max(1, f.pageSize)));
    const page = 1 + Math.floor(this.rng() * pages);
    let pool = f.results;
    if (page > 1) { const r = await this.problems({ ...filters, page, sortBy: 'submissions' }); if (r.data.results.length) pool = r.data.results; }
    const pick = pool[Math.floor(this.rng() * pool.length)];
    return { data: { ...pick, matched: f.total }, cache: first.cache };
  }

  async _profile(handle, opts) {
    const r = await this._wrap(`user|${handle.toLowerCase()}`, this.cfg.ttl.profile, async () => {
      const { status, data } = await this.up.json(this.url.profile(handle), { passStatus: [400, 404] });
      if (status === 404 || status === 400) throw E.userNotFound(handle);
      return normalizeProfile(data, handle);
    }, opts);
    return r;
  }
  async user(handle, opts) { const r = await this._profile(handle, opts); return { data: r.value, cache: r.cache }; }
  async streak(handle, opts) {
    const r = await this._profile(handle, opts);
    return { data: { handle, ...r.value.streak, potdCorrectSubmissions: r.value.potdCorrectSubmissions }, cache: r.cache };
  }

  async _solved(handle, opts) {
    return this._wrap(`solved|${handle.toLowerCase()}`, this.cfg.ttl.profile, async () => {
      const { status, data } = await this.up.json(this.url.submissions(), { method: 'POST', body: { handle, requestType: '', year: '', month: '' }, passStatus: [400, 404, 422] });
      if (status === 404) throw E.userNotFound(handle);
      if (status === 400 || status === 422) throw E.schema(`submissions endpoint rejected the request (HTTP ${status})`, { status });
      return extractSolved(data, handle);
    }, opts);
  }
  async solved(handle, { fresh = false, limit = null, difficulty = [] } = {}) {
    const r = await this._solved(handle, { fresh });
    let problems = r.value.problems;
    if (difficulty.length) {
      const want = new Set(difficulty.map((c) => difficultyOf(null, c)).filter(Boolean));
      problems = problems.filter((p) => want.has(p.difficulty));
    }
    const total = problems.length;
    if (limit !== null) problems = problems.slice(0, limit);
    return { data: { ...r.value, total, problems }, cache: r.cache, meta: { experimental: true } };
  }

  /** profile + (best-effort) solved-by-difficulty. The experimental half failing must not break the stable half. */
  async stats(handle, opts) {
    const prof = await this._profile(handle, opts);
    const out = { handle, totalSolved: prof.value.totalSolved, score: prof.value.score, monthlyScore: prof.value.monthlyScore, instituteRank: prof.value.instituteRank, streak: prof.value.streak, solvedByDifficulty: null, warnings: [] };
    try { const s = await this._solved(handle, opts); out.solvedByDifficulty = s.value.byDifficulty; }
    catch (err) { if (err.code === 'USER_NOT_FOUND') throw err; out.warnings.push(`solvedByDifficulty unavailable: ${err.code || 'ERROR'}`); }
    return { data: out, cache: prof.cache, meta: { experimental: true } };
  }

  async search(params) { await this.catalog.ensure(this.cfg.catalog.waitMs); return { data: this.catalog.search(params), cache: 'HIT', meta: { catalog: this.catalog.status().state } }; }
  async topics() { await this.catalog.ensure(this.cfg.catalog.waitMs); return { data: { partial: this.catalog.partial, topics: this.catalog.facet('topics') }, cache: 'HIT' }; }
  async companies() { await this.catalog.ensure(this.cfg.catalog.waitMs); return { data: { partial: this.catalog.partial, companies: this.catalog.facet('companies') }, cache: 'HIT' }; }
  /** the whole catalog in one payload (for apps that filter locally). Also returns a version tag for ETag/304. */
  async catalogProblems() {
    await this.catalog.ensure(this.cfg.catalog.waitMs);
    const st = this.catalog.status();
    return { partial: this.catalog.partial, builtAt: st.builtAt, count: this.catalog.items.length, problems: this.catalog.items };
  }
  catalogJson(c) {
    const key = `${c.builtAt}|${c.count}|${c.partial}`;
    if (this._cj?.key !== key) { const raw = Buffer.from(JSON.stringify({ data: { partial: c.partial, builtAt: c.builtAt, count: c.count, problems: c.problems } })); this._cj = { key, raw, gz: zlib.gzipSync(raw, { level: 6 }) }; }
    return this._cj;
  }
  catalogStatus() { return { data: { ...this.catalog.status(), difficulty: this.catalog.hasData ? this.catalog.difficultyCounts() : null } , cache: 'HIT' }; }
  async probeUpstream() {                                                           // bypasses the cache: "is GFG reachable right now?"
    const t = this.now();
    const { data } = await this.up.json(this.url.daily());
    normalizeDaily(data, t);
    return { ok: true, latencyMs: this.now() - t };
  }
}
export { problemUrl };
