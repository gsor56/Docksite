import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFile, readdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import Database from 'better-sqlite3';
import bcrypt from 'bcrypt';
import { spawn } from 'node:child_process';
import { prepareEnvironment, Client } from './helpers.js';

let environment,
  db,
  input,
  githubModule,
  workflow,
  reviews,
  projects,
  config,
  server,
  apiServer,
  api,
  platform,
  actor,
  other;
const prefix = '/api/ops-' + randomBytes(16).toString('hex');
const secret = randomBytes(32).toString('hex');
const password = randomBytes(18).toString('hex');
const repoBody = {
  name: 'Volunteer demo',
  description: 'A disposable externally hosted volunteer project.',
  repo_url: 'https://github.com/example/volunteer',
};
let proof = '',
  sha = 'a'.repeat(40),
  homepage = 'https://example.com/tool';
const records = new Map();
let services;

function fakeGitHub(overrides = {}) {
  const calls = [];
  return {
    calls,
    request: async (address, options) => {
      const url = new URL(address);
      const path = url.pathname + url.search;
      calls.push({ address, options });
      assert.equal(url.origin, 'https://api.github.com');
      assert.equal(options.redirect, 'error');
      let status = 200;
      let data;
      if (/\/repos\/[^/]+\/[^/]+$/.test(url.pathname))
        data = {
          full_name: url.pathname.slice(7),
          private: false,
          archived: false,
          size: 5,
          default_branch: 'main',
          homepage,
          license: { spdx_id: 'MIT' },
        };
      else if (path.includes('/commits/')) data = { sha };
      else if (path.endsWith('/readme')) data = { size: 20 };
      else if (path.startsWith('/users/')) data = { created_at: '2020-01-01T00:00:00Z' };
      else if (path.endsWith('/pages')) {
        status = 404;
        data = {};
      } else if (path.endsWith('/contents')) data = [{ name: 'README.md' }];
      else if (path.includes('/contents/docksite-verify.txt?ref=main'))
        data = {
          type: 'file',
          size: proof.length,
          encoding: 'base64',
          content: Buffer.from(proof).toString('base64'),
        };
      else {
        status = 404;
        data = {};
      }
      if (overrides.reply) return overrides.reply(path, data, status);
      return new globalThis.Response(JSON.stringify(data), { status });
    },
  };
}

before(async () => {
  environment = await prepareEnvironment();
  Object.assign(process.env, {
    PROJECTS_DEMO: 'true',
    PROJECTS_DEMO_DATA_DIR: join(environment.directory, 'review-demo'),
    PROJECT_REPO_REVIEW_ENABLED: 'true',
    ADMIN_API_ENABLED: 'true',
    ADMIN_API_PORT: '4701',
    ADMIN_API_PREFIX: prefix,
    ADMIN_API_SECRET: secret,
  });
  ({ config } = await import('@docksite/config'));
  const database = await import('@docksite/db');
  db = database.db;
  database.migrate();
  input = await import('@docksite/utils/project-input');
  githubModule = await import('@docksite/utils/github-review');
  workflow = await import('@docksite/utils/volunteer-review');
  reviews = await import('@docksite/db/repositories/repo-reviews');
  projects = await import('@docksite/db/repositories/projects');
  const { insertUser } = await import('@docksite/db/repositories/users');
  const hash = await bcrypt.hash(password, 4);
  const user = (username, role = 'user') => {
    insertUser({ username, role, email: username + '@example.com', passwordHash: hash });
    return db.prepare('SELECT id FROM users WHERE username=?').get(username).id;
  };
  actor = user('volunteer');
  other = user('other-volunteer');
  user('review-owner', 'owner');
  const { mockDnsProvider } = await import('@docksite/utils/dns-provider');
  services = {
    github: githubModule.createGitHubClient({ request: fakeGitHub().request, token: '' }),
    checkSite: async () => ({ status: 200 }),
    provider: mockDnsProvider(records),
    verify: async () => {},
  };
  const { createPlatformApp } = await import('../apps/platform/app.js');
  const { createAdminListener } = await import('../apps/platform/routes/admin-api.js');
  server = createPlatformApp({ repoReviewServices: services }).listen(config.PORT, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  platform = 'http://localhost:' + config.PORT;
  const admin = createAdminListener();
  admin.locals.repoReviewServices = services;
  apiServer = admin.listen(0, '127.0.0.1');
  await new Promise((resolve) => apiServer.once('listening', resolve));
  const { createAdminClient } = await import('../tools/admin-local/client.js');
  api = createAdminClient({
    endpoint: 'http://127.0.0.1:' + apiServer.address().port + prefix,
    secret,
  });
});

after(async () => {
  for (const service of [server, apiServer])
    if (service) {
      service.closeAllConnections();
      await new Promise((resolve) => service.close(resolve));
    }
  db?.close();
  await environment?.cleanup();
});

test('repository URLs accept only the exact GitHub shape and normalize a trailing slash', () => {
  for (const label of ['admin', 'adm1n', 'g1thub', 'paypa1', 'd0cksite', 'www'])
    assert(reviews.reviewNameReserved(label));
  for (const url of [
    'https://github.com/owner/repo',
    'https://github.com/Owner/Repo.name_1-2/',
    'https://github.com/a/b',
  ])
    assert.equal(input.githubRepository(url), url.replace(/\/$/, ''));
  for (const url of [
    'http://github.com/a/b',
    'https://github.io/a/b',
    'https://gist.github.com/a/b',
    'https://raw.githubusercontent.com/a/b',
    'https://github.com.evil.com/a/b',
    'https://github.com@evil.com/a/b',
    'https://evil@github.com/a/b',
    'https://github.com:443/a/b',
    'https://github.com/a/b.git',
    'https://github.com/a/b.GIT/',
    'https://github.com/a/b/tree/main',
    'https://github.com/a/b?x=1',
    'https://github.com/a/b#x',
    'https://github.com/a/b?',
    'https://github.com/a/b#',
    'https://github.com/a/b//',
    'https://github.com/a/..',
    'https://github.com/a/.',
    'https://github.com/a/%2e%2e',
    'https://github.com/a/%62',
    'https://github.com/a/b\\evil',
    'https://github.com/a/b\n',
    ' https://github.com/a/b',
    'https://127.0.0.1/a/b',
    'https://ɡithub.com/a/b',
    'https://gіthub.com/a/b',
    'https://github.com./a/b',
    'https://GITHUB.COM/a/b',
    'https://bit.ly/repo',
    'https://github.com/owner--name/repo',
    'https://github.com/-owner/repo',
    'https://github.com/owner-/repo',
  ])
    assert.throws(() => input.githubRepository(url), { status: 422 }, url);
  assert.throws(() => input.repositorySubmission({ ...repoBody, tool_url: homepage }), {
    status: 422,
  });
  assert.throws(() => input.repositorySubmission({ ...repoBody, website_link: homepage }), {
    status: 422,
  });
});

test('GitHub client caches public metadata, pins HEAD, and reports unavailable, private, archived, empty and rate limited repositories', async () => {
  const fixture = fakeGitHub();
  const client = githubModule.createGitHubClient({ request: fixture.request, token: '' });
  const facts = await client.inspect(repoBody.repo_url);
  assert.equal(facts.pinnedCommit, sha);
  assert.equal(facts.derivedUrl, homepage);
  await client.inspect(repoBody.repo_url);
  assert.equal(fixture.calls.length, 6);
  for (const variant of [
    'missing',
    'private',
    'archived',
    'empty',
    'readme',
    'large',
    'moved',
    'redirect',
  ]) {
    const fake = fakeGitHub({
      reply: (path, data, status) => {
        if (path === '/repos/example/volunteer') {
          if (variant === 'missing') return new globalThis.Response('{}', { status: 404 });
          if (variant === 'redirect') return new globalThis.Response('{}', { status: 301 });
          data = {
            ...data,
            ...(variant === 'private'
              ? { private: true }
              : variant === 'archived'
                ? { archived: true }
                : variant === 'large'
                  ? { size: 999999999 }
                  : variant === 'moved'
                    ? { full_name: 'other/repository' }
                    : {}),
          };
        }
        if (
          (variant === 'empty' && path.includes('/commits/')) ||
          (variant === 'readme' && path.endsWith('/readme'))
        )
          return new globalThis.Response('{}', { status: 404 });
        return new globalThis.Response(JSON.stringify(data), { status });
      },
    });
    const result = await githubModule
      .createGitHubClient({ request: fake.request, token: '' })
      .inspect(repoBody.repo_url);
    assert(
      result.items.some((item) => item.status !== 'pass'),
      variant,
    );
    if (variant === 'empty') assert.equal(result.pinnedCommit, null);
  }
  let calls = 0;
  const limited = githubModule.createGitHubClient({
    request: async () => {
      calls++;
      return new globalThis.Response('{}', { status: 429, headers: { 'retry-after': '60' } });
    },
    token: '',
  });
  assert((await limited.inspect(repoBody.repo_url)).retryAt > Date.now());
  await limited.inspect(repoBody.repo_url, { fresh: true });
  assert.equal(calls, 1);
});

test('ownership comparison expires and tool derivation and advisory reports never approve', async () => {
  const sample = 'disposable-proof-value';
  const hash = githubModule.proofDigest(sample);
  assert(
    githubModule.matchesRepositoryProof(
      sample + '\n',
      hash,
      new Date(Date.now() + 10000).toISOString(),
    ),
  );
  assert(!githubModule.matchesRepositoryProof(sample, hash, new Date(0).toISOString()));
  assert(
    !githubModule.matchesRepositoryProof('wrong', hash, new Date(Date.now() + 10000).toISOString()),
  );
  assert.equal(
    githubModule.deriveToolAddress({ html_url: 'https://example.github.io/tool/' }, { homepage }),
    'https://example.github.io/tool/',
  );
  assert.equal(githubModule.deriveToolAddress(null, { homepage: 'http://example.com' }), null);
  assert.equal(
    githubModule.deriveToolAddress(
      { cname: 'tool.owner.example', html_url: 'https://tool.owner.example/' },
      { full_name: 'owner/tool' },
    ),
    'https://tool.owner.example/',
  );
  for (const address of [
    'https://127.0.0.1',
    'https://[::1]',
    'https://localhost',
    'https://user:pass@example.com',
    'https://example.com:9443',
  ])
    assert.equal(githubModule.deriveToolAddress(null, { homepage: address }), null);
  const report = await githubModule.buildReviewReport(
    { items: [], derivedUrl: homepage },
    {
      name: 'Paypa1 Support',
      verified: false,
      checkSite: async () => {
        throw new Error('unreachable');
      },
    },
  );
  assert.equal(report.advisoryOnly, true);
  assert(report.items.some((item) => item.key === 'name' && item.status === 'warn'));
  assert(report.items.some((item) => item.key === 'ownership' && item.status === 'fail'));
});

test('HTTPS checks reject private DNS results, pin public addresses, and validate every redirect before connecting', async () => {
  const { createPublicRequest, siteResponse } = await import('@docksite/utils/project-network');
  let connections = 0;
  const forbidden = [
    '127.0.0.1',
    '10.0.0.1',
    '172.16.0.1',
    '192.168.0.1',
    '169.254.169.254',
    '::1',
    '::ffff:127.0.0.1',
    'fc00::1',
    'fe80::1',
  ];
  for (const address of forbidden) {
    const request = createPublicRequest({
      resolve: async () => [{ address, family: address.includes(':') ? 6 : 4 }],
      transport: () => {
        connections++;
        throw new Error('No connection expected');
      },
    });
    await assert.rejects(siteResponse('https://tool.example.com', { request }), { status: 422 });
  }
  assert.equal(connections, 0);
  let pinned = false;
  const request = createPublicRequest({
    resolve: async (host) => [
      { address: host === 'private.example.com' ? '192.168.1.10' : '93.184.215.14', family: 4 },
    ],
    transport: (url, options, callback) => {
      connections++;
      options.lookup(url.hostname, {}, (error, address) => {
        pinned = !error && address === '93.184.215.14';
      });
      globalThis.queueMicrotask(() =>
        callback({
          statusCode: 302,
          headers: { location: 'https://private.example.com/internal' },
          destroy() {},
        }),
      );
      return { on() {}, end() {} };
    },
  });
  await assert.rejects(siteResponse('https://tool.example.com', { request }), { status: 422 });
  assert(pinned);
  assert.equal(connections, 1);
  let calls = 0;
  await assert.rejects(
    siteResponse('https://tool.example.com', {
      request: async () => {
        calls++;
        return { status: 302, location: 'https://other.example.net' };
      },
    }),
    /registered domain/,
  );
  assert.equal(calls, 1);
});

test('review migration is additive, repeatable, backed up, and matches its separate schema snapshot', async () => {
  const snapshot = new Database(':memory:');
  try {
    for (const file of ['schema.sql', 'schema-projects.sql', 'schema-repo-review.sql'])
      snapshot.exec(await readFile(new URL('../packages/db/' + file, import.meta.url), 'utf8'));
    const tables = (instance) =>
      instance
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*' ORDER BY name",
        )
        .all();
    assert.deepEqual(tables(db), tables(snapshot));
    for (const { name } of tables(db))
      assert.deepEqual(
        db.pragma('table_info(' + name + ')'),
        snapshot.pragma('table_info(' + name + ')'),
      );
    const { migrate } = await import('@docksite/db');
    assert.deepEqual(migrate(), []);
    db.prepare(
      "DELETE FROM schema_migrations WHERE version='review/011-repository-review.sql'",
    ).run();
    assert.throws(() => migrate(), /already exists/);
    const backups = await readdir(join(config.DATABASE_PATH, '..', 'migration-backups'));
    assert(backups.length > 0);
    const sql = await readFile(
      new URL('../packages/db/migrations/review/011-repository-review.sql', import.meta.url),
      'utf8',
    );
    const { createHash } = await import('node:crypto');
    db.prepare('INSERT INTO schema_migrations VALUES (?,?,?)').run(
      'review/011-repository-review.sql',
      createHash('sha256').update(sql).digest('hex'),
      new Date().toISOString(),
    );
    assert.deepEqual(db.pragma('foreign_key_check'), []);
  } finally {
    snapshot.close();
  }
});

test('repository workflow blocks unverified approval, IDOR, duplicate repos, and DNS before final operator activation', async () => {
  const submission = await workflow.submitRepository(repoBody, { id: actor }, services);
  const id = submission.project.id;
  assert(!JSON.stringify(reviews.repoReview(id)).includes(submission.token));
  assert.throws(() => projects.approveProject(id, { operator: 'review-test' }), { status: 409 });
  await assert.rejects(workflow.verifyRepository(id, { id: other }, services), { status: 404 });
  await assert.rejects(workflow.submitRepository(repoBody, { id: other }, services), {
    status: 409,
  });
  proof = submission.token;
  await workflow.verifyRepository(id, { id: actor }, services);
  assert.equal(reviews.repoReview(id).proof_hash, null);
  await assert.rejects(workflow.verifyRepository(id, { id: actor }, services), { status: 409 });
  await api('review-test', '/projects/' + id + '/approve', {});
  projects.chooseProjectDomain(id, { id: actor }, { type: 'subdomain', address: 'volunteer-demo' });
  assert.equal(records.size, 0);
  const { verifyAndPublish } = await import('@docksite/utils/project-publishing');
  await verifyAndPublish(id, { id: actor }, services);
  assert.equal(reviews.repoReview(id).state, 'awaiting_final_check');
  assert.equal(records.size, 0);
  assert.throws(() => projects.queueProjectDns(projects.domainFor(id)), { status: 409 });
  await assert.rejects(api('review-test', '/projects/' + id + '/activate', {}), { status: 409 });
  await api('review-test', '/projects/' + id + '/viewed', {
    reason: 'Tool site viewed manually in test.',
  });
  await api('review-test', '/projects/' + id + '/activate', {});
  assert.equal(reviews.repoReview(id).state, 'live');
  assert.equal(records.size, 1);
  assert.equal(reviews.repoReview(id).activated_commit, sha);
  sha = 'b'.repeat(40);
  await workflow.runRepositoryChecks(id, { operator: 'scheduled-check' }, services);
  assert.equal(reviews.repoReview(id).repo_changed, 1);
  assert.equal(projects.projectById(id).state, 'live');
  assert.equal(records.size, 1);
  await api('review-test', '/projects/' + id + '/suspend', { reason: 'Manual suspension.' });
  assert.equal(records.size, 0);
  await api('review-test', '/projects/' + id + '/restore', {});
  assert.equal(reviews.repoReview(id).state, 'domain_requested');
  await api('review-test', '/projects/' + id + '/remove', { reason: 'Disposable test finished.' });
  assert.equal(records.size, 0);
  sha = 'a'.repeat(40);
});

test('status routes enforce IDOR, CSRF, safe text rendering and normal-user admin denial', async () => {
  const developer = new Client(platform);
  const outsider = new Client(platform);
  await developer.post('/login', { email: 'volunteer@example.com', password });
  await outsider.post('/login', { email: 'other-volunteer@example.com', password });
  const body = {
    ...repoBody,
    name: '<script>alert(1)</script>',
    repo_url: 'https://github.com/example/safe-status',
  };
  const response = await developer.post('/projects/submit', body, '/projects/submit');
  assert.equal(response.status, 200);
  const html = await response.text();
  assert(!html.includes(body.name));
  assert(html.includes('&lt;script&gt;'));
  const project = db.prepare('SELECT id FROM projects WHERE repo_url=?').get(body.repo_url);
  const path = '/projects/' + project.id;
  assert.equal((await outsider.request(path + '/status')).status, 404);
  assert.equal((await outsider.post(path + '/ownership', {}, '/projects')).status, 404);
  assert.equal(
    (
      await developer.request(path + '/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: '',
      })
    ).status,
    403,
  );
  assert.equal(
    (await outsider.request('/cms/projects/review')).headers.get('location'),
    '/cms/login',
  );
  assert.equal((await outsider.request(prefix + '/projects')).status, 404);
  const status = await developer.request(path + '/status');
  assert(!(await status.text()).includes('data-ownership-token>'));
  reviews.blockRepository('blocked-owner', 'Operator block.', { operator: 'review-test' });
  await assert.rejects(
    workflow.submitRepository(
      { ...repoBody, repo_url: 'https://github.com/blocked-owner/repo' },
      { id: other },
      services,
    ),
    { status: 422 },
  );
});

test('Playwright and the real laptop CLI complete decline, resubmit, approve, domain, final activation, suspension, restoration and removal with mock DNS', async () => {
  const { chromium } = await import('playwright');
  const { openOperators } = await import('../tools/admin-local/operators.js');
  const { totpCode } = await import('../tools/admin-local/totp.js');
  const operatorDirectory = join(environment.directory, 'cli-operators');
  const operators = openOperators(operatorDirectory);
  const enrollment = await operators.create('browser-reviewer', password);
  const operatorDb = new Database(join(operatorDirectory, 'operators.sqlite'));
  const loader = Buffer.from(
    `import {createRequire,syncBuiltinESMExports} from 'node:module';const require=createRequire(process.cwd()+'/package.json');const inputs=JSON.parse(process.env.DOCKSITE_CLI_TEST_INPUT);Object.defineProperty(process.stdin,'isTTY',{value:true});Object.defineProperty(process.stderr,'isTTY',{value:true});require('node:readline/promises').createInterface=()=>({question:async()=>inputs.shift(),close(){}});syncBuiltinESMExports();`,
  ).toString('base64');
  async function cli(command, id, reason) {
    operatorDb.prepare('UPDATE local_operators SET last_step=NULL').run();
    const code = totpCode(enrollment, Math.floor(Date.now() / 30000));
    const args = [
      '--import',
      'data:text/javascript;base64,' + loader,
      'tools/admin-local/cli.js',
      command,
      'browser-reviewer',
    ];
    if (id !== undefined) args.push(String(id));
    if (reason !== undefined) args.push(reason);
    const child = spawn(process.execPath, args, {
      env: {
        ...process.env,
        ADMIN_LOCAL_DATA_DIR: operatorDirectory,
        ADMIN_LOCAL_API_URL: 'http://127.0.0.1:' + apiServer.address().port + prefix,
        ADMIN_LOCAL_API_SECRET: secret,
        DOCKSITE_CLI_TEST_INPUT: JSON.stringify([password, code, password]),
      },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '',
      stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const exit = await new Promise((resolve, reject) => {
      child.on('close', resolve);
      child.on('error', reject);
    });
    assert.equal(exit, 0, 'CLI ' + command + ' failed.');
    assert(
      ![secret, password, enrollment].some((value) => (stdout + stderr).includes(value)),
      'CLI exposed credentials.',
    );
    return stdout;
  }
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12000);
  try {
    await page.goto(platform + '/login');
    await page.locator('[name="email"]').fill('volunteer@example.com');
    await page.locator('[name="password"]').fill(password);
    const loginResponse = page.waitForResponse(
      (response) =>
        response.url() === platform + '/login' && response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Login', exact: true }).click();
    assert.equal((await loginResponse).status(), 302);
    await page.waitForURL('**/dashboard');
    await page.goto(platform + '/projects/submit');
    assert.equal(await page.locator('[name="tool_url"]').count(), 0);
    const fill = async (repo) => {
      await page.locator('[name="name"]').fill('Browser volunteer');
      await page.locator('[name="description"]').fill(repoBody.description);
      await page.locator('[name="repo_url"]').fill(repo);
    };
    await fill('https://github.com/example/browser-tool.git');
    await page.getByRole('button', { name: 'Send for review' }).click();
    assert((await page.textContent('body')).includes('without .git'));
    await page.goto(platform + '/projects/submit');
    await fill('https://github.com/example/browser-tool');
    await page.getByRole('button', { name: 'Send for review' }).click();
    proof = await page.locator('[data-ownership-token]').textContent();
    assert(Boolean(proof));
    const id = db
      .prepare("SELECT id FROM projects WHERE repo_url='https://github.com/example/browser-tool'")
      .get().id;
    const status = platform + '/projects/' + id + '/status';
    await page.getByRole('button', { name: 'Check now', exact: true }).click();
    await page.waitForURL(status);
    assert.equal(reviews.repoReview(id).state, 'verified');
    assert((await cli('requests')).includes('Browser volunteer'));
    assert((await cli('project', id)).includes('pinned_commit'));
    await cli('checks', id);
    await cli('decline', id, 'Please improve the README.');
    await page.reload();
    assert((await page.textContent('body')).includes('Please improve the README.'));
    await page.getByRole('button', { name: 'Resync from GitHub / resubmit' }).click();
    await page.getByRole('button', { name: 'Create new verification token' }).click();
    proof = await page.locator('[data-ownership-token]').textContent();
    await page.getByRole('button', { name: 'Check now', exact: true }).click();
    await page.waitForURL(status);
    await cli('approve', id);
    await page.goto(platform + '/cms/login');
    await page.locator('[name="email"]').fill('volunteer@example.com');
    await page.locator('[name="password"]').fill(password);
    await page.getByRole('button', { name: 'Login', exact: true }).click();
    await page.goto(platform + '/cms/projects/' + id);
    await page.locator('[name="mode"]').selectOption('redirect');
    await page.locator('[name="address"]').first().fill('browser-tool');
    await page.getByRole('button', { name: 'Choose subdomain', exact: true }).click();
    await page.getByRole('link', { name: 'Back to project', exact: true }).click();
    await page.getByRole('button', { name: 'Verify domain and request final check' }).click();
    await page.waitForURL('**/cms/projects/' + id);
    assert.equal(reviews.repoReview(id).state, 'awaiting_final_check');
    assert.equal(records.size, 0);
    await cli('viewed', id, 'Tool site viewed in local browser test.');
    await cli('activate', id);
    assert.equal(records.size, 1);
    assert.equal((await fetch(platform + '/tools/browser-volunteer')).status, 200);
    await cli('suspend', id, 'Manual local test.');
    assert.equal(records.size, 0);
    await cli('restore', id);
    assert.equal(reviews.repoReview(id).state, 'domain_requested');
    await page.reload();
    await page.getByRole('button', { name: 'Verify domain and request final check' }).click();
    await page.waitForURL('**/cms/projects/' + id);
    await cli('activate', id);
    assert.equal(records.size, 1);
    await cli('remove', id, 'Local test finished.');
    assert.equal(records.size, 0);
    await page.goto(status);
    assert((await page.textContent('body')).includes('archived'));
    assert(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'));
    assert.equal((await fetch(platform + '/tools/browser-volunteer')).status, 404);
  } finally {
    await browser.close();
    operatorDb.close();
    operators.close();
  }
});

test('loopback panel renders reports and requires password plus a fresh TOTP for repository moderation', async () => {
  const { openOperators } = await import('../tools/admin-local/operators.js');
  const { createLocalAdminApp } = await import('../tools/admin-local/app.js');
  const { totpCode } = await import('../tools/admin-local/totp.js');
  const operators = openOperators(join(environment.directory, 'panel-operators'));
  const enrollment = await operators.create('panel-reviewer', password);
  const panelServer = createLocalAdminApp({ operators, api, port: config.CMS_PORT }).listen(
    config.CMS_PORT,
    '127.0.0.1',
  );
  await new Promise((resolve) => panelServer.once('listening', resolve));
  try {
    const submission = await workflow.submitRepository(
      { ...repoBody, repo_url: 'https://github.com/example/panel-tool' },
      { id: actor },
      services,
    );
    const id = submission.project.id;
    proof = submission.token;
    await workflow.verifyRepository(id, { id: actor }, services);
    const client = new Client('http://127.0.0.1:' + config.CMS_PORT);
    const step = Math.floor(Date.now() / 30000);
    assert.equal(
      (
        await client.post('/login', {
          username: 'panel-reviewer',
          password,
          code: totpCode(enrollment, step),
        })
      ).status,
      303,
    );
    const path = '/projects/' + id;
    const detail = await client.request(path);
    assert.equal(detail.status, 200);
    assert((await detail.text()).includes('Repository review'));
    assert.equal(
      (
        await client.post(
          path + '/decline',
          {
            reason: 'Needs changes.',
            current_password: 'incorrect-password',
            code: totpCode(enrollment, step + 1),
          },
          path,
        )
      ).status,
      401,
    );
    assert.equal(
      (
        await client.post(
          path + '/decline',
          {
            reason: 'Needs changes.',
            current_password: password,
            code: totpCode(enrollment, step),
          },
          path,
        )
      ).status,
      401,
    );
    assert.equal(
      (
        await client.post(
          path + '/decline',
          {
            reason: 'Needs changes.',
            current_password: password,
            code: totpCode(enrollment, step + 1),
          },
          path,
        )
      ).status,
      303,
    );
    assert.equal(reviews.repoReview(id).state, 'declined');
  } finally {
    panelServer.closeAllConnections();
    await new Promise((resolve) => panelServer.close(resolve));
    operators.close();
  }
});

test('repository Pages delivery waits for operator activation, exact binding and a valid custom-host certificate', async () => {
  const { HttpError } = await import('@docksite/utils/http');
  const { verifyAndPublish, reconcileProjectDns } =
    await import('@docksite/utils/project-publishing');
  const { githubPagesCertificateError } = await import('@docksite/utils/project-network');
  let attached = false,
    certificatePending = true;
  const pagesAddress = 'https://pages-owner.github.io/pages-tool/';
  const fake = fakeGitHub({
    reply: (path, data, status) =>
      new globalThis.Response(
        JSON.stringify(
          path.endsWith('/pages')
            ? {
                html_url: attached
                  ? 'https://pages-review.' + config.PROJECT_DOMAIN_SUFFIX + '/'
                  : pagesAddress,
                cname: attached ? 'pages-review.' + config.PROJECT_DOMAIN_SUFFIX : null,
              }
            : data,
        ),
        { status: path.endsWith('/pages') ? 200 : status },
      ),
  });
  const fixture = {
    ...services,
    github: githubModule.createGitHubClient({ request: fake.request, token: '' }),
    pagesChecks: {
      async verifyOrigin(project) {
        assert.equal(project.approved_tool_url, pagesAddress);
      },
      async verifyBinding() {
        if (!attached) throw new HttpError(409, 'Exact Pages binding required.');
      },
      async verifyHttps() {
        if (certificatePending) throw new HttpError(422, githubPagesCertificateError);
      },
    },
  };
  const submission = await workflow.submitRepository(
    { ...repoBody, name: 'Pages review', repo_url: 'https://github.com/pages-owner/pages-tool' },
    { id: actor },
    fixture,
  );
  const id = submission.project.id;
  proof = submission.token;
  await workflow.verifyRepository(id, { id: actor }, fixture);
  await workflow.operatorReview(id, 'approve', { operator: 'pages-reviewer' }, '', fixture);
  projects.chooseProjectDomain(
    id,
    { id: actor },
    { type: 'subdomain', address: 'pages-review', mode: 'github-pages' },
  );
  await verifyAndPublish(id, { id: actor }, fixture);
  assert.equal(records.size, 0);
  await workflow.operatorReview(
    id,
    'viewed',
    { operator: 'pages-reviewer' },
    'Default Pages site viewed.',
    fixture,
  );
  await workflow.operatorReview(id, 'activate', { operator: 'pages-reviewer' }, '', fixture);
  assert.equal(records.size, 0);
  assert.equal(reviews.repoReview(id).state, 'awaiting_final_check');
  attached = true;
  sha = 'c'.repeat(40);
  const selected = projects.domainFor(id);
  await assert.rejects(
    workflow.operatorReview(id, 'activate', { operator: 'pages-reviewer' }, '', fixture),
    { status: 409 },
  );
  await workflow.resyncRepository(
    id,
    { id: actor },
    { ...repoBody, name: 'Pages review', repo_url: 'https://github.com/pages-owner/pages-tool' },
    fixture,
  );
  assert.equal(projects.domainFor(id).ownership_value, selected.ownership_value);
  assert.equal(projects.projectById(id).state, 'domain_chosen');
  await workflow.operatorReview(id, 'approve', { operator: 'pages-reviewer' }, '', fixture);
  assert.equal(reviews.repoReview(id).approved_commit, sha);
  assert.equal(records.size, 0);
  await assert.rejects(
    workflow.operatorReview(id, 'activate', { operator: 'pages-reviewer' }, '', fixture),
    { status: 409 },
  );
  await workflow.operatorReview(
    id,
    'viewed',
    { operator: 'pages-reviewer' },
    'Reviewed the new Pages settings commit.',
    fixture,
  );
  db.prepare('UPDATE project_domains SET retry_at=NULL WHERE project_id=?').run(id);
  await workflow.operatorReview(id, 'activate', { operator: 'pages-reviewer' }, '', fixture);
  assert.equal(records.size, 1);
  assert.equal(reviews.repoReview(id).state, 'awaiting_final_check');
  assert.equal(projects.domainFor(id).check_error, githubPagesCertificateError);
  assert.equal(reviews.repoReview(id).derived_url, pagesAddress);
  certificatePending = false;
  db.prepare('UPDATE project_domains SET retry_at=NULL WHERE project_id=?').run(id);
  await reconcileProjectDns(id, fixture.provider, fixture.pagesChecks);
  assert.equal(reviews.repoReview(id).state, 'live');
  await workflow.operatorReview(
    id,
    'remove',
    { operator: 'pages-reviewer' },
    'Test cleanup.',
    fixture,
  );
  assert.equal(records.size, 0);
  sha = 'a'.repeat(40);
});

test('open-submission caps and separate account and IP submission limits apply before GitHub work', async () => {
  for (let number = 0; number < config.PROJECT_LIMIT; number++)
    await workflow.submitRepository(
      {
        ...repoBody,
        name: 'Limit fixture ' + number,
        repo_url: 'https://github.com/limit-owner/repo-' + number,
      },
      { id: other },
      services,
    );
  await assert.rejects(
    workflow.submitRepository(
      { ...repoBody, repo_url: 'https://github.com/limit-owner/over-cap' },
      { id: other },
      services,
    ),
    { status: 409 },
  );
  const developer = new Client(platform);
  const outsider = new Client(platform);
  await developer.post('/login', { email: 'volunteer@example.com', password });
  await outsider.post('/login', { email: 'other-volunteer@example.com', password });
  let limited = false;
  for (let number = 0; number < 6; number++) {
    const response = await developer.post(
      '/projects/submit',
      { ...repoBody, repo_url: 'https://evil.example/a/b' },
      '/projects/submit',
    );
    if (response.status === 429) {
      limited = true;
      break;
    }
    assert.equal(response.status, 422);
  }
  assert(limited);
  let ipLimited = false;
  for (let number = 0; number < 9; number++) {
    const response = await outsider.post(
      '/projects/submit',
      { ...repoBody, repo_url: 'https://evil.example/a/b' },
      '/projects/submit',
    );
    if (response.status === 429) {
      ipLimited = true;
      break;
    }
    assert.equal(response.status, 422);
  }
  assert(ipLimited);
});
