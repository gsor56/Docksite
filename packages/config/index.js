import dotenv from 'dotenv';
import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { adminPrefixPattern, adminSecretPattern } from '../utils/admin-protocol.js';

export const rootPath = fileURLToPath(new URL('../../', import.meta.url));
const testFlags = {
  PROJECTS_ENABLED: process.env.PROJECTS_ENABLED,
  PROJECTS_DEMO: process.env.PROJECTS_DEMO,
  ADMIN_API_ENABLED: process.env.ADMIN_API_ENABLED,
  PROJECT_REPO_REVIEW_ENABLED: process.env.PROJECT_REPO_REVIEW_ENABLED,
};
dotenv.config({ path: resolve(rootPath, '.env'), quiet: true });

const integer = (fallback, maximum = 2147483647) =>
  z.coerce.number().int().min(1).max(maximum).default(fallback);
const flag = () =>
  z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true');
const projectHost = z
  .string()
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]{2,63}$/i);
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  BASE_DOMAIN: z
    .string()
    .regex(/^(?:localhost|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]+)$/i)
    .default('localhost'),
  LEGACY_PLATFORM_HOST: z
    .union([z.literal(''), projectHost])
    .default('')
    .transform((value) => value.toLowerCase()),
  URL_SCHEME: z.enum(['http', 'https']).default('http'),
  URL_MODE: z.enum(['path', 'subdomain']).default('path'),
  PORT: integer(3000, 65535),
  CMS_PORT: integer(3001, 65535),
  LINK_PORT: integer(3002, 65535),
  DATABASE_PATH: z.string().default('./storage/database.sqlite'),
  UPLOAD_DIR: z.string().default('./storage/uploads'),
  UPLOAD_MAX_BYTES: integer(5242880, 20971520),
  SESSION_SECRET: z.string().min(32),
  CMS_SESSION_SECRET: z.string().min(32),
  SESSION_TTL_SECONDS: integer(604800),
  TRUST_PROXY: z.coerce.number().int().min(0).max(1).default(0),
  INITIAL_PLATFORM_NAME: z.string().trim().min(1).max(80).default('Docksite'),
  OWNER_USERNAME: z.string().default(''),
  OWNER_EMAIL: z.string().default(''),
  REVIEW_EMAIL: z.union([z.literal(''), z.email()]).default(''),
  CONTACT_EMAIL: z.union([z.literal(''), z.email()]).default(''),
  REPOSITORY_URL: z
    .union([z.literal(''), z.url().refine((value) => value.startsWith('https://'))])
    .default(''),
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: integer(465, 65535),
  SMTP_SECURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  SMTP_USER: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),
  SMTP_FROM: z.union([z.literal(''), z.email()]).default(''),
  OWNER_PASSWORD: z.string().default(''),
  SETUP_TOKEN: z.string().default(''),
  ANALYTICS_HASH_SECRET: z.string().min(32),
  ANALYTICS_RETENTION_DAYS: integer(90),
  AUTH_RATE_WINDOW_SECONDS: integer(900),
  LOGIN_RATE_MAX: integer(10),
  REGISTER_RATE_MAX: integer(5),
  SUBMISSION_RATE_MAX: integer(10),
  LINK_CREATE_RATE_MAX: integer(30),
  PROJECTS_ENABLED: flag(),
  PROJECT_REPO_REVIEW_ENABLED: flag(),
  GITHUB_READ_TOKEN: z.string().default(''),
  GITHUB_REPO_MAX_KB: integer(102400, 1048576),
  PROJECTS_DEMO: flag(),
  PROJECTS_DEMO_DATA_DIR: z.string().min(1).default('./storage/projects-demo'),
  PROJECT_DOMAIN_SUFFIX: projectHost.default('ds.tech').transform((value) => value.toLowerCase()),
  PROJECT_DNS_MODE: z.enum(['redirect', 'github-pages']).default('redirect'),
  PROJECT_REDIRECT_INGRESS_READY: flag(),
  PROJECT_DNS_ALLOWED_HOSTNAME: z
    .union([z.literal(''), projectHost])
    .default('')
    .transform((value) => value.toLowerCase()),
  PROJECT_DNS_TARGET: z
    .union([z.literal(''), projectHost])
    .default('')
    .transform((value) => value.toLowerCase()),
  PROJECT_LIMIT: integer(5, 100),
  PROJECT_DNS_RECORD_LIMIT: integer(25, 1000),
  PROJECT_CHECK_INTERVAL_SECONDS: integer(300, 86400),
  CLOUDFLARE_DNS_ZONE_ID: z.union([z.literal(''), z.string().regex(/^[0-9a-f]{32}$/i)]).default(''),
  CLOUDFLARE_DNS_TOKEN: z.string().default(''),
  ADMIN_API_ENABLED: flag(),
  ADMIN_API_PREFIX: z.string().default(''),
  ADMIN_API_SECRET: z.string().default(''),
  ADMIN_API_PORT: z.coerce.number().int().min(0).max(65535).default(0),
  ADMIN_API_IP_ALLOWLIST: z.string().default(''),
});

const parsed = schema.safeParse({
  ...process.env,
  ...(process.env.NODE_ENV === 'test' ? testFlags : {}),
  PORT: process.env.SERVER_PORT || process.env.PORT || undefined,
});
if (!parsed.success) {
  throw new Error(
    `Invalid environment: ${parsed.error.issues.map((issue) => issue.path.join('.')).join(', ')}. See .env.example.`,
  );
}
export const config = parsed.data;
config.BASE_DOMAIN = config.BASE_DOMAIN.toLowerCase();
if (
  config.LEGACY_PLATFORM_HOST === config.BASE_DOMAIN ||
  config.LEGACY_PLATFORM_HOST.endsWith(`.${config.BASE_DOMAIN}`)
) {
  throw new Error('LEGACY_PLATFORM_HOST must be outside BASE_DOMAIN.');
}
config.DATABASE_PATH = resolve(rootPath, config.DATABASE_PATH);
config.UPLOAD_DIR = resolve(rootPath, config.UPLOAD_DIR);
if (config.NODE_ENV === 'production' && config.URL_SCHEME !== 'https') {
  throw new Error('Production requires URL_SCHEME=https.');
}
if (config.SESSION_SECRET === config.CMS_SESSION_SECRET) {
  throw new Error('Platform and CMS must have different session secrets.');
}

function storagePath(path) {
  let existing = path;
  while (!existsSync(existing)) {
    const parent = dirname(existing);
    if (parent === existing) return path;
    existing = parent;
  }
  return resolve(realpathSync(existing), relative(existing, path));
}

function contains(directory, path) {
  const part = relative(directory, path);
  return !isAbsolute(part) && part !== '..' && !part.startsWith('..' + sep);
}

if (config.PROJECTS_DEMO) {
  const directory = resolve(rootPath, config.PROJECTS_DEMO_DATA_DIR);
  const demoDatabase = resolve(directory, 'database.sqlite');
  const demoUploads = resolve(directory, 'uploads');
  const liveStorage = [config.DATABASE_PATH, config.UPLOAD_DIR].map(storagePath);
  const demoStorage = [directory, demoDatabase, demoUploads].map(storagePath);
  if (
    liveStorage.some((path) =>
      demoStorage.some((demo) => contains(demo, path) || contains(path, demo)),
    )
  )
    throw new Error('Use a separate directory for project demo data.');
  Object.assign(config, {
    PROJECTS_ENABLED: true,
    URL_MODE: 'path',
    PROJECT_DNS_MODE: 'redirect',
    PROJECT_DNS_ALLOWED_HOSTNAME: '',
    DATABASE_PATH: demoDatabase,
    UPLOAD_DIR: demoUploads,
    SMTP_HOST: '',
    SMTP_USER: '',
    SMTP_PASSWORD: '',
    SMTP_FROM: '',
    REVIEW_EMAIL: '',
    CONTACT_EMAIL: '',
    CLOUDFLARE_DNS_ZONE_ID: '',
    CLOUDFLARE_DNS_TOKEN: '',
  });
}
if (config.ADMIN_API_ENABLED) {
  if (!config.PROJECTS_ENABLED) throw new Error('The admin API requires managed projects.');
  if (
    !adminPrefixPattern.test(config.ADMIN_API_PREFIX) ||
    !adminSecretPattern.test(config.ADMIN_API_SECRET)
  )
    throw new Error('Set a random ADMIN_API_PREFIX and ADMIN_API_SECRET. See docs/ADMIN.md.');
  if (
    [config.SESSION_SECRET, config.CMS_SESSION_SECRET, config.ANALYTICS_HASH_SECRET].includes(
      config.ADMIN_API_SECRET,
    )
  )
    throw new Error('Use a separate admin API signing key.');
  if ([config.PORT, config.CMS_PORT, config.LINK_PORT].includes(config.ADMIN_API_PORT))
    throw new Error('ADMIN_API_PORT must be separate from the app ports.');
}
