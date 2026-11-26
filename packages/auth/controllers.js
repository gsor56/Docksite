import bcrypt from 'bcrypt';
import { z } from 'zod';
import { config } from '@docksite/config';
import { db } from '@docksite/db';
import { insertUser, loginUser, ownerExists } from '@docksite/db/repositories/users';
import { recordEvent } from '@docksite/db/repositories/analytics';
import { recordActivity } from '@docksite/db/repositories/activity';
import { parse, registerSchema, loginSchema } from '@docksite/utils/validation';
import { HttpError } from '@docksite/utils/http';
import { endUserSession, startUserSession } from './index.js';
import { isDirectLocalSetup } from './owner-setup.js';
import { canAccessCms } from './roles.js';

const dummyHash = await bcrypt.hash('invalid-credential-comparison', 12);
export function authControllers(scope) {
  return {
    loginPage: (req, res) =>
      res.render('auth/login', {
        title: scope === 'cms' && !ownerExists() ? 'Set up CMS' : 'Login',
        scope,
      }),
    registerPage: (req, res) => res.render('auth/register', { title: 'Create account', scope }),
    setupPage: (req, res) => {
      if (ownerExists() || !config.SETUP_TOKEN) throw new HttpError(404, 'Page not found.');
      const localSetup = isDirectLocalSetup(req);
      res.render('auth/setup', {
        title: 'Owner setup',
        localSetup,
        setupToken: localSetup ? config.SETUP_TOKEN : '',
      });
    },
    setup: async (req, res) => {
      if (ownerExists() || !config.SETUP_TOKEN) throw new HttpError(404, 'Page not found.');
      const token = parse(z.string().min(32).max(200), req.body.setup_token);
      const { timingSafeEqual } = await import('node:crypto');
      if (
        Buffer.byteLength(token) !== Buffer.byteLength(config.SETUP_TOKEN) ||
        !timingSafeEqual(Buffer.from(token), Buffer.from(config.SETUP_TOKEN))
      )
        throw new HttpError(403, 'Invalid setup token.');
      const data = parse(registerSchema, req.body);
      const passwordHash = await bcrypt.hash(data.password, 12);
      const user = db.transaction(() => {
        if (ownerExists()) throw new HttpError(409, 'An owner already exists.');
        const created = insertUser({ ...data, passwordHash, role: 'owner' });
        recordActivity(created.id, 'owner.setup', 'user', created.id);
        return created;
      })();
      await startUserSession(req, user);
      res.redirect(`${res.locals.basePath}/dashboard`);
    },
    register: async (req, res) => {
      if (!ownerExists())
        throw new HttpError(
          403,
          'The platform owner must complete setup before registration opens.',
        );
      const data = parse(registerSchema, req.body);
      const passwordHash = await bcrypt.hash(data.password, 12);
      const user = db.transaction(() => {
        const created = insertUser({
          ...data,
          passwordHash,
          role: data.account_type,
        });
        recordEvent(null, created.id, 'signup');
        return created;
      })();
      await startUserSession(req, user);
      res.redirect(`${res.locals.basePath}/dashboard`);
    },
    login: async (req, res) => {
      const data = parse(loginSchema, req.body);
      const candidate = loginUser(data.email);
      const valid = await bcrypt.compare(data.password, candidate?.password_hash || dummyHash);
      const user = valid && loginUser(data.email);
      if (
        !user?.is_active ||
        user.id !== candidate?.id ||
        user.password_hash !== candidate?.password_hash
      )
        throw new HttpError(401, 'Email or password is incorrect.');
      if (scope === 'cms' && !canAccessCms(user))
        throw new HttpError(403, 'Your project needs owner approval before you can use the CMS.');
      const projectReturn =
        config.PROJECTS_ENABLED && scope === 'cms' ? req.session.projectReturn : '';
      await startUserSession(req, user);
      if (scope === 'cms') recordActivity(user.id, 'cms.login', 'user', user.id);
      const home = scope === 'cms' && user.role === 'contributor' ? '/tools' : '/dashboard';
      res.redirect(
        res.locals.basePath +
          (/^\/projects\/\d+$/.test(projectReturn || '') ? projectReturn : home),
      );
    },
    logout: async (req, res) => {
      await endUserSession(req, res, scope);
      res.redirect(`${res.locals.basePath}/login`);
    },
  };
}
