import { createPlatformApp } from './apps/platform/app.js';
import { config } from '@docksite/config';
import { db, migrate } from '@docksite/db';
import { startReviewEmailWorker } from '@docksite/utils/review-email';
import { startProjectWorker } from '@docksite/utils/project-publishing';
import { createAdminListener } from './apps/platform/routes/admin-api.js';

const applied = migrate();
if (applied.length) console.log(`Applied migrations: ${applied.join(', ')}`);

const server = createPlatformApp().listen(config.PORT, '0.0.0.0', () => {
  console.log(`Docksite listening on port ${config.PORT}`);
  startReviewEmailWorker();
  startProjectWorker();
});
const admin =
  config.ADMIN_API_ENABLED && config.ADMIN_API_PORT
    ? createAdminListener().listen(config.ADMIN_API_PORT, '127.0.0.1', () => {
        console.log(`Docksite admin API listening on loopback port ${config.ADMIN_API_PORT}`);
      })
    : null;
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, async () => {
    await Promise.all(
      [server, admin]
        .filter(Boolean)
        .map((listener) => new Promise((resolve) => listener.close(resolve))),
    );
    db.close();
    process.exit(0);
  });
