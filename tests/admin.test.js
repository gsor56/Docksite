import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import bcrypt from 'bcrypt';
import { Client, hostRequest, prepareEnvironment } from './helpers.js';
import { signAdminRequest } from '../packages/utils/admin-protocol.js';
import { createAdminClient } from '../tools/admin-local/client.js';
import { createLocalAdminApp } from '../tools/admin-local/app.js';
import { openOperators } from '../tools/admin-local/operators.js';
import { totpCode } from '../tools/admin-local/totp.js';

const operator = 'demo-operator';
const credentials = randomBytes(18).toString('hex');
const secret = randomBytes(32).toString('hex');
const prefix = '/api/ops-' + randomBytes(16).toString('hex');
const servers = [];
let db, environment, platform, local, loopback, operators, enrollment, api, users, projects;

async function listen(app, port = 0) {
  const server = app.listen(port, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}

before(async () => {
  environment = await prepareEnvironment();
  Object.assign(process.env, {
    PROJECTS_DEMO: 'true',
    PROJECTS_DEMO_DATA_DIR: join(environment.directory, 'projects'),
    ADMIN_API_ENABLED: 'true',
    ADMIN_API_PORT: '0',
    ADMIN_API_PREFIX: prefix,
    ADMIN_API_SECRET: secret,
    ADMIN_API_IP_ALLOWLIST: '127.0.0.1/32',
  });
  const { config } = await import('@docksite/config');
  const database = await import('@docksite/db');
  db = database.db;
  assert.equal(database.migrate().length, 9);
  assert.equal(database.migrate().length, 0);
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  const snapshot = new Database(':memory:');
  try {
    for (const schema of ['schema.sql', 'schema-projects.sql'])
      snapshot.exec(await readFile(new URL('../packages/db/' + schema, import.meta.url), 'utf8'));
    const objects = (instance) =>
      instance
        .prepare(
          "SELECT type,name,tbl_name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all();
    assert.deepEqual(objects(db), objects(snapshot));
    for (const { type, name } of objects(db))
      if (type === 'table')
        assert.deepEqual(
          db.pragma('table_info(' + name + ')'),
          snapshot.pragma('table_info(' + name + ')'),
        );
  } finally {
    snapshot.close();
  }
  const { insertUser } = await import('@docksite/db/repositories/users');
  const passwordHash = await bcrypt.hash(credentials, 4);
  users = Object.fromEntries(
    ['owner', 'dev', 'other'].map((name) => [
      name,
      insertUser({
        username: 'demo-' + name,
        email: name + '@example.com',
        passwordHash,
        role: name === 'owner' ? 'owner' : 'user',
      }),
    ]),
  );
  projects = await import('@docksite/db/repositories/projects');
  const { createPlatformApp } = await import('../apps/platform/app.js');
  const { createAdminListener } = await import('../apps/platform/routes/admin-api.js');
  platform = (await listen(createPlatformApp(), config.PORT)).replace('127.0.0.1', 'localhost');
  loopback = await listen(createAdminListener());
  api = createAdminClient({ endpoint: loopback + prefix, secret });
  operators = openOperators(join(environment.directory, 'operators'));
  enrollment = await operators.create(operator, credentials);
  local = await listen(
    createLocalAdminApp({ operators, api, port: config.CMS_PORT }),
    config.CMS_PORT,
  );
});

after(async () => {
  for (const server of servers) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  operators?.close();
  db?.close();
  await environment?.cleanup();
});

const signed = (path, { method = 'GET', body, timestamp, actor = operator } = {}) =>
  signAdminRequest(secret, method, prefix + path, actor, body, timestamp);

test('admin signatures cover the method, path, query, actor, request body and time and reject replays', async () => {
  const path = '/projects?search=calendar';
  const address = platform + prefix + path;
  assert.equal((await fetch(address)).status, 401);
  const headers = signed(path);
  const response = await fetch(address, { headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(response.headers.getSetCookie(), []);
  assert.equal((await fetch(address, { headers })).status, 401);
  assert.equal(
    (await fetch(platform + prefix + '/dashboard', { headers: signed(path) })).status,
    401,
  );
  assert.equal((await fetch(address + '&page=2', { headers: signed(path) })).status, 401);
  assert.equal(
    (
      await fetch(address, {
        headers: { ...signed(path), 'x-docksite-operator': 'other-operator' },
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await fetch(address, {
        headers: signed(path, { timestamp: Math.floor(Date.now() / 1000) - 90 }),
      })
    ).status,
    401,
  );
  assert.equal(
    (await fetch(address, { headers: { ...signed(path), cookie: 'docksite.sid=example' } })).status,
    401,
  );
  const action = '/projects/1/reject';
  const body = JSON.stringify({ reason: 'Example' });
  assert.equal(
    (
      await fetch(platform + prefix + action, {
        method: 'POST',
        body,
        headers: { ...signed(action, { body }), 'content-type': 'application/json' },
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await fetch(platform + prefix + action, {
        method: 'POST',
        body,
        headers: {
          ...signed(action, { method: 'POST', body: '{}' }),
          'content-type': 'application/json',
        },
      })
    ).status,
    401,
  );
  assert.equal((await fetch(loopback + '/dashboard')).status, 404);
});

function submit(name, owner) {
  return projects.submitProject(
    {
      name,
      tagline: 'An example tool',
      description: 'This is an isolated test project.',
      repo_url: 'https://github.com/example/demo',
      tool_url: 'https://example.com/demo',
    },
    owner,
  );
}

test('the signed API covers project review, user disabling, DNS cleanup and audit history', async () => {
  const first = submit('Demo calendar', users.dev);
  const second = submit('Demo rejected tool', users.other);
  assert.equal((await api(operator, '/dashboard')).queue, 2);
  assert.equal((await api(operator, '/projects?search=calendar&state=submitted')).total, 1);
  await assert.rejects(api(operator, '/projects/' + second.id + '/reject', {}), { status: 422 });
  assert.equal(
    (await api(operator, '/projects/' + second.id + '/reject', { reason: 'Example decision.' }))
      .state,
    'rejected',
  );
  const path = '/projects/' + first.id;
  assert.equal((await api(operator, path + '/approve', {})).state, 'approved');
  const { verifyAndPublish, reconcileProjectDns } =
    await import('@docksite/utils/project-publishing');
  const { token } = projects.chooseProjectDomain(first.id, users.dev, {
    type: 'subdomain',
    address: 'demo-calendar',
  });
  await verifyAndPublish(first.id, users.dev);
  assert.equal((await api(operator, path)).state, 'live');
  assert.equal((await api(operator, path + '/suspend', {})).state, 'suspended');
  assert.equal(projects.domainFor(first.id).dns_action, 'remove');
  await assert.rejects(api(operator, path + '/restore', {}), { status: 409 });
  await reconcileProjectDns(first.id);
  assert.equal((await api(operator, path + '/restore', {})).state, 'domain_chosen');
  await verifyAndPublish(first.id, users.dev);
  await assert.rejects(api(operator, '/users/' + users.owner.id + '/disable', {}), { status: 409 });
  assert((await api(operator, '/users/' + users.dev.id + '/disable', {})).disabled);
  assert.equal(
    (await api(operator, '/users')).users.find(({ id }) => id === users.dev.id).is_active,
    0,
  );
  assert.equal(projects.acceptProjectToken(first.id, token), false);
  assert.equal(projects.projectById(first.id).state, 'suspended');
  assert.equal((await fetch(platform + '/tools/demo-calendar')).status, 404);
  assert.equal((await api(operator, path + '/remove', {})).state, 'archived');
  await reconcileProjectDns(first.id);
  assert.equal(projects.domainFor(first.id), undefined);
  const audit = await api(operator, '/audit-log?project_id=' + first.id);
  assert(audit.some((entry) => entry.operator === operator && entry.action === 'admin.approve'));
  assert(audit.some((entry) => entry.operator === operator && entry.action === 'admin.remove'));
  assert(audit.some((entry) => entry.action === 'dns.removed'));
  assert(!JSON.stringify(audit).includes(token));
});

test('the local panel enforces TOTP, CSRF and password re-entry', async () => {
  assert.equal(totpCode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1), '287082');
  assert.equal((await hostRequest(local, 'example.com')).status, 421);
  const client = new Client(local);
  assert.equal((await client.request('/')).status, 303);
  const login = { username: operator, password: credentials };
  const step = Math.floor(Date.now() / 30000);
  const validCodes = [step - 1, step, step + 1].map((value) => totpCode(enrollment, value));
  const invalid = ['999999', '987654', '888888', '777777'].find(
    (code) => !validCodes.includes(code),
  );
  assert.equal((await client.post('/login', { ...login, code: invalid })).status, 401);
  const code = totpCode(enrollment, Math.floor(Date.now() / 30000));
  assert.equal((await client.post('/login', { ...login, code })).status, 303);
  assert.equal((await new Client(local).post('/login', { ...login, code })).status, 401);
  const project = submit('Demo panel listing', users.other);
  const dashboard = await client.request('/');
  assert.equal(dashboard.headers.get('referrer-policy'), 'same-origin');
  assert.match(dashboard.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  const html = await dashboard.text();
  assert.match(html, /Demo panel listing/);
  assert.match(html, /Demo server/);
  const path = '/projects/' + project.id;
  const list = await client.request('/projects?search=panel&state=submitted');
  assert.equal(list.status, 200);
  assert.match(await list.text(), /Demo panel listing/);
  assert.equal((await client.request(path + '/approve', { method: 'POST' })).status, 403);
  assert.equal((await client.post(path + '/approve', {}, path)).status, 303);
  assert.equal((await client.post(path + '/remove', {}, path)).status, 422);
  assert.equal(
    (await client.post(path + '/remove', { current_password: 'wrong-password' }, path)).status,
    401,
  );
  assert.equal(projects.projectById(project.id).state, 'approved');
  assert.equal(
    (await client.post(path + '/remove', { current_password: credentials }, path)).status,
    303,
  );
  assert.equal(projects.projectById(project.id).state, 'archived');
  assert.match(await (await client.request(path)).text(), /admin\.remove/);
  const disablePath = '/users/' + users.other.id + '/disable';
  assert.equal(
    (await client.post(disablePath, { current_password: 'wrong-password' }, '/users')).status,
    401,
  );
  assert.equal(
    (await client.post(disablePath, { current_password: credentials }, '/users')).status,
    303,
  );
  assert.equal((await client.post('/logout', {}, '/')).status, 303);
  assert.equal((await client.request('/projects')).headers.get('location'), '/login');
});

test('admin API rejects disallowed addresses and limits repeated requests', async () => {
  const { config } = await import('@docksite/config');
  const { createAdminListener } = await import('../apps/platform/routes/admin-api.js');
  const saved = config.ADMIN_API_IP_ALLOWLIST;
  config.ADMIN_API_IP_ALLOWLIST = '192.0.2.0/24';
  const restricted = await listen(createAdminListener());
  config.ADMIN_API_IP_ALLOWLIST = saved;
  assert.equal(
    (await fetch(restricted + prefix + '/dashboard', { headers: signed('/dashboard') })).status,
    404,
  );
  const limited = await listen(createAdminListener());
  for (let count = 0; count < 41; count++) {
    const response = await fetch(limited + prefix + '/dashboard');
    assert.equal(response.status, count < 40 ? 401 : 429);
    await response.arrayBuffer();
  }
});
