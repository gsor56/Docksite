import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdir, symlink } from 'node:fs/promises';
import { once } from 'node:events';
import { request } from 'node:http';
import { join } from 'node:path';
import bcrypt from 'bcrypt';
import { prepareEnvironment } from './helpers.js';

test('a hosted HTTPS demo keeps data separate and uses mock DNS even when deployment credentials exist', async () => {
  const environment = await prepareEnvironment();
  try {
    const live = join(environment.directory, 'live');
    await mkdir(live);
    const alias = join(environment.directory, 'alias');
    await symlink(live, alias, process.platform === 'win32' ? 'junction' : 'dir');
    const env = {
      ...process.env,
      NODE_ENV: 'production',
      URL_SCHEME: 'https',
      URL_MODE: 'subdomain',
      PROJECTS_DEMO: 'true',
      DATABASE_PATH: join(live, 'database.sqlite'),
      UPLOAD_DIR: join(live, 'uploads'),
      CLOUDFLARE_DNS_ZONE_ID: randomBytes(16).toString('hex'),
      CLOUDFLARE_DNS_TOKEN: randomBytes(32).toString('hex'),
      SMTP_HOST: 'mail.example.com',
      SMTP_PASSWORD: randomBytes(20).toString('hex'),
    };
    const inspect = (script, settings) =>
      spawnSync(process.execPath, ['--input-type=module', '-e', script], {
        env: { ...env, ...settings },
        encoding: 'utf8',
        windowsHide: true,
        timeout: 15000,
      });
    const isolated = inspect(
      `
      import assert from 'node:assert/strict';
      import { join } from 'node:path';
      import { config } from '@docksite/config';
      import { createDnsProvider } from '@docksite/utils/dns-provider';
      assert.equal(config.PROJECTS_ENABLED, true);
      assert.equal(config.URL_MODE, 'path');
      assert.equal(config.DATABASE_PATH, join(process.env.PROJECTS_DEMO_DATA_DIR, 'database.sqlite'));
      assert.equal(config.UPLOAD_DIR, join(process.env.PROJECTS_DEMO_DATA_DIR, 'uploads'));
      assert.equal(config.CLOUDFLARE_DNS_TOKEN, '');
      assert.equal(config.SMTP_PASSWORD, '');
      assert.equal(await createDnsProvider().ensure({ id: 1, hostname: 'demo.example.com' }), 'mock-1');
    `,
      { PROJECTS_DEMO_DATA_DIR: join(environment.directory, 'isolated') },
    );
    assert.equal(isolated.status, 0, 'The hosted demo configuration failed.');
    for (const directory of [environment.directory, live, alias, join(live, 'uploads', 'demo')]) {
      const overlap = inspect("import '@docksite/config';", { PROJECTS_DEMO_DATA_DIR: directory });
      assert.equal(overlap.status, 1);
      assert(overlap.stderr.includes('Use a separate directory for project demo data.'));
    }
  } finally {
    await environment.cleanup();
  }
});

test('HTTPS cookies are host-only on the platform, CMS and separate shortener host', async () => {
  const environment = await prepareEnvironment();
  Object.assign(process.env, {
    NODE_ENV: 'production',
    BASE_DOMAIN: 'docksite.example',
    URL_SCHEME: 'https',
    URL_MODE: 'subdomain',
    TRUST_PROXY: '1',
  });
  const { db, migrate } = await import('@docksite/db');
  const { insertUser } = await import('@docksite/db/repositories/users');
  const { saveTool } = await import('@docksite/db/repositories/tools');
  let server;
  try {
    migrate();
    const passwordHash = await bcrypt.hash(randomBytes(18).toString('hex'), 4);
    const owner = insertUser({
      username: 'demo-owner',
      email: 'owner@example.com',
      passwordHash,
      role: 'owner',
    });
    saveTool(
      {
        slug: 'url-shortener',
        subdomain: 'link',
        name: 'URL Shortener',
        tagline: 'Shorten a link',
        description: 'A disposable built-in tool listing.',
        module_key: 'link-shortener',
        status: 'published',
        category_id: null,
        icon: 'link',
        tags: [],
      },
      owner,
    );
    const { createPlatformApp } = await import('../apps/platform/app.js');
    server = createPlatformApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    for (const host of ['docksite.example', 'cms.docksite.example', 'link.docksite.example']) {
      const response = await new Promise((resolve, reject) => {
        const call = request(
          {
            hostname: '127.0.0.1',
            port: server.address().port,
            path: '/login',
            headers: { host, 'x-forwarded-proto': 'https' },
          },
          (result) => {
            result.resume();
            result.once('end', () => resolve(result));
          },
        );
        call.once('error', reject);
        call.end();
      });
      assert.equal(response.statusCode, 200);
      const cookie = response.headers['set-cookie']?.[0];
      assert(cookie, 'The app did not issue a session cookie.');
      const properties = cookie.slice(cookie.indexOf(';'));
      assert.doesNotMatch(properties, /\bDomain=/i);
      for (const attribute of [/; HttpOnly\b/i, /; Secure\b/i, /; SameSite=Lax\b/i])
        assert.match(properties, attribute);
      assert.equal(response.headers['x-content-type-options'], 'nosniff');
      assert.match(response.headers['content-security-policy'], /frame-ancestors 'none'/);
      assert.match(response.headers['strict-transport-security'], /\bmax-age=/);
    }
  } finally {
    if (server) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
    db.close();
    await environment.cleanup();
  }
});
