/** Every GeeksforGeeks URL we use, in one place (so upstream drift is a one-file fix). */
const q = (k, v) => `${k}=${encodeURIComponent(v)}`;

export function endpoints({ practice, auth }) {
  return {
    daily: () => `${practice}/api/vr/problems-of-day/problem/today/`,
    problems: ({ page = 1, sortBy = 'submissions', difficulty = [], topics = [], companies = [] } = {}) =>
      `${practice}/api/vr/problems/?` + [q('pageMode', 'explore'), q('page', page), q('sortBy', sortBy),
        ...difficulty.map((d) => q('difficulty[]', d)), ...topics.map((t) => q('category[]', t)), ...companies.map((c) => q('company[]', c))].join('&'),
    problem: (slug) => `${practice}/api/v1/problems/${encodeURIComponent(slug)}/`,
    profile: (handle) => `${auth}/api-get/user-profile-info/?${q('handle', handle)}&article_count=false&redirect=true`,
    submissions: () => `${practice}/api/v1/user/problems/submissions/`,   // POST — UNVERIFIED shape, see PLAN.md
  };
}
