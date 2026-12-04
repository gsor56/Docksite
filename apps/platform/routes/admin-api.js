import express from 'express';
import { rateLimit } from 'express-rate-limit';
import ipaddr from 'ipaddr.js';
import { z } from 'zod';
import { config } from '@docksite/config';
import {
  adminAudit,
  adminDashboard,
  adminProject,
  adminProjects,
  adminRequests,
  adminUsers,
  consumeAdminNonce,
  withAdminAudit,
} from '@docksite/db/repositories/admin';
import {
  audit,
  approveProject,
  managedDnsRecords,
  publishingPaused,
  reviewProject,
  setPublishingPaused,
} from '@docksite/db/repositories/projects';
import { updateAccountAccess } from '@docksite/db/repositories/accounts';
import { findUser } from '@docksite/db/repositories/users';
import { projectStates, verifyAdminRequest } from '@docksite/utils/admin-protocol';
import { HttpError } from '@docksite/utils/http';
import { restoreProject } from '@docksite/utils/project-publishing';
import { operatorReview } from '@docksite/utils/volunteer-review';
import { repoReview, blockRepository } from '@docksite/db/repositories/repo-reviews';
import { idSchema, parse } from '@docksite/utils/validation';

const pageSchema = z.coerce.number().int().min(1).max(100000).default(1);
const projectQuery = z.strictObject({
  search: z.string().trim().max(100).default(''),
  state: z.union([z.literal(''), z.enum(projectStates)]).default(''),
  review: z
    .enum(['0', '1'])
    .default('0')
    .transform((value) => value === '1'),
  page: pageSchema,
});
const actionStates = { reject: 'rejected', suspend: 'suspended', remove: 'archived' };

function allowlist(value) {
  const entries = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  try {
    return entries.map((entry) => {
      if (entry.includes('/')) return ipaddr.parseCIDR(entry);
      const address = ipaddr.process(entry);
      return [address, address.kind() === 'ipv4' ? 32 : 128];
    });
  } catch {
    throw new Error('ADMIN_API_IP_ALLOWLIST requires valid IP addresses or CIDR ranges.');
  }
}

export function createAdminApi({ loopback = false } = {}) {
  const router = express.Router();
  const permitted = allowlist(config.ADMIN_API_IP_ALLOWLIST);

  router.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    const host = req
      .get('host')
      ?.replace(/:\d{1,5}$/, '')
      .toLowerCase();
    if (
      (!loopback && host !== config.BASE_DOMAIN && host !== 'www.' + config.BASE_DOMAIN) ||
      (loopback && host !== '127.0.0.1') ||
      (req.get('sec-fetch-site') && req.get('sec-fetch-site') !== 'none')
    )
      return res.status(404).json({ error: 'Not found.' });
    if (permitted.length) {
      const address = req.ip && ipaddr.isValid(req.ip) ? ipaddr.process(req.ip) : null;
      if (
        !address ||
        !permitted.some(
          ([network, length]) =>
            address.kind() === network.kind() && address.match(network, length),
        )
      )
        return res.status(404).json({ error: 'Not found.' });
    }
    next();
  });

  router.use(
    rateLimit({
      windowMs: 60000,
      limit: 40,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (req, res) => res.status(429).json({ error: 'Admin request limit reached.' }),
    }),
  );
  router.use(express.raw({ type: () => true, limit: '16kb', inflate: false }));
  router.use((req, res, next) => {
    if (!['GET', 'POST'].includes(req.method))
      return res.status(405).set('Allow', 'GET, POST').json({ error: 'Method unavailable.' });
    const body = req.body ?? Buffer.alloc(0);
    const signed =
      !req.get('cookie') &&
      verifyAdminRequest(config.ADMIN_API_SECRET, req.method, req.originalUrl, req.headers, body);
    if (!signed || !consumeAdminNonce(signed))
      return res.status(401).json({ error: 'Invalid or expired admin signature.' });
    req.adminActor = { operator: signed.operator };
    if (req.method === 'POST') {
      if (!req.is('application/json')) throw new HttpError(415, 'JSON is required.');
      try {
        req.body = JSON.parse(body.toString('utf8'));
      } catch {
        throw new HttpError(400, 'Invalid JSON body.');
      }
    } else if (body.length) throw new HttpError(400, 'Unexpected request body.');
    next();
  });

  router.get('/dashboard', (req, res) =>
    res.json({
      ...withAdminAudit(req.adminActor, 'dashboard_viewed', 'admin', null, adminDashboard),
      demo: config.PROJECTS_DEMO,
    }),
  );
  router.get('/requests', (req, res) => {
    const { page } = parse(z.strictObject({ page: pageSchema }), req.query);
    res.json(
      withAdminAudit(req.adminActor, 'requests_viewed', 'admin', null, () => adminRequests(page)),
    );
  });
  router.get('/publishing', (req, res) =>
    res.json(
      withAdminAudit(req.adminActor, 'publishing_viewed', 'admin', null, () => ({
        paused: publishingPaused(),
        records: managedDnsRecords(),
      })),
    ),
  );
  router.post('/publishing/:action', (req, res) => {
    parse(z.strictObject({}), req.body);
    const action = parse(z.enum(['pause', 'resume']), req.params.action);
    res.json(setPublishingPaused(req.adminActor, action === 'pause'));
  });
  router.get('/projects', (req, res) => {
    const options = parse(projectQuery, req.query);
    res.json(
      withAdminAudit(req.adminActor, 'projects_listed', 'admin', null, () =>
        adminProjects(options),
      ),
    );
  });
  router.get('/projects/:id', (req, res) => {
    const id = parse(idSchema, req.params.id);
    res.json(
      withAdminAudit(req.adminActor, 'project_viewed', 'project', id, () => adminProject(id)),
    );
  });
  router.post('/projects/:id/:action', async (req, res) => {
    const id = parse(idSchema, req.params.id);
    const action = parse(
      z.enum([
        'approve',
        'reject',
        'suspend',
        'restore',
        'remove',
        'decline',
        'request-changes',
        'checks',
        'review',
        'viewed',
        'activate',
      ]),
      req.params.action,
    );
    const { reason } = parse(
      z.strictObject({ reason: z.string().trim().max(500).default('') }),
      req.body,
    );
    if (action === 'reject' && !reason) throw new HttpError(422, 'Enter a rejection reason.');
    if (repoReview(id)) {
      const review = await operatorReview(
        id,
        action,
        req.adminActor,
        reason,
        req.app.locals.repoReviewServices,
      );
      audit(req.adminActor, 'admin.' + action, 'project', id);
      return res.json({ id, state: review.state });
    }
    if (!['approve', 'reject', 'suspend', 'restore', 'remove'].includes(action))
      throw new HttpError(409, 'This action requires a repository review submission.');
    const project = withAdminAudit(req.adminActor, action, 'project', id, () => {
      if (action === 'approve') return approveProject(id, req.adminActor);
      if (action === 'restore') return restoreProject(id, req.adminActor);
      return reviewProject(id, req.adminActor, actionStates[action], reason);
    });
    res.json({ id, state: project.state });
  });
  router.post('/repository-blocklist', (req, res) => {
    const { entry, reason, remove } = parse(
      z.strictObject({
        entry: z.string().max(150),
        reason: z.string().trim().min(1).max(500),
        remove: z.boolean().default(false),
      }),
      req.body,
    );
    blockRepository(entry, reason, req.adminActor, remove);
    res.json({ saved: true });
  });
  router.get('/users', (req, res) => {
    const { page } = parse(z.strictObject({ page: pageSchema }), req.query);
    res.json(withAdminAudit(req.adminActor, 'users_listed', 'admin', null, () => adminUsers(page)));
  });
  router.post('/users/:id/disable', (req, res) => {
    const id = parse(idSchema, req.params.id);
    parse(z.strictObject({}), req.body);
    withAdminAudit(req.adminActor, 'user_disabled', 'user', id, () => {
      const user = findUser(id);
      if (!user) throw new HttpError(404, 'User not found.');
      updateAccountAccess(req.adminActor, id, user.role, false);
    });
    res.json({ id, disabled: true });
  });
  router.get('/audit-log', (req, res) => {
    const { project_id: id, before } = parse(
      z.strictObject({ project_id: idSchema.optional(), before: idSchema.optional() }),
      req.query,
    );
    res.json(
      withAdminAudit(req.adminActor, 'audit_viewed', 'admin', null, () =>
        adminAudit(id ?? null, before ?? null),
      ),
    );
  });
  router.use((req, res) => res.status(404).json({ error: 'Not found.' }));
  router.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status && error.status >= 400 && error.status < 500 ? error.status : 500;
    if (req.adminActor) {
      try {
        audit(req.adminActor, 'admin.request_failed', 'admin', null, { status });
      } catch {
        console.error('An admin API failure could not be recorded.');
      }
    }
    if (status >= 500) console.error('An admin API request could not be completed.');
    res.status(status).json({
      error:
        status < 500 && error instanceof HttpError
          ? error.message
          : 'Admin request could not be completed.',
    });
  });
  return router;
}

export function createAdminListener() {
  const app = express();
  app.disable('x-powered-by');
  app.use(config.ADMIN_API_PREFIX, createAdminApi({ loopback: true }));
  app.use((req, res) =>
    res.status(404).set('Cache-Control', 'no-store').json({ error: 'Not found.' }),
  );
  return app;
}
