import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { prepareEnvironment } from './helpers.js';

test('pending migrations snapshot the existing database including WAL data', async () => {
  const environment = await prepareEnvironment();
  const { db, migrate, now } = await import('@docksite/db');
  const { default: Database } = await import('better-sqlite3');
  let backup;
  try {
    const version = '001-core.sql';
    const sql = await readFile(
      new URL('../packages/db/migrations/' + version, import.meta.url),
      'utf8',
    );
    db.exec(
      'CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, checksum TEXT, applied_at TEXT)',
    );
    db.exec(sql);
    db.prepare('INSERT INTO schema_migrations VALUES (?, ?, ?)').run(
      version,
      createHash('sha256').update(sql).digest('hex'),
      now(),
    );
    db.prepare(
      "INSERT INTO users (username, email, password_hash, created_at, updated_at) VALUES ('demo', 'demo@example.com', 'test-hash', ?, ?)",
    ).run(now(), now());
    assert.equal(migrate().length, 5);
    const folder = join(environment.directory, 'migration-backups');
    const files = await readdir(folder);
    assert.equal(files.length, 1);
    backup = new Database(join(folder, files[0]), { readonly: true });
    assert.equal(backup.prepare('SELECT username FROM users').get().username, 'demo');
    assert.equal(backup.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get().count, 1);
    assert.deepEqual(migrate(), []);
    assert.deepEqual(await readdir(folder), files);
  } finally {
    backup?.close();
    db.close();
    await environment.cleanup();
  }
});
