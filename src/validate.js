import { E } from './errors.js';
import { DIFFICULTY_CODES } from './gfg/normalize.js';

const flat = (v) => (v === undefined ? [] : (Array.isArray(v) ? v : [v])).flatMap((x) => String(x).split(',')).map((s) => s.trim()).filter(Boolean);
const uniq = (a) => [...new Set(a)];

export function intParam(v, { name, min, max, def }) {
  if (v === undefined || v === '') return def;
  if (Array.isArray(v) || !/^-?\d+$/.test(String(v))) throw E.invalid(`"${name}" must be an integer.`, { name, value: v });
  const n = Number(v);
  if (n < min || n > max) throw E.invalid(`"${name}" must be between ${min} and ${max}.`, { name, value: n, min, max });
  return n;
}

/** accepts names (basic|easy|medium|hard) or GFG codes (-1..2), comma-separated or repeated; returns sorted codes */
export function difficultyParam(v) {
  const out = flat(v).map((s) => {
    const k = s.toLowerCase();
    if (k in DIFFICULTY_CODES) return DIFFICULTY_CODES[k];
    if (/^-?\d+$/.test(k) && Object.values(DIFFICULTY_CODES).includes(Number(k))) return Number(k);
    throw E.invalid(`Unknown difficulty "${s}". Use basic, easy, medium, hard.`, { name: 'difficulty', value: s });
  });
  return uniq(out).sort((a, b) => a - b);
}

export function listParam(v, name, { max = 10 } = {}) {
  const out = uniq(flat(v));
  if (out.length > max) throw E.invalid(`At most ${max} values for "${name}".`, { name });
  for (const s of out) if (s.length > 60 || /[\u0000-\u001f]/.test(s)) throw E.invalid(`Invalid value for "${name}".`, { name });
  return out;
}

export function enumParam(v, name, allowed, def) {
  if (v === undefined || v === '') return def;
  if (Array.isArray(v) || !allowed.includes(String(v))) throw E.invalid(`"${name}" must be one of: ${allowed.join(', ')}.`, { name, value: v });
  return String(v);
}

export function handleParam(v) {
  const s = String(v ?? '');
  if (!/^[A-Za-z0-9_.-]{1,60}$/.test(s)) throw E.invalid('Invalid user handle.', { name: 'handle' });
  return s;
}
export function slugParam(v) {
  const s = String(v ?? '');
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(s)) throw E.invalid('Invalid problem slug.', { name: 'slug' });
  return s;
}
export function queryText(v, { name = 'q', max = 100 } = {}) {
  if (v === undefined || Array.isArray(v)) throw E.invalid(`"${name}" is required.`, { name });
  const s = String(v).trim();
  if (!s) throw E.invalid(`"${name}" must not be empty.`, { name });
  if (s.length > max) throw E.invalid(`"${name}" is too long (max ${max}).`, { name });
  return s;
}

export function problemFilters(q) {
  return {
    difficulty: difficultyParam(q.difficulty),
    topics: listParam(q.topics ?? q.topic, 'topics'),
    companies: listParam(q.companies ?? q.company, 'companies'),
  };
}

export function boolParam(v) {
  if (v === undefined || v === '') return false;
  if (Array.isArray(v)) throw E.invalid('Boolean parameter given more than once.');
  const k = String(v).toLowerCase();
  if (['1', 'true'].includes(k)) return true;
  if (['0', 'false'].includes(k)) return false;
  throw E.invalid('Expected 1/true or 0/false.', { value: v });
}
