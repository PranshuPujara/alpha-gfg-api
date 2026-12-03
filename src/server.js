import { loadConfig } from './config.js';
import { createUpstream } from './http/upstream.js';
import { Cache } from './http/cache.js';
import { GfgService } from './gfg/service.js';
import { createApp } from './app.js';

const log = (o) => process.stdout.write(JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n');

export function build(env = process.env, extra = {}) {
  const config = loadConfig(env);
  const upstream = createUpstream({ ...config.upstream, ...(extra.upstream ?? {}) });
  const service = new GfgService({ config, upstream, cache: new Cache(), log: extra.log ?? log });
  const app = createApp({ config, service, log: extra.log ?? log });
  return { config, service, app };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { config, service, app } = build();
  const server = app.listen(config.port, () => log({ msg: 'listening', port: config.port }));
  if (config.catalog.warmOnStart || config.catalog.file) service.catalog.ensure(0).catch(() => {});   // build/refresh the catalog in the background
  const stop = (sig) => { log({ msg: 'shutting down', sig }); server.close(() => process.exit(0)); setTimeout(() => process.exit(1), 10_000).unref(); };
  process.on('SIGTERM', () => stop('SIGTERM')); process.on('SIGINT', () => stop('SIGINT'));
  process.on('unhandledRejection', (e) => log({ msg: 'unhandledRejection', err: String(e) }));
}
