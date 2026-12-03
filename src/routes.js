import { intParam, enumParam, handleParam, slugParam, queryText, problemFilters, difficultyParam } from './validate.js';

const P = {
  page: { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 1000, default: 1 }, description: 'Page number (GFG pages hold ~30 problems).' },
  difficulty: { name: 'difficulty', in: 'query', schema: { type: 'string' }, example: 'easy,medium', description: 'basic, easy, medium, hard (comma-separated or repeated).' },
  topics: { name: 'topics', in: 'query', schema: { type: 'string' }, example: 'Sorting', description: 'GFG topic name(s), e.g. Sorting, Dynamic Programming. Alias: topic.' },
  companies: { name: 'companies', in: 'query', schema: { type: 'string' }, example: 'Amazon', description: 'Company tag(s), e.g. Amazon. Alias: company.' },
  sortBy: { name: 'sortBy', in: 'query', schema: { type: 'string', enum: ['submissions', 'accuracy'], default: 'submissions' } },
  q: { name: 'q', in: 'query', required: true, schema: { type: 'string', maxLength: 100 }, example: 'subarray sum' },
  qOpt: { name: 'q', in: 'query', schema: { type: 'string', maxLength: 100 }, description: 'Free text; omit to browse by filters only.' },
  limit: { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
  solvedLimit: { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 }, description: 'Optional max number of solved problems to return.' },
  handle: { name: 'handle', in: 'path', required: true, schema: { type: 'string' }, example: 'gfg' },
  slug: { name: 'slug', in: 'path', required: true, schema: { type: 'string' }, example: 'subarray-with-given-sum-1587115621' },
};

/** Single source of truth: Express registers these, openapi.js documents them, a test asserts the two agree. */
export function buildRoutes(svc) {
  return [
    { path: '/daily', tag: 'Daily', summary: "Today's Problem of the Day", cc: 60, handler: () => svc.daily() },
    { path: '/problems', tag: 'Problems', summary: 'List/filter problems (paged)', cc: 300, params: [P.page, P.difficulty, P.topics, P.companies, P.sortBy],
      handler: ({ query: q }) => svc.problems({ page: intParam(q.page, { name: 'page', min: 1, max: 1000, def: 1 }), sortBy: enumParam(q.sortBy, 'sortBy', ['submissions', 'accuracy'], 'submissions'), ...problemFilters(q) }) },
    { path: '/problems/:slug', tag: 'Problems', summary: 'Full problem: statement (HTML + text), starter code, flags', cc: 3600, params: [P.slug], handler: ({ params }) => svc.problem(slugParam(params.slug)) },
    { path: '/random', tag: 'Problems', summary: 'A random problem matching the filters', cc: 0, params: [P.difficulty, P.topics, P.companies], handler: ({ query: q }) => svc.random(problemFilters(q)) },
    { path: '/search', tag: 'Catalog', summary: 'Search the problem catalog by title/topic/company', cc: 300, params: [P.qOpt, P.difficulty, P.topics, P.companies, P.page, P.limit],
      handler: ({ query: q }) => svc.search({ q: q.q === undefined ? undefined : queryText(q.q), ...problemFilters(q), page: intParam(q.page, { name: 'page', min: 1, max: 1000, def: 1 }), limit: intParam(q.limit, { name: 'limit', min: 1, max: 50, def: 20 }) }) },
    { path: '/topics', tag: 'Catalog', summary: 'All topics with problem counts', cc: 600, handler: () => svc.topics() },
    { path: '/companies', tag: 'Catalog', summary: 'All company tags with problem counts', cc: 600, handler: () => svc.companies() },
    { path: '/catalog/status', tag: 'Catalog', summary: 'State of the in-memory catalog (warming/ready/partial)', cc: 0, handler: () => svc.catalogStatus() },
    { path: '/users/:handle', tag: 'Users', summary: 'Public profile: score, solved count, streaks, institute', cc: 60, params: [P.handle], handler: ({ params }) => svc.user(handleParam(params.handle)) },
    { path: '/users/:handle/streak', tag: 'Users', summary: 'POTD streaks only', cc: 60, params: [P.handle], handler: ({ params }) => svc.streak(handleParam(params.handle)) },
    { path: '/users/:handle/solved', tag: 'Users', experimental: true, summary: 'EXPERIMENTAL – problems the user solved (upstream shape unverified)', cc: 60, params: [P.handle, P.solvedLimit, P.difficulty],
      handler: ({ params, query: q }) => svc.solved(handleParam(params.handle), { limit: q.limit === undefined || q.limit === '' ? null : intParam(q.limit, { name: 'limit', min: 1, max: 500 }), difficulty: difficultyParam(q.difficulty) }) },
    { path: '/users/:handle/stats', tag: 'Users', experimental: true, summary: 'EXPERIMENTAL – profile + solved-by-difficulty (degrades gracefully)', cc: 60, params: [P.handle], handler: ({ params }) => svc.stats(handleParam(params.handle)) },
  ];
}
