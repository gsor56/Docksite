import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdir, writeFile, access } from 'node:fs/promises';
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
  assert.equal(database.migrate().length, 8);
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
  const domain = repository.domainFor(project.id);
  assert(domain.verified_at);
  assert.match(domain.dns_record_id, /^mock-/);
  assert.equal(repository.projectById(project.id).state, 'live');
  const landing = await developer.request('/tools/demo-links');
  assert.equal(landing.status, 200);
  assert.match(await landing.text(), /Report this project/);
  assert.match(await (await developer.request('/sitemap.xml')).text(), /\/tools\/demo-links/);
  const open = await developer.request('/projects/demo-links/open');
  assert.equal(open.headers.get('location'), platform + '/t/demo-links');
  assert.equal(
    (await developer.request('/t/demo-links')).headers.get('location'),
    submission.tool_url,
  );
  assert.equal((await workspace.post(path + '/archive', {}, path)).status, 302);
  assert.equal(repository.domainFor(project.id), undefined);
  assert.equal((await developer.request('/tools/demo-links')).status, 404);
  assert.doesNotMatch(
    await (await developer.request('/sitemap.xml')).text(),
    /\/tools\/demo-links/,
  );
});

test('publication pins its destination and records private reports, health checks and DNS cleanup', async () => {
  const input = { ...submission, name: 'Demo maps' };
  assert.equal((await developer.post('/projects/submit', input)).status, 302);
  const project = repository.projectBySlug('demo-maps');
  const path = '/projects/' + project.id;
  assert.equal((await owner.post(path + '/review', { action: 'approved' })).status, 302);
  const workspace = new Client(cms);
  await workspace.post('/login', { email: 'project-developer@example.com', password });
  const select = () =>
    workspace.post(path + '/domain', { type: 'subdomain', address: 'demo-maps' }, path);
  assert.equal((await select()).status, 200);
  assert.equal((await workspace.post(path + '/verify', {}, path)).status, 302);
  assert.equal((await developer.request('/tools/demo-maps')).status, 200);
  assert.equal((await developer.request('/projects/demo-maps/open')).status, 302);
  const reportPath = '/projects/demo-maps/report';
  assert.equal(
    (
      await outsider.post(
        reportPath,
        {
          resource_url: 'https://example.org/wrong',
          reporter_email: 'reporter@example.com',
          reason: 'other',
          description: 'This is a private example abuse report.',
        },
        reportPath,
      )
    ).status,
    201,
  );
  const report = db.prepare('SELECT * FROM abuse_reports WHERE project_id=?').get(project.id);
  assert.equal(report.resource_url, platform + '/t/demo-maps');
  const reports = repository.projectReports(project.id);
  assert.equal(reports.views, 1);
  assert.equal(reports.clicks, 1);
  assert.equal(reports.abuse[0].id, report.id);
  assert(!JSON.stringify(reports).includes('reporter@example.com'));
  const { checkLiveProject } = await import('@docksite/utils/project-publishing');
  await checkLiveProject(project.id, async () => {
    throw new Error('Network unavailable');
  });
  assert.equal(repository.projectById(project.id).state, 'live');
  const review = repository.reviewQueue().find(({ id }) => id === project.id);
  assert(review.check_error);
  assert.equal(review.open_reports, 1);
  assert.equal((await owner.post(path + '/review', { action: 'suspended' })).status, 302);
  assert.equal(repository.domainFor(project.id).dns_record_id, null);
  assert.equal((await developer.request('/projects/demo-maps/open')).status, 404);
  assert.equal((await owner.post(path + '/review', { action: 'restore' })).status, 302);
  assert.equal(repository.projectById(project.id).state, 'domain_chosen');
  assert.equal((await workspace.post(path + '/verify', {}, path)).status, 302);
  assert.equal(
    (
      await workspace.post(
        path + '/edit',
        { ...input, tool_url: 'https://example.com/changed' },
        path,
      )
    ).status,
    302,
  );
  assert.equal(repository.projectById(project.id).state, 'submitted');
  assert.equal(repository.projectById(project.id).approved_tool_url, null);
  assert.equal(repository.domainFor(project.id).dns_record_id, null);
  assert.equal((await outsider.request('/projects')).status, 200);
});

test('verification requires HTTPS, an ownership file and custom DNS proof', async () => {
  const { createProjectChecks, publicAddress, siteResponse } =
    await import('@docksite/utils/project-network');
  assert.equal(publicAddress('127.0.0.1'), false);
  assert.equal(publicAddress('::ffff:192.168.0.5'), false);
  assert.equal(publicAddress('2001:4860:4860::8888'), true);
  const project = { approved_tool_url: 'https://tool.example.com/demo' };
  const domain = {
    type: 'custom',
    hostname: 'tool.example.com',
    verification_token: 'example-txt',
    ownership_value: 'example-proof',
  };
  let proof = domain.ownership_value;
  let txt = [['example-', 'txt']];
  const paths = [];
  const verify = createProjectChecks({
    resolveTxt: async (host) => {
      assert.equal(host, '_docksite.tool.example.com');
      return txt;
    },
    request: async (url) => {
      paths.push(url.pathname);
      return { status: 200, body: proof };
    },
  });
  await verify(project, domain);
  assert.deepEqual(paths, ['/.well-known/docksite.txt', '/demo']);
  proof = 'changed';
  await assert.rejects(verify(project, domain), /ownership file/);
  txt = [];
  await assert.rejects(verify(project, domain), /TXT record/);
  for (const destination of ['https://elsewhere.example.net', 'http://tool.example.com'])
    await assert.rejects(
      siteResponse(project.approved_tool_url, {
        request: async () => ({ status: 302, location: destination }),
      }),
      /registered domain|HTTPS/,
    );
});

test('managed DNS adapter rejects collisions and only removes its own records', async () => {
  const { cloudflareDnsProvider } = await import('@docksite/utils/dns-provider');
  const domain = {
    project_id: 7,
    type: 'subdomain',
    hostname: 'demo.ds.tech',
    target: 'redirect.example.com',
    ownership_value: 'example-proof',
  };
  const owned = {
    id: 'a'.repeat(32),
    name: domain.hostname,
    type: 'CNAME',
    content: domain.target,
    comment: 'docksite-project:7:' + repository.hashToken(domain.ownership_value).slice(0, 24),
  };
  const foreign = { ...owned, id: 'b'.repeat(32), comment: 'another record' };
  let records = [foreign];
  const removed = [];
  const provider = cloudflareDnsProvider({
    suffix: 'ds.tech',
    target: domain.target,
    zoneId: '1'.repeat(32),
    token: 'example',
    request: async (url, options) => {
      const path = new URL(url).pathname;
      let result = { name: 'ds.tech' };
      if (path.endsWith('/dns_records')) {
        if (options.method === 'POST') {
          assert.equal(JSON.parse(options.body).comment, owned.comment);
          records.push(owned);
          result = owned;
        } else result = records;
      }
      if (options.method === 'DELETE') {
        const id = path.split('/').at(-1);
        removed.push(id);
        records = records.filter((record) => record.id !== id);
      }
      return { ok: true, json: async () => ({ success: true, result }) };
    },
  });
  await assert.rejects(provider.ensure(domain), /Another DNS record/);
  records = [];
  assert.equal(await provider.ensure(domain), owned.id);
  assert.equal(await provider.ensure(domain), owned.id);
  records.push(foreign);
  await provider.remove(domain);
  assert.deepEqual(removed, [owned.id]);
  assert.deepEqual(records, [foreign]);
});

test('account controls protect credentials, revoke other sessions and erase an account with live projects', async () => {
  const { config } = await import('@docksite/config');
  const { SQLiteSessionStore } = await import('@docksite/auth/session-store');
  const { findUser } = await import('@docksite/db/repositories/users');
  const input = { ...submission, name: 'Demo calendar' };
  assert.equal((await developer.post('/projects/submit', input)).status, 302);
  const project = repository.projectBySlug('demo-calendar');
  const path = '/projects/' + project.id;
  assert.equal((await owner.post(path + '/review', { action: 'approved' })).status, 302);
  const workspace = new Client(cms);
  const email = 'project-developer@example.com';
  assert.equal((await workspace.request(path)).headers.get('location'), '/login');
  assert.equal((await workspace.post('/login', { email, password })).headers.get('location'), path);
  const choice = await workspace.post(
    path + '/domain',
    { type: 'custom', address: 'example.com' },
    path,
  );
  const originalToken = (await choice.text()).match(/dspt_[a-f0-9]{16}\.[A-Za-z0-9_-]{43}/)?.[0];
  assert(originalToken);
  assert.equal((await workspace.post(path + '/verify', {}, path)).status, 302);
  assert.equal(repository.projectById(project.id).state, 'live');
  assert.equal(
    (
      await workspace.post(
        path + '/edit',
        { ...input, tool_url: 'https://example.com/calendar' },
        path,
      )
    ).status,
    302,
  );
  assert.equal((await owner.post(path + '/review', { action: 'approved' })).status, 302);
  assert.equal(
    (await workspace.post(path + '/domain', { type: 'subdomain', address: 'demo-calendar' }, path))
      .status,
    200,
  );
  assert.equal((await workspace.post(path + '/verify', {}, path)).status, 302);

  const exportResponse = await developer.request('/account/data');
  assert.equal(exportResponse.headers.get('cache-control'), 'no-store');
  assert.match(exportResponse.headers.get('content-disposition'), /attachment/);
  const account = await exportResponse.json();
  assert.equal(account.profile.email, email);
  assert(account.projects.find(({ id }) => id === project.id));
  assert(account.sessions.some(({ app }) => app === 'cms'));
  const exported = JSON.stringify(account);
  for (const secret of [
    'password_hash',
    'token_hash',
    'csrfToken',
    originalToken,
    'project-outsider@example.com',
  ])
    assert(!exported.includes(secret));
  const previousSession = db
    .prepare(
      "SELECT sid,data FROM sessions WHERE app='cms' AND json_extract(data,'$.userId')=? LIMIT 1",
    )
    .get(project.owner_id);
  assert.equal((await developer.post('/account/sessions', {}, '/account')).status, 303);
  assert.equal((await developer.request('/account')).status, 200);
  await new Promise((resolve, reject) =>
    new SQLiteSessionStore('cms').set(
      previousSession.sid,
      JSON.parse(previousSession.data),
      (err) => (err ? reject(err) : resolve()),
    ),
  );
  assert.equal(
    db.prepare("SELECT 1 FROM sessions WHERE app='cms' AND sid=?").get(previousSession.sid),
    undefined,
  );
  assert.equal((await workspace.request(path)).status, 302);

  const anotherSession = new Client(platform);
  assert.equal((await anotherSession.post('/login', { email, password })).status, 302);
  const changed = 'updated-isolated-test-password';
  assert.equal(
    (
      await developer.post(
        '/account/password',
        { current_password: 'incorrect', new_password: changed },
        '/account',
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await developer.post(
        '/account/password',
        { current_password: password, new_password: changed },
        '/account',
      )
    ).status,
    303,
  );
  assert.equal((await anotherSession.request('/account')).status, 302);
  assert.equal((await anotherSession.post('/login', { email, password })).status, 401);
  assert.equal((await workspace.post('/login', { email, password: changed })).status, 302);
  assert.equal((await workspace.request(path)).status, 200);

  const ownerAccount = new Client(platform);
  assert.equal(
    (await ownerAccount.post('/login', { email: 'project-owner@example.com', password })).status,
    302,
  );
  assert.equal(
    (
      await ownerAccount.post(
        '/account/delete',
        { current_password: password, confirmation: 'DELETE' },
        '/account',
      )
    ).status,
    409,
  );
  const filename = 'aabbccdd-1234-5678-abcd-eeff00112233.png';
  const upload = join(config.UPLOAD_DIR, filename);
  await mkdir(config.UPLOAD_DIR, { recursive: true });
  await writeFile(upload, 'example test bytes');
  db.prepare(
    `INSERT INTO media (owner_id,original_name,stored_path,mime_type,size,created_at)
    VALUES (?,'example.png',?,'image/png',18,?)`,
  ).run(project.owner_id, filename, new Date().toISOString());
  const { saveTool } = await import('@docksite/db/repositories/tools');
  const { insertLink } = await import('@docksite/db/repositories/short-links');
  const ownerUser = db.prepare("SELECT id FROM users WHERE role='owner'").get();
  const shortener = saveTool(
    {
      slug: 'url-shortener',
      name: 'URL Shortener',
      tagline: 'Shorten a URL',
      description: 'A demo listing for account deletion verification.',
      category_id: null,
      subdomain: 'link',
      module_key: 'link-shortener',
      status: 'published',
      featured: false,
      icon: 'link',
      tags: [],
    },
    findUser(ownerUser.id),
  );
  const linkId = insertLink(
    {
      code: 'demo-erasure',
      destination_url: 'https://example.com/account-data',
      password_hash: null,
      click_limit: null,
      expires_at: null,
      is_active: true,
    },
    project.owner_id,
    shortener,
  );
  assert.equal((await outsider.request('/t/link/demo-erasure')).status, 302);
  assert.equal(
    (
      await developer.post(
        '/account/delete',
        { current_password: changed, confirmation: 'wrong' },
        '/account',
      )
    ).status,
    422,
  );
  assert.equal(
    (
      await developer.post(
        '/account/delete',
        { current_password: changed, confirmation: 'DELETE' },
        '/account',
      )
    ).status,
    303,
  );
  assert.equal((await developer.request('/account')).status, 302);
  assert.equal((await outsider.request('/account')).status, 200);
  assert.equal((await workspace.request(path)).status, 302);
  assert.equal(findUser(project.owner_id).is_active, 0);
  assert.notEqual(findUser(project.owner_id).email, email);
  assert.equal(repository.projectById(project.id).state, 'archived');
  assert.equal(repository.projectById(project.id).tool_url, '');
  assert.equal(repository.domainFor(project.id), undefined);
  assert.equal(
    db
      .prepare(
        'SELECT COUNT(*) AS count FROM project_tokens WHERE project_id=? AND revoked_at IS NULL',
      )
      .get(project.id).count,
    0,
  );
  assert.equal((await outsider.request('/tools/demo-calendar')).status, 404);
  assert.equal((await outsider.request('/t/link/demo-erasure')).status, 404);
  assert.equal(
    db.prepare('SELECT destination_url FROM short_links WHERE id=?').get(linkId).destination_url,
    '',
  );
  assert.equal(
    db.prepare('SELECT COUNT(*) AS count FROM short_link_clicks WHERE short_link_id=?').get(linkId)
      .count,
    0,
  );
  await assert.rejects(access(upload), { code: 'ENOENT' });
  assert.deepEqual(db.pragma('foreign_key_check'), []);
});
