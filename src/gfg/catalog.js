/**
 * In-memory index of every problem (crawled from the public list endpoint, ~100 polite requests) that powers
 * /search, /topics and /companies — features GeeksforGeeks has no endpoint for.
 * States: idle → warming → ready | partial | error.   A `partial` index (some pages failed / we were throttled) is still served, and flagged.
 */
import fs from 'node:fs';
import { E } from '../errors.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fold = (s) => String(s).toLowerCase();
const tokens = (s) => fold(s).split(/[^a-z0-9+#]+/).filter(Boolean);

export class Catalog {
  constructor({ fetchPage, concurrency = 3, ttl = 6 * 3600_000, file = null, now = () => Date.now(), log = () => {} }) {
    Object.assign(this, { fetchPage, concurrency, ttl, file, now, log });
    this.state = 'idle'; this.items = []; this.idx = []; this.builtAt = null; this.progress = { loaded: 0, total: 0 };
    this.failedPages = []; this.lastError = null; this.running = null;
    this._loadFile();
  }

  get hasData() { return this.items.length > 0; }

  _loadFile() {
    if (!this.file) return;
    try {
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (Array.isArray(j.items) && j.items.length) { this._build(j.items); this.state = j.partial ? 'partial' : 'ready'; this.builtAt = j.savedAt; this.log({ msg: 'catalog loaded from file', items: j.items.length }); }
    } catch { /* no file yet / unreadable: crawl instead */ }
  }
  _saveFile(partial) {
    if (!this.file) return;
    try { const tmp = `${this.file}.tmp`; fs.writeFileSync(tmp, JSON.stringify({ savedAt: this.now(), partial, items: this.items })); fs.renameSync(tmp, this.file); }
    catch (err) { this.log({ msg: 'catalog save failed', err: err.message }); }
  }

  _build(items) {
    this.items = items;
    this.idx = items.map((p) => ({ p, title: fold(p.title), slugWords: fold(p.slug).replace(/-\d+$/, '').replace(/-/g, ' '), topics: p.topics.map(fold), companies: p.companies.map(fold) }));
  }

  /** single-flight crawl; never rejects */
  warm() {
    if (this.running) return this.running;
    this.state = this.hasData ? this.state : 'warming';
    this.running = this._crawl().catch((err) => { this.lastError = err.code || err.message; if (!this.hasData) this.state = 'error'; this.log({ msg: 'catalog crawl failed', err: this.lastError }); }).finally(() => { this.running = null; });
    return this.running;
  }

  async _crawl() {
    const map = new Map(); this.failedPages = []; this.lastError = null;
    const first = await this.fetchPage(1);
    for (const p of first.results) map.set(p.slug, p);
    const pageSize = Math.max(1, first.pageSize);
    const pages = Math.max(1, Math.ceil(first.total / pageSize));
    this.progress = { loaded: 1, total: pages };
    let next = 2, stop = false;
    const worker = async () => {
      while (!stop) {
        const page = next++; if (page > pages) return;
        try { const r = await this.fetchPage(page); for (const p of r.results) map.set(p.slug, p); this.progress.loaded++; }
        catch (err) {
          this.failedPages.push(page); this.lastError = err.code || err.message;
          if (err.code === 'UPSTREAM_BLOCKED' || err.code === 'UPSTREAM_RATE_LIMITED') stop = true;   // being throttled: stop hammering
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.concurrency, pages) }, worker));
    if (!stop && this.failedPages.length) {                                            // one gentle second pass, sequential
      const again = this.failedPages.splice(0);
      for (const page of again) { try { const r = await this.fetchPage(page); for (const p of r.results) map.set(p.slug, p); this.progress.loaded++; } catch (err) { this.failedPages.push(page); this.lastError = err.code || err.message; } }
    }
    this._build([...map.values()]);
    const partial = this.failedPages.length > 0 || stop || map.size < first.total * 0.98;
    this.state = partial ? 'partial' : 'ready'; this.builtAt = this.now();
    this._saveFile(partial);
    this.log({ msg: 'catalog built', items: this.items.length, state: this.state, failedPages: this.failedPages.length });
  }

  /** Make sure we can answer: start a crawl if needed, refresh in the background when old, wait up to waitMs on a cold start. */
  async ensure(waitMs = 20000) {
    const age = this.builtAt === null ? Infinity : this.now() - this.builtAt;
    if (!this.running && (this.state === 'idle' || this.state === 'error' || age > this.ttl)) this.warm();
    if (this.hasData) return;
    if (this.running) await Promise.race([this.running, sleep(waitMs)]);
    if (!this.hasData) throw E.warming(this.status());
  }

  status() {
    return { state: this.state, items: this.items.length, builtAt: this.builtAt ? new Date(this.builtAt).toISOString() : null, progress: { ...this.progress }, failedPages: this.failedPages.length, lastError: this.lastError, refreshing: Boolean(this.running) };
  }
  get partial() { return this.state === 'partial'; }

  search({ q, difficulty = [], topics = [], companies = [], page = 1, limit = 20 }) {
    const qt = q ? tokens(q) : [], qf = q ? fold(q).trim() : '';
    const wantD = new Set(difficulty), wantT = topics.map(fold), wantC = companies.map(fold);
    const hits = [];
    for (const e of this.idx) {
      const p = e.p;
      if (wantD.size && !wantD.has(p.difficultyLevel)) continue;
      if (wantT.length && !wantT.every((t) => e.topics.includes(t))) continue;
      if (wantC.length && !wantC.every((c) => e.companies.includes(c))) continue;
      let score = 0;
      if (qt.length) {
        let all = true;
        for (const t of qt) {
          if (e.title.includes(t)) score += 10;
          else if (e.slugWords.includes(t)) score += 6;
          else if (e.topics.some((x) => x.includes(t))) score += 4;
          else if (e.companies.some((x) => x.includes(t))) score += 4;
          else { all = false; break; }
        }
        if (!all) continue;
        if (e.title === qf) score += 100; else if (e.title.startsWith(qf)) score += 40; else if (e.title.includes(qf)) score += 15;
      }
      hits.push([score, p.submissions ?? 0, p]);
    }
    hits.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    const start = (page - 1) * limit;
    return { total: hits.length, page, limit, partial: this.partial, results: hits.slice(start, start + limit).map((h) => h[2]) };
  }

  facet(kind) {            // 'topics' | 'companies'
    const m = new Map();
    for (const { p } of this.idx) for (const n of p[kind]) m.set(n, (m.get(n) ?? 0) + 1);
    return [...m].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }
  difficultyCounts() {
    const c = {}; for (const { p } of this.idx) c[p.difficulty ?? 'Unknown'] = (c[p.difficulty ?? 'Unknown'] ?? 0) + 1; return c;
  }
}
