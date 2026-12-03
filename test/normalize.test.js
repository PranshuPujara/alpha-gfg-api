import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fake-upstream.js';
import { normalizeProblemsPage, normalizeDaily, normalizeProblemDetail, normalizeProfile, extractSolved, htmlToText, parsePercent, difficultyOf, slugFromUrl } from '../src/gfg/normalize.js';

test('daily: real captured POTD payload', () => {
  const d = normalizeDaily(fixture('potd.json'), Date.parse('2026-11-27T00:00:00Z'));
  assert.equal(d.date, '2026-11-27');
  assert.equal(d.problem.title, 'Count Edges in Graph');
  assert.equal(d.problem.slug, 'count-number-of-edges-in-an-undirected-graph');
  assert.equal(d.problem.difficulty, 'Easy'); assert.equal(d.problem.difficultyLevel, 0);
  assert.equal(d.problem.accuracy, 82.83); assert.equal(d.problem.submissions, 3709);
  assert.deepEqual(d.problem.topics, ['Graph']);
  assert.equal(d.remainingSeconds, 48211);
  assert.equal(d.expiresAt, new Date(Date.parse('2026-11-27T00:00:00Z') + 48211e3).toISOString());
  assert.equal(d.timeMachineRewardActive, true);
});
test('daily: missing fields → UPSTREAM_SCHEMA', () => {
  assert.throws(() => normalizeDaily({ problem_name: 'x' }), (e) => e.code === 'UPSTREAM_SCHEMA' && e.status === 502);
  assert.throws(() => normalizeDaily(null), (e) => e.code === 'UPSTREAM_SCHEMA');
});

test('problems page: shapes, percent parsing, paging flags', () => {
  const p = normalizeProblemsPage(fixture('problems-page.json'), { page: 1 });
  assert.equal(p.total, 2982); assert.equal(p.hasNext, true); assert.equal(p.hasPrev, false); assert.equal(p.results.length, 3);
  const a = p.results[0];
  assert.deepEqual([a.id, a.title, a.slug, a.difficulty, a.difficultyLevel, a.accuracy, a.submissions, a.marks], [701236, 'Indexes of Subarray Sum', 'subarray-with-given-sum-1587115621', 'Medium', 1, 16.5, 1952932, 4]);
  assert.equal(p.results[2].difficulty, 'Basic'); assert.equal(p.results[2].difficultyLevel, -1);
});
test('problems page: bad items are skipped, all-bad is a schema error, wrong envelope too', () => {
  const raw = fixture('problems-page.json'); raw.results.push({ nonsense: true }, null);
  const p = normalizeProblemsPage(raw); assert.equal(p.results.length, 3); assert.equal(p.skipped, 2);
  assert.throws(() => normalizeProblemsPage({ results: [{ a: 1 }, { b: 2 }] }), (e) => e.code === 'UPSTREAM_SCHEMA');
  assert.throws(() => normalizeProblemsPage({ detail: 'x' }), (e) => e.code === 'UPSTREAM_SCHEMA');
  assert.deepEqual(normalizeProblemsPage({ results: [], total: 0 }).results, []);
});
test('problem item: slug falls back to URL; url falls back to slug', () => {
  const p = normalizeProblemsPage({ results: [{ problem_name: 'T', problem_url: 'https://www.geeksforgeeks.org/problems/abc-def/1', difficulty: 'Hard' }] }).results[0];
  assert.equal(p.slug, 'abc-def'); assert.equal(p.difficultyLevel, 2);
  const q = normalizeProblemsPage({ results: [{ problem_name: 'T', slug: 'zz', problem_level: 0 }] }).results[0];
  assert.equal(q.url, 'https://www.geeksforgeeks.org/problems/zz/1'); assert.equal(q.difficulty, 'Easy');
});

test('detail: fields, starter code, text conversion', () => {
  const d = normalizeProblemDetail(fixture('problem-detail.json'));
  assert.equal(d.slug, 'subarray-with-given-sum-1587115621'); assert.equal(d.difficulty, 'Medium'); assert.equal(d.accuracy, 16.5);
  assert.deepEqual(d.languages.sort(), ['c', 'cpp', 'csharp', 'java', 'javascript', 'python3']);
  assert.match(d.starterCode.python3, /class Solution/); assert.equal(Object.keys(d.starterCode).length, 2);
  assert.match(d.descriptionText, /find a subarray whose sum is equal to target & return 1-based indices\./);
  assert.match(d.descriptionText, /• If none, return -1\./);
  assert.equal(d.hasHints, true); assert.equal(d.isPotdToday, false);
  assert.throws(() => normalizeProblemDetail({ status: true }), (e) => e.code === 'UPSTREAM_SCHEMA');
});
test('htmlToText', () => {
  assert.equal(htmlToText('<p>a &lt; b</p><script>x()</script><p>c</p>'), 'a < b\nc');
  assert.equal(htmlToText(null), null);
});

test('profile: mapping + not-found rules + drift', () => {
  const u = normalizeProfile(fixture('profile.json'), 'sara');
  assert.equal(u.name, 'Sara'); assert.equal(u.totalSolved, 321); assert.equal(u.instituteRank, 42);
  assert.deepEqual(u.streak, { current: 7, longest: 30, globalLongest: 45, currentInclTimeMachine: 9 });
  assert.equal(u.url, 'https://www.geeksforgeeks.org/user/sara/');
  for (const raw of [{ data: {} }, { data: null }, {}]) assert.throws(() => normalizeProfile(raw, 'h'), (e) => e.code === 'USER_NOT_FOUND' && e.status === 404);
  assert.throws(() => normalizeProfile({ data: { weird: 1 } }, 'h'), (e) => e.code === 'UPSTREAM_SCHEMA');
  assert.throws(() => normalizeProfile({ data: 'x' }, 'h'), (e) => e.code === 'UPSTREAM_SCHEMA');
});

test('solved (experimental): tolerant walk over several plausible nestings', () => {
  const a = extractSolved({ status: 'success', result: { Basic: [{ pname: 'A', slug: 'a', user_subtime: 't1' }], Easy: { 2024: [{ pname: 'B', slug: 'b' }] }, Medium: [], Hard: [{ pname: 'C', slug: 'c' }, { pname: 'C', slug: 'c' }] } }, 'h');
  assert.equal(a.total, 3); assert.deepEqual(a.byDifficulty, { Basic: 1, Easy: 1, Hard: 1 }); assert.equal(a.problems[0].solvedAt, 't1');
  const flat = extractSolved({ result: [{ pname: 'X', slug: 'x' }] }, 'h'); assert.equal(flat.byDifficulty.Unknown, 1);
  assert.equal(extractSolved({ result: {} }, 'h').total, 0);
  assert.throws(() => extractSolved({ status: 'failed' }, 'h'), (e) => e.code === 'USER_NOT_FOUND');
  assert.throws(() => extractSolved({ foo: 1 }, 'h'), (e) => e.code === 'UPSTREAM_SCHEMA');
});

test('small helpers', () => {
  assert.equal(parsePercent('16.5%'), 16.5); assert.equal(parsePercent(82.83), 82.83); assert.equal(parsePercent('n/a'), null); assert.equal(parsePercent(null), null);
  assert.equal(difficultyOf('hard'), 'Hard'); assert.equal(difficultyOf(undefined, -1), 'Basic'); assert.equal(difficultyOf(undefined, 9), null);
  assert.equal(slugFromUrl('https://x/problems/a-b/1'), 'a-b'); assert.equal(slugFromUrl('nope'), null);
});
