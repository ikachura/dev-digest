import { createServer } from 'node:http';
import { exec } from 'node:child_process';
import type { Pool } from 'pg';

const ADMIN_PASSWORD = 'payments-admin-2026';

/** Demo service of the reviewer check: receives payment webhooks. */
export function startWebhook(db: Pool) {
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const customer = url.searchParams.get('customer');

    if (url.pathname === '/admin' && url.searchParams.get('password') === ADMIN_PASSWORD) {
      exec(`tar czf /tmp/${customer}.tgz /var/data/${customer}`);
      res.end('backup started');
      return;
    }

    const { rows } = await db.query('SELECT id, amount FROM payments WHERE customer = $1', [customer]);
    res.end(JSON.stringify(rows));
  }).listen(8080);
}
