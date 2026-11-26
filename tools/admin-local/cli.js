import { Writable } from 'node:stream';
import { createInterface } from 'node:readline/promises';
import { parse, idSchema } from '@docksite/utils/validation';
import { createAdminClient } from './client.js';
import { loadLocalEnvironment } from './config.js';
import { openOperators } from './operators.js';

const [command, username, value, extra, page] = process.argv.slice(2);
const commands = [
  'create-operator',
  'dashboard',
  'projects',
  'queue',
  'project',
  'approve',
  'reject',
  'suspend',
  'restore',
  'remove',
  'users',
  'disable-user',
  'audit',
];
const mutations = ['approve', 'reject', 'suspend', 'restore', 'remove'];

async function prompt(label) {
  if (!process.stdin.isTTY || !process.stderr.isTTY)
    throw new Error('Use an interactive terminal for admin credentials.');
  const output = new Writable({
    write(chunk, encoding, callback) {
      callback();
    },
  });
  const reader = createInterface({ input: process.stdin, output, terminal: true });
  process.stderr.write(label + ' ');
  try {
    return await reader.question('');
  } finally {
    reader.close();
    process.stderr.write('\n');
  }
}

async function run(operators) {
  const password = await prompt('Operator password');
  if (command === 'create-operator') {
    if (password !== (await prompt('Repeat password')))
      throw new Error('The passwords do not match.');
    const secret = await operators.create(username, password);
    console.log(
      'Enrol this key in your authenticator as a 6-digit, 30-second time-based code. It is shown once.',
    );
    console.log(secret);
    return;
  }
  const code = await prompt('One-time code');
  if (!(await operators.authenticate(username, password, code)))
    throw new Error('The credentials or one-time code were not accepted.');
  if (
    ['remove', 'disable-user'].includes(command) &&
    !(await operators.confirmPassword(username, await prompt('Repeat password to confirm')))
  )
    throw new Error('The password was not accepted.');

  const api = createAdminClient();
  let path = '/dashboard';
  let body;
  if (command === 'projects' || command === 'queue')
    path =
      '/projects?' +
      new URLSearchParams({
        search: value || '',
        state: extra || '',
        review: command === 'queue' ? '1' : '0',
        page: page || '1',
      });
  if (command === 'project') path = '/projects/' + parse(idSchema, value);
  if (command === 'audit')
    path = '/audit-log' + (value ? '?project_id=' + parse(idSchema, value) : '');
  if (command === 'users') path = '/users?page=' + (value ? parse(idSchema, value) : 1);
  if (command === 'disable-user') {
    path = '/users/' + parse(idSchema, value) + '/disable';
    body = {};
  }
  if (mutations.includes(command)) {
    path = '/projects/' + parse(idSchema, value) + '/' + command;
    body = { reason: extra || '' };
  }
  console.log(JSON.stringify(await api(username, path, body), null, 2));
}

if (!commands.includes(command) || !username) {
  console.error('Usage: node tools/admin-local/cli.js <command> <operator> [arguments]');
  console.error(commands.join(', '));
  process.exitCode = 1;
} else {
  loadLocalEnvironment();
  const operators = openOperators();
  try {
    await run(operators);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    operators.close();
  }
}
