import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import bcrypt from 'bcrypt';
import { Client, prepareEnvironment } from './helpers.js';

let environment, db, repository, platform, cms, owner, developer, outsider;
const servers = [];
const password = 'isolated-project-password';
const submission = {
  name: 'Demo links',
  description: 'An independently hosted project submitted for owner review.',
  repo_url: 'https://github.com/example/demo',
  tool_url: 'https://example.com/demo',
};
before(async () => {
  environment = await prepareEnvironment();
  process.env.PROJECTS_DEMO = 'true';
  process.env.PROJECTS_DEMO_DATA_DIR = join(environment.directory, 'project-demo');
  const { config } = await import('@docksite/config');
  const database = await import('@docksite/db');
  db = database.db;
  assert.equal(database.migrate().length, 7);
  assert.deepEqual(db.pragma('foreign_key_check'), []);
  const { insertUser } = await import('@docksite/db/repositories/users');
  const passwordHash = await bcrypt.hash(password, 4);
  for (const [username, role] of [
    ['project-owner', 'owner'],
    ['project-developer', 'user'],
    ['project-outsider', 'user'],
  ])
    insertUser({ username, email: username + '@example.com', passwordHash, role });
  repository = await import('@docksite/db/repositories/projects');
  const { createPlatformApp } = await import('../apps/platform/app.js');
  const { createCmsApp } = await import('../apps/cms/app.js');
  for (const [app, port] of [
    [createPlatformApp(), config.PORT],
    [createCmsApp(), config.CMS_PORT],
  ]) {
    const server = app.listen(port, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    servers.push(server);
  }
  platform = 'http://localhost:' + config.PORT;
  cms = 'http://localhost:' + config.CMS_PORT;
  owner = new Client(cms);
  developer = new Client(platform);
  outsider = new Client(platform);
  for (const [client, username] of [
    [owner, 'project-owner'],
    [developer, 'project-developer'],
    [outsider, 'project-outsider'],
  ])
    assert.equal(
      (await client.post('/login', { email: username + '@example.com', password })).status,
      302,
    );
});
after(async () => {
  for (const server of servers) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  db?.close();
  await environment?.cleanup();
});

test('managed projects require owner review, valid domains and scoped tokens', async () => {
  assert.equal(
    (
      await developer.post('/projects/submit', {
        ...submission,
        repo_url: 'https://example.com/code',
      })
    ).status,
    422,
  );
  assert.equal((await developer.post('/projects/submit', submission)).status, 302);
  const project = repository.projectBySlug('demo-links');
  assert.equal(project.state, 'submitted');
  assert.throws(
    () => db.prepare("UPDATE projects SET state='live' WHERE id=?").run(project.id),
    /Invalid project state transition/,
  );
  const path = '/projects/' + project.id;
  assert.equal(
    (await new Client(cms).post('/login', { email: 'project-developer@example.com', password }))
      .status,
    403,
  );
  assert.equal((await owner.post(path + '/review', { action: 'approved' })).status, 302);
  const workspace = new Client(cms);
  assert.equal(
    (await workspace.post('/login', { email: 'project-developer@example.com', password })).status,
    302,
  );
  const otherCms = new Client(cms);
  assert.equal(
    (await otherCms.post('/login', { email: 'project-outsider@example.com', password })).status,
    403,
  );
  assert.equal((await workspace.post(path + '/review', { action: 'archived' }, path)).status, 403);
  assert.equal(
    (await workspace.post(path + '/domain', { type: 'subdomain', address: 'admin' }, path)).status,
    409,
  );
  assert.equal(
    (await workspace.post(path + '/domain', { type: 'subdomain', address: 'badshit' }, path))
      .status,
    422,
  );
  assert.equal(
    (await workspace.post(path + '/domain', { type: 'custom', address: 'other.example.com' }, path))
      .status,
    422,
  );
  const chosen = await workspace.post(
    path + '/domain',
    { type: 'subdomain', address: 'demo-links' },
    path,
  );
  assert.equal(chosen.status, 200);
  assert.equal(chosen.headers.get('cache-control'), 'no-store');
  const tokenPattern = /dspt_[a-f0-9]{16}\.[A-Za-z0-9_-]{43}/;
  const token = (await chosen.text()).match(tokenPattern)?.[0];
  assert(token);
  const row = db.prepare('SELECT * FROM project_tokens WHERE project_id=?').get(project.id);
  assert.equal(row.token_hash, repository.hashToken(token));
  assert(!JSON.stringify(row).includes(token));
  const report = (id, secret) =>
    fetch(platform + '/api/projects/' + id + '/reports', {
      headers: { authorization: 'Bearer ' + secret },
    });
  assert.equal((await report(project.id + 1, token)).status, 401);
  const valid = await report(project.id, token);
  assert.equal(valid.status, 200);
  assert.deepEqual(valid.headers.getSetCookie(), []);
  assert.equal((await valid.json()).views, 0);
  assert(db.prepare('SELECT last_used_at FROM project_tokens WHERE id=?').get(row.id).last_used_at);
  const rotated = (
    await (await workspace.post(path + '/token', { action: 'rotate' }, path)).text()
  ).match(tokenPattern)?.[0];
  assert(rotated && rotated !== token);
  assert.equal((await report(project.id, token)).status, 401);
  assert.equal((await report(project.id, rotated)).status, 200);
  assert.equal((await workspace.post(path + '/verify', {}, path)).status, 302);
  assert(repository.domainFor(project.id).verified_at);
  assert.equal(
    (
      await workspace.post(
        path + '/edit',
        { ...submission, tool_url: 'https://example.com/changed' },
        path,
      )
    ).status,
    302,
  );
  assert.equal(repository.projectById(project.id).state, 'submitted');
  assert.equal(repository.projectById(project.id).approved_tool_url, null);
  assert.equal((await report(project.id, rotated)).status, 401);
  assert.equal((await outsider.request('/projects')).status, 200);
});
