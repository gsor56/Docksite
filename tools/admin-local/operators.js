import { closeSync, mkdirSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import Database from 'better-sqlite3';
import bcrypt from 'bcrypt';
import { operatorPattern } from '@docksite/utils/admin-protocol';
import { HttpError } from '@docksite/utils/http';
import { loginSchema, parse, passwordSchema } from '@docksite/utils/validation';
import { dataDirectory } from './config.js';
import { matchingTotpStep, newTotpSecret } from './totp.js';

export function openOperators(directory = dataDirectory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, 'operators.sqlite');
  closeSync(openSync(path, 'a', 0o600));
  const db = new Database(path);
  db.pragma('busy_timeout = 5000');
  db.exec(`CREATE TABLE IF NOT EXISTS local_operators (
    username TEXT PRIMARY KEY, password_hash TEXT NOT NULL, totp_secret TEXT NOT NULL, last_step INTEGER, created_at TEXT NOT NULL
  )`);
  const find = db.prepare('SELECT * FROM local_operators WHERE username=?');
  let dummyHash;
  async function passwordMatches(row, password) {
    if (!loginSchema.shape.password.safeParse(password).success) return false;
    const hash =
      row?.password_hash ??
      (await (dummyHash ??= bcrypt.hash(randomBytes(24).toString('hex'), 12)));
    return (await bcrypt.compare(password, hash)) && Boolean(row);
  }
  return {
    async create(username, password, prepareEnrollment) {
      if (typeof username !== 'string' || !operatorPattern.test(username))
        throw new HttpError(
          422,
          'Use 3 to 40 lowercase letters, digits, underscores or hyphens for the username.',
        );
      const hash = await bcrypt.hash(parse(passwordSchema, password), 12);
      const secret = newTotpSecret();
      if (find.get(username)) throw new HttpError(409, 'This operator already exists.');
      await prepareEnrollment?.(secret);
      if (
        !db
          .prepare(
            'INSERT OR IGNORE INTO local_operators (username,password_hash,totp_secret,created_at) VALUES (?,?,?,?)',
          )
          .run(username, hash, secret, new Date().toISOString()).changes
      )
        throw new HttpError(409, 'This operator already exists.');
      return secret;
    },
    async authenticate(username, password, code) {
      const row = find.get(username);
      if (!(await passwordMatches(row, password))) return false;
      const step = matchingTotpStep(row.totp_secret, code, Date.now());
      return (
        step !== null &&
        db
          .prepare(
            `UPDATE local_operators SET last_step=?
        WHERE username=? AND (last_step IS NULL OR last_step<?)`,
          )
          .run(step, username, step).changes === 1
      );
    },
    confirmPassword: (username, password) => passwordMatches(find.get(username), password),
    close: () => db.close(),
  };
}
