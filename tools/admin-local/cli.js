import { Writable } from 'node:stream';
import { createInterface } from 'node:readline/promises';
import { randomUUID } from 'node:crypto';
import { open, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import QRCode from 'qrcode';
import { spawn } from 'node:child_process';
import { githubRepository, httpsUrl } from '@docksite/utils/project-input';
import { parse, idSchema } from '@docksite/utils/validation';
import { createAdminClient } from './client.js';
import { dataDirectory, loadLocalEnvironment } from './config.js';
import { openOperators } from './operators.js';

const [command, username, value, extra, page] = process.argv.slice(2);
const commands = [
  'create-operator',
  'dashboard',
  'projects',
  'queue',
  'requests',
  'pause-publishing',
  'resume-publishing',
  'project',
  'approve',
  'reject',
  'suspend',
  'restore',
  'remove',
  'users',
  'disable-user',
  'audit',
  'checks',
  'review',
  'decline',
  'request-changes',
  'viewed',
  'activate',
  'open-links',
  'block-repository',
  'unblock-repository',
];
const mutations = [
  'approve',
  'reject',
  'suspend',
  'restore',
  'remove',
  'checks',
  'review',
  'decline',
  'request-changes',
  'viewed',
  'activate',
];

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
    const enrollment = join(dataDirectory, 'enroll-' + randomUUID() + '.png');
    let created = false;
    try {
      await operators.create(username, password, async (secret) => {
        const issuer = 'Docksite admin';
        const parameters = new URLSearchParams({ secret, issuer, digits: '6', period: '30' });
        const uri =
          'otpauth://totp/' + encodeURIComponent(issuer + ':' + username) + '?' + parameters;
        const qr = await QRCode.toBuffer(uri, { width: 320 });
        const file = await open(enrollment, 'wx', 0o600);
        created = true;
        try {
          await file.writeFile(qr);
        } finally {
          await file.close();
        }
      });
    } catch (error) {
      if (created) await unlink(enrollment);
      throw error;
    }
    console.log('Scan the private enrollment QR in your authenticator, then delete the image.');
    console.log(enrollment);
    return;
  }
  const code = await prompt('One-time code');
  if (!(await operators.authenticate(username, password, code)))
    throw new Error('The credentials or one-time code were not accepted.');
  if (
    [
      'remove',
      'reject',
      'decline',
      'suspend',
      'disable-user',
      'resume-publishing',
      'unblock-repository',
    ].includes(command) &&
    !(await operators.confirmPassword(username, await prompt('Repeat password to confirm')))
  )
    throw new Error('The password was not accepted.');

  const api = createAdminClient();
  if (command === 'open-links') {
    const project = await api(username, '/projects/' + parse(idSchema, value));
    const links = [githubRepository(project.repo_url)];
    if (project.review?.derived_url) links.push(httpsUrl(project.review.derived_url).href);
    for (const link of links) {
      const child = spawn(
        process.platform === 'win32'
          ? 'explorer.exe'
          : process.platform === 'darwin'
            ? 'open'
            : 'xdg-open',
        [link],
        { detached: true, stdio: 'ignore', windowsHide: true },
      );
      child.on('error', () => {
        process.stderr.write('Could not open the browser. Use the links in project details.\n');
      });
      child.unref();
    }
    return;
  }
  if (['block-repository', 'unblock-repository'].includes(command)) {
    console.log(
      JSON.stringify(
        await api(username, '/repository-blocklist', {
          entry: value,
          reason: extra || '',
          remove: command === 'unblock-repository',
        }),
      ),
    );
    return;
  }
  if (command === 'requests') {
    const number = value ? parse(idSchema, value) : 1;
    const { waiting, approved } = await api(username, '/requests?page=' + number);
    for (const [title, group] of [
      ['Awaiting review', waiting],
      ['Approved requests', approved],
    ]) {
      const pages = Math.max(1, Math.ceil(group.total / group.limit));
      console.log(title + ' (' + group.total + ') · page ' + group.page + ' of ' + pages);
      if (group.projects.length)
        console.table(
          group.projects.map(({ id, name, owner, state }) => ({
            id,
            project: JSON.stringify(name),
            developer: owner,
            state: state.replaceAll('_', ' '),
          })),
        );
    }
    return;
  }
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
  if (command === 'pause-publishing' || command === 'resume-publishing') {
    path = '/publishing/' + (command === 'pause-publishing' ? 'pause' : 'resume');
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
