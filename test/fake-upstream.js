/** A local stand-in for GeeksforGeeks (both API hosts on one origin) with programmable misbehaviour. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
export const fixture = (n) => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));

const LEVEL = { '-1': 'Basic', 0: 'Easy', 1: 'Medium', 2: 'Hard' };
/** synthetic catalog: n problems, topics/companies/difficulty cycle deterministically */
export function makeDataset(n = 65) {
  const topics = ['Arrays', 'Sorting', 'Graph', 'Strings'], companies = ['Amazon', 'Google', 'Microsoft'];
  return Array.from({ length: n }, (_, i) => {
    const lv = [-1, 0, 1, 2][i % 4];
    return { id: 1000 + i, problem_name: `Problem ${i} ${topics[i % 4]}`, problem_type: '1', problem_level: lv, slug: `problem-${i}`, accuracy: `${(i % 90) + 5}.5%`, all_submissions: 100000 - i * 7, marks: 2, difficulty: LEVEL[lv],
      tags: { topic_tags: [topics[i % 4]], company_tags: [companies[i % 3]] }, content_type: 'problem', problem_url: `https://www.geeksforgeeks.org/problems/problem-${i}/1`, solved_status: false };
  });
}

export async function startFake({ pageSize = 30, dataset = makeDataset() } = {}) {
  const log = [];                                   // every request seen
  const h = { override: null, pageDelayMs: 0 };      // tests set h.override = (req,res,ctx) => true to take over
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    let body = ''; for await (const c of req) body += c;
    const ctx = { u, body, n: log.length };
    log.push({ method: req.method, path: u.pathname, search: u.search, query: u.searchParams, body, headers: req.headers });
    const json = (code, obj, headers = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(obj)); };
    if (h.override && (await h.override(req, res, { ...ctx, json }))) return;
    const p = u.pathname;
    if (p === '/api/vr/problems-of-day/problem/today/') return json(200, fixture('potd.json'));
    if (p === '/api/vr/problems/') {
      if (h.pageDelayMs) await new Promise((r) => setTimeout(r, h.pageDelayMs));
      let rows = dataset;
      const d = u.searchParams.getAll('difficulty[]'), t = u.searchParams.getAll('category[]'), c = u.searchParams.getAll('company[]');
      if (d.length) rows = rows.filter((r) => d.includes(String(r.problem_level)));
      if (t.length) rows = rows.filter((r) => t.some((x) => r.tags.topic_tags.includes(x)));
      if (c.length) rows = rows.filter((r) => c.some((x) => r.tags.company_tags.includes(x)));
      const page = Number(u.searchParams.get('page') || 1), start = (page - 1) * pageSize;
      if (start >= rows.length && page > 1) return json(404, { detail: 'Invalid page.' });
      return json(200, { previous: page > 1 ? 'x' : null, next: start + pageSize < rows.length ? 'x' : null, count: rows.length, total: rows.length, solved: 0, unsolved: rows.length, is_logged_in: false, applied_filters: {}, results: rows.slice(start, start + pageSize) });
    }
    const m = p.match(/^\/api\/v1\/problems\/([^/]+)\/$/);
    if (m) { if (m[1] === 'subarray-with-given-sum-1587115621') return json(200, fixture('problem-detail.json')); return json(404, { status: false, message: 'not found' }); }
    if (p === '/api-get/user-profile-info/') {
      const handle = u.searchParams.get('handle');
      if (handle === 'missing_user') return json(200, { message: 'data retrieved successfully', data: {} });
      if (handle === 'gone_user') return json(404, { detail: 'Not found' });
      return json(200, fixture('profile.json'));
    }
    if (p === '/api/v1/user/problems/submissions/' && req.method === 'POST') {
      const b = JSON.parse(body || '{}');
      if (b.handle === 'missing_user') return json(200, { status: 'failed' });
      return json(200, { status: 'success', result: { Basic: [{ pname: 'Reverse a String', slug: 'reverse-a-string', user_subtime: '2024-01-02 10:00:00' }], Easy: { a: [{ pname: 'Missing in Array', slug: 'missing-number-in-array1416' }] }, Medium: [] } });
    }
    json(404, { detail: 'fake: no such path' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, log, h, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}
