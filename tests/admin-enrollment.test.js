import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { prepareEnvironment } from './helpers.js';

test('the operator CLI provisions a private QR without printing an enrollment secret', async () => {
  const environment = await prepareEnvironment();
  const directory = join(environment.directory, 'operators');
  const password = randomBytes(20).toString('hex');
  const loader = Buffer.from(
    `
    import { createRequire, syncBuiltinESMExports } from 'node:module';
    const require = createRequire(process.cwd() + '/package.json');
    const inputs = JSON.parse(process.env.DOCKSITE_ENROLLMENT_TEST_INPUT);
    Object.defineProperty(process.stdin, 'isTTY', { value: true });
    Object.defineProperty(process.stderr, 'isTTY', { value: true });
    require('node:readline/promises').createInterface = () => ({
      question: async () => inputs.shift(), close() {},
    });
    syncBuiltinESMExports();
  `,
  ).toString('base64');
  let database;
  try {
    const enroll = () =>
      spawnSync(
        process.execPath,
        [
          '--import',
          'data:text/javascript;base64,' + loader,
          'tools/admin-local/cli.js',
          'create-operator',
          'demo-operator',
        ],
        {
          env: {
            ...process.env,
            ADMIN_LOCAL_DATA_DIR: directory,
            DOCKSITE_ENROLLMENT_TEST_INPUT: JSON.stringify([password, password]),
          },
          encoding: 'utf8',
          windowsHide: true,
          timeout: 15000,
        },
      );
    const first = enroll();
    assert.equal(first.status, 0, 'Operator enrollment failed.');
    database = new Database(join(directory, 'operators.sqlite'), {
      readonly: true,
      fileMustExist: true,
    });
    const operator = database
      .prepare('SELECT totp_secret FROM local_operators WHERE username=?')
      .get('demo-operator');
    assert(operator, 'The CLI did not create the operator.');
    const output = first.stdout + first.stderr;
    assert(!output.includes(operator.totp_secret), 'The CLI exposed the enrollment key.');
    assert(!output.includes(password), 'The CLI exposed the supplied password.');
    const images = (await readdir(directory)).filter((name) => name.endsWith('.png'));
    assert.equal(images.length, 1);
    assert.equal((await readFile(join(directory, images[0]))).subarray(1, 4).toString(), 'PNG');
    assert.equal(enroll().status, 1);
    assert.equal((await readdir(directory)).filter((name) => name.endsWith('.png')).length, 1);
  } finally {
    database?.close();
    await environment.cleanup();
  }
});
