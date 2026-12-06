/** Pure functions: raw GeeksforGeeks JSON → the stable shapes this API promises. No I/O, no clock (except where a `now` is injected). */
import { E } from '../errors.js';

export const SITE = 'https://www.geeksforgeeks.org';
export const DIFFICULTY_CODES = { basic: -1, easy: 0, medium: 1, hard: 2 };   // codes GFG accepts in difficulty[]
const NAMES = { '-2': 'School', '-1': 'Basic', 0: 'Easy', 1: 'Medium', 2: 'Hard' };
const BY_NAME = { school: 'School', basic: 'Basic', easy: 'Easy', medium: 'Medium', hard: 'Hard' };

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const int = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : null; };
const num = (v) => { if (v === null || v === undefined || v === '') return null; const n = typeof v === 'string' ? parseFloat(v.replace('%', '')) : Number(v); return Number.isFinite(n) ? n : null; };
const strArr = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x) : []);

export const parsePercent = num;
export const slugFromUrl = (u) => { const m = typeof u === 'string' && u.match(/\/problems\/([^/?#]+)/); return m ? m[1] : null; };
export const problemUrl = (slug) => `${SITE}/problems/${slug}/1`;

export function difficultyOf(rawName, rawLevel) {
  if (typeof rawName === 'string' && BY_NAME[rawName.trim().toLowerCase()]) return BY_NAME[rawName.trim().toLowerCase()];
  const lv = int(rawLevel);
  return lv !== null && NAMES[lv] ? NAMES[lv] : null;
}
const levelOf = (name) => (name ? ({ School: -2, Basic: -1, Easy: 0, Medium: 1, Hard: 2 })[name] : null);

/** @returns {object|null} null when the item has no slug/title (caller counts it as skipped) */
export function normalizeProblemItem(r) {
  if (!isObj(r)) return null;
  const slug = str(r.slug) ?? slugFromUrl(r.problem_url);
  const title = str(r.problem_name) ?? str(r.title);
  if (!slug || !title) return null;
  const difficulty = difficultyOf(r.difficulty, r.problem_level);
  return {
    id: int(r.id), title, slug, url: str(r.problem_url) ?? problemUrl(slug),
    difficulty, difficultyLevel: levelOf(difficulty),
    accuracy: num(r.accuracy), submissions: int(r.all_submissions ?? r.total_submissions), marks: int(r.marks),
    topics: strArr(r.tags?.topic_tags), companies: strArr(r.tags?.company_tags), type: str(r.problem_type),
  };
}

export function normalizeProblemsPage(raw, { page = 1 } = {}) {
  if (!isObj(raw) || !Array.isArray(raw.results)) throw E.schema('problem list has no "results" array', { keys: isObj(raw) ? Object.keys(raw) : typeof raw });
  const results = []; let skipped = 0;
  for (const it of raw.results) { const n = normalizeProblemItem(it); if (n) results.push(n); else skipped++; }
  if (raw.results.length > 0 && results.length === 0) throw E.schema('no problem in the list has slug + problem_name', { sampleKeys: isObj(raw.results[0]) ? Object.keys(raw.results[0]) : typeof raw.results[0] });
  const total = int(raw.total) ?? int(raw.count) ?? results.length;
  return { page, pageSize: raw.results.length, total, hasNext: Boolean(raw.next), hasPrev: Boolean(raw.previous), skipped, results };
}

export function normalizeDaily(raw, now = Date.now()) {
  if (!isObj(raw)) throw E.schema('daily problem is not an object');
  const slug = slugFromUrl(raw.problem_url), title = str(raw.problem_name), date = str(raw.date);
  if (!slug || !title || !date) throw E.schema('daily problem is missing problem_url / problem_name / date', { keys: Object.keys(raw) });
  const remaining = int(raw.remaining_time);
  return {
    date: date.slice(0, 10),
    endsAtLocal: str(raw.end_date),                                    // GFG's own wall-clock string; its zone is not documented, so we do not guess one
    expiresAt: remaining !== null ? new Date(now + remaining * 1000).toISOString() : null,
    remainingSeconds: remaining,
    problem: {
      id: int(raw.problem_id), title, slug, url: raw.problem_url, difficulty: difficultyOf(raw.difficulty), difficultyLevel: levelOf(difficultyOf(raw.difficulty)),
      accuracy: num(raw.accuracy), submissions: int(raw.total_submissions), marks: null,
      topics: strArr(raw.tags?.topic_tags), companies: strArr(raw.tags?.company_tags), type: null,
    },
    timeMachineRewardActive: raw.is_time_machine_reward_active === true,
  };
}

const ENT = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  le: '≤', ge: '≥', ne: '≠', times: '×', divide: '÷', plusmn: '±', minus: '−', hellip: '…', ndash: '–', mdash: '—',
  rarr: '→', larr: '←', harr: '↔', sum: 'Σ', prod: 'Π', infin: '∞', pi: 'π', alpha: 'α', beta: 'β', gamma: 'γ', theta: 'θ', lambda: 'λ', mu: 'μ', sigma: 'σ', omega: 'ω',
  asymp: '≈', equiv: '≡', radic: '√', middot: '·', laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', deg: '°', micro: 'µ',
};
const decodeEntities = (t) => t
  .replace(/&#x([0-9a-f]+);/gi, (m, h) => { const n = parseInt(h, 16); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m; })
  .replace(/&#(\d+);/g, (m, d) => { const n = Number(d); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m; })
  .replace(/&([a-z]+);/gi, (m, name) => (Object.hasOwn(ENT, name) ? ENT[name] : Object.hasOwn(ENT, name.toLowerCase()) ? ENT[name.toLowerCase()] : m));
const script = (open, mark) => (_, inner) => { const t = inner.replace(/<[^>]+>/g, ''); return t ? (/^[A-Za-z0-9]+$/.test(t) ? `${mark}${t}` : `${mark}(${t})`) : ''; };

/** HTML → readable plain text. Keeps maths readable (10<sup>5</sup> → 10^5, a<sub>i</sub> → a_i), decodes entities ONCE, after tags are gone. */
export function htmlToText(html) {
  if (typeof html !== 'string') return null;
  const t = html
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*sup[^>]*>([\s\S]*?)<\s*\/\s*sup\s*>/gi, script('sup', '^'))
    .replace(/<\s*sub[^>]*>([\s\S]*?)<\s*\/\s*sub\s*>/gi, script('sub', '_'))
    .replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\s*\/\s*(p|div|li|pre|h[1-6]|tr)\s*>/gi, '\n').replace(/<\s*li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(t).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function normalizeProblemDetail(raw) {
  const r = isObj(raw) ? raw.results : null;
  if (!isObj(r)) throw E.schema('problem detail has no "results" object', { keys: isObj(raw) ? Object.keys(raw) : typeof raw });
  const slug = str(r.slug), title = str(r.problem_name);
  if (!slug || !title) throw E.schema('problem detail is missing slug / problem_name', { keys: Object.keys(r) });
  const difficulty = difficultyOf(r.difficulty ?? r.problem_level_text, r.problem_level);
  const funcs = isObj(r.extra?.initial_user_func) ? r.extra.initial_user_func : {};
  const starterCode = {};
  for (const [lang, v] of Object.entries(funcs)) if (isObj(v) && typeof v.initial_code === 'string') starterCode[lang] = v.initial_code;
  return {
    id: int(r.id), title, slug, url: problemUrl(slug), difficulty, difficultyLevel: levelOf(difficulty),
    accuracy: num(r.accuracy), submissions: int(r.all_submissions), marks: int(r.marks),
    topics: strArr(r.tags?.topic_tags), companies: strArr(r.tags?.company_tags), type: str(r.problem_type_text),
    publishedAt: str(r.publish_date), contributor: str(r.contributor), author: str(r.author),
    descriptionHtml: str(r.problem_question), descriptionText: htmlToText(r.problem_question),
    constraints: r.constraints_display ?? null,
    languages: isObj(r.extra?.problem_languages) ? Object.keys(r.extra.problem_languages) : Object.keys(starterCode),
    starterCode,
    hasHints: r.has_hints === true, hasEditorial: r.has_editorial === true, hasSolutions: r.has_problem_solutions === true,
    isPotdToday: r.is_todays_potd === true,
    articles: Array.isArray(r.article_list) ? r.article_list : [],        // passed through as GFG sends them
    interviewLinks: Array.isArray(r.interview_links) ? r.interview_links : [],
  };
}

export function normalizeProfile(raw, handle) {
  if (!isObj(raw)) throw E.schema('profile response is not an object');
  const d = raw.data;
  if (d === undefined || d === null || (isObj(d) && Object.keys(d).length === 0)) throw E.userNotFound(handle);
  if (!isObj(d)) throw E.schema('profile "data" is not an object');
  if (!['name', 'total_problems_solved', 'score', 'created_date'].some((k) => k in d)) throw E.schema('profile "data" has none of the expected fields', { keys: Object.keys(d) });
  return {
    handle, name: str(d.name), avatarUrl: str(d.profile_image_url), joinedAt: str(d.created_date),
    institute: str(d.institute_name), organization: str(d.organization_name), designation: str(d.designation), school: str(d.school),
    isCampusAmbassador: d.is_campus_ambassador === true,
    score: int(d.score), monthlyScore: int(d.monthly_score), totalSolved: int(d.total_problems_solved), instituteRank: int(d.institute_rank),
    streak: { current: int(d.pod_solved_current_streak), longest: int(d.pod_solved_longest_streak), globalLongest: int(d.pod_solved_global_longest_streak), currentInclTimeMachine: int(d.pod_solved_current_streak_incl_timemachine) },
    potdCorrectSubmissions: int(d.pod_correct_submissions_count), articlesPublished: int(d.total_articles_published),
    url: `${SITE}/user/${encodeURIComponent(handle)}/`,
  };
}

/**
 * EXPERIMENTAL. The submissions endpoint's nesting is unverified (PLAN.md), so this walks the payload and collects every object that
 * looks like a problem ({slug, pname|problem_name|title}), taking the difficulty from the nearest School/Basic/Easy/Medium/Hard key.
 */
export function extractSolved(raw, handle) {
  if (!isObj(raw)) throw E.schema('submissions response is not an object');
  if (raw.status === 'failed') throw E.userNotFound(handle);
  if (!('result' in raw)) throw E.schema('submissions response has no "result"', { keys: Object.keys(raw) });
  const seen = new Map();
  (function walk(node, ctx, depth) {
    if (depth > 8 || node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const c of node) walk(c, ctx, depth + 1); return; }
    const title = str(node.pname) ?? str(node.problem_name) ?? str(node.title);
    if (typeof node.slug === 'string' && node.slug && title) {
      if (!seen.has(node.slug)) seen.set(node.slug, { slug: node.slug, title, difficulty: ctx, url: problemUrl(node.slug), solvedAt: str(node.user_subtime) });
      return;
    }
    for (const [k, v] of Object.entries(node)) walk(v, BY_NAME[k.toLowerCase()] ?? ctx, depth + 1);
  })(raw.result, null, 0);
  const problems = [...seen.values()];
  const counts = {};
  for (const p of problems) counts[p.difficulty ?? 'Unknown'] = (counts[p.difficulty ?? 'Unknown'] ?? 0) + 1;
  return { handle, total: problems.length, byDifficulty: counts, problems };
}
