import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcrypt';

const width = 1440;
const height = 900;
const portBase = Number(process.env.SCREENSHOT_PORT) || 3000;
const email = 'demo-owner@example.com';
const password = randomBytes(24).toString('base64url');
const secrets = {
  SESSION_SECRET: randomBytes(32).toString('hex'),
  CMS_SESSION_SECRET: randomBytes(32).toString('hex'),
  ANALYTICS_HASH_SECRET: randomBytes(32).toString('hex'),
};

function listen(app, port) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1');
    server.once('error', reject);
    server.once('listening', () => {
      server.off('error', reject);
      resolve(server);
    });
  });
}

async function start(app, preferredPort) {
  try {
    return await listen(app, preferredPort);
  } catch (error) {
    if (!['EADDRINUSE', 'EACCES'].includes(error.code)) throw error;
    return listen(app, 0);
  }
}

async function visit(page, url) {
  const response = await page.goto(url, { waitUntil: 'networkidle' });
  assert.equal(response?.status(), 200, 'Could not open ' + url);
  assert.equal(page.url(), url);
}

async function login(page, origin) {
  await visit(page, origin + '/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await Promise.all([
    page.waitForURL(origin + '/dashboard'),
    page.getByRole('button', { name: 'Login', exact: true }).click(),
  ]);
  await page.waitForLoadState('networkidle');
}

async function addCategories(page, origin) {
  const categories = [
    ['links', 'Links'],
    ['writing', 'Writing'],
    ['images', 'Images'],
    ['developer-tools', 'Developer tools'],
  ];
  const url = origin + '/categories';
  await visit(page, url);
  const form = page.locator('form[action="/categories"]');
  for (const [slug, name] of categories) {
    await form.getByLabel('Name').fill(name);
    await form.getByLabel('Slug').fill(slug);
    const [response] = await Promise.all([
      page.waitForResponse(
        (response) => response.url() === url && response.request().method() === 'POST',
      ),
      form.getByRole('button', { name: 'Create category' }).click(),
    ]);
    assert.equal(response.status(), 302, 'Could not create the ' + name + ' category');
    await page.waitForLoadState('networkidle');
  }
}

async function seedTools(owner) {
  const { saveTool } = await import('@docksite/db/repositories/tools');
  const { findCategory } = await import('@docksite/db/repositories/taxonomy');
  const shortener = saveTool(
    {
      slug: 'url-shortener',
      name: 'URL Shortener',
      tagline: 'Create short links and track their clicks.',
      description: 'Create a short link with an optional alias, expiry date or password.',
      category_id: findCategory('links').id,
      subdomain: 'link',
      module_key: 'link-shortener',
      status: 'published',
      featured: true,
      icon: 'link',
      tags: [],
    },
    owner,
  );
  for (const [slug, name, tagline, category, icon] of [
    [
      'markdown-preview',
      'Markdown Preview',
      'Read a formatted preview while you write Markdown.',
      'writing',
      'code',
    ],
    [
      'image-resizer',
      'Image Resizer',
      'Resize an image to a specific width and height.',
      'images',
      'box',
    ],
    [
      'json-formatter',
      'JSON Formatter',
      'Format JSON so nested objects are easier to read.',
      'developer-tools',
      'code',
    ],
  ]) {
    saveTool(
      {
        slug,
        name,
        tagline,
        description: 'Demo listing. ' + tagline,
        category_id: findCategory(category).id,
        subdomain: slug,
        module_key: null,
        status: 'published',
        featured: false,
        icon,
        tags: [],
        external_url: 'https://example.com/tools/' + slug,
      },
      owner,
    );
  }
  return shortener;
}

async function seedLinks(origin, ownerId, toolId) {
  const { insertLink } = await import('@docksite/db/repositories/short-links');
  for (const [code, clicks] of [
    ['launch-notes', 4],
    ['team-handbook', 3],
    ['design-guide', 2],
    ['release-checklist', 1],
  ]) {
    const destination = 'https://example.com/' + code;
    insertLink(
      {
        code,
        destination_url: destination,
        password_hash: null,
        expires_at: null,
        click_limit: null,
        is_active: true,
      },
      ownerId,
      toolId,
    );
    for (let click = 0; click < clicks; click++) {
      const response = await globalThis.fetch(origin + '/' + code, { redirect: 'manual' });
      assert.equal(response.status, 302);
      assert.equal(response.headers.get('location'), destination);
      await response.body?.cancel();
    }
  }
}

async function capture(page, captureHeight = height) {
  await page.evaluate(() => globalThis.document.fonts.ready.then(() => true));
  await page.mouse.move(0, 0);
  const png = await page.screenshot({
    type: 'png',
    caret: 'hide',
    animations: 'disabled',
    scale: 'device',
    fullPage: captureHeight > height,
    clip: { x: 0, y: 0, width, height: captureHeight },
  });
  assert.equal(png.readUInt32BE(16), width * 2);
  assert.equal(png.readUInt32BE(20), captureHeight * 2);
  return { png, height: captureHeight };
}

async function webp(encoder, image, scale) {
  const encoded = await encoder.evaluate(
    async ({ data, width, height }) => {
      const png = Uint8Array.from(globalThis.atob(data), (character) => character.charCodeAt(0));
      const bitmap = await globalThis.createImageBitmap(
        new globalThis.Blob([png], { type: 'image/png' }),
      );
      const canvas = new globalThis.OffscreenCanvas(width, height);
      const context = canvas.getContext('2d');
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, width, height);
      bitmap.close();
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },
    { data: image.png.toString('base64'), width: width * scale, height: image.height * scale },
  );
  const bytes = Buffer.from(encoded);
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
  return bytes;
}

async function run() {
  const root = fileURLToPath(new globalThis.URL('../', import.meta.url));
  const scratch = join(root, 'storage', 'screenshot-tmp');
  await mkdir(scratch, { recursive: true });
  const scratchPath = await realpath(scratch);
  const temp = await mkdtemp(join(scratchPath, 'run-'));
  const databasePath = join(temp, 'demo.sqlite');
  const uploadPath = join(temp, 'uploads');
  const servers = [];
  let browser;
  let db;
  let shutdownError;

  try {
    Object.assign(process.env, secrets, {
      NODE_ENV: 'test',
      BASE_DOMAIN: 'localhost',
      URL_SCHEME: 'http',
      URL_MODE: 'path',
      PORT: String(portBase),
      CMS_PORT: String(portBase + 1),
      LINK_PORT: String(portBase + 2),
      SERVER_PORT: '',
      DATABASE_PATH: databasePath,
      UPLOAD_DIR: uploadPath,
      TRUST_PROXY: '0',
      INITIAL_PLATFORM_NAME: 'Docksite',
      CONTACT_EMAIL: '',
      REVIEW_EMAIL: '',
      REPOSITORY_URL: 'https://github.com/gsor56/Docksite',
      OWNER_USERNAME: '',
      OWNER_EMAIL: '',
      OWNER_PASSWORD: '',
      SETUP_TOKEN: '',
      SMTP_HOST: '',
      SMTP_USER: '',
      SMTP_PASSWORD: '',
      SMTP_FROM: '',
      DEBUG: '',
      PWDEBUG: '',
    });
    await mkdir(uploadPath);
    const { config } = await import('@docksite/config');
    assert.equal(config.DATABASE_PATH, databasePath);
    assert.equal(config.UPLOAD_DIR, uploadPath);
    const database = await import('@docksite/db');
    db = database.db;
    database.migrate();
    const { insertUser } = await import('@docksite/db/repositories/users');
    const owner = insertUser({
      username: 'demo-owner',
      email,
      passwordHash: await bcrypt.hash(password, 12),
      role: 'owner',
    });
    const { createPlatformApp } = await import('../apps/platform/app.js');
    const { createCmsApp } = await import('../apps/cms/app.js');
    const { createLinkApp } = await import('../apps/tools/link-shortener/app.js');
    for (const [key, createApp] of [
      ['PORT', createPlatformApp],
      ['CMS_PORT', createCmsApp],
      ['LINK_PORT', createLinkApp],
    ]) {
      const server = await start(createApp(), config[key]);
      servers.push(server);
      config[key] = server.address().port;
    }

    const platform = 'http://localhost:' + config.PORT;
    const cms = 'http://localhost:' + config.CMS_PORT;
    const shortener = 'http://localhost:' + config.LINK_PORT;
    const { chromium } = await import('playwright');
    browser = await chromium.launch();
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 2,
      colorScheme: 'light',
      reducedMotion: 'reduce',
    });
    const cmsPage = await context.newPage();
    await login(cmsPage, cms);
    await addCategories(cmsPage, cms);
    const toolId = await seedTools(owner);
    await seedLinks(shortener, owner.id, toolId);

    const images = new Map();
    const publicPage = await context.newPage();
    await visit(publicPage, platform + '/tools');
    assert.equal(await publicPage.locator('#tool-results .tool-card').count(), 4);
    images.set('directory', await capture(publicPage, 1000));

    await visit(publicPage, platform + '/tools?category=developer-tools');
    assert.equal(await publicPage.locator('#tool-results .tool-card').count(), 1);
    images.set('directory-filtered', await capture(publicPage));

    await visit(cmsPage, cms + '/dashboard');
    assert.equal((await cmsPage.locator('a[href="/tools"] .record-count').innerText()).trim(), '4');
    images.set('cms-overview', await capture(cmsPage));

    await visit(cmsPage, cms + '/tools');
    assert.equal(await cmsPage.locator('.table tbody tr').count(), 4);
    images.set('cms-tools', await capture(cmsPage));

    const linksPage = await context.newPage();
    await login(linksPage, shortener);
    const links = linksPage.locator('.table tbody tr');
    assert.equal(await links.count(), 4);
    assert.equal(
      await links.filter({ hasText: 'launch-notes' }).locator('td').nth(2).innerText(),
      '4',
    );
    images.set('shortener', await capture(linksPage, 936));

    const output = join(root, 'apps', 'platform', 'public', 'img', 'shots');
    const encoder = await context.newPage();
    const files = new Map();
    for (const [name, image] of images) {
      files.set(name + '.webp', await webp(encoder, image, 1));
      files.set(name + '@2x.webp', await webp(encoder, image, 2));
    }
    await mkdir(output, { recursive: true });
    for (const [name, bytes] of files) await writeFile(join(output, name), bytes);
  } finally {
    const shutdown = await Promise.allSettled([
      browser?.close(),
      ...servers.map(
        (server) =>
          new Promise((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
            server.closeAllConnections();
          }),
      ),
    ]);
    try {
      db?.close();
    } finally {
      const path = await realpath(temp);
      assert.equal(dirname(path), scratchPath);
      assert(basename(path).startsWith('run-'));
      await rm(path, { recursive: true });
    }
    shutdownError = shutdown.find((result) => result.status === 'rejected')?.reason;
  }
  if (shutdownError) throw shutdownError;
}

try {
  await run();
  console.log('Saved five screenshots in apps/platform/public/img/shots (1x and 2x).');
} catch (error) {
  let message = String(error.stack || error);
  for (const value of [password, ...Object.values(secrets)])
    message = message.replaceAll(value, '[redacted]');
  console.error(message);
  process.exitCode = 1;
}
