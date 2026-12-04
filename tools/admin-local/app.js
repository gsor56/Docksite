import express from 'express';
import session from 'express-session';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { csrf } from '@docksite/auth/csrf';
import { operatorPattern, projectStates } from '@docksite/utils/admin-protocol';
import { HttpError } from '@docksite/utils/http';
import { idSchema, loginSchema, parse } from '@docksite/utils/validation';

const ttl = 10 * 60 * 1000;
const cookieName = 'docksite.admin.local.sid';
const password = loginSchema.shape.password;
const login = z.object({
  username: z.string().regex(operatorPattern),
  password,
  code: z.string().regex(/^\d{6}$/),
});
const actions = z.enum([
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
]);
const page = z.coerce.number().int().min(1).max(100000).default(1);
const formatTime = (value) =>
  value ? new Date(value).toISOString().slice(0, 16).replace('T', ' ') : '';
const limit = (maximum, skip) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: maximum,
    skip,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) =>
      res.status(429).render('error', { title: 'Too many attempts', message: 'Try again later.' }),
  });

export function createLocalAdminApp({ operators, api, port }) {
  const app = express();
  const origin = '127.0.0.1:' + port;
  app.disable('x-powered-by');
  app.set('view engine', 'ejs');
  app.set('views', fileURLToPath(new URL('./views/', import.meta.url)));
  Object.assign(app.locals, {
    formatTime,
    stateName: (state) => state.replaceAll('_', ' '),
    projectStates,
  });
  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Referrer-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'X-Robots-Tag': 'noindex',
    });
    if (req.get('host') !== origin)
      return res.status(421).send('Use the loopback address shown at startup.');
    Object.assign(res.locals, { appOrigin: 'http://' + origin, operator: null });
    next();
  });
  app.use(
    '/assets/brand',
    express.static(fileURLToPath(new URL('../../packages/ui/assets/', import.meta.url))),
  );
  app.use(
    '/assets',
    express.static(fileURLToPath(new URL('../../packages/ui/public/', import.meta.url))),
  );
  app.use('/assets', express.static(fileURLToPath(new URL('./public/', import.meta.url))));
  app.use(express.urlencoded({ extended: false, limit: '8kb', parameterLimit: 12 }));
  app.use(
    session({
      name: cookieName,
      secret: randomBytes(32).toString('hex'),
      resave: false,
      saveUninitialized: false,
      cookie: { httpOnly: true, sameSite: 'strict', maxAge: ttl, path: '/' },
    }),
  );
  app.use(csrf('admin'));

  app.get('/login', (req, res) => res.render('login', { title: 'Operator sign-in' }));
  app.post('/login', limit(8), async (req, res) => {
    const { username, password: supplied, code } = parse(login, req.body);
    if (!(await operators.authenticate(username, supplied, code)))
      throw new HttpError(401, 'The credentials or one-time code were not accepted.');
    await new Promise((resolve, reject) =>
      req.session.regenerate((error) => (error ? reject(error) : resolve())),
    );
    req.session.operator = username;
    req.session.until = Date.now() + ttl;
    res.redirect(303, '/');
  });

  app.use((req, res, next) => {
    if (!req.session.operator || !(req.session.until > Date.now()))
      return res.redirect(303, '/login');
    res.locals.operator = req.session.operator;
    next();
  });
  app.post('/logout', async (req, res) => {
    await new Promise((resolve, reject) =>
      req.session.destroy((error) => (error ? reject(error) : resolve())),
    );
    res.clearCookie(cookieName, { path: '/' });
    res.redirect(303, '/login');
  });

  app.get('/', async (req, res) => {
    const [totals, review] = await Promise.all([
      api(req.session.operator, '/dashboard'),
      api(req.session.operator, '/projects?review=1'),
    ]);
    res.render('dashboard', { title: 'Admin dashboard', totals, projects: review.projects });
  });
  app.get('/publishing', async (req, res) => {
    const publishing = await api(req.session.operator, '/publishing');
    res.render('publishing', { title: 'Managed publishing', ...publishing });
  });
  app.post('/publishing/pause', async (req, res) => {
    await api(req.session.operator, '/publishing/pause', {});
    res.redirect(303, '/publishing');
  });
  app.get('/projects', async (req, res) => {
    const filters = parse(
      z.object({
        search: z.string().trim().max(100).default(''),
        state: z.union([z.literal(''), z.enum(projectStates)]).default(''),
        review: z.enum(['0', '1']).default('0'),
        page,
      }),
      req.query,
    );
    const data = await api(req.session.operator, '/projects?' + new URLSearchParams(filters));
    const pageHref = (number) =>
      '/projects?' + new URLSearchParams({ ...filters, page: String(number) });
    res.render('projects', { title: 'Projects', ...data, filters, pageHref });
  });
  app.get('/projects/:id', async (req, res) => {
    const id = parse(idSchema, req.params.id);
    const project = await api(req.session.operator, '/projects/' + id);
    const audit = await api(req.session.operator, '/audit-log?project_id=' + id);
    res.render('project', { title: project.name, project, audit });
  });
  const destructiveLimit = limit(6);
  async function requirePassword(req) {
    if (
      !(await operators.confirmPassword(
        req.session.operator,
        parse(password, req.body.current_password),
      ))
    )
      throw new HttpError(401, 'Enter your operator password to continue.');
  }
  app.post(
    '/projects/:id/:action',
    limit(12, (req) => !['remove', 'decline', 'reject', 'suspend'].includes(req.params.action)),
    async (req, res) => {
      const id = parse(idSchema, req.params.id);
      const action = parse(actions, req.params.action);
      const destructive = ['remove', 'decline', 'reject', 'suspend'].includes(action);
      const project = destructive ? await api(req.session.operator, '/projects/' + id) : null;
      if (destructive && project?.review) {
        const supplied = parse(password, req.body.current_password);
        const code = parse(z.string().regex(/^\d{6}$/), req.body.code);
        if (!(await operators.authenticate(req.session.operator, supplied, code)))
          throw new HttpError(401, 'Enter your password and a fresh one-time code.');
      } else if (action === 'remove') await requirePassword(req);
      const reason = parse(z.string().trim().max(500).default(''), req.body.reason);
      await api(req.session.operator, '/projects/' + id + '/' + action, { reason });
      res.redirect(303, '/projects/' + id);
    },
  );
  app.get('/users', async (req, res) => {
    const number = parse(page, req.query.page);
    const data = await api(req.session.operator, '/users?page=' + number);
    res.render('users', {
      title: 'Users',
      ...data,
      pageHref: (nextPage) => '/users?page=' + nextPage,
    });
  });
  app.post('/users/:id/disable', destructiveLimit, async (req, res) => {
    await requirePassword(req);
    const id = parse(idSchema, req.params.id);
    await api(req.session.operator, '/users/' + id + '/disable', {});
    res.redirect(303, '/users');
  });
  app.get('/audit', async (req, res) => {
    const before = parse(idSchema.optional(), req.query.before);
    const audit = await api(
      req.session.operator,
      '/audit-log' + (before ? '?before=' + before : ''),
    );
    res.render('audit', { title: 'Audit log', audit });
  });
  app.use((req, res) =>
    res.status(404).render('error', { title: 'Page not found', message: 'Check the address.' }),
  );
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(error.status ?? 500).render('error', {
      title: 'Request could not be completed',
      message:
        error instanceof HttpError
          ? error.message
          : 'The local panel could not complete the request.',
    });
  });
  return app;
}
