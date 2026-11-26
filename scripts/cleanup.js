import { config } from '@docksite/config';
import { db, now, requireSchema } from '@docksite/db';
import { removeStoredMedia } from '@docksite/utils/uploads';

try {
  requireSchema();
  const expired = db
    .prepare('SELECT id, stored_path FROM media WHERE expires_at IS NOT NULL AND expires_at <= ?')
    .all(now());
  for (const media of expired) await removeStoredMedia(media);
  const cutoff = new Date(Date.now() - config.ANALYTICS_RETENTION_DAYS * 86400000).toISOString();
  db.transaction(() => {
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
    db.prepare('DELETE FROM analytics_events WHERE created_at < ?').run(cutoff);
    db.prepare('DELETE FROM short_link_clicks WHERE created_at < ?').run(cutoff);
  })();
  console.log(`Cleanup complete. Removed ${expired.length} expired files.`);
} finally {
  db.close();
}
