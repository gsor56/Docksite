import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export function backupDatabase(db, databasePath) {
  const directory = join(dirname(databasePath), 'migration-backups');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const timestamp = new Date().toISOString().replaceAll(':', '-');
  const destination = join(
    directory,
    `${basename(databasePath)}-${timestamp}-${randomUUID()}.sqlite`,
  );
  closeSync(openSync(destination, 'wx', 0o600));
  try {
    db.prepare('VACUUM INTO ?').run(destination);
  } catch (error) {
    rmSync(destination, { force: true });
    throw error;
  }
}
