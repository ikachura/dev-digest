import { buildApp } from './app.js';
import { loadConfig } from './platform/config.js';
import { EvalRunsService } from './modules/evals/runs.service.js';

/** Production/dev entrypoint. `pnpm dev` runs `tsx watch src/server.ts`. */
async function main() {
  const config = loadConfig();
  const app = await buildApp({ config });

  // Graceful shutdown: on SIGTERM/SIGINT close the server, which runs the
  // onClose hooks (drains in-flight requests/SSE, closes the postgres pool).
  // Guarded so a second signal during shutdown doesn't double-close.
  let closing = false;
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, async () => {
      if (closing) return;
      closing = true;
      app.log.info(`${signal} received — shutting down`);
      try {
        await app.close();
        process.exit(0);
      } catch (err) {
        app.log.error(err, 'error during shutdown');
        process.exit(1);
      }
    });
  }

  // End eval runs that a previous process left running. Here and not in buildApp: unit tests
  // build the app on the dev database and must not end its live runs. If it fails, the first
  // launch tries again.
  try {
    const reaped = await new EvalRunsService(app.container).reapStaleRuns();
    if (reaped > 0) app.log.info({ reaped }, 'ended stale eval runs on start');
  } catch (err) {
    app.log.error({ err: (err as Error).message }, 'ending stale eval runs failed');
  }

  try {
    await app.listen({ port: config.apiPort, host: config.apiHost });
    app.log.info(`DevDigest API listening on http://${config.apiHost}:${config.apiPort}`);
    if (config.apiHost !== '127.0.0.1' && config.apiHost !== 'localhost' && config.apiHost !== '::1') {
      app.log.warn(
        `API_HOST=${config.apiHost} — the API has no authentication and is now reachable beyond this machine`,
      );
    }
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

main();
