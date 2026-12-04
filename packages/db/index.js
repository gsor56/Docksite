import Database from 'better-sqlite3';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { config } from '@docksite/config';
import { backupDatabase } from './backup.js';

mkdirSync(dirname(config.DATABASE_PATH), { recursive: true });
export const db = new Database(config.DATABASE_PATH);
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');

export const now = () => new Date().toISOString();
export const projectsInstalled = () =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='projects'").get());
export const accountsInstalled = () =>
  Boolean(
    db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name='session_version'").get(),
  );
export function migrate() {
  const directory = new URL('./migrations/', import.meta.url);
  const files = (source, prefix = '') =>
    readdirSync(source)
      .filter((file) => file.endsWith('.sql'))
      .sort()
      .map((file) => ({ version: prefix + file, path: new URL(file, source) }));
  const versions = files(directory);
  if (config.PROJECTS_ENABLED || projectsInstalled())
    versions.push(...files(new URL('projects/', directory), 'projects/'));
  if (
    config.PROJECT_REPO_REVIEW_ENABLED ||
    db.prepare("SELECT 1 FROM sqlite_master WHERE name='project_repo_reviews'").get()
  )
    versions.push(...files(new URL('review/', directory), 'review/'));
  if (config.ADMIN_API_ENABLED) versions.push(...files(new URL('admin/', directory), 'admin/'));
  const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?");
  const installed = hasTable.get('schema_migrations')
    ? new Set(
        db
          .prepare('SELECT version FROM schema_migrations')
          .all()
          .map((row) => row.version),
      )
    : new Set();
  if (
    versions.some(({ version }) => !installed.has(version)) &&
    db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*'").get()
  )
    backupDatabase(db, config.DATABASE_PATH);
  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL)',
  );
  const applied = [];
  for (const { version, path } of versions) {
    const sql = readFileSync(path, 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const existing = db
      .prepare('SELECT checksum FROM schema_migrations WHERE version = ?')
      .get(version);
    if (existing && existing.checksum !== checksum)
      throw new Error(`Changed migration: ${version}`);
    if (existing) continue;
    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        db.exec(sql);
        if (db.pragma('foreign_key_check').length)
          throw new Error('Migration violates foreign keys.');
        db.prepare(
          'INSERT INTO schema_migrations (version, checksum, applied_at) VALUES (?, ?, ?)',
        ).run(version, checksum, now());
      })();
    } finally {
      db.pragma('foreign_keys = ON');
    }
    applied.push(version);
  }
  db.prepare(
    'INSERT OR IGNORE INTO settings (key, value, created_at, updated_at) VALUES (?, ?, ?, ?)',
  ).run('platform_name', config.INITIAL_PLATFORM_NAME, now(), now());
  return applied;
}

export function requireSchema() {
  if (
    !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'releases'").get() ||
    !db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'email_outbox'")
      .get() ||
    !db
      .prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'developer_approved_at'")
      .get() ||
    (config.PROJECTS_ENABLED &&
      (!projectsInstalled() ||
        !accountsInstalled() ||
        !db
          .prepare("SELECT 1 FROM pragma_table_info('project_domains') WHERE name='dns_mode'")
          .get())) ||
    (config.ADMIN_API_ENABLED &&
      !db
        .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='admin_api_nonces'")
        .get()) ||
    (config.PROJECT_REPO_REVIEW_ENABLED &&
      !db.prepare("SELECT 1 FROM sqlite_master WHERE name='project_repo_reviews'").get())
  ) {
    throw new Error('Database is not migrated. Run npm run migrate.');
  }
}
