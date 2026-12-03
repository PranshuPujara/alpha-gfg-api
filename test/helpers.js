import { build } from '../src/server.js';
import { startFake } from './fake-upstream.js';

/** full stack (Express app on an ephemeral port) wired to a fake GFG */
export async function stack({ env = {}, fake: fakeOpts } = {}) {
  const fake = await startFake(fakeOpts);
  const { app, service, config } = build({
    GFG_PRACTICE_BASE: fake.origin, GFG_AUTH_BASE: fake.origin, UPSTREAM_RETRIES: '2', UPSTREAM_TIMEOUT_MS: '1500', RATE_LIMIT_PER_MIN: '1000', CATALOG_WAIT_MS: '5000', ...env,
  }, { log() {}, upstream: { baseDelayMs: 5 } });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (p, init) => { const res = await fetch(base + p, init); const text = await res.text(); let body; try { body = JSON.parse(text); } catch { body = text; } return { status: res.status, headers: res.headers, body }; };
  return { fake, app, service, config, base, get, close: async () => { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); await fake.close(); } };
}
